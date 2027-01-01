import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { readAppSource } from "./app-source.mjs";

const app = await readAppSource();
const backend = await readFile(new URL("../src-tauri/src/lib.rs", import.meta.url), "utf8");
const i18n = await readFile(new URL("../src/i18n.ts", import.meta.url), "utf8");
const i18nV33 = await readFile(new URL("../src/i18nV33.ts", import.meta.url), "utf8");
const types = await readFile(new URL("../src/types.ts", import.meta.url), "utf8");
const errors = await readFile(new URL("../src/skillErrors.ts", import.meta.url), "utf8");

const sheet = app.slice(app.indexOf("export function ImportSheet"), app.indexOf("function SkillGroups"));

test("review findings keep an added source library-only and never sync it (I-5)", () => {
  // v3.3 §6.4: a flagged probe can only be "仅加入技能库（保持停用）"; agent chips are locked.
  assert.ok(sheet.includes('const review = probe.security.status === "review";'));
  assert.ok(sheet.includes("const agentIds = review || promptOnly || !probe.security.canSyncToAgents ? [] : [...chips];"));
  // A started install cannot be cancelled by closing the sheet (it would discard the staged copy).
  assert.ok(sheet.includes('if (phase.kind === "installing") return;'));
  assert.ok(sheet.includes("securityReviewConfirmed: review,"));
  assert.ok(sheet.includes("security.findings.slice(0, 8)"));
  assert.ok(sheet.includes('else if (review) submitLabel = t("v33.submitLibraryOnly");'));
  assert.ok(sheet.includes("const chipsLocked = !security.canSyncToAgents || review;"));
  // A structural block cannot be added at all.
  assert.ok(sheet.includes('const blocked = probe.security.status === "blocked" || !probe.security.canAddToLibrary;'));
  // Probing is automatic; installing only ever happens from the submit click.
  assert.equal((sheet.match(/void submit\(/g) ?? []).length, 1);
  assert.match(i18nV33, /"v33\.submitLibraryOnly": "仅加入技能库（保持停用）"/);
});

test("turning a flagged pack on requires the explicit review confirmation", () => {
  assert.match(types, /securityReviewConfirmed: boolean;/);
  assert.ok(app.includes('if (normalized.code === "SECURITY_REVIEW_REQUIRED" || normalized.code === "SECURITY_BLOCKED") {'));
  // What is approved is what was shown: nothing before it has loaded, and its token goes along.
  assert.ok(app.includes("const ok = await setSourceLibraryEnabled(reviewSource, true, reviewToken);"));
  const dialog = app.slice(app.indexOf("export function ReviewSecurityDialog"));
  assert.match(dialog, /const canConfirm = item !== null && !refused;/);
  assert.match(dialog, /disabled=\{busy \|\| !canConfirm\}/);
  assert.match(dialog, /await onConfirm\(item\.reviewToken\)/);
  assert.match(backend, /confirmed = source_governance::review_still_current\([\s\S]*?check_security_review\(&connection, &source_id, confirmed\)/);
  assert.ok(app.includes("enabled: source.enabled,"), "metadata saves never flip the library switch");
  assert.match(backend, /fn promote_staged_source_import\([\s\S]*?security_review_confirmed: bool/);
  assert.match(backend, /content_review_required[\s\S]*?security_review_confirmed[\s\S]*?security_review_confirmed = true/);
});

test("security evidence contract and translations are present", () => {
  for (const field of ["securityStatus", "securityScannedFiles", "securityFindings", "securityReviewConfirmed"]) {
    assert.match(types, new RegExp(`${field}:`));
  }
  for (const key of ["v33.securityReview", "v33.securityNotRun", "v33.securityKeptOff", "v33.reviewBody", "v33.reviewConfirm"]) {
    assert.equal((i18nV33.match(new RegExp(`"${key.replace(".", "\.")}":`, "g")) ?? []).length, 3, `${key} in en/zh/ko`);
  }
  assert.equal((i18n.match(/"qa\.securityReviewConfirm":/g) ?? []).length, 3);
});

test("a missing Git is reported with an install action and long paths stay safe", () => {
  assert.match(errors, /code: "GIT_MISSING", action: "install-git"/);
  assert.ok(app.includes('case "install-git":'));
  assert.match(backend, /"core\.longpaths=true"[\s\S]*?"clone"/);
  assert.match(backend, /configure_safe_git_materialization[\s\S]*?"core\.longpaths=true"/);
  assert.match(backend, /filename too long[\s\S]*?Windows 长路径/i);
  assert.match(backend, /const SOURCE_IMPORT_MAX_DEPTH: usize = 24/);
});

test("the review page shows what was found and never offers to confirm a refused pack", async () => {
  const page = await readFile(new URL("../src/pages/SecurityReview.tsx", import.meta.url), "utf8");
  const drawer = await readFile(new URL("../src/pages/SkillDrawer.tsx", import.meta.url), "utf8");
  const governance = await readFile(new URL("../src-tauri/src/source_governance.rs", import.meta.url), "utf8");
  // Only `review` and `noted` results get a confirm button; the rest can only be checked again.
  assert.ok(page.includes('{item.status === "review" || item.status === "noted" ? ('));
  assert.ok(page.includes('held: items.filter(item => !item.pendingUpdate && item.status === "review" && !item.inGrace)'));
  assert.ok(page.includes('refused: items.filter(item => item.status !== "review" && item.status !== "noted")'));
  // A whole group is confirmed only where that does one thing: updates, packs not in use yet, packs in
  // use. Never rolls packs back (that also pins the old version) and never touches refused ones.
  assert.deepEqual([...page.matchAll(/confirmAll=\{t\("([^"]+)", \{ count: groups\.(\w+)\.length/g)].map(hit => hit.slice(1)),
    [["sec.updateAll", "updates"], ["sec.useAll", "held"], ["sec.seenAll", "working"]]);
  assert.ok(page.includes("updates: items.filter(item => item.pendingUpdate && item.pendingKind !== \"rollback\")"));
  assert.ok(page.includes("[item.sourceId, item.reviewToken]"));
  // Every confirmation names the report it is about, and a refused one shows the current report.
  assert.ok(page.includes("targets.filter(item => item.reviewToken)"));
  assert.ok(page.includes("await skillApi.listSecurityReviews().then(onChanged, () => undefined);"));
  // A noted pack is already in use, so its button only says it was seen, never "confirm and use".
  assert.ok(page.includes('{item.pendingUpdate ? t(item.pendingKind === "rollback" ? "sec.applyRollback" : "sec.applyUpdate") : item.inGrace || item.status === "noted" ? t("sec.confirmSeen") : t("sec.confirmUse")}'));
  assert.ok(drawer.includes('const refused = item !== null && !["review", "noted", "passed"].includes(item.status);'));
  // The backend refuses too, whatever the page sends.
  assert.match(governance, /if status != "review" && status != "noted" \{\s*continue;\s*\}/);
  assert.match(backend, /if status != "review" \{\s*return Err\(SkillHubError::code\("SECURITY_BLOCKED"\)/);
  // The first-scan list appears once on its own. What is only noted waits on the page.
  assert.ok(app.includes('items.some(item => item.inGrace && item.status === "review") && !firstScanListShown()'));
  for (const key of ["sec.applyUpdate", "sec.groupUpdatesHint", "sec.pendingUpdate", "sec.centerTitle", "sec.updateAll", "sec.useAll", "sec.seenAll", "sec.groupWorkingHint", "sec.rule.remote-pipe-bash", "sec.rule.unscanned-executable", "sec.level.note"]) {
    assert.equal((i18nV33.match(new RegExp(`"${key.replace(".", "\\.")}":`, "g")) ?? []).length, 3, `${key} in en/zh/ko`);
  }
});
