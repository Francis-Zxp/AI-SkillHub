//! Retention for SkillHub's private data. The startup caller holds the background write lock.
use rusqlite::Connection;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs::{self, File};
use std::io::{self, ErrorKind};
use std::path::{Component, Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const DAY: Duration = Duration::from_secs(86_400);
const BACKUP_REFS: &str = "refs/ai-skillhub/backups";
type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;

fn linked(meta: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        meta.file_attributes() & 0x400 != 0
    }
    #[cfg(not(windows))]
    {
        meta.is_symlink()
    }
}

fn plain(path: &Path) -> io::Result<fs::Metadata> {
    let meta = fs::symlink_metadata(path)?;
    if linked(&meta) {
        return Err(io::Error::other(format!("Linked path: {}", path.display())));
    }
    Ok(meta)
}

pub(super) fn plain_path(base: &Path, path: &Path) -> io::Result<()> {
    let relative = path.strip_prefix(base).map_err(io::Error::other)?;
    let mut current = base.to_owned();
    plain(&current)?;
    for part in relative.components() {
        let Component::Normal(name) = part else {
            return Err(io::Error::other("Invalid path component"));
        };
        current.push(name);
        plain(&current)?;
    }
    Ok(())
}

pub(super) fn check_if_present(base: &Path, path: &Path) -> io::Result<()> {
    match plain_path(base, path) {
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
        result => result,
    }
}

fn paths(dir: &Path) -> io::Result<Vec<PathBuf>> {
    fs::read_dir(dir)?
        .map(|entry| entry.map(|e| e.path()))
        .collect()
}

fn logged<T, E: std::fmt::Display>(result: std::result::Result<T, E>) {
    if let Err(e) = result {
        eprintln!("SkillHub maintenance: {e}");
    }
}

fn check_tree(path: &Path) -> io::Result<()> {
    let mut pending = vec![path.to_owned()];
    while let Some(next) = pending.pop() {
        if plain(&next)?.is_dir() {
            pending.extend(paths(&next)?);
        }
    }
    Ok(())
}

fn remove_tree(data: &Path, path: &Path) -> io::Result<()> {
    plain_path(data, path)?;
    check_tree(path)?;
    remove_checked_tree(path)
}

pub(super) fn remove_checked_tree(path: &Path) -> io::Result<()> {
    let meta = plain(path)?;
    if meta.is_dir() {
        for child in paths(path)? {
            remove_checked_tree(&child)?;
        }
        return fs::remove_dir(path);
    }
    #[cfg(windows)]
    if meta.permissions().readonly() {
        // Git pack files are read-only. Unlink this name without changing permissions
        // on other hard links to the same file.
        use std::os::windows::{fs::OpenOptionsExt, io::AsRawHandle};
        use windows_sys::Win32::Storage::FileSystem::*;
        let file = File::options()
            .access_mode(DELETE)
            .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
            .open(path)?;
        let disposition = FILE_DISPOSITION_INFO_EX {
            Flags: FILE_DISPOSITION_FLAG_DELETE
                | FILE_DISPOSITION_FLAG_POSIX_SEMANTICS
                | FILE_DISPOSITION_FLAG_IGNORE_READONLY_ATTRIBUTE,
        };
        let ok = unsafe {
            SetFileInformationByHandle(
                file.as_raw_handle(),
                FileDispositionInfoEx,
                (&disposition as *const FILE_DISPOSITION_INFO_EX).cast(),
                std::mem::size_of_val(&disposition) as u32,
            )
        };
        return if ok == 0 {
            Err(io::Error::last_os_error())
        } else {
            Ok(())
        };
    }
    fs::remove_file(path)
}

fn stage_name(name: &str) -> bool {
    name.rsplit_once('-').is_some_and(|(prefix, stamp)| {
        !prefix.is_empty()
            && prefix
                .chars()
                .all(|c| c.is_alphanumeric() || matches!(c, '-' | '_' | '.'))
            && stamp.len() == 19
            && stamp.bytes().all(|b| b.is_ascii_digit())
    })
}

fn lease_path(path: &Path) -> PathBuf {
    let mut name = path.as_os_str().to_owned();
    name.push(".skillhub-lease");
    PathBuf::from(name)
}

// The sidecar is outside the content copied to the library. Its OS lock also protects
// a preview in another SkillHub process and is released automatically after a crash.
#[derive(Debug)]
pub(super) struct Stage {
    pub path: PathBuf,
    data: PathBuf,
    lock: File,
}

