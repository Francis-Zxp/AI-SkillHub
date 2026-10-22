// v3.3.1 fixes for the app shell, home and settings (sweep findings 33-41): toasts above
// overlays, home rules that 归纳 needs, full screen and the 问题 list, update re-checks during a
// download, the "发现 {tool}" tile, toast tones over the glass, Settings deep links and the
// top-bar pickers.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const read = async path => (await readFile(new URL(path, import.meta.url), "utf8")).replace(/\r\n/g, "\n");
const [app, dashboard, settings, ui, switchers, appShared, i18nV33, styles, shellCss, liquidCss, homeCss, homeSceneCss, importCss, archipelago, universe] =
  await Promise.all([
    read("../src/App.tsx"),
    read("../src/pages/Dashboard.tsx"),
    read("../src/pages/Settings.tsx"),
    read("../src/components/ui.tsx"),
    read("../src/components/topbarSwitchers.tsx"),
    read("../src/appShared.ts"),
    read("../src/i18nV33.ts"),
    read("../src/styles.css"),
    read("../src/shell.css"),
    read("../src/liquid.css"),
    read("../src/pages/home.css"),
    read("../src/HomeScene.css"),
    read("../src/pages/import.css"),
    read("../src/SkillArchipelago.tsx"),
    read("../src/SkillUniverse.tsx")
  ]);

/** Source of a function declared inside App() (two-space indent) up to its closing brace. */
function appFunction(name) {
  const start = app.search(new RegExp(`\\n  (?:async )?function ${name}\\(`));
  assert.ok(start >= 0, `App.tsx declares ${name}`);
  const end = app.indexOf("\n  }\n", start + 1);
  return app.slice(start + 1, end + 4);
}

/** The declarations of one CSS rule whose selector text matches exactly. */
function cssRule(css, selector) {
  const index = css.indexOf(`${selector} {`);
  assert.ok(index >= 0, `rule ${selector}`);
  return css.slice(index, css.indexOf("}", index));
}

function zIndex(css, selector) {
  const value = cssRule(css, selector).match(/z-index:\s*(\d+)/);
  assert.ok(value, `${selector} sets a z-index`);
  return Number(value[1]);
}

