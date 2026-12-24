//! Antigravity 2.x looks for global skills under `~/.gemini/config/`, not in
//! `~/.gemini/antigravity/skills`, the folder 1.x read and SkillHub delivers to. Its
//! documented way to add a folder is an entry in `~/.gemini/config/skills.json`, so
//! that folder is declared there. 2.28.2 rejects `~/` paths on Windows (its log says
//! "must be an absolute path"), although its documentation allows them.
//!
//! The file belongs to the user. SkillHub adds one entry and later removes that entry,
//! and nothing else changes. The same path does not make an entry SkillHub's, because
//! the user may have listed the folder themselves, so what was added is recorded in a
//! small file of SkillHub's own, and a release undoes only that. A file that cannot be
//! understood is never overwritten. Without a `config` folder this Antigravity is an
//! older one that reads the delivery folder directly, and nothing is created (I-12).

use serde_json::{json, Map, Value};
use std::fs;
use std::path::{Path, PathBuf};

const FILE: &str = "skills.json";

/// `<home>/.gemini/config` for `<home>/.gemini/antigravity/skills`, when it exists.
fn config_dir(skills_root: &Path) -> Option<PathBuf> {
    let gemini = skills_root.parent()?.parent()?;
    let config = gemini.join("config");
    config.is_dir().then_some(config)
}

/// The form Antigravity accepts: absolute, with forward slashes.
fn declared_path(skills_root: &Path) -> String {
    let text = skills_root.display().to_string().replace('\\', "/");
    if let Some(share) = text.strip_prefix("//?/UNC/") {
        return format!("//{share}");
    }
    text.strip_prefix("//?/").unwrap_or(&text).to_string()
}

fn same_path(left: &str, right: &str) -> bool {
    let normalize = |value: &str| {
        value
            .replace('\\', "/")
            .trim_end_matches('/')
            .to_lowercase()
    };
    normalize(left) == normalize(right)
}

fn read_config(path: &Path) -> Result<Option<Map<String, Value>>, String> {
    let text = match fs::read_to_string(path) {
        Ok(text) => text,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(format!("无法读取 Antigravity 的 skills.json：{error}")),
    };
    let unreadable = || {
        "Antigravity 的 skills.json 不是有效配置，SkillHub 没有改动它。修正这个文件后重新同步，Antigravity 才能看到这些技能。"
            .to_string()
    };
    let value: Value =
        serde_json::from_str(text.trim_start_matches('\u{feff}')).map_err(|_| unreadable())?;
    let Value::Object(config) = value else {
        return Err(unreadable());
    };
    if config
        .get("entries")
        .is_some_and(|entries| !entries.is_array())
    {
        return Err(unreadable());
    }
    Ok(Some(config))
}

fn write_config(path: &Path, config: &Map<String, Value>) -> Result<(), String> {
    let failure = |error: std::io::Error| format!("无法写入 Antigravity 的 skills.json：{error}");
    let body = serde_json::to_string_pretty(config)
        .map_err(|error| format!("无法写入 Antigravity 的 skills.json：{error}"))?;
    let temporary = path.with_extension("skillhub-new");
    fs::write(&temporary, format!("{body}\n")).map_err(failure)?;
    fs::rename(&temporary, path).map_err(|error| {
        let _ = fs::remove_file(&temporary);
        failure(error)
    })
}

fn entries_of(config: &Map<String, Value>) -> Vec<Value> {
    config
        .get("entries")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default()
}

fn lists_folder(entry: &Value, ours: &str) -> bool {
    entry
        .get("path")
        .and_then(Value::as_str)
        .is_some_and(|path| same_path(path, ours))
}

/// An entry the user has narrowed since (`exclude`, `include_only`) is theirs now.
fn is_plain_entry_of(entry: &Value, ours: &str) -> bool {
    lists_folder(entry, ours) && entry.as_object().is_some_and(|fields| fields.len() == 1)
}

/// Whether SkillHub created the whole file. `None`: nothing of SkillHub's is in it. The
/// record names the folder, so a copy of UserData restored under another home cannot
/// speak for that home's file, and a damaged record speaks for nothing.
fn read_record(record: &Path, ours: &str) -> Option<bool> {
    let text = fs::read_to_string(record).ok()?;
    let value = serde_json::from_str::<Value>(&text).ok()?;
    if !same_path(value.get("path")?.as_str()?, ours) {
        return None;
    }
    value.get("fileCreated")?.as_bool()
}

fn write_record(record: &Path, ours: &str, file_created: bool) -> Result<(), String> {
    let failure = |error: std::io::Error| format!("无法记录 Antigravity 的配置改动：{error}");
    if let Some(parent) = record.parent() {
        fs::create_dir_all(parent).map_err(failure)?;
    }
    fs::write(
        record,
        json!({ "path": ours, "fileCreated": file_created }).to_string(),
    )
    .map_err(failure)
}

