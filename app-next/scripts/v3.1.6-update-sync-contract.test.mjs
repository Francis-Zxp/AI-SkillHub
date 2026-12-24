import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { readAppSource } from "./app-source.mjs";

const app = await readAppSource();
const backend = await readFile(new URL("../src-tauri/src/lib.rs", import.meta.url), "utf8");
const governance = await readFile(new URL("../src-tauri/src/source_governance.rs", import.meta.url), "utf8");
const runtime = await readFile(new URL("../runtime/SkillHub.ps1", import.meta.url), "utf8");
const styles = await readFile(new URL("../src/styles.css", import.meta.url), "utf8");
const releaseScript = await readFile(new URL("./build-formal-release.ps1", import.meta.url), "utf8");
const packageJson = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
const tauriConfig = JSON.parse(await readFile(new URL("../src-tauri/tauri.conf.json", import.meta.url), "utf8"));
const cargoToml = await readFile(new URL("../src-tauri/Cargo.toml", import.meta.url), "utf8");

test("software updater sees one consistent installed version", () => {
  assert.match(packageJson.version, /^\d+\.\d+\.\d+$/);
  assert.equal(tauriConfig.version, packageJson.version);
  assert.equal(cargoToml.match(/^version = "([^"]+)"$/m)?.[1], packageJson.version);
  assert.equal(tauriConfig.bundle.createUpdaterArtifacts, true);
  assert.equal(tauriConfig.plugins.updater.endpoints.length, 3);
  assert.ok(tauriConfig.plugins.updater.endpoints.every(endpoint => endpoint.includes("{{current_version}}")));
  assert.match(app, /initialUpdateTimerRef\.current = window\.setTimeout\([\s\S]*?10_000\)/);
  assert.match(app, /requestIdleCallback\(run, \{ timeout: 2_000 \}\)/);
  assert.match(app, /const retryDelays = \[0\]/);
  assert.match(app, /check\(\{ headers: UPDATE_CHECK_HEADERS, timeout: 8_000 \}\)/);
  assert.match(app, /else if \(!silent\) \{\s*setAppUpdate/);
  assert.match(app, /window\.addEventListener\("online", checkAfterReconnect\)/);
  assert.match(releaseScript, /AI-SkillHub-\$Version-setup\.exe/);
  assert.match(releaseScript, /LatestPayload = \[ordered\]@\{/);
  assert.match(releaseScript, /FallbackLatestJsonPath/);
});

test("Skill source sync reports partial failures instead of claiming universal success", () => {
  assert.match(runtime, /last-sync\.json/);
  assert.match(runtime, /'partial'/);
  assert.match(runtime, /failedUpdates/);
  assert.match(backend, /last_sync_summary: SyncSummaryCard/);
  assert.match(app, /syncSummary\?\.status === "partial"/);
  assert.match(app, /toast\.syncPartial/);
  assert.match(runtime, /repositories = @\(\$RepoUpdateLog\.ToArray\(\)\)/);
  assert.match(runtime, /ConvertTo-Json -InputObject \$Object/);
  assert.match(runtime, /IsNullOrWhiteSpace\(\$previousRaw\)/);
  assert.match(runtime, /Removed broken managed source link/);
  assert.match(runtime, /Skipping invalid managed Skill target/);
  assert.match(runtime, /'dirty-blocked'\) \}\)/);
  assert.match(runtime, /'not-git'/);
  assert.match(runtime, /remove it and add its GitHub URL again/);
  assert.match(runtime, /if \(-not \$NoPull -or -not \(Test-Path -LiteralPath \$ReportJsonPath/);
  assert.match(app, /set\.sourceUpdatesTitle/);
  assert.match(app, /sourceUpdateProblems/);
  assert.match(runtime, /exit 0\s*$/);
  assert.doesNotMatch(backend, /SkillHub 同步脚本执行失败：\{detail\}/);
});

test("core sync is single-flight and follows with a lightweight popularity refresh", () => {
  assert.match(app, /const syncInFlightRef = useRef<Promise<LegacySnapshot \| null> \| null>\(null\)/);
  assert.match(app, /if \(syncInFlightRef\.current\)[\s\S]*?return syncInFlightRef\.current/);
  assert.match(app, /const task = runCoreSync\(Boolean\(options\.continueRun\)\);\s*syncInFlightRef\.current = task/);
  // One click finishes the run: deferred sources continue in bounded rounds
  // that the user can stop; nothing is reported as done while still waiting.
  assert.match(app, /while \(shouldAutoContinue\(refreshed\.lastSyncSummary\?\.updateRun, rounds, updateRunStopRef\.current\)\)/);
  assert.match(app, /loadSnapshot\("refresh", \{ background: true, quiet: true, continueRun: true \}\)/);
  const coreSync = app.slice(app.indexOf("async function runCoreSync"), app.indexOf("async function refreshLocalAgents"));
  assert.match(coreSync, /loadSnapshot\("refresh", \{ background: true, quiet: true, continueRun \}\)/);
  assert.doesNotMatch(coreSync, /refreshSourcePopularity|sourcePopularityRefreshMessage/);
  const syncEntry = app.slice(app.indexOf("async function syncAndRefreshAll"), app.indexOf("async function runCoreSync"));
  assert.match(syncEntry, /options: \{ refreshPopularity\?: boolean; continueRun\?: boolean \} = \{\}/);
  assert.match(syncEntry, /options\.refreshPopularity !== false/);
  assert.match(syncEntry, /void refreshSourcePopularity\(\{ background: true \}\)/);
  assert.match(app, /syncAndRefreshAll\(\{ continueRun: true, refreshPopularity: false \}\)/);
  const popularityStart = backend.indexOf("fn refresh_source_popularity_blocking");
  const popularityEnd = backend.indexOf("fn resolve_legacy_root", popularityStart);
  const popularityRefresh = backend.slice(popularityStart, popularityEnd);
  assert.match(popularityRefresh, /build_source_popularity_refresh_result/);
  assert.doesNotMatch(popularityRefresh, /scan_legacy_snapshot_blocking/);
  // v3.3: the one 更新 button in the top bar; it stays disabled while an import or another run is busy.
  assert.ok(app.includes('data-testid="update-button"\n              disabled={mutationBusy}\n              onClick={() => void syncAndRefreshAll()}'));
  assert.ok(app.includes("if (importInFlight) {"));
});

test("full sync publishes once while local mutations still generate parents before publish", () => {
  const fullStart = backend.indexOf("fn run_skillhub_sync_blocking(");
  const fullEnd = backend.indexOf("fn ensure_agent_skill_delivery_blocking", fullStart);
  // v3.3: local mutations reach the AI tools through the queued full job,
  // which still generates parents before it publishes.
  const localStart = backend.indexOf("fn reconcile_agent_skill_delivery_run(");
  const localEnd = backend.indexOf("fn finalize_agent_skill_delivery_run(", localStart);
  const fullSync = backend.slice(fullStart, fullEnd);
  const localSync = backend.slice(localStart, localEnd);
  assert.ok(fullStart >= 0 && fullEnd > fullStart);
  assert.ok(localStart >= 0 && localEnd > localStart);
  assert.ok(fullSync.indexOf("run_skillhub_script_gated(&root") >= 0);
  assert.doesNotMatch(fullSync, /run_skillhub_script_no_pull|plan_or_write_router_hubs|run_diagnostics_export_script/);
  assert.ok(localSync.indexOf("plan_or_write_router_hubs") < localSync.indexOf("publish_active_catalog"));
  assert.match(localSync, /let report = plan_or_write_router_hubs\(root, true, true\)\?;/);
  assert.doesNotMatch(localSync, /if let Ok\(report\) = plan_or_write_router_hubs/);
  // v3.2.8: a pull never widens a sparse cone. Scope reconciliation must run
  // after the Git pass, and a widened tree must rebuild parents and the index.
  // v3.3.1: the Git pass only fetches; update_gate scans what changed and
  // fast-forwards before scope reconciliation reads the new trees (I-5).
  const pull = fullSync.indexOf("run_skillhub_script_gated(&root");
  const gate = fullSync.indexOf("gate_pending_fast_forwards(&root, &connection, &pending)");
  const scope = fullSync.indexOf("reconcile_sparse_source_scopes(&root, &connection)");
  const rebuild = fullSync.indexOf("reconcile_agent_skill_delivery(&root, &connection, false, false)");
  assert.ok(pull >= 0 && gate > pull, "the gate follows the fetch");
  assert.ok(scope > gate, "scope reconciliation follows the gated fast-forwards");
  assert.ok(rebuild > scope, "a changed scope rebuilds routers, catalog and SQLite");
  // v3.3.2: the script only updates; one rebuild at the end, and none when nothing moved.
  assert.match(backend, /\("AI_SKILLHUB_UPDATE_ONLY", "1"\.to_string\(\)\)/);
  assert.match(fullSync, /let nothing_moved = migration_changes\.is_empty\(\)\s*&& !scope_report\.changed_files\(\)/);
  assert.match(fullSync, /&& gate\.applied == 0/, "a moved branch also rebuilds the index");
  assert.match(fullSync, /&& !snapshot_changed/, "a refreshed snapshot rebuilds the index");
  assert.match(fullSync, /&& !index_lags_source_folders\(&root, &connection\)\?/, "a new or removed folder rebuilds the index");
  assert.match(fullSync, /if nothing_moved && agent_delivery_is_current\(&root, &connection\)\?/);
  assert.equal(fullSync.match(/reconcile_agent_skill_delivery\(&root, &connection, false, false\)/g)?.length, 1);
  // First scans and failed-scan retries can never be skipped by the fast path.
  assert.ok(fullSync.indexOf("run_first_scans(&connection)") < pull);
  assert.ok(fullSync.indexOf("retry_failed_scans(&connection)") < pull);
  assert.match(fullSync, /record_update_round\(&root, &scope_report, continue_run, &gate\.not_applied\)/);
});

test("source updates preserve dirty work and clear stale version comparisons", () => {
  assert.match(runtime, /status', '--porcelain', '--untracked-files=normal/);
  assert.match(runtime, /'dirty-blocked'/);
  assert.match(runtime, /local changes; update skipped so uncommitted files are preserved/);
  assert.match(governance, /remote_revision = excluded\.current_revision/);
  assert.match(governance, /ELSE 'unknown'/);
  assert.match(governance, /changed_files = 0/);
});

test("the app's own bookkeeping never blocks a source from tracking GitHub", () => {
  // .skillhub-source.json and .skillhub-extracted are written by AI SkillHub
  // itself. Counting them as local work made every touched source stop updating.
  assert.match(runtime, /\$SelfAuthoredRepoArtifacts = @\('\.skillhub-source\.json', '\.skillhub-extracted'\)/);
  assert.match(runtime, /function Test-PorcelainEntryIsSelfAuthored/);
  assert.match(runtime, /function Get-BlockingWorkingTreeChanges/);
  // Only untracked entries may be ignored; a tracked change still blocks.
  assert.match(runtime, /if \(\$Line\.Substring\(0, 2\) -ne '\?\?'\) \{ return \$false \}/);
  // Both the configured-repo and the auto-discovered-repo paths must filter.
  assert.equal(runtime.match(/Get-BlockingWorkingTreeChanges \$dirtyResult\.Stdout/g)?.length, 2);
  assert.doesNotMatch(runtime, /if \(-not \[string\]::IsNullOrWhiteSpace\(\$dirtyResult\.Stdout\)\) \{\s*Write-Warning/);
});

test("default desktop width reserves readable source titles before wrapping metadata", () => {
  assert.match(styles, /grid-template-columns: minmax\(220px, \.72fr\) minmax\(0, 2fr\)/);
  assert.match(styles, /\.source-group-meta \{[^}]*min-width: 0;[^}]*flex-wrap: wrap;/);
  assert.match(styles, /container-name: source-group/);
  assert.match(styles, /@container source-group \(max-width: 920px\)/);
});
