import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { readAppSource } from "./app-source.mjs";

const [app, diagnostics, i18n, rust, links, discovery] = await Promise.all([
  readAppSource(),
  readFile(new URL("../runtime/Export-SkillHubDiagnostics.ps1", import.meta.url), "utf8"),
  readFile(new URL("../src/i18n.ts", import.meta.url), "utf8"),
  readFile(new URL("../src-tauri/src/lib.rs", import.meta.url), "utf8"),
  readFile(new URL("../runtime/Manage-AgentSkillLinks.ps1", import.meta.url), "utf8"),
  readFile(new URL("../runtime/AgentInstallDiscovery.ps1", import.meta.url), "utf8")
]);

test("Codex delivery uses the official user scope with safe legacy compatibility", () => {
  assert.match(links, /Join-Path \$EffectiveHome '\.agents\\skills'/);
  assert.match(links, /Test-OpenAIDesktopPresent/);
  assert.match(links, /Get-AgentDesktopExecutable[^\r\n]+@\('Codex\.exe', 'ChatGPT\.exe'\)/);
  assert.match(diagnostics, /Get-AgentDesktopExecutable[^\r\n]+@\('Codex\.exe', 'ChatGPT\.exe'\)/);
  assert.match(discovery, /Get-Process -Name/);
  assert.match(links, /\$codexPresent = \$codexCodePresent -or \$openAIDesktopPresent/);
  assert.match(links, /Test-Path -LiteralPath \(Join-Path \(Join-Path \$RecipientSkillsRoot \$_\.Name\) 'SKILL\.md'\)/);
  assert.match(links, /if \(Test-Path -LiteralPath \$legacyCodexRoot -PathType Container\)/);
  assert.doesNotMatch(links, /New-Item[^\r\n]+\.codex\\skills/);
});

test("all recipients receive the curated parent-first catalog", () => {
  assert.match(links, /function Sync-ManagedSkillDirectory/);
  assert.match(links, /Sync-ManagedSkillDirectory \$claudePath/);
  assert.match(links, /Sync-ManagedSkillDirectory \$antigravityPath/);
  assert.match(links, /Sync-ManagedSkillDirectory \$codexRoot/);
  assert.match(links, /Recipient Skills root is an external link and was preserved/);
  assert.match(rust, /Same-name child aliases belonged to the old flat catalog/);
  assert.match(rust, /routed-via-parent/);
  assert.match(i18n, /由父 Skill 调用/);
});

test("diagnostics and runtime agree on .agents/skills and expand redacted home paths", () => {
  const officialIndex = diagnostics.indexOf("Join-Path $HomePath '.agents\\skills'");
  const legacyIndex = diagnostics.indexOf("Join-Path $codexConfigRoot 'skills'");
  assert.ok(officialIndex >= 0 && officialIndex < legacyIndex);
  assert.match(diagnostics, /containsSkillMd = \$containsSkillMd/);
  assert.match(rust, /"~\\\\\.agents\\\\skills"/);
  assert.match(rust, /fn expand_user_home_path/);
  assert.match(rust, /fn active_agent_entry_names_for_skill/);
  assert.match(rust, /\.find\(\|path\| path\.join\("SKILL\.md"\)\.is_file\(\)\)/);
  assert.match(rust, /installed_entry_name/);
});

test("startup verifies delivery without repeating the full Agent diagnostics scan", () => {
  const startup = app.slice(
    app.indexOf("async function verifyStartupSnapshot"),
    app.indexOf("useEffect(() =>", app.indexOf("async function verifyStartupSnapshot"))
  );
  // v3.3 (I-4): startup only enqueues a verify job and never holds the window on the link script.
  assert.match(startup, /skillApi\.requestSkillDelivery\("startup", "verify"\)/);
  assert.doesNotMatch(startup, /setLoading\(true\)/);
  assert.doesNotMatch(startup, /refresh_agent_detection|shouldReconcileDelivery/);
  assert.match(rust, /fn agent_delivery_fingerprint/);
  assert.match(rust, /agent_delivery_links_are_healthy/);
  assert.match(rust, /fn delivery_fingerprint_is_authoritative/);
  assert.match(rust, /!stored\.is_empty\(\) && stored == expected/);
  assert.doesNotMatch(rust, /stored\.is_empty\(\) && agent_delivery_links_are_healthy/);
  // v3.3: routers, dispatchers and the no-pull script run first; the link
  // step, health check and fingerprint live in finalize + verify_link_step.
  const localDelivery = rust.slice(
    rust.indexOf("fn reconcile_agent_skill_delivery_run("),
    rust.indexOf("fn finalize_agent_skill_delivery_run(")
  );
  assert.ok(localDelivery.length > 0);
  assert.doesNotMatch(localDelivery, /run_diagnostics_export_script/);
  assert.doesNotMatch(localDelivery, /write_agent_delivery_fingerprint/);
  const reconcile = rust.slice(
    rust.indexOf("fn finalize_agent_skill_delivery_run("),
    rust.indexOf("fn finish_external_delivery(")
  );
  const scanIndex = reconcile.indexOf("scan_index_under_write_guard(false)");
  const freshDatabaseIndex = reconcile.indexOf("open_index_database", scanIndex);
  const recipientIndex = reconcile.indexOf("run_agent_link_script", freshDatabaseIndex);
  const verifyIndex = reconcile.indexOf("verify_link_step", recipientIndex);
  assert.ok(scanIndex >= 0 && scanIndex < freshDatabaseIndex);
  assert.ok(freshDatabaseIndex < recipientIndex && recipientIndex < verifyIndex);
  const verify = rust.slice(rust.indexOf("fn verify_link_step("), rust.indexOf("fn shared_skill_catalog_root("));
  const healthIndex = verify.indexOf("agent_delivery_links_are_healthy");
  const markerIndex = verify.indexOf("write_agent_delivery_fingerprint", healthIndex);
  assert.ok(healthIndex >= 0 && healthIndex < markerIndex);
  // v3.3 (I-4): an import only rebuilds the index inline; delivery is queued.
  const promotionStart = rust.indexOf("async fn promote_staged_source_import(");
  const promotion = rust.slice(promotionStart, rust.indexOf("#[tauri::command]", promotionStart));
  assert.match(promotion, /delivery_queue::request\(delivery_queue::Depth::Full, "install", false\)/);
  assert.doesNotMatch(promotion, /reconcile_agent_skill_delivery\(/);
  assert.match(i18n, /选择来源查看调用方式/);
  assert.doesNotMatch(i18n, /ChatGPT 输入 @/);
  assert.match(app, /return \/\^\[\\\/@\$\]\//);
});

test("disabled and invalid Skills are not published to a recipient", () => {
  assert.match(rust, /COALESCE\(skill_overrides\.enabled, skills\.enabled, 1\) = 1/);
  assert.match(rust, /COALESCE\(source_overrides\.enabled, sources\.enabled, 1\) = 1/);
  assert.match(links, /Test-ValidSkillManifest/);
  assert.match(rust, /"skill-disabled"/);
  assert.match(rust, /"invalid-manifest"/);
});

test("display-only task bundles are not exposed in primary navigation", () => {
  const navBlock = app.match(/const NAV:[\s\S]*?\];/)?.[0] ?? "";
  assert.ok(navBlock);
  assert.doesNotMatch(navBlock, /key: "presets"/);
  assert.doesNotMatch(app, /active === "presets" && <Presets/);
});
