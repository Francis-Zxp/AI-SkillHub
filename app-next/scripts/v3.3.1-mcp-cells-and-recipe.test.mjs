// v3.3.1 MCP page fixes (sweep findings #14–#22): a retry re-applies the library's desired state,
// a missing key opens the key editor, saving a key keeps unsaved edits, arrow keys move in the
// narrow card layout, write failures read in the UI language, "keep the current files" has its own
// words, a confirmation never waits for a snapshot, and the Origin card never dead-ends on
// "check again". Pure rules run against src/mcp/mcpLogic.ts with the real zh/en/ko dictionaries;
// component wiring is checked on the sources, as in scripts/v3.3-mcp-contract.test.mjs.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { cellErrorText, cellIntent, historyLabel, issueText, outcomeToast } from "../src/mcp/mcpLogic.ts";

const read = path => readFile(new URL(`../${path}`, import.meta.url), "utf8").then(text => text.replace(/\r\n/g, "\n"));
const [i18n, page, matrix, drawer, card, preview, types, library] = await Promise.all([
  read("src/mcpManagementI18n.ts"),
  read("src/mcp/McpPage.tsx"),
  read("src/mcp/McpMatrix.tsx"),
  read("src/mcp/McpEditDrawer.tsx"),
  read("src/McpRecipeCard.tsx"),
  read("src/mcpPreview.ts"),
  read("src/mcp/mcpTypes.ts"),
  read("src-tauri/src/mcp_library.rs")
]);

const LANGS = ["zh", "en", "ko"];
const HAN = /[一-鿿]/;

/** One `const <lang>: Dictionary = { … }` block, quoted or bare keys. */
function dictionary(source, name) {
  const start = source.indexOf(`const ${name}: Dictionary = {`);
  const end = source.indexOf("\n};", start);
  assert.ok(start >= 0 && end > start, `${name} dictionary`);
  const map = new Map();
  for (const match of source.slice(start, end).matchAll(/^\s*"?([\w.-]+)"?:\s*"((?:[^"\\]|\\.)*)"/gm)) map.set(match[1], JSON.parse(`"${match[2]}"`));
  return map;
}

const translator = map => (key, vars = {}) => {
  let text = map.get(key) ?? key;
  for (const [name, value] of Object.entries(vars)) text = text.split(`{${name}}`).join(String(value));
  return text;
};
const tr = Object.fromEntries(LANGS.map(lang => [lang, translator(dictionary(i18n, lang))]));

const cell = extra => ({
  clientId: "cursor", state: "off", presentInFile: false, disabledInFile: false, desiredEnabled: false,
  outOfDate: false, windowsFixAvailable: false, projectCount: 0, ...extra
});

test("#14 a retry re-applies the library's desired state, never the opposite of the file", () => {
  const failed = cell({ state: "error", reason: "write-failed", presentInFile: true });
  // A failed edit, key change, resync or overwrite of a server that is on: the old entry is still
  // in the file. Before the fix this click turned the server off.
  assert.deepEqual(cellIntent({ ...failed, desiredEnabled: true }), { kind: "retry", enabled: true });
  // A failed disable: the entry is still there and the library wants it off.
  assert.deepEqual(cellIntent({ ...failed, desiredEnabled: false }), { kind: "retry", enabled: false });
  // A failed enable: nothing in the file yet.
  assert.deepEqual(cellIntent({ ...failed, presentInFile: false, desiredEnabled: true }), { kind: "retry", enabled: true });
  // Codex keeps a disabled entry; the library wants it on again.
  assert.deepEqual(cellIntent({ ...failed, clientId: "codex", disabledInFile: true, desiredEnabled: true }), { kind: "retry", enabled: true });
  // The backend sends the desired state on every cell (mcp_library_tests: per_client_failure_is_isolated).
  assert.match(types, /desiredEnabled: boolean;/);
  assert.match(library, /desired_enabled: bool,/);
  assert.match(library, /desired_enabled: enabled,/);
  // The issue strip's 重试 and the toast's "重试 {client}" use the same desired state.
  assert.match(page, /const intent = cellIntent\(cell\);\s*if \(intent\.kind === "toggle" \|\| intent\.kind === "retry"\) void setCell\(row\.id, issue\.clientId, intent\.enabled\);/);
  assert.ok(page.includes("retry.serverId, retry.clientId, retry.enabled, retry.allowInline, retry.placement"));
  // The browser preview mock follows the same rule.
  assert.match(preview, /desiredEnabled: value\.desiredEnabled \?\?/);
  assert.match(preview, /value\.desiredEnabled = enabled;/);
});

