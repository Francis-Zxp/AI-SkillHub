// + 添加 sheet leftovers (v3.3.1): the backend's explanation under DUPLICATE_SOURCE / INPUT_TOO_LONG,
// its own wording for a pack that was already in the library, 「同步到 N 个 AI 工具」 counting only
// tools that change, and the browser-preview mock following the shared-folder and uninstalled-tool
// delivery rules (d3184ce, 11a2e90).
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const read = async path => (await readFile(new URL(path, import.meta.url), "utf8")).replace(/\r\n/g, "\n");
const [skillErrors, deliveryView, importSheet, i18nV33, skillCounts, skillsPreview, preview] = await Promise.all([
  read("../src/skillErrors.ts"),
  read("../src/deliveryView.ts"),
  read("../src/pages/ImportSheet.tsx"),
  read("../src/i18nV33.ts"),
  read("../src/skillCounts.ts"),
  read("../src/skillsPreview.ts"),
  read("../src/preview.ts")
]);

const transpile = source => ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 }
}).outputText;
const dataUrl = javascript => `data:text/javascript,${encodeURIComponent(javascript)}`;
const errors = await import(dataUrl(transpile(skillErrors)));
const view = await import(dataUrl(transpile(deliveryView)));

function dictBlock(name) {
  const start = i18nV33.indexOf(`export const ${name}`);
  return i18nV33.slice(start, i18nV33.indexOf("\n};", start));
}

