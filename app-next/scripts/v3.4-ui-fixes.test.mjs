// v3.4 interface fixes that have no other test: errors that are seen, a search panel in reach,
// one language per sentence, and dead links that only ever lose the link.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";
import { readAppSourceSync } from "./app-source.mjs";

const read = async path => (await readFile(new URL(path, import.meta.url), "utf8")).replace(/\r\n/g, "\n");
const [shellCss, i18n, i18nV33, skillErrors, backend, config] = await Promise.all([
  read("../src/shell.css"),
  read("../src/i18n.ts"),
  read("../src/i18nV33.ts"),
  read("../src/skillErrors.ts"),
  read("../src-tauri/src/lib.rs"),
  read("../src-tauri/tauri.conf.json")
]);
const app = readAppSourceSync();
const body = (source, start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));
const { skillHubErrorText } = await import(`data:text/javascript,${encodeURIComponent(ts.transpileModule(skillErrors, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 }
}).outputText)}`);

test("an error is seen wherever the user is, with its reason", () => {
  // The banner keeps its place under the top bar (72px + its 14px offset); the search panel sits above it.
  const rule = selector => shellCss.match(new RegExp(`\\.v33 \\.${selector} \\{ position: sticky; top: (\\d+)px; z-index: (\\d+);`));
  const [banner, search] = [rule("status-banner"), rule("global-search-results")];
  assert.ok(banner && search);
  assert.ok(Number(banner[2]) < Number(search[2]) && Number(search[2]) <= 45, "search over banner, both under the top bar");
  // A drawer or dialog covers the banner, so the reason is also said in the toast, and nothing says less right after.
  const showError = body(app, "function showError(", "\n  }\n");
  assert.match(showError, /toastMessage\(skillHubErrorText\(normalized, t\), "error"\)/);
  assert.doesNotMatch(app, /showError\([^;]*\);\s*toastMessage\(/);
});

test("a click waits for background work instead of failing with a promise to go on", () => {
  for (const operation of ["本地索引刷新", "AI 工具检测刷新", "统一来源命名", "合并重复来源", "来源热度刷新"]) {
    assert.ok(backend.includes(`acquire_user_write_guard("${operation}")`), operation);
  }
  assert.match(i18nV33, /"err\.WRITE_BUSY": "另一项操作还在进行，请稍后再试。"/);
});

test("an internal error speaks the language of the page", () => {
  const say = general => (key => (key === "err.INTERNAL" ? general : key));
  const error = message => ({ code: "INTERNAL", message, detail: "", action: null, agentId: null, sourceId: null, path: null });
  assert.equal(skillHubErrorText(error("无法写入数据库。"), say("出错了。")), "无法写入数据库。");
  assert.equal(skillHubErrorText(error("无法写入数据库。"), say("Something went wrong.")), "Something went wrong.");
  assert.equal(skillHubErrorText(error("disk full"), say("Something went wrong.")), "disk full");
});

test("every text the fixes use exists in all three languages", () => {
  for (const key of [
    "sec.loading", "sec.notEnabled", "sec.otherVersionWaits", "v33.selectAllShown", "v33.moveManyTo",
    "v33.folderCreateAndMove", "v33.entry.dead-link", "v33.deadLinksRemove", "v33.deadLinksConfirm", "v33.dropOnlyFirst"
  ]) assert.equal(i18nV33.split(`"${key}":`).length, 4, key);
  // The home panels are gone, and so are their texts.
  for (const source of [i18n, i18nV33]) assert.doesNotMatch(source, /"(?:usage|audit)\./);
});

test("Escape drops a drag before the button is released", () => {
  const drag = body(app, "function startDrag(", "async function moveRows(");
  assert.match(drag, /addEventListener\("keydown", onKey, true\)/);
  assert.match(drag, /const cancel = \(\) => \{[\s\S]*?removeEventListener\("pointerup", up\);[\s\S]*?removeEventListener\("keydown", onKey, true\);/);
});

test("the window fits a 1080p laptop at 150 %", () => {
  const [window] = JSON.parse(config).app.windows;
  // 1080 / 1.5 minus the task bar (48) and the title bar (32).
  assert.ok(window.minHeight <= 640);
  assert.equal(window.preventOverflow, true);
});

test("a pack's details link to its GitHub repository, whatever form its address was saved in", async () => {
  const identity = ts.transpileModule(await read("../src/sourceIdentity.ts"), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText;
  const { githubRepository } = await import(`data:text/javascript,${encodeURIComponent(identity)}`);
  for (const url of ["https://github.com/owner/some.repo.git", "https://github.com/owner/some.repo/", "git@github.com:owner/some.repo.git", "ssh://git@github.com/owner/some.repo"]) {
    assert.deepEqual(githubRepository(url), { owner: "owner", repo: "some.repo" }, url);
  }
  for (const url of ["", "D:\\skills\\mine", "https://gitlab.com/owner/repo", "https://github.com.example.com/owner/repo"]) assert.equal(githubRepository(url), null, url);
  // The page may open only the addresses in its capability list, so the backend opens this one.
  assert.match(backend, /generate_handler!\[[\s\S]*\bopen_github_repository,/);
});