test("#15 the Origin card offers the runtime switch when origin is on everywhere with another Python", () => {
  const primary = card.slice(card.indexOf("const primary"), card.indexOf("const nextText"));
  const switchAt = primary.indexOf('id: "switch-runtime"');
  assert.ok(switchAt > 0 && switchAt < primary.indexOf('id: "recheck"'), "the switch comes before the 重新检测 fallback");
  assert.match(primary, /if \(needsRuntimeSwitch\(status\)\) return \{ id: "switch-runtime", label: rt\("switchRuntime"\), run: \(\) => switchRuntime\(status\) \};/);
  assert.match(card, /function needsRuntimeSwitch\(current: RecipeStatus\) \{\s*return current\.nextStep === "connect" && Boolean\(originRow\) && connectedIds\.length > 0 && notConnected\.length === 0 && Boolean\(current\.runtimePython\);/);
  // The switch reads the stored origin: another Python is replaced only after the card's plain "yes".
  const switchRuntime = card.slice(card.indexOf("async function switchRuntime("), card.indexOf("async function verify("));
  assert.match(switchRuntime, /await mcpApi\.getServer\(originRow\.id\)/);
  assert.match(switchRuntime, /if \(!matchesRecipe\(stored, current\.runtimePython\)\) setReplaceAsk\(current\);\s*else await verify\(\);/);
  assert.doesNotMatch(switchRuntime, /onAdd|onEnable/);
  // Replacing writes to the tools origin is already on in, so it works with nothing left to tick.
  const connect = card.slice(card.indexOf("async function connect("), card.indexOf("async function installAndConnect("));
  assert.match(connect, /const targets = replace \? Array\.from\(new Set\(\[\.\.\.selected, \.\.\.connectedIds\]\)\) : selected;/);
  assert.match(connect, /if \(targets\.length === 0\) \{\s*setError\(rt\("chooseHost"\)\);/);
  assert.match(connect, /onAdd\(\{ candidates: \[candidate\], clientIds: targets \} as McpAddRequest\)/);
  assert.match(connect, /outcome = await onEnable\(originRow\.id, selected\);/);
  assert.match(card, /onClick=\{\(\) => void connect\(replaceAsk, true\)\}/);
  // An install that ends in the same state goes to the switch instead of verify only.
  assert.match(card, /else if \(needsRuntimeSwitch\(installed\)\) await switchRuntime\(installed\);/);
  // The next-step line no longer asks to tick tools that cannot be ticked.
  assert.match(card, /needsRuntimeSwitch\(status\) \? rt\("next\.switch-runtime"\)/);
  assert.match(card, /<strong>\{rt\("nextLabel"\)\}<\/strong> \{nextText\}/);
  for (const lang of LANGS) {
    const dict = dictionary(card, lang);
    for (const key of ["switchRuntime", "next.switch-runtime"]) assert.ok(dict.get(key), `${lang} misses ${key}`);
  }
});

test("#16 a missing-key cell opens the key editor, and a write that cannot happen says why", () => {
  const blocked = cell({ clientId: "claude-desktop", state: "blocked" });
  assert.deepEqual(cellIntent({ ...blocked, reason: "missing-secret" }), { kind: "fill-secret" });
  assert.deepEqual(cellIntent({ ...blocked, reason: "missing-secret", presentInFile: true, desiredEnabled: true }), { kind: "fill-secret" });
  assert.deepEqual(cellIntent({ ...blocked, reason: "needs-inline-consent" }), { kind: "consent" });
  // Matrix cells and edit-drawer chips both reach the page's onCell.
  assert.match(page, /else if \(intent\.kind === "fill-secret"\) openKeyEditor\(row\.id\);/);
  assert.match(drawer, /props\.onCell\(row, client, cell\)/);
  // After the consent dialog (or from a stale cell) the backend names a missing key instead of a
  // silent "nothing-selected"; the page opens the key editor. Any other no-op gets a toast.
  assert.match(types, /reason: "already-in-state" \| "nothing-selected" \| "missing-secret"/);
  assert.match(library, /CellDecision::Skip\("missing-secret"\) => \{?\s*return Ok\(McpWriteOutcome::noop\("missing-secret"\)\)/);
  const setCell = page.slice(page.indexOf("async function setCell("), page.indexOf("async function undo("));
  assert.match(setCell, /if \(result\.status === "done" && result\.outcome\.kind === "noop"\) \{/);
  assert.match(setCell, /result\.outcome\.reason === "missing-secret"\) \{\s*pushToast\(\{ tone: "warn", text: previewSuffix\(t\("mcp\.toast\.missingSecret", \{ client \}\)\), actions: \[\] \}\);\s*openKeyEditor\(serverId\);/);
  assert.match(setCell, /pushToast\(\{ tone: "info", text: previewSuffix\(t\("mcp\.toast\.noop\.cell", \{ client \}\)\), actions: \[\] \}\);/);
  assert.match(page, /void setCell\(target\.row\.id, target\.clientId, true, true\);/);
  // An open drawer moves focus to the key again on every request.
  assert.match(page, /function openKeyEditor\(serverId: string, focus: EditFocus = "secret"\)/);
  assert.match(page, /setEditing\(\{ serverId, focus, focusKey: keyFocus\.current \}\)/);
  assert.match(page, /focusKey=\{editing\.focusKey\}/);
  assert.match(drawer, /\}, \[focus, focusKey, detail\]\);/);
  for (const lang of LANGS) {
    for (const key of ["mcp.toast.missingSecret", "mcp.toast.noop.cell"]) {
      const text = tr[lang](key, { client: "Claude Desktop" });
      assert.notEqual(text, key, `${lang} misses ${key}`);
      assert.match(text, /Claude Desktop/);
    }
  }
});

test("#17 saving a key keeps unsaved edits in the edit drawer", () => {
  const saveSecret = drawer.slice(drawer.indexOf("async function saveSecret("), drawer.indexOf("function requestClose("));
  assert.match(saveSecret, /await load\("", true\);/);
  assert.doesNotMatch(saveSecret, /await load\(\);/);
  const load = drawer.slice(drawer.indexOf("async function load("), drawer.indexOf("useEffect(", drawer.indexOf("async function load(")));
  // Decided on the edit state when the reload resolves; the inputs stay editable meanwhile.
  assert.match(drawer, /editState\.current = \{ form, initialKey, newSecrets, removed \};/);
  assert.match(load, /const current = editState\.current;/);
  assert.match(load, /const editing = Boolean\(current\.form && \(formKey\(current\.form\) !== current\.initialKey \|\| current\.newSecrets\.length > 0 \|\| current\.removed\.length > 0\)\);/);
  assert.match(load, /if \(keepEdits && editing && nextKey === current\.initialKey\) \{/);
  // Key status and revision always refresh, so the next 保存 is not a false revision conflict.
  assert.ok(load.indexOf("setDetail(next);") >= 0 && load.indexOf("setDetail(next);") < load.indexOf("if (keepEdits && editing"));
  // A stored change under the edits is never overwritten unseen: the form reloads with the notice.
  assert.match(load, /setNotice\(keepEdits && editing \? t\("mcp\.err\.revision-conflict"\) : reasonNotice\);/);
  // The revision-conflict reload after 保存 is unchanged.
  assert.match(drawer, /outcome\.error\.code === "revision-conflict"\) await load\(t\("mcp\.err\.revision-conflict"\)\)/);
});

test("#18 arrow keys move focus in the narrow card layout too", () => {
  assert.match(matrix, /const focusAfter = useRef<\{ r: number; c: number; root: HTMLElement \} \| null>\(null\);/);
  assert.match(matrix, /focusAfter\.current = \{ \.\.\.next, root: event\.currentTarget \};/);
  assert.match(matrix, /target\.root\.querySelector<HTMLElement>\(`\[data-r="\$\{target\.r\}"\]\[data-c="\$\{target\.c\}"\]`\)\?\.focus\(\);/);
  assert.doesNotMatch(matrix, /bodyRef\.current\?\.querySelector/);
  // Both layouts send keys to the same handler; the table keeps bodyRef as the windowing anchor.
  assert.match(matrix, /<ul className="mcp-cards" onKeyDown=\{onGridKey\}>/);
  assert.match(matrix, /<tbody onKeyDown=\{onGridKey\} ref=\{bodyRef\}>/);
  // ArrowDown stops at the last card shown before "show more".
  assert.match(matrix, /const lastRow = \(narrow \? Math\.min\(rows\.length, cardLimit\) : rows\.length\) - 1;/);
  assert.match(matrix, /event\.key === "ArrowDown"\) next = \{ r: Math\.min\(lastRow, r \+ 1\), c \};/);
});

test("#19 write failures read in the UI language in the issue strip and the cell tooltip", () => {
  const failed = cell({ state: "error", reason: "write-failed", presentInFile: true, desiredEnabled: true, errorCode: "config-changed", errorMessage: "Cursor 正在改写自己的配置，没有写入。" });
  const clients = [{ id: "cursor", label: "Cursor" }];
  const snapshot = cells => ({ clients, servers: [{ id: "s1", name: "memory", cells }] });
  const issue = { id: "i1", kind: "write-failed", clientId: "cursor", serverId: "s1", action: "retry" };
  for (const lang of ["en", "ko"]) {
    const t = tr[lang];
    assert.equal(cellErrorText(failed, t, clients), t("mcp.err.config-changed", { client: "Cursor" }));
    assert.doesNotMatch(issueText(issue, snapshot([failed]), t), HAN);
    // "engine" carries only a zh detail: en/ko show the translated sentence.
    assert.equal(cellErrorText({ ...failed, errorCode: "engine" }, t, clients), t("mcp.err.engine"));
    // A code without copy never falls back to the zh message either.
    assert.equal(cellErrorText({ ...failed, errorCode: "some-new-code" }, t, clients), t("mcp.err.engine"));
    // Without a code no zh text leaks; the issue says the reason is unknown.
    assert.equal(cellErrorText({ ...failed, errorCode: undefined }, t, clients), "");
    assert.ok(issueText(issue, snapshot([{ ...failed, errorCode: undefined }]), t).includes(t("mcp.issue.reasonUnknown")));
  }
  // zh keeps the backend's exact detail where it adds something.
  assert.equal(cellErrorText({ ...failed, errorCode: "engine", errorMessage: "写入后读回不一致" }, tr.zh, clients), "写入后读回不一致");
  assert.equal(cellErrorText(failed, tr.zh, clients), tr.zh("mcp.err.config-changed", { client: "Cursor" }));
  // Wiring: the tooltip uses the same helper; the backend and the preview send the code.
  assert.match(matrix, /const reason = cellErrorText\(cell, t, \[client\]\);/);
  assert.doesNotMatch(matrix, /cell\.errorMessage/);
  assert.match(types, /errorCode\?: McpErrorCode;/);
  assert.match(library, /cell\.error_code = Some\(row\.last_error_code\.clone\(\)\);/);
  assert.match(preview, /errorCode: value\.errorCode,/);
});

test("#20 keeping the files after an interrupted write has its own toast and history line", () => {
  const summary = { kind: "resolve", serverNames: [], clientIds: [], failedClientIds: [], envVarNames: [] };
  const outcome = { kind: "done", operationId: "op", undoToken: null, generation: 3, summary, results: [] };
  const entry = { operationId: "op", at: "2026-10-20T10:00:00Z", ...summary, partial: false, undoAvailable: false };
  for (const lang of LANGS) {
    const t = tr[lang];
    const toast = outcomeToast(outcome, t);
    assert.equal(toast.tone, "ok");
    assert.equal(toast.text, t("mcp.toast.resolve.noClient"));
    assert.equal(historyLabel(entry, t), t("mcp.history.resolve.noClient"));
    for (const text of [toast.text, historyLabel(entry, t)]) {
      assert.doesNotMatch(text, /[{}]|mcp\./, `${lang}: ${text}`);
      assert.doesNotMatch(text, /\s{2}/, `${lang}: blanks in "${text}"`);
    }
  }
  // A changed-outside resolve still names its server and tool.
  const named = {
    ...outcome,
    summary: { ...summary, serverNames: ["memory"], clientIds: ["cursor"] },
    results: [{ clientId: "cursor", scope: "user", serverIds: ["s1"], status: "written", restartHint: false }]
  };
  assert.equal(outcomeToast(named, tr.zh).text, tr.zh("mcp.toast.resolve", { servers: "memory", clients: "Cursor" }));
  assert.match(page, /mcpApi\.resolveStuck\(\{ snapshotId: stuck\.snapshotId, action: "keep-current" \}\)/);
});

test("#21 a confirmation is shown even while the list failed to load", () => {
  assert.match(page, /\{confirm && \(\s*<McpConfirmDialog\s+clients=\{snapshot\?\.clients \?\? \[\]\}/);
  assert.doesNotMatch(page, /confirm && snapshot &&/);
  // 撤销 in the history drawer always asks first, and the drawer opens without a snapshot.
  assert.match(page, /\{historyOpen && \(\s*<McpHistoryDrawer\s+clients=\{snapshot\?\.clients \?\? \[\]\}/);
});

test("#22 the Origin card tells its two check buttons apart by action, in every language", () => {
  assert.match(card, /\{status && primary\.id !== "recheck" && \(/);
  assert.doesNotMatch(card, /primary\.label !== rt\(/);
  const dictionaries = Object.fromEntries(LANGS.map(lang => [lang, dictionary(card, lang)]));
  for (const lang of LANGS) {
    const dict = dictionaries[lang];
    assert.notEqual(dict.get("verifyAgain"), dict.get("recheck"), `${lang}: verifyAgain and recheck read the same`);
    assert.deepEqual([...dict.keys()].sort(), [...dictionaries.zh.keys()].sort(), `${lang} recipe keys`);
  }
  // The ko next steps still point at the recheck button by its label.
  assert.ok(dictionaries.ko.get("next.install-origin").includes(`“${dictionaries.ko.get("recheck")}”`));
});
