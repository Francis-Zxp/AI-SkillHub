//! Deterministic, offline metadata extraction for imported Skill repositories.
//!
//! The analyzer intentionally reads only a small set of bounded text files. It never
//! executes repository code, installs dependencies, or follows links embedded in
//! Markdown. Results are base metadata: SQLite/user overrides remain authoritative.

use serde_json::Value;
use std::collections::HashSet;
use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};

const MAX_DOCUMENT_BYTES: u64 = 512 * 1024;
const MAX_GIT_CONFIG_BYTES: u64 = 128 * 1024;
const MAX_SOURCE_SKILLS: usize = 320;
const MAX_SCAN_ENTRIES: usize = 4_000;
const MAX_SCAN_DEPTH: usize = 10;
const MAX_TAGS: usize = 12;
const MAX_SKILL_SUMMARY_CHARS: usize = 220;
const MAX_SOURCE_SUMMARY_CHARS: usize = 260;

pub(crate) const ANALYZER_VERSION: &str = "offline-compact-v3";

pub(crate) fn index_version_current(db: &rusqlite::Connection) -> Result<bool, String> {
    db.query_row("SELECT EXISTS (SELECT 1 FROM operator_preferences WHERE key='metadata_analyzer_version' AND value=?1)",
        [ANALYZER_VERSION], |row| row.get(0)).map_err(|e| e.to_string())
}

pub(crate) fn record_index_version(
    db: &rusqlite::Connection,
    timestamp: &str,
) -> Result<(), String> {
    db.execute("INSERT OR REPLACE INTO operator_preferences(key,value,updated_at) VALUES('metadata_analyzer_version',?1,?2)",
        [ANALYZER_VERSION, timestamp]).map(|_| ()).map_err(|e| e.to_string())
}

#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct MetadataAnalysis {
    pub summary: String,
    pub usage_guide: String,
    pub category: String,
    pub tags: Vec<String>,
    pub origin: String,
    pub confidence: f64,
    pub git_origin: String,
}

#[derive(Default)]
struct Frontmatter {
    name: String,
    description: String,
    category: String,
    usage: String,
    tags: Vec<String>,
}

#[derive(Default)]
struct RepositoryDescriptor {
    summary: String,
    usage: String,
    category: String,
    tags: Vec<String>,
    url: String,
}

pub(crate) fn analyze_skill(skill_dir: &Path) -> MetadataAnalysis {
    let skill_path = skill_dir.join("SKILL.md");
    let Some(skill_text) = read_text_limited(&skill_path, MAX_DOCUMENT_BYTES) else {
        return fallback_skill_analysis(skill_dir);
    };

    let frontmatter = parse_frontmatter(&skill_text);
    let readme_text = find_readme(skill_dir)
        .and_then(|path| read_text_limited(&path, MAX_DOCUMENT_BYTES))
        .unwrap_or_default();

    let frontmatter_summary = declared_description(&frontmatter.description);
    let readme_summary = first_meaningful_paragraph(&readme_text);
    let body_summary = first_meaningful_paragraph(&strip_frontmatter(&skill_text));
    let summary = first_nonempty(&[frontmatter_summary, readme_summary.clone(), body_summary]);

    let explicit_usage = clean_usage(&frontmatter.usage);
    let skill_usage = extract_usage_section(&skill_text);
    let readme_usage = extract_usage_section(&readme_text);
    // Usage sections remain useful as local classification evidence, but they are no
    // longer copied into a second, often repetitive "usage guide" field. The library
    // should present one concise description instead of duplicating SKILL.md content.
    let usage_evidence = first_nonempty(&[explicit_usage, skill_usage, readme_usage]);

    let mut tags = frontmatter.tags.clone();
    tags.extend(extract_explicit_tags(&skill_text));
    tags.extend(extract_explicit_tags(&readme_text));

    let folder_name = skill_dir
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or_default();
    let combined = format!(
        "{} {} {} {} {}",
        frontmatter.name,
        folder_name,
        summary,
        usage_evidence,
        tags.join(" ")
    );
    let category = if is_meaningful_category(&frontmatter.category) {
        clean_label(&frontmatter.category, 80)
    } else {
        infer_category(&combined)
    };
    add_semantic_tags(&combined, &mut tags);
    if !category.is_empty() {
        tags.push(category.clone());
    }
    let tags = normalize_tags(tags);

    let mut origins = Vec::new();
    if !frontmatter.name.is_empty()
        || !frontmatter.description.is_empty()
        || !frontmatter.tags.is_empty()
    {
        origins.push("skill-frontmatter");
    }
    if !readme_text.is_empty() {
        origins.push("readme");
    }
    if origins.is_empty() {
        origins.push("skill-body");
    }

    let mut confidence: f64 = 0.18;
    if !frontmatter.description.is_empty() {
        confidence += 0.42;
    } else if !summary.is_empty() {
        confidence += 0.24;
    }
    if !usage_evidence.is_empty() {
        confidence += 0.16;
    }
    if !category.is_empty() {
        confidence += 0.10;
    }
    if !tags.is_empty() {
        confidence += 0.08;
    }

    MetadataAnalysis {
        summary: if summary.is_empty() {
            format!(
                "{} Skill。",
                if frontmatter.name.is_empty() {
                    folder_name
                } else {
                    &frontmatter.name
                }
            )
        } else {
            compact_description(&summary, MAX_SKILL_SUMMARY_CHARS, 2)
        },
        // Kept in the serialized/database model for backwards compatibility. New
        // analyses deliberately leave it empty; the concise summary is authoritative.
        usage_guide: String::new(),
        category: if category.is_empty() {
            "auto".to_string()
        } else {
            category
        },
        tags,
        origin: format!("{}:{}", ANALYZER_VERSION, origins.join("+")),
        confidence: confidence.min(0.98),
        git_origin: String::new(),
    }
}