impl Stage {
    pub(super) fn create(data: &Path, path: &Path) -> std::result::Result<Arc<Self>, String> {
        let parent = path.parent().ok_or("Missing staging parent")?;
        if (parent != data.join("state/staging/source-imports")
            && !(cfg!(test) && parent == data.join("staging/source-imports")))
            || !path
                .file_name()
                .and_then(|n| n.to_str())
                .is_some_and(stage_name)
        {
            return Err("Invalid source staging path".into());
        }
        plain_path(data, parent).map_err(|e| e.to_string())?;
        let lock = File::create_new(lease_path(path)).map_err(|e| e.to_string())?;
        lock.try_lock().map_err(|e| e.to_string())?;
        if fs::symlink_metadata(path).is_ok() {
            return Err("Staging path already exists".into());
        }
        Ok(Arc::new(Self {
            path: path.into(),
            data: data.into(),
            lock,
        }))
    }
}

impl Drop for Stage {
    fn drop(&mut self) {
        if fs::symlink_metadata(&self.path).is_ok() {
            logged(remove_tree(&self.data, &self.path));
        }
        let sidecar = lease_path(&self.path);
        if plain_path(&self.data, &sidecar).is_ok() {
            logged(fs::remove_file(sidecar));
        }
        let _ = self.lock.unlock();
    }
}

static LEGACY_PREVIEWS: LazyLock<Mutex<HashMap<String, Arc<Stage>>>> =
    LazyLock::new(Mutex::default);

pub(super) fn hold_legacy_preview(operation: &str, stage: Arc<Stage>) {
    LEGACY_PREVIEWS
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(operation.into(), stage);
}

pub(super) fn cancel_legacy_preview(operation: &str) -> bool {
    LEGACY_PREVIEWS
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .remove(operation)
        .is_some()
}

pub(super) fn finish_legacy_preview(path: &Path) {
    LEGACY_PREVIEWS
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .retain(|_, stage| stage.path != path);
}

pub(super) fn legacy_preview(path: &Path) -> Option<Arc<Stage>> {
    LEGACY_PREVIEWS
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .values()
        .find(|stage| stage.path == path)
        .cloned()
}

fn aged(path: &Path, now: SystemTime, age: Duration) -> io::Result<bool> {
    Ok(now
        .duration_since(plain(path)?.modified()?)
        .is_ok_and(|delta| delta > age))
}

fn prune_stages(data: &Path, dir: &Path, now: SystemTime) -> Result<()> {
    plain_path(data, dir)?;
    for path in paths(dir)? {
        logged(prune_stage(data, &path, now));
    }
    Ok(())
}

fn prune_stage(data: &Path, path: &Path, now: SystemTime) -> Result<()> {
    let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
    let Some(dir) = path.parent() else {
        return Ok(());
    };
    let import = dir.ends_with("source-imports");
    let sidecar = name.strip_suffix(".skillhub-lease");
    let archive = name
        .strip_suffix(".zip")
        .and_then(|s| s.rsplit_once(".skillhub-release-"))
        .filter(|(_, stamp)| stamp.len() == 19 && stamp.bytes().all(|b| b.is_ascii_digit()))
        .map(|(base, _)| base);
    let base = sidecar.or(archive).unwrap_or(name);
    if !stage_name(base) || !aged(path, now, DAY)? {
        return Ok(());
    }
    if base != name && !import {
        return Ok(());
    }
    if sidecar.is_some() && dir.join(base).try_exists()? {
        return Ok(());
    }
    let lock = lease_path(&dir.join(base));
    let guard = if import {
        match plain(&lock) {
            Ok(meta) if meta.is_file() => {
                let file = File::options().read(true).write(true).open(&lock)?;
                if file.try_lock().is_err() {
                    return Ok(());
                }
                Some(file)
            }
            Err(e) if e.kind() == ErrorKind::NotFound => None,
            _ => return Ok(()),
        }
    } else {
        None
    };
    if base == name && plain(path)?.is_dir() {
        remove_tree(data, path)?;
    }
    if archive.is_some() && plain(path)?.is_file() {
        fs::remove_file(path)?;
    } else if guard.is_some() {
        fs::remove_file(lock)?;
    }
    Ok(())
}

fn sealed_entry(path: &Path) -> io::Result<bool> {
    Ok(plain(path)?.is_dir()
        && paths(path)? == [path.join("SKILL.md")]
        && plain(&path.join("SKILL.md"))?.is_file()
        && super::shared_skill_catalog::is_managed_entry(path))
}

