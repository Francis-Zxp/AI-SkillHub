//! Per-stage timing of long operations (sync, update all, delivery jobs).
//!
//! Each finished operation appends one JSON line to
//! `reports/operation-timings.jsonl`, so "why was this slow" can be answered
//! from a real run instead of a guess. Recording is thread local: an operation
//! runs on one worker thread, and a nested `begin` joins the running record.
//! Status only: a failure to write never fails the operation.

use serde::Serialize;
use std::cell::RefCell;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

pub(crate) const TIMINGS_FILE: &str = "operation-timings.jsonl";
/// The file is cut back to `KEEP_LINES` when it grows past `MAX_LINES`.
const MAX_LINES: usize = 400;
const KEEP_LINES: usize = 200;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct Stage {
    name: String,
    ms: u128,
}

#[derive(Debug)]
struct Recording {
    operation: String,
    started_at: String,
    started: Instant,
    last_mark: Instant,
    stages: Vec<Stage>,
}

thread_local! {
    static ACTIVE: RefCell<Option<Recording>> = const { RefCell::new(None) };
}

/// Ends the record when dropped; only the outermost `begin` owns one.
pub(crate) struct TimingGuard {
    reports_dir: Option<PathBuf>,
}

pub(crate) fn begin(operation: &str, reports_dir: &Path) -> TimingGuard {
    let owner = ACTIVE.with(|active| {
        let mut active = active.borrow_mut();
        if active.is_some() {
            return false;
        }
        let now = Instant::now();
        *active = Some(Recording {
            operation: operation.to_string(),
            started_at: crate::unix_timestamp_string(),
            started: now,
            last_mark: now,
            stages: Vec::new(),
        });
        true
    });
    TimingGuard {
        reports_dir: owner.then(|| reports_dir.to_path_buf()),
    }
}

/// Attributes the time since the previous mark to `stage`. Without a running
/// record (tests, one-off commands) it does nothing.
pub(crate) fn mark(stage: &str) {
    ACTIVE.with(|active| {
        if let Some(recording) = active.borrow_mut().as_mut() {
            let now = Instant::now();
            let ms = now.duration_since(recording.last_mark).as_millis();
            recording.last_mark = now;
            match recording.stages.last_mut() {
                Some(last) if last.name == stage => last.ms += ms,
                _ => recording.stages.push(Stage {
                    name: stage.to_string(),
                    ms,
                }),
            }
        }
    });
}

/// Records time spent before the record began (waiting for the write guard):
/// the record can only start once the data root is known.
pub(crate) fn note(stage: &str, elapsed: Duration) {
    ACTIVE.with(|active| {
        if let Some(recording) = active.borrow_mut().as_mut() {
            recording.stages.push(Stage {
                name: stage.to_string(),
                ms: elapsed.as_millis(),
            });
        }
    });
}

impl Drop for TimingGuard {
    fn drop(&mut self) {
        let Some(reports_dir) = self.reports_dir.take() else {
            return;
        };
        let Some(recording) = ACTIVE.with(|active| active.borrow_mut().take()) else {
            return;
        };
        let line = serde_json::json!({
            "operation": recording.operation,
            "startedAt": recording.started_at,
            "totalMs": recording.started.elapsed().as_millis(),
            "stages": recording.stages,
        });
        let _ = append_line(&reports_dir, &line.to_string());
    }
}

fn append_line(reports_dir: &Path, line: &str) -> std::io::Result<()> {
    fs::create_dir_all(reports_dir)?;
    let path = reports_dir.join(TIMINGS_FILE);
    let mut file = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)?;
    writeln!(file, "{line}")?;
    drop(file);
    let text = fs::read_to_string(&path)?;
    let lines = text.lines().collect::<Vec<_>>();
    if lines.len() > MAX_LINES {
        let kept = lines[lines.len() - KEEP_LINES..].join("\n");
        fs::write(&path, format!("{kept}\n"))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir() -> PathBuf {
        let path = std::env::temp_dir().join(format!(
            "skillhub-stage-timing-{}",
            uuid::Uuid::new_v4().simple()
        ));
        fs::create_dir_all(&path).unwrap();
        path
    }

    #[test]
    fn a_nested_begin_joins_the_outer_record_and_one_line_is_written() {
        let dir = temp_dir();
        {
            let _outer = begin("full-sync", &dir);
            mark("script");
            {
                let _inner = begin("delivery", &dir);
                mark("links");
                mark("links");
            }
            assert!(
                !dir.join(TIMINGS_FILE).exists(),
                "the inner guard owns nothing"
            );
            mark("verify");
        }
        let text = fs::read_to_string(dir.join(TIMINGS_FILE)).unwrap();
        assert_eq!(text.lines().count(), 1);
        let value: serde_json::Value = serde_json::from_str(text.trim()).unwrap();
        assert_eq!(value["operation"], "full-sync");
        let names = value["stages"]
            .as_array()
            .unwrap()
            .iter()
            .map(|stage| stage["name"].as_str().unwrap().to_string())
            .collect::<Vec<_>>();
        assert_eq!(names, ["script", "links", "verify"]);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn marks_without_a_record_do_nothing_and_the_file_is_kept_short() {
        mark("nobody-listening");
        let dir = temp_dir();
        for _ in 0..(MAX_LINES + 1) {
            append_line(&dir, "{}").unwrap();
        }
        let text = fs::read_to_string(dir.join(TIMINGS_FILE)).unwrap();
        assert_eq!(text.lines().count(), KEEP_LINES);
        let _ = fs::remove_dir_all(&dir);
    }
}
