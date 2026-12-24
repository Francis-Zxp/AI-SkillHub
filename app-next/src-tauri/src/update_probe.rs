//! Asks every source's remote, side by side, whether its branch moved. Most
//! sources have nothing new, and checking 66 of them one after the other took
//! about a minute before any real work began.
//!
//! The answer only lets SkillHub.ps1 skip a fetch. "Unchanged" needs the local
//! HEAD to equal the exact remote ref the branch tracks; every other case
//! (detached HEAD, no upstream, a branch gone upstream, a network error, the time
//! running out) is simply not listed and the script checks it as before.

use std::collections::{BTreeSet, VecDeque};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Mutex;
use std::time::{Duration, Instant};

const WORKERS: usize = 16;
const REPOSITORY_TIMEOUT: Duration = Duration::from_secs(15);
/// All sources together; whatever is left then goes through the script.
const DEADLINE: Duration = Duration::from_secs(30);

fn git(repo: &Path, args: &[&str], deadline: Instant) -> Option<String> {
    let remaining = deadline.saturating_duration_since(Instant::now());
    if remaining.is_zero() {
        return None;
    }
    let mut command = Command::new("git");
    command
        .arg("-C")
        .arg(repo)
        .args(args)
        .env("GIT_TERMINAL_PROMPT", "0");
    let output = crate::command_output_with_timeout(
        &mut command,
        REPOSITORY_TIMEOUT.min(remaining),
        "Git probe timed out.",
    )
    .ok()?;
    output
        .status
        .success()
        .then(|| String::from_utf8_lossy(&output.stdout).to_string())
}

/// `(head, remote, remote ref)` of the checked-out branch, as Git itself resolves
/// its upstream. The short `origin/main` form is not usable: a custom fetch
/// refspec can make it name a different remote or ref.
fn tracked_upstream(repo: &Path, deadline: Instant) -> Option<(String, String, String)> {
    let listing = git(
        repo,
        &[
            "for-each-ref",
            "--format=%(HEAD)|%(objectname)|%(upstream:remotename)|%(upstream:remoteref)",
            "refs/heads",
        ],
        deadline,
    )?;
    listing.lines().find_map(|line| {
        let mut fields = line.split('|');
        if fields.next()? != "*" {
            return None;
        }
        let head = fields.next()?.trim().to_lowercase();
        let remote = fields.next()?.trim().to_string();
        let remote_ref = fields.next()?.trim().to_string();
        (!head.is_empty() && !remote.is_empty() && remote_ref.starts_with("refs/heads/"))
            .then_some((head, remote, remote_ref))
    })
}

/// The object an `ls-remote` listing gives for exactly this ref.
fn remote_object(listing: &str, remote_ref: &str) -> Option<String> {
    listing.lines().find_map(|line| {
        let (oid, name) = line.split_once('\t')?;
        (name.trim() == remote_ref).then(|| oid.trim().to_lowercase())
    })
}

fn remote_unchanged(repo: &Path, deadline: Instant) -> Option<bool> {
    let (head, remote, remote_ref) = tracked_upstream(repo, deadline)?;
    git(repo, &["ls-remote", &remote, &remote_ref], deadline)
        .and_then(|listing| remote_object(&listing, &remote_ref))
        .map(|tip| tip == head)
}

pub(crate) fn prefetch_changed(changed: Vec<(String, PathBuf)>) -> Vec<String> {
    let deadline = Instant::now() + Duration::from_secs(90);
    crate::parallel_map_limited(changed, 6, |(name, repo)| {
        let timeout =
            Duration::from_secs(60).min(deadline.saturating_duration_since(Instant::now()));
        if timeout.is_zero() {
            return None;
        }
        let mut cmd = Command::new("git");
        cmd.arg("-C")
            .arg(repo)
            .args(["fetch", "--quiet"])
            .env("GIT_TERMINAL_PROMPT", "0");
        crate::command_output_with_timeout(&mut cmd, timeout, "Git fetch timed out.")
            .ok()
            .filter(|o| o.status.success())
            .map(|_| name)
    })
    .into_iter()
    .flatten()
    .collect()
}

fn git_folders(sources_dir: &Path) -> Vec<(String, PathBuf)> {
    fs::read_dir(sources_dir)
        .map(|entries| {
            entries
                .flatten()
                .filter(|entry| entry.path().join(".git").is_dir())
                .map(|entry| {
                    (
                        entry.file_name().to_string_lossy().to_string(),
                        entry.path(),
                    )
                })
                .collect()
        })
        .unwrap_or_default()
}