fn healthy_catalog(data: &Path, catalog: &Path) -> Result<bool> {
    plain_path(data, catalog)?;
    plain_path(data, &data.join("skills"))?;
    let entries = paths(catalog)?;
    if entries.is_empty() {
        return Ok(false);
    }
    for entry in entries {
        let expected = data
            .join("skills")
            .join(entry.file_name().ok_or("Missing name")?);
        if linked(&fs::symlink_metadata(&entry)?) {
            if !super::shared_skill_catalog::managed_link(&entry, &data.join("skills")) {
                return Ok(false);
            }
        } else if !sealed_entry(&entry)? {
            return Ok(false);
        }
        let manifest = if linked(&fs::symlink_metadata(&expected)?) {
            let target = fs::read_link(&expected)?;
            let base = data.canonicalize()?;
            let relative = target
                .strip_prefix(&base)
                .or_else(|_| target.strip_prefix(data))?;
            data.join(relative).join("SKILL.md")
        } else {
            expected.join("SKILL.md")
        };
        plain_path(data, &manifest)?;
        if !plain(&manifest)?.is_file() {
            return Ok(false);
        }
    }
    Ok(true)
}

fn prune_catalogs(data: &Path, now: SystemTime) -> Result<()> {
    let catalog = data.join("skills-catalog");
    if !healthy_catalog(data, &catalog)? {
        return Ok(());
    }
    for path in paths(data)? {
        let suffix = path
            .file_name()
            .and_then(|n| n.to_str())
            .and_then(|n| n.strip_prefix("skills-catalog-backup-"));
        if suffix.is_some_and(|n| n.len() == 32 && n.bytes().all(|b| b.is_ascii_hexdigit())) {
            logged((|| -> Result<()> {
                if !aged(&path, now, DAY * 7)? {
                    return Ok(());
                }
                for entry in paths(&path)? {
                    if !sealed_entry(&entry)? {
                        return Ok(());
                    }
                    let name = entry.file_name().ok_or("Missing backup entry name")?;
                    match fs::symlink_metadata(data.join("skills").join(name)) {
                        Ok(_) => {
                            fs::symlink_metadata(catalog.join(name))?;
                        }
                        Err(e) if e.kind() == ErrorKind::NotFound => (),
                        Err(e) => return Err(e.into()),
                    }
                }
                remove_tree(data, &path)?;
                Ok(())
            })());
        }
    }
    Ok(())
}

fn diagnostic_batch(path: &Path) -> Option<&str> {
    let name = path.file_name()?.to_str()?;
    let (stem, ext) = name.rsplit_once('.')?;
    let (prefix, stamp) = stem.split_once('_')?;
    if !matches!(
        (prefix, ext),
        ("skillhub-diagnostics", "json" | "md" | "zip")
            | ("sanitized-config", "json")
            | ("sanitized-last-sync", "md")
    ) {
        return None;
    }
    let fields: Vec<_> = stamp.split('_').collect();
    (matches!(fields.len(), 2 | 3)
        && fields[0].len() == 8
        && fields[1].len() == 6
        && fields.get(2).is_none_or(|s| s.len() == 3)
        && fields
            .iter()
            .all(|part| part.bytes().all(|b| b.is_ascii_digit())))
    .then_some(stamp)
}

fn prune_diagnostics(data: &Path) -> Result<()> {
    let dir = data.join("reports/diagnostics");
    plain_path(data, &dir)?;
    let mut batches = BTreeMap::<String, Vec<PathBuf>>::new();
    for path in paths(&dir)? {
        if let Some(stamp) = diagnostic_batch(&path) {
            batches.entry(stamp.into()).or_default().push(path);
        }
    }
    for batch in batches.values().rev().skip(20) {
        if batch.iter().all(|p| plain(p).is_ok_and(|m| m.is_file())) {
            for p in batch {
                logged(fs::remove_file(p));
            }
        }
    }
    Ok(())
}

fn prune_security(data: &Path, db: &mut Connection) -> Result<()> {
    // A promotion can put a reviewed pack on disk before its index transaction succeeds.
    let sources = data.join("sources");
    plain_path(data, &sources)?;
    let mut present = HashSet::new();
    for path in paths(&sources)? {
        let name = path
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or("Invalid source folder name")?;
        present.insert(super::stable_id("source", name));
    }
    let tx = db.transaction()?;
    let missing = {
        let mut stmt = tx.prepare(
            "SELECT source_id FROM source_security_state
            UNION SELECT source_id FROM source_security_findings
            UNION SELECT source_id FROM source_first_scan_baseline EXCEPT SELECT id FROM sources",
        )?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
        rows.collect::<rusqlite::Result<Vec<_>>>()?
    };
    for id in missing.iter().filter(|id| !present.contains(*id)) {
        for table in [
            "source_security_findings",
            "source_first_scan_baseline",
            "source_security_state",
        ] {
            tx.execute(&format!("DELETE FROM {table} WHERE source_id=?1"), [id])?;
        }
    }
    tx.commit()?;
    Ok(())
}

