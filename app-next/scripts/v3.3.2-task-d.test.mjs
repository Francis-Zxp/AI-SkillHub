import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const read = path => readFileSync(new URL("../src/" + path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const js = source => ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
const between = (source, start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));

test("D3 save and restore accept only source addresses, and erase old unsafe drafts", () => {
  const source = between(read("pages/ImportSheet.tsx"), "function readDraft", "/** The AI tools");
  const storage = new Map();
  const localStorage = { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) };
  const { readDraft, writeDraft } = Function("window", "DRAFT_KEY", "redactSecrets", "looksLikeMcpConfig",
    js(source) + "\nreturn { readDraft, writeDraft };")({ localStorage }, "draft", s => s, () => false);
  for (const input of ["owner/repo", "https://github.com/o/r/tree/main/skills/pdf", "C:\\My Skills\\pack.zip", "/tmp/my pack"]) {
    writeDraft(input);
    assert.equal(readDraft(), input);
  }
  for (const input of ['{"mcp":{"servers":{"a":{"headers":{"Authorization":"Bearer opaque"}}}}}', "arbitrary text",
    "https://user:pass@github.com/o/r", "https://github.com/o/r?token=opaque", "owner/repo\n", "C:\\pack\nsecret",
    "owner/repo".padEnd(2048) + "\nsecret"]) {
    writeDraft(input);
    assert.equal(storage.size, 0);
    storage.set("draft", input);
    assert.equal(readDraft(), "");
    assert.equal(storage.size, 0);
  }
});

test("D5 built-in removal uses library-only menu and confirmation copy in all languages", () => {
  for (const file of ["mcp/McpMatrix.tsx", "mcp/McpEditDrawer.tsx"]) assert.ok(read(file).includes("mcp.row.removeLibraryOnly"), file);
  const copy = read("mcpManagementI18n.ts");
  for (const key of ["mcp.row.removeLibraryOnly", "mcp.confirm.remove-library-only.title", "mcp.confirm.remove-library-only.body"]) {
    assert.equal(copy.split('"' + key + '"').length - 1, 3);
  }
});

test("D8 typing invalidates in-flight work before debounce and gates both ways to submit", async () => {
  const sheet = read("mcp/McpAddSheet.tsx");
  const schedule = between(sheet, "function schedulePaste", "function resetChoices");
  const order = ["parseSeq.current += 1", "setParsed(null)", "if (!text.trim()", "window.setTimeout"];
  let offset = -1;
  for (const term of order) { const next = schedule.indexOf(term); assert.ok(next > offset, term); offset = next; }
  assert.ok(sheet.includes("parsed?.text === pasteText"));
  assert.ok(sheet.includes("if (pastePending || submitting) return;"));
  assert.ok(sheet.includes("disabled={submitting || pastePending"));

  const pending = new Map();
  const parseSeq = { current: 0 };
  let parsed, timer;
  const handlers = Function("parseSeq", "parseTimer", "window", "looksLikeGithub", "setParsing",
    "setParsed", "setChoices", "setPasteError", "mcpApi", "resetChoices", "setManualOpen",
    js(schedule + between(sheet, "async function runParse", "async function runGithub"))
      + "\nreturn { schedulePaste, runParse };")(
    parseSeq, { current: null }, { clearTimeout() {}, setTimeout(fn) { timer = fn; return 1; } },
    () => false, () => {}, value => { parsed = value; }, () => {}, () => {},
    { parsePaste: text => new Promise(resolve => pending.set(text, resolve)) }, () => {}, () => {}
  );
  const late = handlers.runParse("A");
  handlers.schedulePaste("B");
  pending.get("A")({ candidates: ["old"] });
  await late;
  assert.equal(parsed, null);
  timer();
  pending.get("B")({ candidates: ["new"] });
  await Promise.resolve();
  assert.deepEqual(parsed, { text: "B", result: { candidates: ["new"] } });
});

test("D9 toast replays the failed cell's original scope and desired state", () => {
  const page = between(read("mcp/McpPage.tsx"), "const retryable", "const changedSomething");
  assert.ok(page.includes("failed.retryCells"));
  assert.ok(page.includes("retry.enabled") && page.includes("retry.placement"));
  assert.ok(!page.includes("latestSnapshot.current"));
});

test("D10 runtime index reload reads full governance while startup keeps its lean read", () => {
  const app = read("App.tsx");
  assert.ok(app.includes('startup: mode === "startup"'));
  assert.ok(app.includes('await loadSnapshot("startup")'));
  const rust = readFileSync(new URL("../src-tauri/src/lib.rs", import.meta.url), "utf8");
  const command = between(rust, "async fn load_indexed_snapshot", "fn get_startup_load_path");
  assert.ok(command.includes("load_indexed_snapshot_blocking") && command.includes("load_startup_indexed_snapshot_blocking"));
});

test("D12 a source's added count alone never claims successful delivery", () => {
  const panel = read("SourceUpdatePanel.tsx");
  assert.ok(!panel.includes('rt("run.reloadHint")'));
  assert.ok(panel.includes('rt("run.sourceAdded", { n: summary.addedSkills })'));
  assert.equal(read("sourceUpdateRun.ts").split('"run.sourceAdded":').length - 1, 3);
});

test("D13 hidden sleep deadline also puts a still-loading world to sleep", () => {
  const scene = read("SkillArchipelago.tsx");
  const callback = between(scene, "const sleeping = world.current;", "const view = sleeping.view();");
  let asleep = false;
  Function("world", "setAsleep", js(callback))({ current: null }, value => { asleep = value; });
  assert.equal(asleep, true);
  assert.ok(/if \(cancelled\) \{\s*created\.dispose\(\)/.test(scene));
});

test("D14 IME keys are left to the editor in search, palette, import and forms", () => {
  const helper = read("keyboard.ts");
  const fn = Function(js(between(helper, "export function isImeComposing", "\n}").replace("export ", "") + "\n}") + "\nreturn isImeComposing;")();
  for (const [event, expected] of [[{ isComposing: true }, true], [{ keyCode: 229 }, true], [{ keyCode: 13 }, false]]) assert.equal(fn(event), expected);
  for (const file of ["pages/PromptPalette.tsx", "App.tsx", "pages/ImportSheet.tsx"]) {
    assert.ok(read(file).includes("if (isImeComposing(event.nativeEvent)) return;"), file);
  }
  for (const file of ["pages/SkillDrawer.tsx", "mcp/McpDiscover.tsx"]) assert.ok(read(file).includes("useImeFormGuard"), file);
  const guard = Function("useRef", "isImeComposing",
    js(helper.slice(helper.indexOf("export function useImeFormGuard")).replace("export ", ""))
      + "\nreturn useImeFormGuard();")(initial => ({ current: initial }), fn);
  for (const nativeEvent of [{ isComposing: true }, { keyCode: 229 }, { keyCode: 13 }]) {
    let blocked = false;
    guard.onKeyDownCapture({ key: "Enter", nativeEvent });
    guard.onSubmitCapture({ preventDefault() { blocked = true; }, stopPropagation() {} });
    assert.equal(blocked, fn(nativeEvent));
    guard.onKeyUpCapture();
    guard.onSubmitCapture({ preventDefault() { assert.fail("later submit must work"); } });
  }
});

test("D15 star-map cache and empty model are stable across hover renders", () => {
  const scene = read("SkillUniverse.tsx");
  assert.ok(scene.includes("useState(readUniverseModelCache)"));
  assert.ok(!scene.includes("?? emptyUniverseModel()"));
  assert.ok(scene.includes("useMemo(() => snapshot ? buildUniverseModel(snapshot)"));
});