pub(crate) fn analyze_source(source_dir: &Path) -> MetadataAnalysis {
    let descriptor = read_repository_descriptor(source_dir);
    let readme_text = find_readme(source_dir)
        .and_then(|path| read_text_limited(&path, MAX_DOCUMENT_BYTES))
        .unwrap_or_default();
    let root_skill = if source_dir.join("SKILL.md").is_file() {
        Some(analyze_skill(source_dir))
    } else {
        None
    };
    let git_origin = read_git_origin(source_dir);

    let skill_files = collect_skill_files(source_dir);
    let mut child_names = Vec::new();
    let mut distinct_names = HashSet::new();
    let mut root_description = String::new();
    let mut first_description = String::new();
    let mut child_tags = Vec::new();
    let mut child_category_text = String::new();
    for skill_file in skill_files.iter().take(MAX_SOURCE_SKILLS) {
        let Some(text) = read_text_limited(skill_file, MAX_DOCUMENT_BYTES) else {
            continue;
        };
        let parsed = parse_frontmatter(&text);
        let name = if parsed.name.is_empty() {
            skill_file
                .parent()
                .and_then(Path::file_name)
                .and_then(|value| value.to_str())
                .unwrap_or_default()
                .to_string()
        } else {
            parsed.name
        };
        if first_description.is_empty() || skill_file.parent() == Some(source_dir) {
            let description = declared_description(&parsed.description);
            if skill_file.parent() == Some(source_dir) {
                root_description.clone_from(&description);
            }
            if first_description.is_empty() {
                first_description = description;
            }
        }
        if !name.is_empty() && distinct_names.insert(name.to_lowercase()) {
            child_names.push(name);
        }
        child_tags.extend(parsed.tags);
        child_category_text.push(' ');
        child_category_text.push_str(&parsed.category);
        child_category_text.push(' ');
        child_category_text.push_str(&parsed.description);
    }

    let readme_summary = first_meaningful_paragraph(&readme_text);
    let folder = source_dir
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("");
    let pack_name = folder.split_once("--").map_or(folder, |(repo, _)| repo);
    let count = child_names.len();
    let generated_summary =
        if count == 0 || (count == 1 && child_names[0].eq_ignore_ascii_case(pack_name)) {
            String::new()
        } else {
            format!(
                "包含 {count} 个子 Skill：{}{}。",
                child_names[..count.min(5)].join("、"),
                if count > 5 { " 等" } else { "" }
            )
        };
    let purpose = first_nonempty(&[
        declared_description(&descriptor.summary),
        if count == 1 {
            first_description.clone()
        } else {
            String::new()
        },
        readme_summary,
        root_description,
        first_description,
    ]);
    let summary = if generated_summary.is_empty() {
        compact_description(&purpose, MAX_SOURCE_SUMMARY_CHARS, 2)
    } else if purpose.trim().is_empty() {
        compact_description(&generated_summary, MAX_SOURCE_SUMMARY_CHARS, 1)
    } else {
        let purpose = compact_description(&purpose, 150, 1);
        compact_description(
            &format!("{} {}", ensure_sentence_end(&purpose), generated_summary),
            MAX_SOURCE_SUMMARY_CHARS,
            2,
        )
    };

    let readme_usage = extract_usage_section(&readme_text);
    let root_usage = root_skill
        .as_ref()
        .map(|analysis| analysis.usage_guide.clone())
        .unwrap_or_default();
    let usage_evidence =
        first_nonempty(&[clean_usage(&descriptor.usage), readme_usage, root_usage]);

    let mut tags = descriptor.tags.clone();
    tags.extend(extract_explicit_tags(&readme_text));
    if let Some(root) = &root_skill {
        tags.extend(root.tags.clone());
    }
    tags.extend(child_tags);

    let folder_name = source_dir
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or_default();
    let combined = format!(
        "{} {} {} {} {} {}",
        folder_name,
        summary,
        usage_evidence,
        descriptor.category,
        child_category_text,
        tags.join(" ")
    );
    let category = if is_meaningful_category(&descriptor.category) {
        clean_label(&descriptor.category, 80)
    } else {
        infer_category(&combined)
    };
    add_semantic_tags(&combined, &mut tags);
    if !category.is_empty() {
        tags.push(category.clone());
    }
    if !git_origin.is_empty() || !descriptor.url.is_empty() {
        tags.push("GitHub".to_string());
    }
    let tags = normalize_tags(tags);

    let mut origins = Vec::new();
    if !descriptor.summary.is_empty()
        || !descriptor.category.is_empty()
        || !descriptor.tags.is_empty()
    {
        origins.push("source-manifest");
    }
    if !readme_text.is_empty() {
        origins.push("readme");
    }
    if root_skill.is_some() || !skill_files.is_empty() {
        origins.push("skill-frontmatter");
    }
    if !git_origin.is_empty() {
        origins.push("git");
    }
    if origins.is_empty() {
        origins.push("folder");
    }

    let mut confidence: f64 = 0.16;
    if !descriptor.summary.is_empty() || !readme_text.is_empty() {
        confidence += 0.38;
    } else if !skill_files.is_empty() {
        confidence += 0.24;
    }
    if !usage_evidence.is_empty() {
        confidence += 0.12;
    }
    if !category.is_empty() {
        confidence += 0.10;
    }
    if !tags.is_empty() {
        confidence += 0.08;
    }
    if !git_origin.is_empty() {
        confidence += 0.06;
    }

    MetadataAnalysis {
        summary: if summary.is_empty() {
            format!("{} Skill 来源。", folder_name)
        } else {
            truncate_chars(&summary, 600)
        },
        usage_guide: String::new(),
        category: if category.is_empty() {
            "auto".to_string()
        } else {
            category
        },
        tags,
        origin: format!("{}:{}", ANALYZER_VERSION, origins.join("+")),
        confidence: confidence.min(0.98),
        git_origin: if git_origin.is_empty() {
            descriptor.url
        } else {
            git_origin
        },
    }
}

fn fallback_skill_analysis(skill_dir: &Path) -> MetadataAnalysis {
    let name = skill_dir
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or("Unknown")
        .to_string();
    MetadataAnalysis {
        summary: format!("{} Skill。", name),
        usage_guide: String::new(),
        category: "auto".to_string(),
        tags: Vec::new(),
        origin: format!("{}:folder", ANALYZER_VERSION),
        confidence: 0.12,
        git_origin: String::new(),
    }
}