fn trim_history(db: &mut Connection) {
    for sql in [
        "DELETE FROM audit_events WHERE id IN (SELECT id FROM audit_events ORDER BY CAST(created_at AS INTEGER) DESC,id DESC LIMIT -1 OFFSET 200)",
        "DELETE FROM source_popularity_history WHERE id IN (SELECT id FROM (SELECT id,row_number() OVER (PARTITION BY source_id ORDER BY CAST(sampled_at AS INTEGER) DESC,id DESC) n FROM source_popularity_history) WHERE n > 120)",
    ] { logged(db.execute(sql,[])); }
    logged((|| -> rusqlite::Result<()> {
        let tx = db.transaction()?;
        let old = "SELECT id FROM snapshots ORDER BY CAST(created_at AS INTEGER) DESC,id DESC LIMIT -1 OFFSET 32";
        tx.execute(
            &format!("DELETE FROM rollback_plan_steps WHERE snapshot_id IN ({old})"),
            [],
        )?;
        tx.execute(&format!("DELETE FROM snapshots WHERE id IN ({old})"), [])?;
        tx.commit()
    })());
}

fn due(db: &Connection, now: SystemTime) -> Result<bool> {
    let before = (now.duration_since(UNIX_EPOCH)? - DAY).as_secs() as i64;
    Ok(!db.query_row(
        "SELECT EXISTS(SELECT 1 FROM operator_preferences WHERE key='housekeeping_last_run'
            AND CAST(value AS INTEGER) > ?1)",
        [before],
        |row| row.get::<_, bool>(0),
    )?)
}

/// Written last: a run cut short by closing the app starts again at the next launch.
fn mark_done(db: &Connection, now: SystemTime) -> Result<()> {
    db.execute(
        "INSERT OR REPLACE INTO operator_preferences (key,value,updated_at)
            VALUES ('housekeeping_last_run',?1,?1)",
        [now.duration_since(UNIX_EPOCH)?.as_secs() as i64],
    )?;
    Ok(())
}

pub(super) fn on_startup(root: &Path, db: &mut Connection) {
    let data = super::user_data_root(root);
    let runtime = data
        .join("mcp-runtimes")
        .join(super::mcp_recipes::ORIGIN_RECIPE_ID);
    if plain_path(&data, &runtime.join("venv/Scripts/python.exe")).is_ok() {
        logged(super::mcp_recipes::install_thread_defaults(&runtime));
    }
    let now = SystemTime::now();
    match due(db, now) {
        Ok(true) => {}
        Ok(false) => return,
        Err(e) => {
            logged::<(), _>(Err(e));
            return;
        }
    }
    for dir in [
        super::source_import_staging_root(root),
        super::promotion_temp_root(root),
    ] {
        if dir.try_exists().unwrap_or(true) {
            logged(prune_stages(&data, &dir, now));
        }
    }
    if data.join("skills-catalog").try_exists().unwrap_or(true) {
        logged(prune_catalogs(&data, now));
    }
    if data
        .join("reports/diagnostics")
        .try_exists()
        .unwrap_or(true)
    {
        logged(prune_diagnostics(&data));
    }
    logged(prune_security(&data, db));
    logged(prune_backups(&data, db));
    trim_history(db);
    logged(mark_done(db, now));
}

#[derive(Debug)]
struct Backup {
    id: String,
    revision: String,
    reference: String,
    stamp: String,
    verified: bool,
}

fn git(repo: &Path, args: &[&str], input: Option<Vec<u8>>) -> Result<String> {
    let dir = repo.join(".git");
    let mut command = Command::new("git");
    for (key, _) in std::env::vars_os() {
        if key
            .to_string_lossy()
            .to_ascii_uppercase()
            .starts_with("GIT_")
        {
            command.env_remove(key);
        }
    }
    command
        .current_dir(repo)
        .env("GIT_DIR", &dir)
        .env("GIT_COMMON_DIR", &dir)
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .env(
            "GIT_CONFIG_GLOBAL",
            if cfg!(windows) { "NUL" } else { "/dev/null" },
        )
        .args([
            "-c",
            "core.hooksPath=/dev/null",
            "-c",
            "core.logAllRefUpdates=false",
        ])
        .args(args);
    let output = super::command_output_with_input_timeout_and_cancel(
        &mut command,
        input,
        Duration::from_secs(20),
        "Git retention timed out",
        None,
    )?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).into_owned().into());
    }
    Ok(String::from_utf8(output.stdout)?.trim().into())
}