/// Folder names of the Git sources whose branch is exactly at its remote ref. Pinned
/// sources (`skip`, lowercase) never update, so nothing goes over the network for them.
pub(crate) fn probe_sources(
    sources_dir: &Path,
    skip: &BTreeSet<String>,
) -> (Vec<String>, Vec<(String, PathBuf)>) {
    let deadline = Instant::now() + DEADLINE;
    let queue = Mutex::new(
        git_folders(sources_dir)
            .into_iter()
            .filter(|(name, _)| !skip.contains(&name.to_lowercase()))
            .collect::<VecDeque<_>>(),
    );
    let changed = Mutex::new(Vec::new());
    let unchanged = Mutex::new(Vec::new());
    std::thread::scope(|scope| {
        for _ in 0..WORKERS {
            scope.spawn(|| loop {
                if Instant::now() >= deadline {
                    return;
                }
                let next = queue
                    .lock()
                    .unwrap_or_else(|poisoned| poisoned.into_inner())
                    .pop_front();
                let Some((name, repo)) = next else {
                    return;
                };
                match remote_unchanged(&repo, deadline) {
                    Some(true) => {
                        unchanged
                            .lock()
                            .unwrap_or_else(|poisoned| poisoned.into_inner())
                            .push(name);
                    }
                    Some(false) => changed
                        .lock()
                        .unwrap_or_else(|e| e.into_inner())
                        .push((name, repo)),
                    None => (),
                }
            });
        }
    });
    let mut names = unchanged
        .into_inner()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    names.sort();
    (
        names,
        changed.into_inner().unwrap_or_else(|e| e.into_inner()),
    )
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

    fn commit(repo: &Path, name: &str) -> String {
        fs::write(repo.join(name), name).unwrap();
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
                name,
            ],
        );
        run(repo, &["rev-parse", "HEAD"])
    }

    #[test]
    fn only_a_branch_exactly_at_its_remote_ref_counts_as_unchanged() {
        let base =
            std::env::temp_dir().join(format!("skillhub-probe-{}", uuid::Uuid::new_v4().simple()));
        let upstream = base.join("upstream");
        let sources = base.join("sources");
        fs::create_dir_all(&upstream).unwrap();
        fs::create_dir_all(&sources).unwrap();
        run(&base, &["init", "-q", "-b", "main", "upstream"]);
        commit(&upstream, "one");
        run(&upstream, &["branch", "vendor"]);
        let url = upstream.display().to_string();
        for name in [
            "same",
            "behind",
            "ahead",
            "detached",
            "gone",
            "tracks-vendor",
            "no-upstream",
        ] {
            run(&sources, &["clone", "-q", &url, name]);
        }
        run(
            &sources.join("tracks-vendor"),
            &["checkout", "-q", "vendor"],
        );
        run(&sources.join("detached"), &["checkout", "-q", "--detach"]);
        run(
            &sources.join("no-upstream"),
            &["branch", "--unset-upstream"],
        );
        commit(&sources.join("ahead"), "local-only");
        // The next commit makes "behind" and everything on main stale; "same" follows.
        commit(&upstream, "two");
        run(&sources.join("same"), &["pull", "-q", "--ff-only"]);
        run(
            &sources.join("ahead"),
            &["reset", "-q", "--hard", "origin/main"],
        );
        run(&sources.join("ahead"), &["pull", "-q", "--ff-only"]);
        commit(&sources.join("ahead"), "local-only-2");
        // A branch deleted upstream has no ref to compare with.
        run(&upstream, &["branch", "soon-gone", "vendor"]);
        run(&sources.join("gone"), &["fetch", "-q"]);
        run(
            &sources.join("gone"),
            &["checkout", "-q", "-b", "soon-gone", "origin/soon-gone"],
        );
        run(&upstream, &["branch", "-D", "soon-gone"]);
        fs::create_dir_all(sources.join("not-a-repository")).unwrap();

        // "tracks-vendor" follows its own upstream branch, which did not move,
        // although main did.
        assert_eq!(
            probe_sources(&sources, &BTreeSet::new()).0,
            ["same", "tracks-vendor"]
        );
        // Pinned: not asked about at all.
        assert_eq!(
            probe_sources(&sources, &BTreeSet::from(["same".to_string()])).0,
            ["tracks-vendor"]
        );
        // Out of time: nothing is claimed.
        assert_eq!(
            remote_unchanged(&sources.join("same"), Instant::now()),
            None
        );
        assert_eq!(
            remote_object(
                "aaa\trefs/heads/x/refs/heads/main\nbbb\trefs/heads/main\n",
                "refs/heads/main"
            ),
            Some("bbb".to_string())
        );
        let _ = fs::remove_dir_all(&base);
    }
}