/// Lists the delivery folder in `skills.json`, unless it is already there. The record
/// is what lets a release remove the entry, so it exists only once the entry does: a
/// crash in between leaves an entry that outlives a release, pointing at a folder with
/// nothing of SkillHub's in it, and never costs the user an entry of their own.
pub(crate) fn declare(skills_root: &Path, record: &Path) -> Result<(), String> {
    let Some(config_dir) = config_dir(skills_root) else {
        return Ok(());
    };
    let path = config_dir.join(FILE);
    let existing = read_config(&path)?;
    let file_created = existing.is_none();
    let mut config = existing.unwrap_or_default();
    let ours = declared_path(skills_root);
    let mut entries = entries_of(&config);
    if entries.iter().any(|entry| lists_folder(entry, &ours)) {
        return Ok(());
    }
    let _ = fs::remove_file(record);
    entries.push(json!({ "path": ours }));
    config.insert("entries".to_string(), Value::Array(entries));
    write_config(&path, &config)?;
    write_record(record, &ours, file_created)
}

/// Takes SkillHub's entry out again when the tool is released. A file SkillHub created
/// and that holds nothing else goes too.
pub(crate) fn withdraw(skills_root: &Path, record: &Path) -> Result<(), String> {
    let ours = declared_path(skills_root);
    let Some(file_created) = read_record(record, &ours) else {
        return Ok(());
    };
    if let Some(config_dir) = config_dir(skills_root) {
        let path = config_dir.join(FILE);
        if let Some(mut config) = read_config(&path)? {
            let entries = entries_of(&config);
            let kept = entries
                .iter()
                .filter(|entry| !is_plain_entry_of(entry, &ours))
                .cloned()
                .collect::<Vec<_>>();
            if kept.is_empty() && file_created && config.len() == 1 {
                fs::remove_file(&path)
                    .map_err(|error| format!("无法写入 Antigravity 的 skills.json：{error}"))?;
            } else if kept.len() != entries.len() {
                config.insert("entries".to_string(), Value::Array(kept));
                write_config(&path, &config)?;
            }
        }
    }
    fs::remove_file(record).map_err(|error| format!("无法记录 Antigravity 的配置改动：{error}"))
}

/// Whether the folder is listed. Nothing to declare (an older Antigravity) counts as
/// yes. So does a file only the user can fix: right after a delivery that reported it,
/// this must not fail the delivery. `is_readable` is what notices a change later.
pub(crate) fn is_declared(skills_root: &Path) -> bool {
    let Some(config_dir) = config_dir(skills_root) else {
        return true;
    };
    match read_config(&config_dir.join(FILE)) {
        Ok(Some(config)) => {
            let ours = declared_path(skills_root);
            entries_of(&config)
                .iter()
                .any(|entry| lists_folder(entry, &ours))
        }
        Ok(None) => false,
        Err(_) => true,
    }
}

/// False when `skills.json` is there but SkillHub cannot use it.
pub(crate) fn is_readable(skills_root: &Path) -> bool {
    config_dir(skills_root).is_none_or(|config_dir| read_config(&config_dir.join(FILE)).is_ok())
}

