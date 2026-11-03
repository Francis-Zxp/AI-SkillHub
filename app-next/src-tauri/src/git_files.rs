//! A few repository facts read straight from `.git`. One Git process costs about
//! a quarter of a second on Windows, so asking 66 repositories one by one took
//! half a minute per question. A value these readers cannot settle (a linked
//! worktree, the reftable format, an unusual config) is `None`: the caller then
//! asks Git as before.

use std::fs;
use std::path::Path;

fn is_object_id(value: &str) -> bool {
    matches!(value.len(), 40 | 64) && value.bytes().all(|byte| byte.is_ascii_hexdigit())
}

/// The commit HEAD points at, from `.git/HEAD`, the loose ref or `packed-refs`.
pub(crate) fn head_revision(repo: &Path) -> Option<String> {
    let git_dir = repo.join(".git");
    if !git_dir.is_dir() {
        return None;
    }
    let head = fs::read_to_string(git_dir.join("HEAD")).ok()?;
    let head = head.trim();
    let Some(reference) = head.strip_prefix("ref:").map(str::trim) else {
        return is_object_id(head).then(|| head.to_lowercase());
    };
    if reference
        .split('/')
        .any(|part| part == ".." || part.is_empty())
    {
        return None;
    }
    if let Ok(loose) = fs::read_to_string(git_dir.join(reference)) {
        let loose = loose.trim();
        return is_object_id(loose).then(|| loose.to_lowercase());
    }
    let packed = fs::read_to_string(git_dir.join("packed-refs")).ok()?;
    packed.lines().find_map(|line| {
        let (oid, name) = line.split_once(' ')?;
        (name.trim() == reference && is_object_id(oid)).then(|| oid.to_lowercase())
    })
}

/// One config file's text, or `None` when it pulls in other files: what those say
/// counts for Git, and only Git should read them.
fn plain_config(path: &Path) -> Option<Option<String>> {
    let Ok(text) = fs::read_to_string(path) else {
        return Some(None);
    };
    let includes = text.lines().any(|line| {
        let line = line.trim().to_ascii_lowercase();
        line.starts_with("[include")
    });
    (!includes).then_some(Some(text))
}

/// The value of `key` in `section`, last one winning like Git. A value with quoting,
/// a comment or an escape is `None`: only Git should interpret those.
fn config_value(text: &str, section: &str, key: &str) -> Option<Option<String>> {
    let header = format!("[{section}]");
    let mut in_section = false;
    let mut value = None;
    for line in text.lines() {
        let line = line.trim();
        if line.starts_with('[') {
            in_section = line.eq_ignore_ascii_case(&header);
            continue;
        }
        if !in_section {
            continue;
        }
        let (name, raw) = line.split_once('=').unwrap_or((line, "true"));
        if name.trim().eq_ignore_ascii_case(key) {
            let raw = raw.trim();
            if raw.contains(['"', '#', ';', '\\']) {
                return None;
            }
            value = Some(raw.to_string());
        }
    }
    Some(value)
}

/// `remote.origin.url` as written in `.git/config`, when that is plain enough to read.
pub(crate) fn origin_url(repo: &Path) -> Option<String> {
    let text = plain_config(&repo.join(".git/config"))??;
    config_value(&text, "remote \"origin\"", "url")?.filter(|url| !url.is_empty())
}

/// `core.sparseCheckout` as the repository's own config files set it. The worktree
/// config counts only when the repository turned that feature on, as for Git. Unset
/// is off. A machine-wide setting is not consulted: it would make every clone a
/// sparse one and nobody sets it. Whatever this cannot settle is `None`: ask Git.
pub(crate) fn sparse_checkout_setting(repo: &Path) -> Option<bool> {
    let git_dir = repo.join(".git");
    if !git_dir.is_dir() {
        return None;
    }
    let config = plain_config(&git_dir.join("config"))?.unwrap_or_default();
    let mut setting = config_value(&config, "core", "sparsecheckout")?;
    let worktree_config = config_value(&config, "extensions", "worktreeconfig")?
        .is_some_and(|value| parse_bool(&value) == Some(true));
    if worktree_config {
        if let Some(text) = plain_config(&git_dir.join("config.worktree"))? {
            if let Some(value) = config_value(&text, "core", "sparsecheckout")? {
                setting = Some(value);
            }
        }
    }
    match setting {
        None => Some(false),
        Some(value) => parse_bool(&value),
    }
}