fn read_repository_descriptor(source_dir: &Path) -> RepositoryDescriptor {
    let path = source_dir.join(".skillhub-source.json");
    let Some(raw) = read_text_limited(&path, MAX_GIT_CONFIG_BYTES) else {
        return RepositoryDescriptor::default();
    };
    let Ok(value) = serde_json::from_str::<Value>(&raw) else {
        return RepositoryDescriptor::default();
    };
    let string = |keys: &[&str]| -> String {
        keys.iter()
            .find_map(|key| value.get(*key).and_then(Value::as_str))
            .unwrap_or_default()
            .trim()
            .to_string()
    };
    let tags = ["tags", "keywords", "labels"]
        .iter()
        .find_map(|key| value.get(*key).and_then(Value::as_array))
        .map(|values| {
            values
                .iter()
                .filter_map(Value::as_str)
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default();
    RepositoryDescriptor {
        summary: string(&["summary", "description", "note"]),
        usage: string(&["usageGuide", "usage", "whenToUse"]),
        category: string(&["category", "categoryId"]),
        tags,
        url: string(&["url", "sourceUrl", "repository"]),
    }
}

fn read_git_origin(source_dir: &Path) -> String {
    let dot_git = source_dir.join(".git");
    let config_path = if dot_git.is_dir() {
        dot_git.join("config")
    } else if dot_git.is_file() {
        let Some(pointer) = read_text_limited(&dot_git, 16 * 1024) else {
            return String::new();
        };
        let Some(git_dir) = pointer
            .lines()
            .find_map(|line| line.trim().strip_prefix("gitdir:"))
            .map(str::trim)
        else {
            return String::new();
        };
        let git_dir = PathBuf::from(git_dir);
        let candidate = if git_dir.is_absolute() {
            git_dir.join("config")
        } else {
            source_dir.join(git_dir).join("config")
        };
        let canonical_source = source_dir.canonicalize().ok();
        let canonical_candidate = candidate.canonicalize().ok();
        match (canonical_source, canonical_candidate) {
            (Some(source), Some(candidate)) if candidate.starts_with(&source) => candidate,
            _ => return String::new(),
        }
    } else {
        return String::new();
    };

    let Some(config) = read_text_limited(&config_path, MAX_GIT_CONFIG_BYTES) else {
        return String::new();
    };
    let mut in_origin = false;
    for line in config.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with('[') {
            in_origin = trimmed
                .to_ascii_lowercase()
                .starts_with("[remote \"origin\"]");
            continue;
        }
        if in_origin {
            if let Some((key, value)) = trimmed.split_once('=') {
                if key.trim().eq_ignore_ascii_case("url") {
                    return value.trim().to_string();
                }
            }
        }
    }
    String::new()
}

fn find_readme(directory: &Path) -> Option<PathBuf> {
    let entries = fs::read_dir(directory).ok()?;
    let mut candidates = Vec::new();
    for entry in entries.flatten().take(256) {
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if !file_type.is_file() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
        if let Some(rank) = readme_rank(&name) {
            candidates.push((rank, entry.path()));
        }
    }
    candidates.sort_by_key(|(rank, _)| *rank);
    candidates.into_iter().next().map(|(_, path)| path)
}

fn readme_rank(name: &str) -> Option<usize> {
    const NAMES: [&str; 15] = [
        "readme.zh-cn.md",
        "readme_zh-cn.md",
        "readme.zh.md",
        "readme_zh.md",
        "readme-cn.md",
        "readme_cn.md",
        "readme.en.md",
        "readme_en.md",
        "readme-en.md",
        "readme.md",
        "readme.zh",
        "readme_zh",
        "readme_en",
        "readme",
        "readme.txt",
    ];
    NAMES.iter().position(|candidate| *candidate == name)
}

fn read_text_limited(path: &Path, limit: u64) -> Option<String> {
    if fs::symlink_metadata(path).ok()?.file_type().is_symlink() {
        return None;
    }
    let metadata = fs::metadata(path).ok()?;
    if !metadata.is_file() {
        return None;
    }
    let mut bytes = Vec::with_capacity(metadata.len().min(limit) as usize);
    File::open(path)
        .ok()?
        .take(limit)
        .read_to_end(&mut bytes)
        .ok()?;
    Some(String::from_utf8_lossy(&bytes).replace('\0', ""))
}

fn collect_skill_files(source_dir: &Path) -> Vec<PathBuf> {
    let mut result = Vec::new();
    let mut stack = vec![(source_dir.to_path_buf(), 0usize)];
    let mut visited = 0usize;
    while let Some((directory, depth)) = stack.pop() {
        if visited >= MAX_SCAN_ENTRIES
            || result.len() >= MAX_SOURCE_SKILLS
            || depth > MAX_SCAN_DEPTH
        {
            continue;
        }
        visited += 1;
        let Ok(entries) = fs::read_dir(&directory) else {
            continue;
        };
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            let Ok(file_type) = entry.file_type() else {
                continue;
            };
            if file_type.is_file() && name.eq_ignore_ascii_case("SKILL.md") {
                result.push(entry.path());
            } else if file_type.is_dir() && !should_skip_dir(&name) {
                stack.push((entry.path(), depth + 1));
            }
        }
    }
    result.sort_by_key(|path| path.display().to_string().to_ascii_lowercase());
    result.truncate(MAX_SOURCE_SKILLS);
    result
}

fn should_skip_dir(name: &str) -> bool {
    matches!(
        name.to_ascii_lowercase().as_str(),
        ".git"
            | ".svn"
            | ".hg"
            | "node_modules"
            | "target"
            | "dist"
            | "build"
            | "vendor"
            | ".venv"
            | "venv"
            | "__pycache__"
    )
}

fn parse_frontmatter(raw: &str) -> Frontmatter {
    let mut result = Frontmatter::default();
    let mut lines = raw.lines();
    let Some(first) = lines.next() else {
        return result;
    };
    if first.trim_start_matches('\u{feff}').trim() != "---" {
        return result;
    }

    let mut current_key = String::new();
    let mut block_values: Vec<String> = Vec::new();
    for line in lines {
        if line.trim() == "---" {
            flush_frontmatter_block(&mut result, &current_key, &block_values);
            break;
        }
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let is_indented = line.starts_with(' ') || line.starts_with('\t');
        if !is_indented {
            flush_frontmatter_block(&mut result, &current_key, &block_values);
            current_key.clear();
            block_values.clear();
            if let Some((key, value)) = trimmed.split_once(':') {
                let normalized_key = key.trim().to_ascii_lowercase().replace(['-', ' '], "_");
                let value = clean_yaml_scalar(value);
                match normalized_key.as_str() {
                    "name" => result.name = value,
                    "description" | "summary" | "purpose" => {
                        if is_block_marker(&value) {
                            current_key = "description".to_string();
                        } else {
                            result.description = value;
                        }
                    }
                    "category" | "category_id" => result.category = value,
                    "usage" | "usage_guide" | "when_to_use" | "use_cases" => {
                        if is_block_marker(&value) {
                            current_key = "usage".to_string();
                        } else {
                            result.usage = value;
                        }
                    }
                    "tags" | "keywords" | "labels" => {
                        result.tags.extend(split_tag_values(&value));
                        current_key = "tags".to_string();
                    }
                    _ => {}
                }
            }
        } else if !current_key.is_empty() {
            block_values.push(trimmed.trim_start_matches("- ").to_string());
        }
    }
    result
}

fn flush_frontmatter_block(result: &mut Frontmatter, key: &str, values: &[String]) {
    if values.is_empty() {
        return;
    }
    match key {
        "description" => result.description = values.join(" "),
        "usage" => result.usage = values.join(" "),
        "tags" => {
            for value in values {
                result.tags.extend(split_tag_values(value));
            }
        }
        _ => {}
    }
}

fn clean_yaml_scalar(value: &str) -> String {
    value
        .trim()
        .trim_matches('"')
        .trim_matches('\'')
        .trim()
        .to_string()
}

fn is_block_marker(value: &str) -> bool {
    matches!(value, "|" | "|-" | "|+" | ">" | ">-" | ">+")
}

fn strip_frontmatter(raw: &str) -> String {
    let mut lines = raw.lines();
    let Some(first) = lines.next() else {
        return String::new();
    };
    if first.trim_start_matches('\u{feff}').trim() != "---" {
        return raw.to_string();
    }
    let mut ended = false;
    let mut output = Vec::new();
    for line in lines {
        if !ended {
            if line.trim() == "---" {
                ended = true;
            }
            continue;
        }
        output.push(line);
    }
    output.join("\n")
}

fn first_meaningful_paragraph(raw: &str) -> String {
    description_paragraph(&strip_frontmatter(raw), true)
}

fn declared_description(raw: &str) -> String {
    description_paragraph(raw, false)
}