test("DUPLICATE_SOURCE and INPUT_TOO_LONG show the backend's explanation, cleaned for the screen", () => {
  // Built at run time: these are fake values, never real credentials.
  const ghp = `ghp_${"A1b2".repeat(9)}`;
  const pat = `github_pat_${"x9".repeat(15)}`;
  const sk = `sk-${"q".repeat(24)}`;
  const raw = errors.normalizeSkillHubError({
    code: "DUPLICATE_SOURCE",
    message: "这个技能包已经在技能库里了。",
    detail: `技能库里已有同名文件夹「demo」，\n  这次的内容没有加入。  来源 https://alice:hunter2@github.com/o/r.git token ${ghp} ${pat} ${sk}`,
    action: null, agentId: null, sourceId: null, path: null
  });
  const shown = errors.explainedErrorDetail(raw);
  assert.match(shown, /^技能库里已有同名文件夹「demo」， 这次的内容没有加入。 来源 https:\/\/github\.com\/o\/r\.git/);
  for (const secret of ["alice", "hunter2", ghp, pat, sk]) assert.ok(!shown.includes(secret), `${secret.slice(0, 6)}… is not shown`);
  assert.doesNotMatch(shown, /\s{2,}|\n/);
  // Capped at 200 characters.
  const long = errors.explainedErrorDetail({ code: "INPUT_TOO_LONG", detail: "来源备注过长，".repeat(80) });
  assert.equal(long.length, 200);
  assert.ok(long.endsWith("…"));
  assert.equal(errors.explainedErrorDetail({ code: "INPUT_TOO_LONG", detail: "来源名称过长，请控制在 120 个字符以内。" }), "来源名称过长，请控制在 120 个字符以内。");
  // Only those two codes, and nothing when the backend sent no detail.
  assert.equal(errors.explainedErrorDetail({ code: "INTERNAL", detail: "panic at lib.rs:1" }), "");
  assert.equal(errors.explainedErrorDetail({ code: "NETWORK_FAILED", detail: "rate limit" }), "");
  assert.equal(errors.explainedErrorDetail({ code: "DUPLICATE_SOURCE", detail: "" }), "");

  // The sheet renders it under the generic err.<CODE> line.
  const notice = importSheet.slice(importSheet.indexOf('data-testid="import-error"'), importSheet.indexOf("</section>", importSheet.indexOf('data-testid="import-error"')));
  assert.match(notice, /\{skillHubErrorText\(phase\.error, t\)\}\s*\{backendText\(explainedErrorDetail\(phase\.error\), ""\) && \(\s*<small className="import-notice-detail" data-testid="import-error-detail">\{explainedErrorDetail\(phase\.error\)\}<\/small>/);
});

test("a pack that was already in the library says it was updated, not added", () => {
  for (const name of ["v33en", "v33zh", "v33ko"]) {
    const block = dictBlock(name);
    for (const key of ["v33.doneUpdated", "v33.doneUpdatedSyncing"]) assert.ok(block.includes(`"${key}":`), `${key} in ${name}`);
  }
  assert.match(dictBlock("v33zh"), /"v33\.doneUpdated": "已更新技能库中的这个技能包",/);
  assert.match(dictBlock("v33zh"), /"v33\.doneUpdatedSyncing": "已更新技能库中的这个技能包 · 正在同步到 \{n\} 个 AI 工具",/);
  assert.match(dictBlock("v33en"), /"v33\.doneUpdated": "Updated the pack already in your library",/);
  assert.match(dictBlock("v33ko"), /"v33\.doneUpdatedSyncing": "[^"]*\{n\}[^"]*",/);
  const done = importSheet.slice(importSheet.indexOf('data-testid="import-done"'), importSheet.indexOf("</strong>", importSheet.indexOf('data-testid="import-done"')));
  assert.match(done, /phase\.result\.outcome === "updated-existing"[\s\S]*?\? phase\.agents > 0 \? t\("v33\.doneUpdatedSyncing", \{ n: phase\.agents \}\) : t\("v33\.doneUpdated"\)/);
});

test("同步到 N 个 AI 工具 counts only the tools a pack already in the library is not synced to", () => {
  const target = (agentId, desired, unitId = "source-pack") => ({ unitId, agentId, desired });
  const targets = [target("claude", true), target("codex", true), target("coze", true), target("workbuddy", false), target("cursor", true, "source-other")];
  assert.deepEqual(view.pendingSyncAgents(new Set(["claude", "codex", "coze", "workbuddy"]), targets, "source-pack"), ["workbuddy"]);
  assert.deepEqual(view.pendingSyncAgents(["claude", "codex", "coze"], targets, "source-pack"), []);
  // A tool without a target row (never synced) and another unit's rows count as changes.
  assert.deepEqual(view.pendingSyncAgents(["cursor", "gemini-cli"], targets, "source-pack"), ["cursor", "gemini-cli"]);

  const preview = importSheet.slice(importSheet.indexOf("function ProbePreview("), importSheet.indexOf("function SkillGroups("));
  assert.match(preview, /const adding = sameAsExisting && !chipsLocked \? pendingSyncAgents\(chips, existingTargets, duplicate\.sourceId\)\.length : 0;/);
  // N = 0 keeps the 6133a9b behaviour: 已在技能库, disabled, never 同步到 0 个 AI 工具.
  assert.match(preview, /const nothingToDo = sameAsExisting && adding === 0;/);
  assert.match(preview, /else if \(nothingToDo\) submitLabel = t\("v33\.inLibrary"\);/);
  assert.match(preview, /else if \(sameAsExisting\) submitLabel = t\("v33\.submitSyncExisting", \{ n: adding \}\);/);
  assert.match(preview, /disabled=\{blocked \|\| installing \|\| nothingSelected \|\| nothingToDo\}/);
  assert.match(importSheet, /existingTargets=\{phase\.probe\.duplicate \? rowTargets\(rows, phase\.probe\.duplicate\.sourceId\) : \[\]\}/);
  // The done line counts the same way.
  assert.match(importSheet, /result\.outcome === "updated-existing"\s*\? pendingSyncAgents\(agentIds, rowTargets\(rows, result\.source\.id\), result\.source\.id\)\.length\s*: agentIds\.length;/);
});

/* ---------- browser-preview mock ---------- */

globalThis.window = {
  location: { search: "" },
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: id => clearTimeout(id),
  dispatchEvent: () => true
};

const countsUrl = dataUrl(transpile(skillCounts));
let scenarios = 0;

/** A fresh mock (its own engine) opened with `search`, plus the preview fixture it overlays. */
async function openPreview(search) {
  scenarios += 1;
  const mock = dataUrl(`${transpile(skillsPreview).replace(/from\s+["']\.\/skillCounts["']/, `from "${countsUrl}"`)}\n// scenario ${scenarios}`);
  const fixture = transpile(preview).replace(/from\s+["']\.\/skillsPreview["']/g, `from "${mock}"`);
  const module = await import(dataUrl(fixture));
  window.location.search = search;
  const state = module.createPreviewSnapshot().skillDelivery;
  return { module, state };
}

const pairs = (state, agentId) => state.targets.filter(target => target.agentId === agentId);
const agentCard = (state, agentId) => state.agents.find(agent => agent.id === agentId);

test("preview mock: an uninstalled tool drops out unless SkillHub entries are left in its folder", async () => {
  const { state: before } = await openPreview("");
  assert.ok(pairs(before, "workbuddy").length > 1, "installed WorkBuddy has a pair per pack");

  const { module, state } = await openPreview("?uninstalled=workbuddy");
  // Only the pack whose entry is still in WorkBuddy's folder keeps a pair, as an orphan to clean up.
  assert.deepEqual(pairs(state, "workbuddy").map(target => [target.unitId, target.status]), [["source-nature-paper-skills", "orphan"]]);
  assert.ok(!state.problems.some(problem => problem.agentId === "workbuddy" && problem.code !== "AGENT_NOT_INSTALLED"), "no red error for the uninstalled tool");
  const card = agentCard(state, "workbuddy");
  assert.equal(card.statusWord, "not-installed");
  assert.equal(card.takeover, true, "takeover is kept so a reinstall resumes");
  assert.equal(card.health, "problem", "the leftover entry is the only problem");

  // 移除入口 on the leftover: once the job ran, the tool is dormant, not a problem.
  const removed = await module.previewSkillCommand("set_skill_target", { unitId: "source-nature-paper-skills", agentId: "workbuddy", enabled: false });
  assert.equal(removed.changed, 1);
  const deadline = Date.now() + 8000;
  let after = module.createPreviewSnapshot().skillDelivery;
  while (after.job?.phase !== "done" && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 100));
    after = module.createPreviewSnapshot().skillDelivery;
  }
  assert.deepEqual(pairs(after, "workbuddy"), []);
  assert.equal(agentCard(after, "workbuddy").health, "off");
  assert.ok(!after.problems.some(problem => problem.agentId === "workbuddy"));
});

test("preview mock: Codex and Coze share ~/.agents/skills; an uninstalled member never owns the partner's entries", async () => {
  const { state: before } = await openPreview("");
  const codexBefore = pairs(before, "codex").map(target => [target.unitId, target.status, target.desired]);
  assert.ok(pairs(before, "coze").some(target => target.status === "synced"));

  const { module, state } = await openPreview("?uninstalled=coze");
  assert.deepEqual(pairs(state, "coze"), [], "Coze's pairs drop out while Codex is installed");
  assert.ok(!state.problems.some(problem => problem.agentId === "coze"), "no orphans of Coze");
  assert.deepEqual(pairs(state, "codex").map(target => [target.unitId, target.status, target.desired]), codexBefore, "Codex is untouched");
  const card = agentCard(state, "coze");
  assert.equal(card.statusWord, "not-installed");
  assert.equal(card.health, "off");
  // A change through the uninstalled member would also write Codex's row: it is refused.
  const refused = await module.previewSkillCommand("set_skill_target", { unitId: "source-nature-paper-skills", agentId: "coze", enabled: false });
  assert.equal(refused.changed, 0);
  assert.equal(refused.rejected[0]?.error.code, "AGENT_NOT_INSTALLED");
  const after = module.createPreviewSnapshot().skillDelivery;
  assert.equal(after.targets.find(target => target.unitId === "source-nature-paper-skills" && target.agentId === "codex")?.desired, true);

  // Both members gone: the entries are SkillHub's leftovers again.
  const { state: both } = await openPreview("?uninstalled=codex,coze");
  for (const agentId of ["codex", "coze"]) {
    assert.deepEqual(pairs(both, agentId).map(target => target.status), ["orphan", "orphan"], agentId);
  }
});

test("preview mock: re-adding a pack starts its chips from the pack's real targets", async () => {
  const { module } = await openPreview("");
  const pressed = probe => probe.agentChips.filter(chip => chip.preselected).map(chip => chip.agentId).sort();
  const nature = await module.previewSkillCommand("probe_skill_source", { input: "Boom5426/Nature-Paper-Skills", operationId: "op-1" });
  assert.equal(nature.duplicate?.sourceId, "source-nature-paper-skills");
  assert.deepEqual(pressed(nature), ["claude", "codex", "coze", "workbuddy"]);
  const gstack = await module.previewSkillCommand("probe_skill_source", { input: "garrytan/gstack", operationId: "op-2" });
  assert.equal(gstack.duplicate?.sourceId, "source-gstack");
  assert.deepEqual(pressed(gstack), [], "a pack turned off everywhere starts with no tool ticked");
});