/** [ids, classes/attributes/pseudo-classes, types] for the plain selectors used in these sheets. */
function specificity(selector) {
  let rest = selector;
  let best = [0, 0, 0];
  const add = (a, b) => a.map((value, index) => value + b[index]);
  rest = rest.replace(/:(?:is|not|where)\(([^()]*)\)/g, (whole, inner) => {
    if (whole.startsWith(":where")) return "";
    const max = inner.split(",").map(part => specificity(part.trim()))
      .reduce((top, next) => (next.join(".") > top.join(".") ? next : top), [0, 0, 0]);
    best = add(best, max);
    return "";
  });
  const ids = (rest.match(/#[\w-]+/g) ?? []).length;
  const classes = (rest.match(/\.[\w-]+|\[[^\]]*\]|:(?!:)[\w-]+/g) ?? []).length;
  const types = (rest.replace(/[.#:[][\w-]+(\])?/g, " ").match(/(^|[\s>+~])[a-z][\w-]*/gi) ?? []).length;
  return add(best, [ids, classes, types]);
}

const beats = (a, b) => a[0] !== b[0] ? a[0] > b[0] : a[1] !== b[1] ? a[1] > b[1] : a[2] > b[2];

test("finding 33: toasts render outside the workspace and above drawers, sheets and dialogs", () => {
  const workspace = app.slice(app.indexOf('<section className="workspace">'), app.indexOf("</section>\n\n      <Suspense fallback={null}>"));
  assert.ok(workspace.length > 0);
  assert.doesNotMatch(workspace, /className=\{`toast /, "the toast is no longer inside the workspace stacking context");
  const overlayRoot = app.indexOf('<div id="app-overlay-root" />');
  const toast = app.indexOf("<div className={`toast tone-${toast.tone} is-visible`} role=\"status\">");
  assert.ok(overlayRoot > 0 && toast > overlayRoot, "the toast is a direct child of <main>, after the overlay root");
  assert.ok(toast < app.indexOf("</main>"));

  const toastZ = zIndex(styles, ".toast");
  for (const [css, selector] of [[styles, ".drawer-backdrop"], [styles, ".drawer"], [importCss, ".sheet-layer"], [shellCss, ".dialog-layer"]]) {
    assert.ok(toastZ > zIndex(css, selector), `.toast (${toastZ}) paints above ${selector}`);
  }
  assert.match(cssRule(styles, ".toast"), /pointer-events:\s*none/, "the toast never blocks clicks on the overlay under it");
  // The placement effect still finds it anywhere in the document.
  assert.match(app, /document\.querySelector<HTMLElement>\("\.toast"\)/);
});

test("finding 34: rules every home mode needs load with the shell, not with the 3D scenes", () => {
  assert.match(app, /import "\.\/shell\.css";/);
  assert.match(archipelago, /import "\.\/HomeScene\.css";/);
  assert.match(universe, /import "\.\/HomeScene\.css";/);
  for (const selector of [".update-results-popover", ".operation-banner", ".global-search-results", ".status-banner", ".onboarding-screen"]) {
    assert.ok(!homeSceneCss.includes(selector), `${selector} is not styled only by the lazily loaded HomeScene.css`);
  }
  assert.match(cssRule(shellCss, ".update-results-popover"), /position: fixed;[^}]*padding: 16px/);
  assert.match(shellCss, /\.update-results-popover > button \{ display: block;/);
  assert.match(cssRule(shellCss, ".theme-family-atlas.page-dashboard .workspace-body > .operation-banner"), /position: absolute;[^}]*height: 4px;/);
  // margin: 0 comes first, then the rail offset (same specificity, so the order matters).
  const reset = shellCss.indexOf(".theme-family-atlas.page-dashboard .workspace-body > .operation-banner { position: absolute;");
  const offset = shellCss.indexOf(".theme-family-atlas.page-dashboard .workspace-body > .operation-banner { margin-left: calc(var(--home-rail) + 24px); }");
  assert.ok(reset >= 0 && offset > reset);
  assert.match(shellCss, /\.v33\.theme-family-atlas\.page-dashboard \.global-search-results,\n\.v33\.theme-family-atlas\.page-dashboard \.status-banner \{ margin-left: calc\(var\(--home-rail\) \+ 24px\); \}/);
  assert.match(shellCss, /\.v33\.theme-family-atlas\.page-dashboard \.onboarding-screen \{ padding: 96px 24px 40px calc\(var\(--home-rail\) \+ 24px\); \}/);
  // Full screen drops the rail offset after the default one is set.
  assert.ok(shellCss.indexOf(".dashboard-immersive.theme-family-atlas.page-dashboard { --home-rail: 0px; }") > shellCss.indexOf(".v33.theme-family-atlas.page-dashboard { --home-rail: var(--rail-w); }"));
  // The offsets beat styles.css's home margin whatever order the sheets load in.
  assert.ok(beats(specificity(".v33.theme-family-atlas.page-dashboard .global-search-results"), specificity(".theme-family-atlas.page-dashboard .global-search-results")));
});

test("finding 35: the 问题 metric leaves full screen so the popover under the top bar shows", () => {
  const handler = app.match(/onOpenProblems=\{\(\) => \{([\s\S]*?)\}\}/);
  assert.ok(handler, "onOpenProblems is a block handler");
  const leave = handler[1].indexOf("setDashboardImmersive(false);");
  const open = handler[1].indexOf("setProblemsOpen(true);");
  assert.ok(leave >= 0 && open > leave);
  // The popover still lives under the sync pill in the (full-screen-hidden) top bar.
  assert.match(styles, /\.dashboard-immersive \.topbar\s*\{[\s\S]*?opacity:\s*0[\s\S]*?pointer-events:\s*none/);
});

async function loadUpdateFlow() {
  const body = ["checkForAppUpdate", "runAppUpdateCheck", "installAppUpdate", "runAppUpdateInstall"].map(appFunction).join("\n");
  const names = [
    "updateDownloadActiveRef", "updateCheckInFlightRef", "updateInstallInFlightRef", "updateCheckStartedAtRef", "updateRetryTimerRef",
    "backgroundUpdateRetriesRef", "updateRef", "runtimeAvailable", "setAppUpdate", "initialAppUpdateState", "toastMessage", "t", "waitFor",
    "check", "UPDATE_CHECK_HEADERS", "clearStoredUpdateDiagnostic", "APP_VERSION", "classifyUpdateFailure", "persistUpdateDiagnostic",
    "relaunch", "window"
  ];
  const source = `export function create(env) {\n  const { ${names.join(", ")} } = env;\n${body}\n  return { checkForAppUpdate, installAppUpdate };\n}\n`;
  const javascript = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText;
  const { create } = await import(`data:text/javascript,${encodeURIComponent(javascript)}`);
  return () => {
    const deferred = () => {
      let resolve;
      let reject;
      const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; });
      return { promise, resolve, reject };
    };
    const env = {
      state: { phase: "available", progress: 0, version: "9.9.9" },
      phases: [],
      toasts: [],
      diagnostics: [],
      checks: [],
      timers: 0,
      makeUpdate(version) {
        const download = deferred();
        return { version, closed: 0, download, close() { this.closed += 1; return Promise.resolve(); }, downloadAndInstall(onEvent) { onEvent({ event: "Started", data: { contentLength: 100 } }); return download.promise; } };
      }
    };
    const ref = value => ({ current: value });
    const flow = create({
      updateDownloadActiveRef: ref(false),
      updateCheckInFlightRef: ref(null),
      updateInstallInFlightRef: ref(null),
      updateCheckStartedAtRef: ref(0),
      updateRetryTimerRef: ref(null),
      backgroundUpdateRetriesRef: ref(0),
      updateRef: (env.updateRef = ref(null)),
      runtimeAvailable: true,
      setAppUpdate(next) {
        env.state = typeof next === "function" ? next(env.state) : next;
        env.phases.push(env.state.phase);
      },
      initialAppUpdateState: () => ({ phase: "idle" }),
      toastMessage: (message, tone) => env.toasts.push(`${tone}:${message}`),
      t: key => key,
      waitFor: () => Promise.resolve(),
      check: () => {
        const pending = deferred();
        env.checks.push(pending);
        return pending.promise;
      },
      UPDATE_CHECK_HEADERS: {},
      clearStoredUpdateDiagnostic: () => undefined,
      APP_VERSION: "3.3.0",
      classifyUpdateFailure: () => "network",
      persistUpdateDiagnostic: value => env.diagnostics.push(value),
      relaunch: () => Promise.resolve(),
      window: {
        setTimeout: () => { env.timers += 1; return env.timers; },
        clearTimeout: () => undefined
      }
    });
    return { env, flow };
  };
}

const settle = () => new Promise(resolve => setImmediate(resolve));

test("finding 36: re-checks during an update download never replace the Update or flip the panel", async () => {
  const fresh = await loadUpdateFlow();

  // A silent check already running when 安装 is clicked resolves during the download.
  {
    const { env, flow } = fresh();
    const installing = env.makeUpdate("9.9.9");
    env.updateRef.current = installing;
    const background = flow.checkForAppUpdate(true);
    const install = flow.installAppUpdate();
    await settle();
    assert.equal(env.state.phase, "downloading");
    const other = env.makeUpdate("9.9.9");
    env.checks[0].resolve(other);
    await background;
    assert.equal(env.updateRef.current, installing, "the download keeps its Update");
    assert.equal(installing.closed, 0);
    assert.equal(other.closed, 1, "the re-check's own Update is released");
    assert.equal(env.state.phase, "downloading");
    assert.ok(!env.toasts.some(toast => toast.includes("update.availableToast")), "no false 'ready' toast mid-download");

    // Reconnect / window restore while downloading: no check at all.
    await flow.checkForAppUpdate(true);
    assert.equal(env.checks.length, 1);

    installing.download.resolve();
    await install;
    assert.equal(env.state.phase, "installing");
  }

  // A failing re-check during the download leaves no check error, diagnostic or retry timer.
  {
    const { env, flow } = fresh();
    const installing = env.makeUpdate("9.9.9");
    env.updateRef.current = installing;
    const background = flow.checkForAppUpdate(true);
    const install = flow.installAppUpdate();
    await settle();
    env.checks[0].reject(new Error("offline"));
    await background;
    assert.equal(env.state.phase, "downloading");
    assert.deepEqual(env.diagnostics, []);
    assert.equal(env.timers, 0);

    // After a failed download the guard is gone: checks run again.
    installing.download.reject(new Error("download failed"));
    await install;
    assert.equal(env.state.phase, "error");
    const again = flow.checkForAppUpdate(true);
    await settle();
    assert.equal(env.checks.length, 2);
    env.checks[1].resolve(null);
    await again;
    assert.equal(env.state.phase, "latest");
  }

  // 安装 without a found Update still uses its own check's result (that check runs under the install).
  {
    const { env, flow } = fresh();
    const install = flow.installAppUpdate();
    await settle();
    const found = env.makeUpdate("9.9.10");
    env.checks[0].resolve(found);
    await install;
    assert.equal(env.updateRef.current, found);
    assert.equal(env.state.phase, "available");
  }
});

test("finding 37: choosing 归纳 leaves full screen, and the summary card always clears the bottom bar", () => {
  const change = appFunction("changeHomeVisual");
  assert.match(change, /if \(next === "summary"\) setDashboardImmersive\(false\);/);
  assert.doesNotMatch(homeCss, /\.dashboard-immersive \.home-summary-scene/);
  assert.match(cssRule(homeCss, ".home-summary-scene"), /bottom: calc\(var\(--touchbar-reserve, 98px\) \+ 8px\);/);
  // The bottom bar stays on screen in full screen.
  assert.match(liquidCss, /main\.shell\.v33\.dashboard-immersive\.theme-family-atlas\.page-dashboard \.metric-grid\.atlas-touchbar \{/);
});

test("finding 38: the 发现 tile asks before taking over and can be dismissed", async () => {
  // The tile stays, and still hands its tool to App.
  assert.match(dashboard, /data-testid="home-discover-card"\s*onClick=\{\(\) => onTakeover\(discovered\[0\]\)\}/);
  assert.match(dashboard, /agent\.statusWord === "available" && !dismissedAgentIds\.includes\(agent\.id\)/);
  assert.doesNotMatch(dashboard, /readDismissedAgents|DISMISSED_AGENT_CARDS_KEY/, "App owns the dismissed list");
  // App confirms first, with the folder, the experimental warning and 不再提示.
  assert.match(app, /onTakeover=\{agent => void confirmDiscoveredTakeover\(agent\)\}/);
  const confirm = appFunction("confirmDiscoveredTakeover");
  assert.match(confirm, /await askConfirm\(\{/);
  assert.match(confirm, /displayPath\(agent\.skillsPath\)/);
  assert.match(confirm, /agent\.experimental \? t\("v33\.experimentalShort"\)/);
  assert.match(confirm, /aside: \{\s*label: t\("v33\.discoverHide"\),\s*testId: "home-discover-dismiss",\s*onSelect: \(\) => setDismissedAgentCards\(current => dismissAgentCards\(current, \[agent\.id\]\)\)/);
  assert.match(confirm, /if \(ok\) await setTakeover\(agent, true\);/);
  // A tool turned off on purpose is not offered again.
  assert.match(appFunction("setTakeover"), /if \(!enabled\) setDismissedAgentCards\(current => dismissAgentCards\(current, \[agent\.id, \.\.\.\(agent\.linkedAgentIds \?\? \[\]\)\]\)\);/);
  // The confirm dialog renders the optional third choice and closes like 取消.
  assert.match(ui, /aside\?: \{ label: string; onSelect: \(\) => void; testId\?: string \};/);
  assert.match(ui, /request\.aside\?\.onSelect\(\);\s*finish\(false\);/);
  assert.match(shellCss, /\.dialog-foot \.dialog-foot-aside \{ margin-right: auto; \}/);
  for (const key of ["v33.takeoverOnTitle", "v33.takeoverOnBody", "v33.takeoverOnBodyNoPath", "v33.discoverHide"]) {
    for (const block of ["export const v33en", "export const v33zh", "export const v33ko"]) {
      const start = i18nV33.indexOf(block);
      assert.ok(i18nV33.slice(start, i18nV33.indexOf("\n};", start)).includes(`"${key}":`), `${key} in ${block}`);
    }
  }

  // The stored list: deduplicated, capped, and the tile still hides for the session without storage.
  const start = appShared.indexOf("const DISMISSED_AGENT_CARDS_KEY");
  const end = appShared.indexOf("export function showUiToast");
  const javascript = ts.transpileModule(appShared.slice(start, end), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText;
  const store = new Map();
  globalThis.window = { localStorage: { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) } };
  try {
    const cards = await import(`data:text/javascript,${encodeURIComponent(javascript)}`);
    assert.deepEqual(cards.readDismissedAgentCards(), []);
    assert.deepEqual(cards.dismissAgentCards(["cursor"], ["cursor", "codex", "coze", ""]), ["cursor", "codex", "coze"]);
    assert.deepEqual(cards.readDismissedAgentCards(), ["cursor", "codex", "coze"]);
    const many = cards.dismissAgentCards([], Array.from({ length: 45 }, (_, index) => `tool-${index}`));
    assert.equal(many.length, 40);
    assert.equal(many.at(-1), "tool-44");
    store.set("ai-skillhub-dismissed-agent-cards", "{not json");
    assert.deepEqual(cards.readDismissedAgentCards(), []);
    globalThis.window.localStorage.setItem = () => { throw new Error("quota"); };
    assert.deepEqual(cards.dismissAgentCards([], ["gemini-cli"]), ["gemini-cli"]);
  } finally {
    delete globalThis.window;
  }
});

test("finding 39: error, warning and success toasts keep their tone over both glass materials", () => {
  const group = liquidCss.match(/main\.shell\.v33 :is\([^)]*\.toast[^)]*\) \{[^}]*background: var\(--lg-fill-strong\);/);
  assert.ok(group, "the toast is in the thick-glass group");
  const groupSelector = group[0].slice(0, group[0].indexOf(" {"));
  const toneSelector = "main.shell.v33 .toast:is(.tone-ok, .tone-error, .tone-warn)";
  const tone = cssRule(liquidCss, toneSelector);
  assert.ok(beats(specificity(toneSelector), specificity(groupSelector)), "tone rules win over the glass group");
  assert.match(tone, /background: linear-gradient\(135deg, color-mix\(in srgb, var\(--toast-tone\) 18%, var\(--lg-fill-strong\)\), var\(--lg-fill-strong\)\);/);
  assert.match(tone, /box-shadow: 0 0 0 1px color-mix\(in srgb, var\(--toast-tone\) 40%, transparent\), var\(--lg-rim\), var\(--lg-shadow-raised\);/);
  for (const [name, color] of [["ok", "success"], ["error", "danger"], ["warn", "warning"]]) {
    assert.match(liquidCss, new RegExp(`main\\.shell\\.v33 \\.toast\\.tone-${name} \\{ --toast-tone: var\\(--${color}\\); \\}`));
  }
});

test("finding 40: Settings deep links are used once and the paused-sync action opens 同步", () => {
  const navigate = appFunction("navigate");
  assert.match(navigate, /if \(key !== "settings"\) setSettingsFocus\(""\);/);
  assert.ok(navigate.indexOf("setSettingsFocus") < navigate.indexOf("setActive(key)"));
  // openSettings(section) sets the focus, then navigates to settings (which keeps it).
  assert.match(appFunction("openSettings"), /setSettingsFocus\(section \? `\$\{section\}:\$\{Date\.now\(\)\}` : ""\);\s*navigate\("settings"\);/);
  const errorAction = appFunction("runErrorAction");
  const pausedCase = errorAction.slice(errorAction.indexOf('case "open-settings":'), errorAction.indexOf('case "install-git":'));
  assert.match(pausedCase, /openSettings\("sync"\);\s*break;/, "the banner action for paused sync opens Settings → 同步");
  // App resets the page scroll after Settings' effect when both run in one commit: the
  // deep-link scroll runs in a later task, and its timers are cleaned up.
  const effect = settings.slice(settings.indexOf("useEffect(() => {\n    const section = focus.split"), settings.indexOf("}, [focus]);"));
  assert.match(effect, /const scroll = window\.setTimeout\(\(\) => element\.scrollIntoView\(\{ block: "start", behavior: "smooth" \}\), 0\);/);
  assert.match(effect, /window\.clearTimeout\(scroll\);\s*window\.clearTimeout\(timer\);\s*element\.classList\.remove\("flash"\);/);
  assert.match(app, /document\.scrollingElement\?\.scrollTo\(\{ top: 0, left: 0, behavior: "auto" \}\);/);
});

test("finding 41: opening one top-bar picker closes the other", () => {
  assert.doesNotMatch(switchers, /stopPropagation/, "trigger clicks reach the other picker's outside-click listener");
  assert.match(switchers, /onClick=\{\(\) => setOpen\(value => !value\)\}[\s\S]*onClick=\{\(\) => setOpen\(value => !value\)\}/);
  assert.match(switchers, /if \(target\?\.closest\?\.\(selector\)\) return;\s*close\(\);/);
  assert.match(switchers, /window\.addEventListener\("click", onPointer\);/);
  assert.match(switchers, /useOutsideClose\(open, "\.lang-switcher"/);
  assert.match(switchers, /useOutsideClose\(open, "\.theme-switcher"/);
});