fn description_paragraph(raw: &str, readme: bool) -> String {
    let body = strip_html(raw);
    let mut paragraph = String::new();
    let mut fenced = false;
    let mut in_intro = readme;
    let mut admonition = false;
    for line in body.lines().chain(std::iter::once("")) {
        let mut line = line.trim();
        in_intro &= !line.starts_with("## ");
        // Under the title a one-line quote is often the description itself. Notes, warnings
        // and quotes further down are not.
        let quote = line.strip_prefix('>').map(str::trim);
        admonition = quote.is_some_and(|text| admonition || text.starts_with("[!"));
        if let Some(text) = quote.filter(|_| in_intro && !admonition) {
            line = text;
        }
        let fence = line.starts_with("```") || line.starts_with("~~~");
        if fence {
            fenced = !fenced;
        }
        let boundary = fence
            || fenced
            || line.is_empty()
            || line.starts_with(['#', '>', '|'])
            || line == "---"
            || line.starts_with("[!") && !line.contains("](")
            || (line.starts_with('[') && line.contains("]: "));
        let text = if boundary {
            String::new()
        } else {
            markdown_inline(line)
        };
        let text = text.trim();
        let link_bar = readme
            && line.contains("](")
            && (line.matches("](").count() > 1 || !descriptive(text))
            && !inline_text(line, false).contains(char::is_alphanumeric);
        if text.is_empty() || noise(text) || link_bar {
            if !paragraph.is_empty() && !noise(&paragraph) && (!readme || descriptive(&paragraph)) {
                return clean_summary(&paragraph);
            }
            paragraph.clear();
            continue;
        }
        if !paragraph.is_empty() {
            paragraph.push(' ');
        }
        paragraph.push_str(text);
    }
    String::new()
}

fn noise(text: &str) -> bool {
    let lower = text
        .trim_matches(|c: char| !c.is_alphanumeric())
        .to_lowercase();
    let language = |word: &str| {
        matches!(
            word.trim()
                .trim_end_matches(['.', '。'])
                .to_lowercase()
                .as_str(),
            "中文"
                | "简体中文"
                | "簡體中文"
                | "繁體中文"
                | "繁體中文版"
                | "english"
                | "日本語"
                | "日本語版"
                | "한국어"
                | "español"
                | "português"
                | "deutsch"
                | "français"
                | "русский"
        )
    };
    let parts = text
        .split(['|', '·', '•', '/', '｜', '、'])
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>();
    let navigation = |part: &str| {
        matches!(
            part.to_lowercase()
                .trim_matches(|c: char| !c.is_alphanumeric()),
            "overview"
                | "installation"
                | "install"
                | "usage"
                | "quick start"
                | "features"
                | "examples"
                | "documentation"
                | "license"
                | "目录"
                | "安装"
                | "使用"
        )
    };
    // A bar of short items, or a line that begins or ends on its separator, is a menu.
    let bars = text.matches(['|', '｜']).count();
    lower.is_empty()
        || text.trim().starts_with(['|', '｜', '·', '•'])
        || text.trim().ends_with(['|', '｜', '·', '•'])
        || (bars > 1 && parts.iter().all(|s| s.chars().count() < 32))
        || (parts.len() > 1 && parts.iter().all(|s| s.to_lowercase().ends_with(".md")))
        || language(&lower)
        || lower
            .split_once([':', '：'])
            .is_some_and(|(a, b)| language(a) && b.trim().starts_with("readme"))
        || navigation(&lower)
        || lower.starts_with("sponsor ")
        || lower.contains(" is sponsored by ")
        || (parts.len() > 1
            && parts.iter().all(|s| s.chars().count() < 32)
            && (parts.iter().filter(|s| language(s)).count() * 2 >= parts.len()
                || parts.iter().any(|s| navigation(s))))
        || [
            "new:",
            "news:",
            "what's new",
            "sponsored by",
            "sponsor:",
            "sponsors",
            "赞助",
            "官网与商业授权",
            "查看我的新项目",
            "check out my new",
            "announcement",
            "公告",
            "更名",
            "renamed ",
            "项目公告",
        ]
        .iter()
        .any(|prefix| lower.starts_with(prefix))
        || (text.trim_start().starts_with('🔔') && lower.contains(" is now "))
        || lower.contains(" has been renamed ")
        || lower.contains("更名为")
        || lower.contains("现已改名")
        || (text.starts_with(['「', '『', '“', '"']) && text.ends_with(['」', '』', '”', '"']))
}

fn descriptive(text: &str) -> bool {
    if text.chars().filter(|c| !c.is_whitespace()).count() < 12 {
        return false;
    }
    let words: Vec<_> = text.split_whitespace().collect();
    if text.chars().count() <= 22
        && text.chars().any(|c| ('\u{4e00}'..='\u{9fff}').contains(&c))
        && !text.contains(['。', '，', '！', '：'])
    {
        return [
            "用",
            "支持",
            "帮助",
            "分析",
            "生成",
            "设计",
            "创建",
            "整理",
            "提取",
            "转换",
            "检查",
            "管理",
            "可安装",
            "实现",
            "让",
            "将",
        ]
        .iter()
        .any(|verb| text.contains(verb));
    }
    if text.chars().all(|c| !c.is_alphabetic() || c.is_ascii()) && words.len() <= 7 {
        let lower = text.to_lowercase();
        return words.iter().any(|w| {
            matches!(
                w.to_ascii_lowercase().as_str(),
                "is" | "are" | "for" | "to" | "can"
            )
        }) || [
            "use ", "build", "create", "generate", "convert", "analy", "extract", "verify", "make",
            "help", "render", "design ",
        ]
        .iter()
        .any(|start| lower.starts_with(start));
    }
    true
}

fn extract_usage_section(raw: &str) -> String {
    if raw.trim().is_empty() {
        return String::new();
    }
    let body = strip_frontmatter(raw);
    let lines: Vec<&str> = body.lines().collect();
    let mut start = None;
    let mut heading_level = 7usize;
    for (index, line) in lines.iter().enumerate() {
        let trimmed = line.trim();
        let level = trimmed.chars().take_while(|ch| *ch == '#').count();
        if level == 0 {
            continue;
        }
        let heading = trimmed[level..].trim().to_lowercase();
        if is_usage_heading(&heading) {
            start = Some(index + 1);
            heading_level = level;
            break;
        }
    }
    let Some(start) = start else {
        return String::new();
    };
    let mut values = Vec::new();
    let mut in_code = false;
    for line in lines.iter().skip(start).take(40) {
        let trimmed = line.trim();
        let level = trimmed.chars().take_while(|ch| *ch == '#').count();
        if level > 0 && level <= heading_level {
            break;
        }
        if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
            in_code = !in_code;
            continue;
        }
        if trimmed.is_empty() || trimmed.starts_with('<') {
            continue;
        }
        let text = if in_code {
            trimmed.to_string()
        } else {
            markdown_to_plain(trimmed.trim_start_matches("- ").trim_start_matches("* "))
        };
        if !text.is_empty() {
            values.push(text);
        }
        if values.join(" ").chars().count() >= 900 {
            break;
        }
    }
    clean_usage(&values.join(" "))
}

fn is_usage_heading(heading: &str) -> bool {
    const KEYS: [&str; 15] = [
        "usage",
        "how to use",
        "when to use",
        "use cases",
        "getting started",
        "quick start",
        "instructions",
        "使用方法",
        "使用说明",
        "如何使用",
        "适用场景",
        "何时使用",
        "调用方法",
        "快速开始",
        "典型场景",
    ];
    KEYS.iter().any(|key| heading.contains(key))
}