fn prune_backups(data: &Path, db: &mut Connection) -> Result<()> {
    let sources = {
        let mut query = db.prepare(
            "SELECT s.id,s.local_path,COALESCE(g.current_revision,''),
            CASE WHEN g.pinned=1 THEN g.pinned_revision ELSE '' END FROM sources s
            LEFT JOIN source_governance g ON g.source_id=s.id WHERE s.id IN
            (SELECT source_id FROM source_version_backups GROUP BY source_id HAVING COUNT(*) > 8)",
        )?;
        let rows = query.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
            ))
        })?;
        rows.collect::<rusqlite::Result<Vec<_>>>()?
    };
    for (source, folder, current, pinned) in sources {
        logged(prune_source(
            data,
            db,
            &source,
            Path::new(&folder),
            &current,
            &pinned,
        ));
    }
    Ok(())
}

fn prune_source(
    data: &Path,
    db: &mut Connection,
    source: &str,
    repo: &Path,
    current: &str,
    pinned: &str,
) -> Result<()> {
    if repo.parent() != Some(data.join("sources").as_path()) {
        return Ok(());
    }
    let dir = repo.join(".git");
    plain_path(data, &dir)?;
    if !plain(&dir)?.is_dir() || dir.join("commondir").try_exists()? {
        return Ok(());
    }
    for part in [
        "HEAD",
        "packed-refs",
        "packed-refs.lock",
        "config",
        "refs",
        "logs/refs",
    ] {
        let path = dir.join(part);
        check_if_present(data, &path)?;
        if path.is_dir() {
            check_tree(&path)?;
        }
    }
    let head = git(repo, &["rev-parse", "--verify", "HEAD"], None)?;
    let tx = db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    let rows = {
        let mut stmt = tx.prepare(
            "SELECT id,revision,backup_ref,created_at,verified FROM source_version_backups
            WHERE source_id=?1 ORDER BY CAST(created_at AS INTEGER) DESC,id DESC",
        )?;
        let rows = stmt.query_map([source], |r| {
            Ok(Backup {
                id: r.get(0)?,
                revision: r.get(1)?,
                reference: r.get(2)?,
                stamp: r.get(3)?,
                verified: r.get(4)?,
            })
        })?;
        rows.collect::<rusqlite::Result<Vec<_>>>()?
    };
    let mut keep = HashSet::new();
    for row in &rows {
        if keep.len() == 8 {
            break;
        }
        keep.insert(row.revision.as_str());
    }
    keep.extend([current, pinned, head.as_str()]);
    // Governance rolls back to the newest verified revision other than the current one.
    for revision in [head.as_str(), current] {
        if let Some(row) = rows.iter().find(|r| r.verified && r.revision != revision) {
            keep.insert(&row.revision);
        }
    }
    // For a retained revision keep its newest verified backup, or the newest
    // unverified row if verification never finished.
    let mut retained = HashMap::new();
    for row in rows
        .iter()
        .filter(|row| keep.contains(row.revision.as_str()))
    {
        let chosen = retained.entry(row.revision.as_str()).or_insert(row);
        if !chosen.verified && row.verified {
            *chosen = row;
        }
    }
    let retained_refs: HashMap<_, _> = retained
        .values()
        .map(|r| (r.reference.as_str(), r.revision.as_str()))
        .collect();
    let doomed: Vec<_> = rows
        .iter()
        .filter(|r| {
            retained
                .get(r.revision.as_str())
                .is_none_or(|kept| kept.id != r.id)
        })
        .collect();
    if doomed.is_empty() {
        return Ok(());
    }
    let listing = git(
        repo,
        &[
            "for-each-ref",
            "--format=%(refname) %(objectname) %(symref)",
            BACKUP_REFS,
        ],
        None,
    )?;
    let known: HashMap<_, _> = listing
        .lines()
        .filter_map(|l| l.trim().split_once(' '))
        .collect();
    let mut changes = BTreeMap::new();
    for row in doomed {
        let rev = &row.revision;
        if let Some(kept_revision) = retained_refs.get(row.reference.as_str()) {
            if *kept_revision == rev {
                tx.execute("DELETE FROM source_version_backups WHERE id=?1", [&row.id])?;
            }
            continue;
        }
        if !matches!(rev.len(), 40 | 64)
            || !rev.bytes().all(|b| b.is_ascii_hexdigit())
            || row.stamp.is_empty()
            || !row.stamp.bytes().all(|b| b.is_ascii_digit())
            || row.reference != format!("{BACKUP_REFS}/{}-{}", row.stamp, &rev[..8])
        {
            continue;
        }
        let cmd = match known.get(row.reference.as_str()) {
            Some(existing) if *existing == rev => format!("delete {} {rev}\n", row.reference),
            // A crash after Git committed may have left just the database row.
            None => format!("verify {} {}\n", row.reference, "0".repeat(rev.len())),
            Some(_) => continue,
        };
        changes.insert(&row.reference, cmd);
        tx.execute("DELETE FROM source_version_backups WHERE id=?1", [&row.id])?;
    }
    if !changes.is_empty() {
        let commands: String = changes.into_values().collect();
        git(
            repo,
            &["update-ref", "--no-deref", "--stdin"],
            Some(commands.into_bytes()),
        )?;
    }
    tx.commit()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::params;

    fn temp() -> PathBuf {
        let path =
            std::env::temp_dir().join(format!("skillhub-retention-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&path).unwrap();
        path
    }

    fn old(path: &Path) {
        #[cfg(windows)]
        let handle = {
            use std::os::windows::fs::OpenOptionsExt;
            File::options()
                .access_mode(0x100)
                .custom_flags(0x02000000)
                .open(path)
                .unwrap()
        };
        #[cfg(not(windows))]
        let handle = File::open(path).unwrap();
        handle.set_modified(SystemTime::now() - DAY * 9).unwrap();
    }

    #[test]
    fn staging_skips_fresh_unknown_and_held_previews() {
        let data = temp();
        let dir = data.join("state/staging/source-imports");
        fs::create_dir_all(&dir).unwrap();
        let active = dir.join("held-1234567890123456789");
        let lease = Stage::create(&data, &active).unwrap();
        let stale = dir.join("old-1234567890123456789");
        let fresh = dir.join("new-1234567890123456789");
        let unknown = dir.join("personal-notes");
        for p in [&active, &stale, &fresh, &unknown] {
            fs::create_dir(p).unwrap();
            fs::write(p.join("pack"), "contents").unwrap();
            if p != &fresh {
                old(p);
            }
        }
        #[cfg(windows)]
        {
            let file = stale.join("pack");
            let mut perms = fs::metadata(&file).unwrap().permissions();
            perms.set_readonly(true);
            fs::set_permissions(file, perms).unwrap();
        }
        prune_stages(&data, &dir, SystemTime::now()).unwrap();
        assert!(active.join("pack").is_file() && fresh.exists() && unknown.exists());
        assert!(!stale.exists());
        let reader = lease.clone();
        drop(lease);
        assert!(active.exists());
        drop(reader);
        assert!(!active.exists() && !lease_path(&active).exists());
        fs::remove_dir_all(data).unwrap();
    }

    #[test]
    fn staging_skips_nested_links_and_linked_ancestors() {
        let data = temp();
        let outside = temp();
        fs::write(outside.join("personal"), "preserve").unwrap();
        let staging = data.join("state/staging");
        let dir = staging.join("promote-tmp");
        let stale = dir.join("linked-1234567890123456789");
        fs::create_dir_all(&stale).unwrap();
        let link =
            |path: &Path| super::super::active_catalog::create_junction(&outside, path).unwrap();
        link(&stale.join("junction"));
        link(&staging.join("source-imports"));
        old(&stale);
        prune_stages(&data, &dir, SystemTime::now()).unwrap();
        assert!(prune_stages(&data, &staging.join("source-imports"), SystemTime::now()).is_err());
        assert!(fs::symlink_metadata(stale.join("junction")).is_ok());
        assert!(outside.join("personal").is_file());
        fs::remove_dir_all(data).unwrap();
        fs::remove_dir_all(outside).unwrap();
    }

    #[test]
    fn diagnostics_keep_twenty_batches_and_unrelated_files() {
        let data = temp();
        let dir = data.join("reports/diagnostics");
        fs::create_dir_all(&dir).unwrap();
        for n in 0..22 {
            for (prefix, ext) in [
                ("skillhub-diagnostics", "md"),
                ("skillhub-diagnostics", "json"),
                ("skillhub-diagnostics", "zip"),
                ("sanitized-config", "json"),
                ("sanitized-last-sync", "md"),
            ] {
                fs::write(
                    dir.join(format!("{prefix}_20261001_120000_{n:03}.{ext}")),
                    "",
                )
                .unwrap();
            }
        }
        fs::write(dir.join("personal.json"), "").unwrap();
        prune_diagnostics(&data).unwrap();
        assert_eq!(paths(&dir).unwrap().len(), 101);
        assert!(dir.join("personal.json").exists());
        assert!(dir
            .join("sanitized-config_20261001_120000_002.json")
            .exists());
        assert!(!dir
            .join("skillhub-diagnostics_20261001_120000_001.zip")
            .exists());
        fs::remove_dir_all(data).unwrap();
    }

    #[test]
    fn daily_cap_and_database_retention_preserve_history_in_use() {
        let root = temp();
        let mut db = super::super::open_index_database(&root).unwrap();
        let now = SystemTime::now();
        assert!(due(&db, now).unwrap());
        // Not finished yet, so still due.
        assert!(due(&db, now).unwrap());
        mark_done(&db, now).unwrap();
        assert!(!due(&db, now + DAY - Duration::from_secs(1)).unwrap());
        assert!(due(&db, now + DAY).unwrap());
        db.execute_batch("INSERT INTO sources(id,name,source_type,created_at,updated_at) VALUES ('live','live','skill','1','1');
            INSERT INTO source_security_state(source_id) VALUES ('live'),('gone');
            INSERT INTO source_security_findings(source_id,ordinal) VALUES ('live',0),('gone',0);
            WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<210)
            INSERT INTO audit_events(id,event_type,summary,created_at) SELECT i,'scan','',i FROM n;
            INSERT INTO snapshots(id,name,manifest_json,created_at) SELECT id,'snapshot','{}',created_at FROM audit_events;
            INSERT INTO rollback_plan_steps(id,snapshot_id,step_order,title,created_at) SELECT id,id,1,'plan',id FROM snapshots;
            INSERT INTO source_popularity_history(id,source_id,sampled_at)
               SELECT id,'live',created_at FROM audit_events UNION ALL SELECT 'b'||id,'other',created_at FROM audit_events;").unwrap();
        let data = super::super::user_data_root(&root);
        fs::create_dir_all(data.join("sources/pending")).unwrap();
        let pending = super::super::stable_id("source", "pending");
        db.execute(
            "INSERT INTO source_security_state(source_id) VALUES (?1)",
            [&pending],
        )
        .unwrap();
        prune_security(&data, &mut db).unwrap();
        assert!(db
            .query_row(
                "SELECT EXISTS (SELECT 1 FROM source_security_state WHERE source_id=?1)",
                [pending],
                |r| r.get::<_, bool>(0)
            )
            .unwrap());
        trim_history(&mut db);
        for (table, count) in [
            ("audit_events", 200),
            ("snapshots", 32),
            ("rollback_plan_steps", 32),
            ("source_popularity_history", 240),
            ("source_security_state", 2),
            ("source_security_findings", 1),
        ] {
            assert_eq!(
                db.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |r| r
                    .get::<_, usize>(0))
                    .unwrap(),
                count
            );
        }
        assert_eq!(
            db.query_row(
                "SELECT MIN(CAST(sampled_at AS INTEGER)) FROM source_popularity_history",
                [],
                |r| r.get::<_, i64>(0)
            )
            .unwrap(),
            91
        );
        drop(db);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn startup_repairs_an_installed_origin_between_daily_cleanups() {
        let root = temp();
        let data = super::super::user_data_root(&root);
        let runtime = data.join("mcp-runtimes/origin-mcp/venv");
        let packages = runtime.join("Lib/site-packages");
        fs::create_dir_all(&packages).unwrap();
        fs::create_dir(runtime.join("Scripts")).unwrap();
        fs::write(runtime.join("Scripts/python.exe"), "fixture").unwrap();
        let mut db = super::super::open_index_database(&root).unwrap();
        assert!(due(&db, SystemTime::now()).unwrap());
        on_startup(&root, &mut db);
        assert_eq!(
            paths(&packages).unwrap(),
            [packages.join("sitecustomize.py")]
        );
        assert_eq!(
            fs::read(runtime.join("Scripts/python.exe")).unwrap(),
            b"fixture"
        );
        drop(db);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn catalog_cleanup_requires_a_healthy_replacement_and_sealed_backups() {
        let data = temp();
        let source = data.join("skills/example/SKILL.md");
        fs::create_dir_all(source.parent().unwrap()).unwrap();
        fs::write(
            &source,
            "---\nname: example\ndescription: Generate plots for papers.\n---\n",
        )
        .unwrap();
        let entries = [("example".to_string(), source)];
        let catalog = data.join("skills-catalog");
        let backup = data.join("skills-catalog-backup-0123456789abcdef0123456789abcdef");
        super::super::shared_skill_catalog::sync(&backup, &entries).unwrap();
        old(&backup);
        fs::create_dir(&catalog).unwrap();
        prune_catalogs(&data, SystemTime::now()).unwrap();
        assert!(backup.exists());
        super::super::shared_skill_catalog::sync(&catalog, &entries).unwrap();
        fs::write(backup.join("example/personal.txt"), "personal").unwrap();
        prune_catalogs(&data, SystemTime::now()).unwrap();
        assert!(backup.exists());
        fs::remove_file(backup.join("example/personal.txt")).unwrap();
        prune_catalogs(&data, SystemTime::now()).unwrap();
        assert!(!backup.exists());
        assert!(catalog.join("example/SKILL.md").is_file());
        fs::remove_dir_all(data).unwrap();
    }

    #[test]
    fn backup_rows_and_git_refs_expire_together() {
        let root = temp();
        let data = super::super::user_data_root(&root);
        let repo = data.join("sources/test");
        fs::create_dir_all(&repo).unwrap();
        // One real commit per revision, including a pinned and a checked-out old commit.
        let mut init = Command::new("git");
        init.arg("init").arg("-q").arg(&repo);
        super::super::configure_background_command(&mut init);
        assert!(init.output().unwrap().status.success());
        let mut stream = String::new();
        for n in 0..14 {
            stream.push_str(&format!("commit refs/heads/fixture\nmark :{}\ncommitter Test <test@example.org> {} +0000\ndata 1\nx\n",n+1,1700000000+n));
            if n > 0 {
                stream.push_str(&format!("from :{n}\n"));
            }
            stream.push('\n');
        }
        git(
            &repo,
            &["fast-import", "--quiet"],
            Some(stream.into_bytes()),
        )
        .unwrap();
        git(&repo, &["symbolic-ref", "HEAD", "refs/heads/fixture"], None).unwrap();
        let revisions = git(&repo, &["rev-list", "--reverse", "HEAD"], None)
            .unwrap()
            .lines()
            .map(str::to_owned)
            .collect::<Vec<_>>();
        git(
            &repo,
            &["update-ref", "--no-deref", "HEAD", &revisions[0]],
            None,
        )
        .unwrap();
        let mut db = super::super::open_index_database(&root).unwrap();
        db.execute("INSERT INTO sources(id,name,source_type,local_path,created_at,updated_at) VALUES ('s','test','skill',?1,'1','1')",[repo.to_str().unwrap()]).unwrap();
        db.execute("INSERT INTO source_governance(source_id,current_revision,pinned,pinned_revision) VALUES ('s',?1,1,?2)",params![revisions[0],revisions[1]]).unwrap();
        let mut commands = String::new();
        for (n, rev) in revisions.iter().enumerate() {
            let reference = format!("{BACKUP_REFS}/{n}-{}", &rev[..8]);
            // Row 3 models a crash after Git committed. Ref 4 was independently changed.
            if n != 3 {
                commands.push_str(&format!(
                    "create {reference} {}\n",
                    if n == 4 { &revisions[8] } else { rev }
                ));
            }
            db.execute("INSERT INTO source_version_backups(id,source_id,revision,backup_ref,verified,created_at) VALUES (?1,'s',?2,?3,?4,?1)",
                params![n.to_string(),rev,reference,n<=5]).unwrap();
        }
        git(
            &repo,
            &["update-ref", "--stdin"],
            Some(commands.into_bytes()),
        )
        .unwrap();
        db.execute("INSERT INTO source_version_backups(id,source_id,revision,backup_ref,verified,created_at)
            SELECT 'duplicate','s',revision,backup_ref,0,'0' FROM source_version_backups WHERE id='13'",[]).unwrap();
        prune_backups(&data, &mut db).unwrap();
        assert!(!db
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM source_version_backups WHERE id='duplicate')",
                [],
                |r| r.get::<_, bool>(0)
            )
            .unwrap());
        let after = git(
            &repo,
            &["for-each-ref", "--format=%(refname)", BACKUP_REFS],
            None,
        )
        .unwrap();
        for (n, rev) in revisions.iter().enumerate() {
            let reference = format!("{BACKUP_REFS}/{n}-{}", &rev[..8]);
            let row: bool = db
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM source_version_backups WHERE id=?1)",
                    [n.to_string()],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(row, !matches!(n, 2 | 3), "{reference}");
            assert_eq!(after.lines().any(|r| r == reference), row, "{reference}");
        }
        drop(db);
        remove_tree(&root, &data).unwrap();
        fs::remove_dir_all(root).unwrap();
    }
}