fn parse_bool(value: &str) -> Option<bool> {
    match value.to_ascii_lowercase().as_str() {
        "true" | "yes" | "on" | "1" => Some(true),
        "false" | "no" | "off" | "0" => Some(false),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;

    fn run(repo: &Path, args: &[&str]) -> String {
        let output = Command::new("git")
            .arg("-C")
            .arg(repo)
            .args(args)
            .output()
            .unwrap();
        assert!(output.status.success(), "git {args:?}");
        String::from_utf8_lossy(&output.stdout).trim().to_string()
    }

    #[test]
    fn the_readers_agree_with_git_on_loose_packed_and_detached_heads() {
        let repo = std::env::temp_dir().join(format!(
            "skillhub-git-files-{}",
            uuid::Uuid::new_v4().simple()
        ));
        fs::create_dir_all(&repo).unwrap();
        run(&repo, &["init", "-q", "-b", "main"]);
        // An unborn branch has no commit: Git has to say so.
        assert_eq!(head_revision(&repo), None);
        assert_eq!(sparse_checkout_setting(&repo), Some(false));
        assert_eq!(origin_url(&repo), None);
        fs::write(repo.join("a.txt"), "a").unwrap();
        run(&repo, &["add", "-A"]);
        run(
            &repo,
            &[
                "-c",
                "user.name=t",
                "-c",
                "user.email=t@t",
                "commit",
                "-q",
                "-m",
                "one",
            ],
        );
        let head = run(&repo, &["rev-parse", "HEAD"]);
        assert_eq!(head_revision(&repo).as_deref(), Some(head.as_str()));
        run(&repo, &["pack-refs", "--all"]);
        assert!(!repo.join(".git/refs/heads/main").exists());
        assert_eq!(head_revision(&repo).as_deref(), Some(head.as_str()));
        run(&repo, &["checkout", "-q", "--detach"]);
        assert_eq!(head_revision(&repo).as_deref(), Some(head.as_str()));
        run(
            &repo,
            &["remote", "add", "origin", "https://github.com/o/r.git"],
        );
        assert_eq!(
            origin_url(&repo).as_deref(),
            Some("https://github.com/o/r.git")
        );
        run(&repo, &["config", "core.sparseCheckout", "true"]);
        assert_eq!(sparse_checkout_setting(&repo), Some(true));
        run(&repo, &["config", "core.sparseCheckout", "false"]);
        assert_eq!(sparse_checkout_setting(&repo), Some(false));
        // The worktree config is what Git itself reads last.
        run(&repo, &["config", "extensions.worktreeConfig", "true"]);
        run(
            &repo,
            &["config", "--worktree", "core.sparseCheckout", "true"],
        );
        assert_eq!(sparse_checkout_setting(&repo), Some(true));
        run(
            &repo,
            &["config", "--worktree", "core.sparseCheckout", "maybe"],
        );
        assert_eq!(sparse_checkout_setting(&repo), None);
        run(&repo, &["config", "--unset", "extensions.worktreeConfig"]);
        // Without the feature Git ignores that file, and so does this.
        assert_eq!(sparse_checkout_setting(&repo), Some(false));
        assert_eq!(
            run(&repo, &["config", "--type=bool", "core.sparseCheckout"]),
            "false"
        );
        // What another file contributes, or a value Git has to interpret, is left to Git.
        run(&repo, &["config", "include.path", "extra.inc"]);
        assert_eq!(sparse_checkout_setting(&repo), None);
        assert_eq!(origin_url(&repo), None);
        run(&repo, &["config", "--unset", "include.path"]);
        run(&repo, &["config", "core.sparseCheckout", "true # note"]);
        assert_eq!(sparse_checkout_setting(&repo), None);
        run(&repo, &["config", "core.sparseCheckout", "false"]);
        let config = fs::read_to_string(repo.join(".git/config")).unwrap();
        fs::write(
            repo.join(".git/config"),
            config.replace(
                "url = https://github.com/o/r.git",
                "url = \"https://github.com/o/r.git\" # origin",
            ),
        )
        .unwrap();
        assert_eq!(origin_url(&repo), None);
        let _ = fs::remove_dir_all(&repo);
        assert_eq!(head_revision(Path::new("Z:/none")), None);
    }
}
