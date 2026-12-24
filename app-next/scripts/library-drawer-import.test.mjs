// Library, drawer and + 添加 sheet fixes (v3.3.1 sweep): copy names, manual notes, the
// standalone enable chip, per-pack import options, the sheet's auto-close and the drawer's
// conflict line.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const read = async path => (await readFile(new URL(path, import.meta.url), "utf8")).replace(/\r\n/g, "\n");
const [skillCounts, deliveryView, library, drawer, importSheet, appShared, i18nV33, i18n] = await Promise.all([
  read("../src/skillCounts.ts"),
  read("../src/deliveryView.ts"),
  read("../src/pages/Library.tsx"),
  read("../src/pages/SkillDrawer.tsx"),
  read("../src/pages/ImportSheet.tsx"),
  read("../src/appShared.ts"),
  read("../src/i18nV33.ts"),
  read("../src/i18n.ts")
]);

async function loadModule(source) {
  const javascript = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 }
  }).outputText;
  return import(`data:text/javascript,${encodeURIComponent(javascript)}`);
}
const counts = await loadModule(skillCounts);
const view = await loadModule(deliveryView);

const skill = (folderName, extra = {}) => ({
  id: `skill-${folderName}`, name: folderName, folderName, invocationName: folderName, description: "",
  relativePath: `github_sources/${folderName}`, enabled: true, source: "", tags: [], ...extra
});
const unit = (entryName, extra = {}) => ({
  unitId: "source-cns", kind: "source", sourceId: "source-cns", skillId: "", entryName,
  callableSkills: 1, libraryEnabled: true, libraryOnlyReason: "", ...extra
});

test("复制调用名 copies the parent entry the AI tools list, on the row and in the drawer", () => {
  // A root-skill pack stored as `cell_cns_figure--yrui-cmd`: the tools only know the hashed parent.
  const child = skill("cell_cns_figure--yrui-cmd", { name: "cell_cns_figure", invocationName: "cell-cns-figure-yrui-cmd-fcd6a858f2c9" });
  const row = { skill: null, skills: [child], ownedSkills: [child], unit: unit("cell-cns-figure-yrui-cmd-fcd6a858f2c9") };
  assert.equal(counts.rowCallName(row), "cell-cns-figure-yrui-cmd-fcd6a858f2c9");
  // Without a delivery unit the indexed parent entry decides, then the only skill.
  const parent = skill("nature-skills--yuan1z0825", { isRouterHub: true });
  const children = [skill("nature-data", { invocationName: "nature-skills--yuan1z0825 nature-data" }), skill("researchwrite")];
  assert.equal(counts.rowCallName({ skill: null, skills: children, ownedSkills: [parent, ...children], unit: null }), "nature-skills--yuan1z0825");
  assert.equal(counts.rowCallName({ skill: null, skills: [child], ownedSkills: [child], unit: null }), "cell-cns-figure-yrui-cmd-fcd6a858f2c9");
  // A prompt pack has no entry; a standalone skill is its own entry.
  assert.equal(counts.rowCallName({ skill: null, skills: [], ownedSkills: [], unit: unit("", { libraryOnlyReason: "prompt-only" }) }), "");
  const own = skill("my-skill");
  assert.equal(counts.rowCallName({ skill: own, skills: [own], ownedSkills: [own], unit: unit("my-skill", { kind: "standalone" }) }), "my-skill");

  // Row and drawer share the rule; the drawer no longer copies the single child's own name.
  assert.match(library, /const callName = rowCallName\(row\);/);
  assert.match(drawer, /const callName = rowCallName\(row\);/);
  assert.match(drawer, /copyTextToClipboard\(callName, t\("v33\.invocationCopied"\)\)/);
  assert.doesNotMatch(drawer, /skillInvocationName\(entry\)/);
  // Searching for the name the AI tool shows finds the skill.
  const search = appShared.slice(appShared.indexOf("export function skillMatchesSearch"), appShared.indexOf("export function sourceMatchesSearch"));
  assert.match(search, /skill\.invocationName,/);
});

test("an automatic summary is never shown as the user's own note", () => {
  assert.equal(counts.sourceManualNote({ note: "投稿前用", manualNote: true, metadataOrigin: "manual+readme" }), "投稿前用");
  // A category-only override still reports manual+ metadata, but the note is the summary.
  assert.equal(counts.sourceManualNote({ note: "Automatic summary", manualNote: false, metadataOrigin: "manual+readme" }), "");
  // Older snapshots without the flag keep the previous rule.
  assert.equal(counts.sourceManualNote({ note: " 旧备注 ", metadataOrigin: "manual+readme" }), "旧备注");
  assert.equal(counts.sourceManualNote({ note: "Automatic summary", metadataOrigin: "readme" }), "");
  assert.match(library, /if \(row\.source\) return sourceManualNote\(row\.source\);/);
});