fn extract_explicit_tags(raw: &str) -> Vec<String> {
    let mut tags = Vec::new();
    let lines: Vec<&str> = raw.lines().collect();
    let mut in_fenced_code = false;
    for (index, line) in lines.iter().enumerate() {
        let trimmed = line.trim();
        if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
            in_fenced_code = !in_fenced_code;
            continue;
        }
        if in_fenced_code {
            continue;
        }
        let lower = trimmed.to_ascii_lowercase();
        for prefix in [
            "tags:",
            "keywords:",
            "labels:",
            "标签:",
            "标签：",
            "关键词:",
            "关键词：",
        ] {
            if lower.starts_with(prefix) || trimmed.starts_with(prefix) {
                let value = trimmed
                    .split_once(':')
                    .or_else(|| trimmed.split_once('：'))
                    .map(|(_, value)| value)
                    .unwrap_or_default();
                tags.extend(split_tag_values(value));
            }
        }
        let level = trimmed.chars().take_while(|ch| *ch == '#').count();
        if level > 0 {
            let heading = trimmed[level..].trim().to_ascii_lowercase();
            if matches!(
                heading.as_str(),
                "tags" | "keywords" | "labels" | "标签" | "关键词"
            ) {
                for value in lines.iter().skip(index + 1).take(16) {
                    let value = value.trim();
                    if value.starts_with('#') || value.is_empty() {
                        break;
                    }
                    tags.extend(split_tag_values(
                        value.trim_start_matches("- ").trim_start_matches("* "),
                    ));
                }
            }
        }
    }
    tags
}

fn split_tag_values(value: &str) -> Vec<String> {
    value
        .trim()
        .trim_start_matches('[')
        .trim_end_matches(']')
        .split([',', '，', ';', '；', '|', '、'])
        .map(|tag| {
            tag.trim()
                .trim_matches(['[', ']', '(', ')', '{', '}'])
                .trim()
                .trim_matches('"')
                .trim_matches('\'')
                .trim_start_matches('#')
                .trim()
                .to_string()
        })
        .filter(|tag| is_valid_tag(tag))
        .collect()
}

fn normalize_tags(tags: Vec<String>) -> Vec<String> {
    let mut output = Vec::new();
    let mut seen = HashSet::new();
    for tag in tags {
        let tag = clean_label(&tag, 40);
        if !is_valid_tag(&tag) {
            continue;
        }
        let key = tag.to_lowercase();
        if seen.insert(key) {
            output.push(tag);
        }
        if output.len() >= MAX_TAGS {
            break;
        }
    }
    output
}

fn is_valid_tag(tag: &str) -> bool {
    let length = tag.chars().count();
    length > 0
        && length <= 40
        && !tag.contains("://")
        && !tag.contains('\n')
        && tag.split_whitespace().count() <= 5
}

fn add_semantic_tags(text: &str, tags: &mut Vec<String>) {
    let normalized = text.to_lowercase();
    const RULES: [(&str, &str); 20] = [
        ("zotero", "Zotero"),
        ("latex", "LaTeX"),
        ("python", "Python"),
        ("react", "React"),
        ("rust", "Rust"),
        ("tauri", "Tauri"),
        ("claude", "Claude"),
        ("codex", "Codex"),
        ("single-cell", "单细胞"),
        ("single cell", "单细胞"),
        ("单细胞", "单细胞"),
        ("spatial transcript", "空间组学"),
        ("空间组学", "空间组学"),
        ("citation", "引用核验"),
        ("引用", "引用核验"),
        ("visualization", "数据可视化"),
        ("可视化", "数据可视化"),
        ("security", "安全"),
        ("安全", "安全"),
        ("prompt", "Prompt"),
    ];
    for (needle, tag) in RULES {
        if normalized.contains(needle) {
            tags.push(tag.to_string());
        }
    }
}

fn infer_category(text: &str) -> String {
    let normalized = text.to_lowercase();
    const RULES: [(&str, &[&str]); 17] = [
        (
            "临床医学",
            &["clinical", "patient", "diagnosis", "临床", "患者", "医学"],
        ),
        (
            "生命科学",
            &[
                "biology",
                "bioinformatics",
                "protein",
                "genome",
                "single-cell",
                "生物",
                "蛋白",
                "基因",
                "单细胞",
            ],
        ),
        (
            "文献研究",
            &[
                "literature",
                "citation",
                "references",
                "zotero",
                "文献",
                "引用",
                "检索",
            ],
        ),
        (
            "科研图表",
            &[
                "scientific figure",
                "diagram",
                "plot",
                "chart",
                "科研图",
                "论文图",
                "图表",
            ],
        ),
        (
            "论文科研",
            &[
                "academic",
                "research",
                "paper",
                "manuscript",
                "论文",
                "科研",
                "学术",
            ],
        ),
        (
            "界面设计",
            &[
                "ui",
                "ux",
                "interface",
                "design system",
                "界面",
                "交互",
                "设计系统",
            ],
        ),
        (
            "安全审计",
            &["security", "audit", "vulnerability", "安全", "审计", "漏洞"],
        ),
        (
            "数据分析",
            &[
                "data analysis",
                "statistics",
                "analytics",
                "数据分析",
                "统计",
            ],
        ),
        (
            "图像生成",
            &["image generation", "diffusion", "绘图", "图像生成", "生图"],
        ),
        (
            "知识检索",
            &[
                "search",
                "retrieval",
                "knowledge base",
                "搜索",
                "知识库",
                "检索",
            ],
        ),
        (
            "汇报演示",
            &[
                "presentation",
                "slides",
                "powerpoint",
                "ppt",
                "演示",
                "汇报",
            ],
        ),
        ("提示词润色", &["prompt", "提示词", "润色", "改写"]),
        (
            "金融经济",
            &["finance", "economics", "stock", "金融", "经济", "股票"],
        ),
        ("文档工具", &["document", "pdf", "word", "文档", "表格"]),
        (
            "浏览器自动化",
            &["browser", "playwright", "selenium", "浏览器", "网页自动化"],
        ),
        (
            "工程开发",
            &[
                "coding",
                "developer",
                "software",
                "编程",
                "代码",
                "工程开发",
            ],
        ),
        (
            "智能体工具",
            &["agent", "mcp", "workflow", "智能体", "工作流"],
        ),
    ];

    let mut best = ("", 0usize);
    for (category, keywords) in RULES {
        let score = keywords
            .iter()
            .map(|keyword| keyword_occurrences(&normalized, keyword))
            .sum::<usize>();
        if score > best.1 {
            best = (category, score);
        }
    }
    if best.1 == 0 {
        String::new()
    } else {
        best.0.to_string()
    }
}

fn keyword_occurrences(text: &str, keyword: &str) -> usize {
    if keyword.is_ascii()
        && keyword
            .chars()
            .all(|character| character.is_ascii_alphanumeric())
        && keyword.len() <= 3
    {
        text.split(|character: char| !character.is_ascii_alphanumeric())
            .filter(|token| *token == keyword)
            .count()
    } else {
        text.matches(keyword).count()
    }
}

fn is_meaningful_category(value: &str) -> bool {
    let trimmed = value.trim();
    !trimmed.is_empty() && !trimmed.eq_ignore_ascii_case("auto")
}

fn first_nonempty(values: &[String]) -> String {
    values
        .iter()
        .find(|value| !value.trim().is_empty())
        .cloned()
        .unwrap_or_default()
}