/// After a release: SkillHub's entry is gone. An entry of the user's does not count.
pub(crate) fn is_withdrawn(skills_root: &Path, record: &Path) -> bool {
    let ours = declared_path(skills_root);
    if read_record(record, &ours).is_none() {
        return true;
    }
    let Some(config_dir) = config_dir(skills_root) else {
        return true;
    };
    match read_config(&config_dir.join(FILE)) {
        Ok(Some(config)) => !entries_of(&config)
            .iter()
            .any(|entry| is_plain_entry_of(entry, &ours)),
        Ok(None) | Err(_) => true,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Fixture {
        home: PathBuf,
        skills: PathBuf,
        file: PathBuf,
        record: PathBuf,
    }

    fn fixture(with_config: bool) -> Fixture {
        let home = std::env::temp_dir().join(format!(
            "skillhub-agy-config-{}",
            uuid::Uuid::new_v4().simple()
        ));
        let skills = home.join(".gemini").join("antigravity").join("skills");
        fs::create_dir_all(&skills).unwrap();
        if with_config {
            fs::create_dir_all(home.join(".gemini").join("config")).unwrap();
        }
        let file = home.join(".gemini").join("config").join(FILE);
        let record = home.join("user-data").join("record.json");
        Fixture {
            home,
            skills,
            file,
            record,
        }
    }

    fn paths(file: &Path) -> Vec<String> {
        let value: Value = serde_json::from_str(&fs::read_to_string(file).unwrap()).unwrap();
        value["entries"]
            .as_array()
            .unwrap()
            .iter()
            .map(|entry| entry["path"].as_str().unwrap().to_string())
            .collect()
    }

    #[test]
    fn an_older_antigravity_gets_nothing_created() {
        let fixture = fixture(false);
        declare(&fixture.skills, &fixture.record).unwrap();
        assert!(!fixture.home.join(".gemini").join("config").exists());
        assert!(!fixture.record.exists());
        assert!(is_declared(&fixture.skills));
        withdraw(&fixture.skills, &fixture.record).unwrap();
        assert!(is_withdrawn(&fixture.skills, &fixture.record));
        let _ = fs::remove_dir_all(&fixture.home);
    }

    #[test]
    fn the_folder_is_declared_once_with_an_absolute_forward_slash_path() {
        let fixture = fixture(true);
        assert!(!is_declared(&fixture.skills));
        declare(&fixture.skills, &fixture.record).unwrap();
        let listed = paths(&fixture.file);
        assert_eq!(listed.len(), 1);
        assert!(!listed[0].contains('\\') && !listed[0].starts_with('~'));
        assert!(Path::new(&listed[0]).is_absolute(), "{listed:?}");
        assert!(is_declared(&fixture.skills));
        // A second pass writes nothing: the file keeps its bytes and its time.
        let before = fs::metadata(&fixture.file).unwrap().modified().unwrap();
        std::thread::sleep(std::time::Duration::from_millis(30));
        declare(&fixture.skills, &fixture.record).unwrap();
        assert_eq!(
            fs::metadata(&fixture.file).unwrap().modified().unwrap(),
            before
        );
        let _ = fs::remove_dir_all(&fixture.home);
    }

    #[test]
    fn a_verbatim_network_path_stays_a_network_path() {
        assert_eq!(
            declared_path(Path::new(
                r"\\?\UNC\server\share\u\.gemini\antigravity\skills"
            )),
            "//server/share/u/.gemini/antigravity/skills"
        );
        assert_eq!(
            declared_path(Path::new(r"\\?\C:\Users\u\.gemini\antigravity\skills")),
            "C:/Users/u/.gemini/antigravity/skills"
        );
    }

    #[test]
    fn what_the_user_wrote_stays_whatever_it_points_at() {
        let fixture = fixture(true);
        let codex = declared_path(&fixture.home.join(".agents").join("skills"));
        let tilde = "~/.gemini/antigravity/skills";
        fs::write(
            &fixture.file,
            format!(
                "\u{feff}{}",
                json!({
                    "inherits": [{ "path": "/shared/skills.json" }],
                    "entries": [
                        { "path": "~/personal-skills", "exclude": ["old-.*"] },
                        { "path": tilde },
                        { "path": codex }
                    ]
                })
            ),
        )
        .unwrap();
        assert!(!is_declared(&fixture.skills));
        declare(&fixture.skills, &fixture.record).unwrap();
        let listed = paths(&fixture.file);
        assert_eq!(listed.len(), 4, "{listed:?}");
        assert_eq!(listed[..3], ["~/personal-skills", tilde, codex.as_str()]);
        assert!(same_path(&listed[3], &declared_path(&fixture.skills)));
        let value: Value =
            serde_json::from_str(&fs::read_to_string(&fixture.file).unwrap()).unwrap();
        assert_eq!(value["inherits"][0]["path"], "/shared/skills.json");
        assert_eq!(value["entries"][0]["exclude"][0], "old-.*");
        assert!(is_declared(&fixture.skills));

        // Released: only SkillHub's entry leaves.
        assert!(!is_withdrawn(&fixture.skills, &fixture.record));
        withdraw(&fixture.skills, &fixture.record).unwrap();
        assert!(is_withdrawn(&fixture.skills, &fixture.record));
        assert_eq!(
            paths(&fixture.file),
            ["~/personal-skills", tilde, codex.as_str()]
        );
        assert!(!fixture.record.exists());
        let _ = fs::remove_dir_all(&fixture.home);
    }

    #[test]
    fn the_folder_the_user_listed_themselves_is_not_taken_away() {
        let fixture = fixture(true);
        let ours = declared_path(&fixture.skills);
        fs::write(
            &fixture.file,
            json!({ "entries": [{ "path": ours }] }).to_string(),
        )
        .unwrap();
        declare(&fixture.skills, &fixture.record).unwrap();
        assert!(!fixture.record.exists(), "nothing was added");
        assert!(is_declared(&fixture.skills));
        assert!(is_withdrawn(&fixture.skills, &fixture.record));
        withdraw(&fixture.skills, &fixture.record).unwrap();
        assert_eq!(paths(&fixture.file), [ours]);
        let _ = fs::remove_dir_all(&fixture.home);
    }

    #[test]
    fn an_entry_the_user_narrowed_after_it_was_added_stays() {
        let fixture = fixture(true);
        declare(&fixture.skills, &fixture.record).unwrap();
        let ours = paths(&fixture.file).remove(0);
        fs::write(
            &fixture.file,
            json!({ "entries": [{ "path": ours, "exclude": ["old-.*"] }] }).to_string(),
        )
        .unwrap();
        assert!(is_withdrawn(&fixture.skills, &fixture.record));
        withdraw(&fixture.skills, &fixture.record).unwrap();
        assert!(fixture.file.exists());
        assert_eq!(paths(&fixture.file), [ours]);
        let _ = fs::remove_dir_all(&fixture.home);
    }

    #[test]
    fn a_file_is_removed_only_when_skillhub_created_it() {
        let fixture = fixture(true);
        declare(&fixture.skills, &fixture.record).unwrap();
        withdraw(&fixture.skills, &fixture.record).unwrap();
        assert!(!fixture.file.exists());
        assert!(is_withdrawn(&fixture.skills, &fixture.record));
        withdraw(&fixture.skills, &fixture.record).unwrap();

        // The user's own empty list stays a file of theirs.
        fs::write(&fixture.file, "{ \"entries\": [] }").unwrap();
        declare(&fixture.skills, &fixture.record).unwrap();
        withdraw(&fixture.skills, &fixture.record).unwrap();
        assert!(fixture.file.exists());
        assert!(paths(&fixture.file).is_empty());
        let _ = fs::remove_dir_all(&fixture.home);
    }

    #[test]
    fn a_write_that_failed_gives_no_right_to_remove_the_entry() {
        let fixture = fixture(true);
        let ours = declared_path(&fixture.skills);
        // A stale record, and a config file that cannot be replaced.
        write_record(&fixture.record, &ours, true).unwrap();
        fs::create_dir_all(fixture.file.with_extension("skillhub-new")).unwrap();
        assert!(declare(&fixture.skills, &fixture.record).is_err());
        assert!(!fixture.record.exists());

        // The user lists the folder by hand: that entry is theirs.
        fs::write(
            &fixture.file,
            json!({ "entries": [{ "path": ours }] }).to_string(),
        )
        .unwrap();
        declare(&fixture.skills, &fixture.record).unwrap();
        withdraw(&fixture.skills, &fixture.record).unwrap();
        assert_eq!(paths(&fixture.file), [ours]);
        let _ = fs::remove_dir_all(&fixture.home);
    }

    #[test]
    fn a_record_of_another_home_or_a_damaged_one_removes_nothing() {
        let fixture = fixture(true);
        let ours = declared_path(&fixture.skills);
        let body = json!({ "entries": [{ "path": ours }] }).to_string();
        fs::write(&fixture.file, &body).unwrap();
        write_record(
            &fixture.record,
            "C:/Users/someone-else/.gemini/antigravity/skills",
            true,
        )
        .unwrap();
        for record in [
            None,
            Some("not json"),
            Some("{}"),
            Some("{ \"fileCreated\": true }"),
        ] {
            if let Some(record) = record {
                fs::write(&fixture.record, record).unwrap();
            }
            assert!(is_withdrawn(&fixture.skills, &fixture.record), "{record:?}");
            withdraw(&fixture.skills, &fixture.record).unwrap();
            assert_eq!(
                fs::read_to_string(&fixture.file).unwrap(),
                body,
                "{record:?}"
            );
        }
        let _ = fs::remove_dir_all(&fixture.home);
    }

    #[test]
    fn a_file_that_cannot_be_understood_is_never_touched() {
        for text in ["{ not json", "[]", "{ \"entries\": \"nope\" }"] {
            let fixture = fixture(true);
            fs::write(&fixture.file, text).unwrap();
            assert!(declare(&fixture.skills, &fixture.record).is_err(), "{text}");
            assert_eq!(fs::read_to_string(&fixture.file).unwrap(), text);
            assert!(is_declared(&fixture.skills), "not a reason to run again");

            assert!(!is_readable(&fixture.skills));

            // The record survives until the file can be read, so the entry goes then.
            let ours = declared_path(&fixture.skills);
            write_record(&fixture.record, &ours, false).unwrap();
            assert!(
                withdraw(&fixture.skills, &fixture.record).is_err(),
                "{text}"
            );
            assert_eq!(fs::read_to_string(&fixture.file).unwrap(), text);
            assert!(fixture.record.exists());
            assert!(is_withdrawn(&fixture.skills, &fixture.record));
            let _ = fs::remove_dir_all(&fixture.home);
        }
    }
}