test("an install sends only the category the user picked, never a guess", () => {
  const sheet = importSheet.slice(importSheet.indexOf("export function ImportSheet"), importSheet.indexOf("function ProbePreview"));
  assert.doesNotMatch(importSheet, /inferCategoryIds/);
  assert.ok(sheet.includes("categoryId: category || null"));
  assert.match(sheet, /function resetPackOptions\(\) \{[\s\S]*?setCategory\(""\);/);
  // "" is a real choice in the select: 自动识别, translated in every language.
  assert.ok(importSheet.includes('<option value="">{t("metadata.auto")}</option>'));
  assert.equal([...i18n.matchAll(/"metadata\.auto":/g)].length, 3);
});

test("继续添加 and a new address start with empty 更多选项; re-probing the same address keeps them", () => {
  const sheet = importSheet.slice(importSheet.indexOf("export function ImportSheet"), importSheet.indexOf("function ProbePreview"));
  const reset = sheet.slice(sheet.indexOf("function resetPackOptions()"), sheet.indexOf("function acceptProbe("));
  for (const setter of ['setName("")', 'setFolderId("")', 'setNewFolderName("")', 'setTags("")', 'setNote("")', "setMoreOpen(false)"]) {
    assert.ok(reset.includes(setter), setter);
  }
  const accept = sheet.slice(sheet.indexOf("function acceptProbe("), sheet.indexOf("async function pick("));
  assert.match(accept, /if \(value\.trim\(\) !== acceptedInputRef\.current\) \{\s*acceptedInputRef\.current = value\.trim\(\);\s*resetPackOptions\(\);/);
  assert.match(sheet, /acceptProbe\(result, value\);/);
  const addMore = sheet.slice(sheet.indexOf("installedRef.current = false;"), sheet.indexOf('{t("v33.addMore")}'));
  assert.match(addMore, /acceptedInputRef\.current = "";\s*resetPackOptions\(\);/);
});

test("the sheet closes by itself after an install unless touched afterwards", () => {
  const submit = importSheet.slice(importSheet.indexOf("async function submit("), importSheet.indexOf("const progressStage"));
  const reset = submit.indexOf("setTouched(false);");
  assert.ok(reset >= 0, "submit clears the touch made by the install click");
  assert.ok(reset < submit.indexOf('setPhase({ kind: "installing", probe })'));
  assert.match(importSheet, /if \(phase\.kind !== "done" \|\| touched\) return;/);
});

test("已停用 · 启用 turns a standalone skill back on through its own switch", () => {
  const onEnable = library.slice(library.indexOf("onEnable={() =>"), library.indexOf("onMove={() =>"));
  assert.match(onEnable, /item\.row\.source\s*\? void onSetLibraryEnabled\(item\.row\.source, true, false\)/);
  assert.match(onEnable, /item\.row\.skill \? void onSetChildEnabled\(item\.row\.skill, true\)/);
  assert.match(library, /t\(row\.source \? "v33\.packOffHint" : "v33\.skillOffHint"\)/);
  for (const block of ["export const v33en", "export const v33zh", "export const v33ko"]) {
    const start = i18nV33.indexOf(block);
    assert.ok(i18nV33.slice(start, i18nV33.indexOf("\n};", start)).includes('"v33.skillOffHint":'), block);
  }
});

test("a conflict line in the drawer keeps its switch instead of reopening the drawer", () => {
  assert.equal(view.drawerTargetControl("conflict"), "switch");
  for (const status of ["synced", "off", "pending", "removing", "takeover-off", "unsupported"]) {
    assert.equal(view.drawerTargetControl(status), "switch", status);
  }
  for (const status of ["error", "orphan", "blocked", "paused"]) {
    assert.equal(view.drawerTargetControl(status), "action", status);
  }
  // The library row's icon still opens the drawer for a conflict.
  assert.equal(view.targetIconView({ status: "conflict", conflict: null }).action, "open-drawer");
  assert.match(drawer, /drawerTargetControl\(target\.status\) === "action" \?/);
  assert.doesNotMatch(drawer, /target\.status === "conflict" \|\| target\.status === "orphan"/);
});