fn clean_summary(value: &str) -> String {
    let value = value
        .replace("[ROUTER-HUB]", "")
        .replace("[CHILD-SKILL]", "")
        .replace("[CONFLICT-DISPATCHER]", "");
    truncate_chars(&compact_whitespace(&value), 600)
}

fn clean_usage(value: &str) -> String {
    truncate_chars(&compact_whitespace(&markdown_to_plain(value)), 900)
}

/// Keeps automatically inferred copy scannable in the library. This is deliberately
/// sentence-aware instead of a CSS-only clamp so exported/indexed metadata is concise
/// on every client, including freshly installed machines.
pub(crate) fn concise_skill_summary(value: &str) -> String {
    compact_description(&declared_description(value), MAX_SKILL_SUMMARY_CHARS, 2)
}

fn compact_description(value: &str, max_chars: usize, max_sentences: usize) -> String {
    let cleaned = clean_summary(value);
    if cleaned.is_empty() || max_chars == 0 || max_sentences == 0 {
        return String::new();
    }

    let chars = cleaned.chars().collect::<Vec<_>>();
    let hard_end = chars.len().min(max_chars);
    let mut end = hard_end;
    let mut sentence_count = 0usize;
    let mut ended_on_sentence = false;

    let mut quote = None;
    for index in 0..hard_end {
        let current = chars[index];
        let next = chars.get(index + 1).copied();
        if quote == Some(current) {
            quote = None;
            continue;
        }
        if quote.is_none() {
            quote = match current {
                '“' => Some('”'),
                '‘' => Some('’'),
                '「' => Some('」'),
                '『' => Some('』'),
                '"' => Some('"'),
                '\'' if index == 0 || chars[index - 1].is_whitespace() => Some('\''),
                _ => None,
            };
        }
        if quote.is_some() {
            continue;
        }
        let boundary = matches!(current, '。' | '！' | '？' | '!' | '?')
            || (current == '.' && next.map(|value| value.is_whitespace()).unwrap_or(true));
        if boundary {
            sentence_count += 1;
            if sentence_count >= max_sentences {
                end = index + 1;
                ended_on_sentence = true;
                break;
            }
        }
    }

    let was_truncated = end < chars.len();
    if was_truncated && !ended_on_sentence && end == hard_end {
        // Avoid splitting an English word when a nearby natural boundary exists.
        let search_floor = hard_end.saturating_sub(40);
        if let Some(index) = (search_floor..hard_end).rev().find(|index| {
            chars[*index].is_whitespace() || matches!(chars[*index], '，' | ',' | '；' | ';' | '、')
        }) {
            end = index;
        }
    }

    let mut result = chars[..end].iter().collect::<String>();
    result = result
        .trim()
        .trim_end_matches(['，', ',', '；', ';', '、'])
        .trim()
        .to_string();
    if was_truncated
        && !ended_on_sentence
        && !result.ends_with(['。', '.', '！', '!', '？', '?', '…'])
    {
        result.push('…');
    }
    result
}

fn ensure_sentence_end(value: &str) -> String {
    let value = value.trim();
    if value.is_empty() || value.ends_with(['。', '.', '！', '!', '？', '?', '…']) {
        return value.to_string();
    }
    if !value.is_ascii() {
        format!("{value}。")
    } else {
        format!("{value}.")
    }
}

fn clean_label(value: &str, limit: usize) -> String {
    truncate_chars(
        value
            .trim()
            .trim_matches('"')
            .trim_matches('\'')
            .trim_matches('#')
            .trim(),
        limit,
    )
}

fn compact_whitespace(value: &str) -> String {
    value.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn markdown_to_plain(value: &str) -> String {
    markdown_inline(&strip_html(value))
}

// Consume whole tags, including quoted attributes that span lines.
fn strip_html(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut rest = raw;
    let mut in_anchor = false;
    while let Some(i) = rest.find(['<', '&']) {
        out.push_str(&rest[..i]);
        rest = &rest[i..];
        if let Some(comment) = rest.strip_prefix("<!--") {
            rest = comment.split_once("-->").map_or("", |(_, tail)| tail);
            continue;
        }
        if rest.starts_with('<')
            && rest[1..]
                .trim_start_matches('/')
                .starts_with(|c: char| c.is_ascii_alphabetic())
        {
            let mut quote = None;
            let end = rest.char_indices().skip(1).find(|(_, c)| {
                if quote == Some(*c) {
                    quote = None;
                } else if quote.is_none() && matches!(c, '"' | '\'') {
                    quote = Some(*c);
                }
                *c == '>' && quote.is_none()
            });
            if let Some((end, _)) = end {
                let tag = rest[1..end]
                    .trim_start_matches('/')
                    .split([' ', '\n', '\r', '\t', '/'])
                    .next()
                    .unwrap_or("");
                match tag.to_ascii_lowercase().as_str() {
                    "a" if rest.starts_with("</") && in_anchor => {
                        out.push_str("]()");
                        in_anchor = false;
                    }
                    "a" if !rest.starts_with("</") => {
                        out.push('[');
                        in_anchor = true;
                    }
                    "br" => out.push(' '),
                    "p" | "div" | "nav" | "section" | "h1" | "h2" => out.push('\n'),
                    _ => {}
                }
                rest = &rest[end + 1..];
                continue;
            }
            return out;
        }
        if rest.starts_with('&') {
            if let Some(end) = rest.as_bytes().iter().take(32).position(|b| *b == b';') {
                let entity = &rest[1..end];
                if !entity.is_empty()
                    && entity
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b == b'#')
                {
                    let decoded = match entity {
                        "amp" => '&',
                        "lt" => '<',
                        "gt" => '>',
                        "quot" => '"',
                        "apos" => '\'',
                        "middot" => '·',
                        _ => entity
                            .strip_prefix("#x")
                            .and_then(|n| u32::from_str_radix(n, 16).ok())
                            .or_else(|| entity.strip_prefix('#').and_then(|n| n.parse().ok()))
                            .and_then(char::from_u32)
                            .unwrap_or(' '),
                    };
                    out.push(decoded);
                    rest = &rest[end + 1..];
                    continue;
                }
            }
        }
        out.push(rest.as_bytes()[0] as char);
        rest = &rest[1..];
    }
    out.push_str(rest);
    out
}

fn bracket_end(text: &str, open: char, close: char) -> Option<usize> {
    let mut depth = 0;
    for (i, c) in text.char_indices().take(4096) {
        if c == open {
            depth += 1;
        }
        if c == close {
            depth -= 1;
            if depth == 0 {
                return Some(i);
            }
        }
    }
    None
}

fn markdown_inline(value: &str) -> String {
    let linked = inline_text(value, true);
    let mut out = String::with_capacity(linked.len());
    let mut code = false;
    let mut previous = ' ';
    let mut chars = linked.chars().peekable();
    while let Some(c) = chars.next() {
        let next = chars.peek().copied().unwrap_or(' ');
        match c {
            '`' => code = !code,
            _ if code => out.push(c),
            '_' if previous.is_alphanumeric() && next.is_alphanumeric() => out.push(c),
            '*' if next == '.' || (previous.is_whitespace() && next.is_whitespace()) => out.push(c),
            '_' | '*' => {}
            _ => out.push(c),
        }
        previous = c;
    }
    out
}

fn inline_text(value: &str, keep_links: bool) -> String {
    let mut out = String::new();
    let mut rest = value
        .trim()
        .trim_start_matches("- ")
        .trim_start_matches("* ");
    let mut code = false;
    while let Some(c) = rest.chars().next() {
        let image = rest.starts_with("![");
        if c == '`' {
            code = !code;
        }
        if !code && (c == '[' || image) {
            let link = if image { &rest[1..] } else { rest };
            if let Some(close) = bracket_end(link, '[', ']') {
                let dest = &link[close + 1..];
                let end = if dest.starts_with('(') {
                    bracket_end(dest, '(', ')')
                } else if dest.starts_with('[') {
                    bracket_end(dest, '[', ']')
                } else {
                    None
                };
                if let Some(end) = end {
                    let label = &link[1..close];
                    if keep_links && !image && !label.trim_start().starts_with("![") {
                        out.push_str(label);
                    }
                    rest = &dest[end + 1..];
                    continue;
                }
            }
        }
        rest = &rest[c.len_utf8()..];
        out.push(c);
    }
    compact_whitespace(&out)
}

fn truncate_chars(value: &str, limit: usize) -> String {
    if value.chars().count() <= limit {
        value.to_string()
    } else {
        value.chars().take(limit).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(label: &str) -> PathBuf {
        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let path = std::env::temp_dir().join(format!("skillhub-metadata-{label}-{nonce}"));
        fs::create_dir_all(&path).unwrap();
        path
    }

    #[test]
    fn analyzes_chinese_metadata_as_compact_description() {
        let root = temp_dir("zh");
        fs::write(
            root.join("README.zh.md"),
            "# 空间组学科研工具\n\n用于单细胞与空间转录组分析，辅助科研论文写作。\n\n## 适用场景\n\n- 聚类空间表达数据\n- 生成论文结果说明\n\n标签：空间组学，生物信息\n",
        )
        .unwrap();
        let skill = root.join("skills").join("spatial-analysis");
        fs::create_dir_all(&skill).unwrap();
        fs::write(
            skill.join("SKILL.md"),
            "---\nname: spatial-analysis\ndescription: 分析空间转录组数据并解释细胞聚类。\ntags: [spatial-omics, custom-lab-tag]\n---\n\n## 使用方法\n\n提供表达矩阵和研究问题后调用。\n",
        )
        .unwrap();

        let source = analyze_source(&root);
        let child = analyze_skill(&skill);
        assert!(source.summary.contains("空间转录组"));
        assert!(source
            .summary
            .contains("包含 1 个子 Skill：spatial-analysis"));
        assert!(source.usage_guide.is_empty());
        assert_eq!(source.category, "生命科学");
        assert_eq!(child.summary, "分析空间转录组数据并解释细胞聚类。");
        assert!(child.usage_guide.is_empty());
        assert!(child.tags.contains(&"custom-lab-tag".to_string()));

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn analyzes_english_readme_frontmatter_and_arbitrary_tags() {
        let root = temp_dir("en");
        fs::write(
            root.join("README_EN.md"),
            "# Citation Lab\n\nA research workflow for literature retrieval and citation verification.\n\n## When to use\n\nUse it before submitting a manuscript to verify references.\n",
        )
        .unwrap();
        fs::write(
            root.join("SKILL.md"),
            "---\nname: citation-lab\ndescription: Verify scholarly citations against reliable sources.\nkeywords:\n  - evidence-graph\n  - DOI-check\ncategory: Evidence Engineering\n---\n",
        )
        .unwrap();

        let source = analyze_source(&root);
        let skill = analyze_skill(&root);
        assert!(source.summary.contains("Verify scholarly citations"));
        assert!(source.summary.contains("包含 1 个子 Skill：citation-lab"));
        assert!(source.usage_guide.is_empty());
        assert_eq!(skill.category, "Evidence Engineering");
        assert!(skill.tags.contains(&"evidence-graph".to_string()));
        assert!(skill.tags.contains(&"DOI-check".to_string()));
        assert!(skill.origin.contains("skill-frontmatter"));

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn limits_inferred_copy_to_two_short_sentences() {
        let long = "This Skill creates publication-ready scientific figures for papers, slides, and reports. It supports bars, trends, scatter plots, heatmaps, and multi-panel layouts. It also contains a long implementation discussion that should not be copied into the library card because users need a concise overview rather than the complete manual.";
        let compact = concise_skill_summary(long);

        assert!(compact.contains("publication-ready scientific figures"));
        assert!(compact.contains("multi-panel layouts"));
        assert!(!compact.contains("implementation discussion"));
        assert!(compact.chars().count() <= MAX_SKILL_SUMMARY_CHARS);
    }

    #[test]
    fn a_quote_under_the_title_describes_and_a_menu_does_not() {
        let scholar = "<strong>支持平台</strong>: <a href=\"a\">Claude Code</a> | <a href=\"b\">Codex CLI</a> | <a href=\"c\">Kimi Code CLI</a>\n\n> 面向学术研究和软件开发的半自动研究助手，尤其适合计算机科学与 AI 研究者。\n\n## OwnPI\n\nOwnPI 是一个研究智能体，内置了科研技能。\n";
        assert_eq!(
            first_meaningful_paragraph(scholar),
            "面向学术研究和软件开发的半自动研究助手，尤其适合计算机科学与 AI 研究者。"
        );
        let menu = "# T\n\n<a href=\"az\">🇦🇿 Azərbaycanca</a> |\n<a href=\"vi\">🇻🇳 Tiếng Việt</a> |\n\nAn AI skill that provides design intelligence for building interfaces.\n";
        assert_eq!(
            first_meaningful_paragraph(menu),
            "An AI skill that provides design intelligence for building interfaces."
        );
        for bar in [
            "> **New:** Another Tool — a free assistant that runs on your desktop.",
            "> 📄 中文版: [README.md](README.md) · 📜 Changelog: [CHANGELOG.md](CHANGELOG.md)",
        ] {
            assert_eq!(
                first_meaningful_paragraph(&format!(
                    "# T\n\n{bar}\n\nA collection of research skills for AI agents.\n"
                )),
                "A collection of research skills for AI agents."
            );
        }
        let note = "# T\n\n> [!IMPORTANT]\n> Restart the application after you install this package.\n\nDraws charts for research papers from a data file.\n\n## Usage\n\n> Later quotes are not the description of anything.\n";
        assert_eq!(
            first_meaningful_paragraph(note),
            "Draws charts for research papers from a data file."
        );
    }

    #[test]
    fn skips_readme_front_matter_and_navigation() {
        let good = "在你的 agent 里打一句话，拿回一份能交付的设计。";
        for prefix in [
            "&nbsp;![version](badge.svg)", "[![release](badge.svg)](https://example.org)",
            "English | 繁體中文版 | 日本語版 | 한국어 | Español | Português。",
            "[中文](README.md) | [English](en.md)。", "English · 中文 · 日本語 · 한국어 · Deutsch · Español。",
            "English · 简体中文。", "English: README.md.", "sponsored by cfo.ai.\n\n![logo](img)",
            "> *「打字。回车。一份能交付的设计。」*\n> *\"Type. Hit enter. Deliver.\"*",
            "<p align=\"center\">\n<a\n href=\"#overview\">Overview</a> ·\n<a href=\"#install\">Install</a></p>",
            "&nbsp;&nbsp;<a href=\"https://example.org\"><img\n alt=\"badge\" src=\"badge.svg\"></a>",
            "Overview · AI Prompt Library · Installation。", "SciPilot Skills family.",
            "🔔 Example Name is now A Different Name.", "查看我的新项目 Multica —— 提供团队服务。",
            "官网与商业授权，请访问网站。", "<!-- badges\n and links -->",
        ] {
            assert_eq!(first_meaningful_paragraph(&format!("{prefix}\n\n**{good}**")), good, "{prefix}");
        }
        assert_eq!(first_meaningful_paragraph("<div align='center'><b>_187 个可安装 AI Agent Skills_，<br />帮助生成图表。</b></div>"),
            "187 个可安装 AI Agent Skills， 帮助生成图表。");
        assert_eq!(
            concise_skill_summary("Create [graphs](docs/plot(v1))<br>with _raw_data_."),
            "Create graphs with raw_data."
        );
        assert_eq!(
            compact_description("Use “Type. Hit enter.” to build it. Next.", 200, 1),
            "Use “Type. Hit enter.” to build it."
        );
    }

    #[test]
    fn source_prefers_distinct_skill_and_manifest_and_falls_back_to_child() {
        let dir = temp_dir("priority");
        let root = dir.join("example--owner");
        for tool in ["first", "second"] {
            let skill = root.join(tool);
            fs::create_dir_all(&skill).unwrap();
            fs::write(
                skill.join("SKILL.md"),
                "---\nname: example\ndescription: Build **charts**<br>for papers.\n---",
            )
            .unwrap();
            assert_eq!(analyze_skill(&skill).summary, "Build charts for papers.");
        }
        fs::write(
            root.join("README.md"),
            "Generate useful results for this sample project.",
        )
        .unwrap();
        assert_eq!(analyze_source(&root).summary, "Build charts for papers.");
        fs::write(
            root.join(".skillhub-source.json"),
            r#"{"summary":"Explicit purpose."}"#,
        )
        .unwrap();
        assert_eq!(analyze_source(&root).summary, "Explicit purpose.");
        fs::remove_file(root.join(".skillhub-source.json")).unwrap();
        fs::write(
            root.join("SKILL.md"),
            "---\nname: other\ndescription: Root description.\n---",
        )
        .unwrap();
        assert!(analyze_source(&root)
            .summary
            .starts_with("Generate useful results"));
        fs::write(root.join("README.md"), "中文 | English").unwrap();
        assert!(analyze_source(&root)
            .summary
            .starts_with("Root description."));
        fs::rename(root.join("SKILL.md"), root.join("second/SKILL2.md")).unwrap();
        let other = root.join("zzz");
        fs::create_dir(&other).unwrap();
        fs::write(other.join("SKILL.md"), "---\nname: other\n---").unwrap();
        let summary = analyze_source(&root).summary;
        assert_eq!(
            summary,
            "Build charts for papers. 包含 2 个子 Skill：example、other。"
        );
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    #[ignore = "set SKILLHUB_README_CORPUS to a directory of sample repositories"]
    fn readme_corpus() {
        let root = std::env::var_os("SKILLHUB_README_CORPUS").expect("SKILLHUB_README_CORPUS");
        let mut dirs = fs::read_dir(root)
            .unwrap()
            .map(Result::unwrap)
            .filter(|entry| entry.file_type().unwrap().is_dir())
            .map(|entry| entry.path())
            .collect::<Vec<_>>();
        dirs.sort();
        for dir in dirs {
            let candidate = find_readme(&dir)
                .and_then(|p| read_text_limited(&p, MAX_DOCUMENT_BYTES))
                .map(|raw| first_meaningful_paragraph(&raw))
                .unwrap_or_default();
            println!(
                "{}\t{}\tREADME: {}",
                dir.display(),
                analyze_source(&dir).summary,
                candidate
            );
        }
    }

    #[test]
    fn analyzer_version_only_becomes_current_on_committed_index_refresh() {
        let mut db = rusqlite::Connection::open_in_memory().unwrap();
        db.execute_batch("CREATE TABLE operator_preferences(key TEXT PRIMARY KEY, value TEXT, updated_at TEXT);
            INSERT INTO operator_preferences VALUES ('metadata_analyzer_version','offline-compact-v2','1');").unwrap();
        assert!(!index_version_current(&db).unwrap());
        let tx = db.transaction().unwrap();
        record_index_version(&tx, "2").unwrap();
        tx.rollback().unwrap();
        assert!(!index_version_current(&db).unwrap());
        record_index_version(&db, "3").unwrap();
        assert!(index_version_current(&db).unwrap());
    }

    #[test]
    fn declared_routing_conditions_survive_cleanup() {
        let code = "Check `__init__.py` and *.rs when importing a module.";
        assert_eq!(
            concise_skill_summary(code),
            "Check __init__.py and *.rs when importing a module."
        );
        let text = "当用户希望生成统计图、表格、流程图时，使用 **figure_tools**。";
        assert_eq!(
            concise_skill_summary(text),
            "当用户希望生成统计图、表格、流程图时，使用 figure_tools。"
        );
        assert_eq!(
            concise_skill_summary("[ROUTER-HUB] Use this pack to find the correct drafting tool."),
            "Use this pack to find the correct drafting tool."
        );
    }

    #[test]
    fn ignores_tag_like_labels_inside_fenced_code() {
        let root = temp_dir("fenced-code-tags");
        fs::write(
            root.join("SKILL.md"),
            "---\nname: chart-designer\ntags: [visualization, custom-chart]\n---\n\n```js\nconst chart = {\n  labels: ['Sep', 'Oct', 'Nov', 'Dec'],\n};\n```\n",
        )
        .unwrap();

        let skill = analyze_skill(&root);
        assert!(skill.tags.contains(&"visualization".to_string()));
        assert!(skill.tags.contains(&"custom-chart".to_string()));
        for month in ["Sep", "Oct", "Nov", "Dec"] {
            assert!(!skill.tags.iter().any(|tag| tag == month));
        }

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn reads_git_origin_without_executing_repository_code() {
        let root = temp_dir("git-origin");
        fs::create_dir_all(root.join(".git")).unwrap();
        fs::write(
            root.join(".git").join("config"),
            "[core]\n\trepositoryformatversion = 0\n[remote \"origin\"]\n\turl = https://github.com/example/offline-metadata.git\n",
        )
        .unwrap();
        fs::write(
            root.join("README.md"),
            "# Offline Metadata\n\nA local-first Skill metadata analyzer for agent workflows.\n",
        )
        .unwrap();

        let source = analyze_source(&root);
        assert_eq!(
            source.git_origin,
            "https://github.com/example/offline-metadata.git"
        );
        assert!(source.origin.contains("git"));
        assert!(source.tags.contains(&"GitHub".to_string()));

        let _ = fs::remove_dir_all(root);
    }
}
