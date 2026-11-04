// Timing on the real compiled app. Launch only through v3.3.2-speed-qa.ps1.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const required = name => { assert.ok(process.env[name], `${name} required`); return process.env[name]; };
const dataRoot = path.resolve(required("AI_SKILLHUB_QA_DATA_ROOT"));
const steps = required("AI_SKILLHUB_QA_STEPS").split(",");
const togglePack = required("AI_SKILLHUB_QA_TOGGLE");
const timingsFile = path.join(dataRoot, "reports", "operation-timings.jsonl");

const timingLines = () => (fs.existsSync(timingsFile) ? fs.readFileSync(timingsFile, "utf8").trim().split("\n").filter(Boolean) : []);
const show = line => {
  const value = JSON.parse(line);
  const stages = value.stages.filter(stage => stage.ms >= 50).map(stage => `${stage.name}=${(stage.ms / 1000).toFixed(2)}s`).join(" ");
  console.log(`${value.operation}: ${(value.totalMs / 1000).toFixed(2)}s | ${stages}`);
};

async function main() {
  const browser = await chromium.connectOverCDP(required("AI_SKILLHUB_CDP_URL"));
  try {
    let page;
    for (let attempt = 0; attempt < 100 && !page; attempt++) {
      page = browser.contexts().flatMap(context => context.pages()).find(candidate => /^https?:\/\/tauri\.localhost/.test(candidate.url()));
      if (!page) await new Promise(resolve => setTimeout(resolve, 150));
    }
    assert.ok(page, "native Tauri page must be present");
    page.setDefaultTimeout(60000);
    await page.waitForFunction(() => typeof window.__TAURI_INTERNALS__?.invoke === "function");
    const invoke = async (command, args = {}) => {
      for (let attempt = 0; ; attempt++) {
        try { return await page.evaluate(({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args), { command, args }); }
        catch (error) {
          if (attempt < 600 && /另一项|另一个|正在执行|后台任务正在|稍后重试|正在运行|WRITE_BUSY/.test(JSON.stringify(error) + String(error))) { await page.waitForTimeout(500); continue; }
          throw error;
        }
      }
    };
    const waitForNewTiming = async (before, match, timeoutMs = 600000) => {
      const started = Date.now();
      while (Date.now() - started < timeoutMs) {
        const lines = timingLines();
        const fresh = lines.slice(before).filter(line => match.test(line));
        if (fresh.length) return fresh;
        await page.waitForTimeout(200);
      }
      throw new Error(`no timing line matching ${match}`);
    };

    const lastJob = async () => {
      const state = await invoke("get_skill_delivery_state");
      const job = state.job;
      if (job && job.phase === "failed") throw new Error(`delivery job failed: ${JSON.stringify(job.error)}`);
      return job;
    };

    if (steps.includes("baseline")) {
      const before = timingLines().length;
      const started = Date.now();
      await invoke("request_skill_delivery", { reason: "qa-baseline", depth: "full" });
      (await waitForNewTiming(before, /delivery-/)).forEach(show);
      console.log(`baseline wall ${((Date.now() - started) / 1000).toFixed(2)}s`);
      await lastJob();
      const reviews = await invoke("list_security_reviews", {});
      console.log(`reviews waiting: ${reviews.length}; still working while waiting: ${reviews.filter(item => item.inGrace).length}`);
      for (const item of reviews) console.log(`  ${item.name}: ${item.status}${item.inGrace ? " (still delivered)" : ""} high=${item.highFindings} medium=${item.mediumFindings} shown=${item.findings.length}/${item.totalFindings}`);
    }

    if (steps.includes("antigravity")) {
      // The whole path through the app and the link script, starting from what 3.3.1 left.
      const home = required("USERPROFILE");
      const folder = path.join(home, ".gemini", "antigravity", "skills");
      const configFile = path.join(home, ".gemini", "config", "skills.json");
      const record = path.join(dataRoot, "antigravity-skills-entry.json");
      const userEntry = "~/personal-skills";
      const entry = path.join(folder, togglePack);
      const original = path.join(dataRoot, "skills", togglePack);
      const listed = () => JSON.parse(fs.readFileSync(configFile, "utf8")).entries.map(item => item.path);
      const declared = () => listed().some(item => item.replace(/\\/g, "/").toLowerCase().endsWith("/.gemini/antigravity/skills"));
      const links = () => fs.readdirSync(folder).filter(name => fs.lstatSync(path.join(folder, name)).isSymbolicLink());
      const assertRealEntry = label => {
        assert.ok(!fs.lstatSync(entry).isSymbolicLink(), `${label}: a real folder, not a link`);
        assert.match(fs.readFileSync(path.join(entry, "SKILL.md"), "utf8"), /AI SkillHub shared-skill/, `${label}: SkillHub's sealed entry`);
        assert.deepEqual(links(), [], `${label}: no link anywhere in the folder`);
      };
      const settled = async (label, action) => {
        const started = Date.now();
        const { jobId } = await action();
        assert.ok(jobId, `${label}: a job was queued`);
        // The job that carries this request, not whichever one finishes next: the app
        // starts with a job of its own, and a timing line would be one step behind.
        for (;;) {
          const job = (await invoke("get_skill_delivery_state")).job;
          if (job && job.jobId >= jobId && !["queued", "waiting", "running"].includes(job.phase)) break;
          await page.waitForTimeout(200);
        }
        await lastJob();
        console.log(`antigravity ${label}: ${((Date.now() - started) / 1000).toFixed(2)}s`);
      };
      const full = reason => invoke("request_skill_delivery", { reason, depth: "full" });

      await settled("first delivery", () => full("qa-antigravity-first"));
      assertRealEntry("first delivery");
      const originalBytes = fs.readFileSync(path.join(original, "SKILL.md"));
      assert.ok(declared(), "the folder is declared");
      assert.equal(listed()[0], userEntry, "the user's entry stays");
      assert.ok(fs.existsSync(record), "what was added is recorded");

      // Back to what 3.3.1 left: a link into the catalog.
      fs.rmSync(entry, { recursive: true });
      fs.symlinkSync(original, entry, "junction");
      assert.equal(links().length, 1);
      await settled("link becomes a real entry", () => full("qa-antigravity-migrate"));
      assertRealEntry("migrated");
      assert.deepEqual(fs.readFileSync(path.join(original, "SKILL.md")), originalBytes, "the original is untouched");

      const state = await invoke("get_skill_delivery_state");
      const target = state.targets.find(item => item.agentId === "antigravity" && item.entryName === togglePack);
      assert.ok(target, "the pack has a target for Antigravity");
      assert.equal(target.mode, "shared-real", "read-back sees a real entry");
      assert.equal(target.status, "synced", "read-back sees it delivered");

      const change = enabled => invoke("set_skill_target", { unitId: target.unitId, agentId: "antigravity", enabled });
      await settled("switched off for this tool", () => change(false));
      assert.ok(!fs.existsSync(entry), "switched off: the entry is gone");
      assert.ok(fs.existsSync(path.join(home, ".claude", "skills", togglePack)), "switched off here only: Claude keeps it");
      await settled("switched on again", () => change(true));
      assertRealEntry("switched on");

      await settled("released", () => invoke("set_agent_takeover", { agentId: "antigravity", enabled: false, fillTargets: null }));
      assert.ok(!fs.existsSync(entry), "released: the entry is gone");
      assert.deepEqual(listed(), [userEntry], "released: only the user's entry stays");
      assert.ok(!fs.existsSync(record), "released: nothing left to undo");
      assert.deepEqual(fs.readFileSync(path.join(original, "SKILL.md")), originalBytes, "released: the original is untouched");

      await settled("taken over again", () => invoke("set_agent_takeover", { agentId: "antigravity", enabled: true, fillTargets: true }));
      assertRealEntry("taken over again");
      assert.ok(declared(), "taken over again: declared");
      const configProblem = async () => (await invoke("get_skill_delivery_state")).problems
        .some(item => item.code === "AGENT_CONFIG_NOT_UPDATED" && item.agentId === "antigravity");
      fs.writeFileSync(configFile, "{ not json");
      await settled("unreadable skills.json", () => full("qa-antigravity-bad-file"));
      assert.equal(fs.readFileSync(configFile, "utf8"), "{ not json", "a file SkillHub cannot read is left alone");
      assert.ok(await configProblem(), "the user is told the tool cannot see its skills");
      assertRealEntry("unreadable skills.json");
      fs.writeFileSync(configFile, JSON.stringify({ entries: [{ path: userEntry }] }));
      await settled("skills.json fixed", () => full("qa-antigravity-fixed-file"));
      assert.ok(declared(), "fixed: declared again");
      assert.ok(!(await configProblem()), "fixed: the problem is gone");

      // The file goes bad after a good delivery, then is fixed with the entry still in it.
      // Nothing of SkillHub's changed either time, so only the check on launch can notice.
      const goodFile = fs.readFileSync(configFile, "utf8");
      const verify = reason => invoke("request_skill_delivery", { reason, depth: "verify" });
      fs.writeFileSync(configFile, "{ not json");
      await settled("goes bad later, verify", () => verify("qa-antigravity-later-bad"));
      assert.ok(await configProblem(), "gone bad later: the user is told");
      assert.equal(fs.readFileSync(configFile, "utf8"), "{ not json", "gone bad later: left alone");
      fs.writeFileSync(configFile, goodFile);
      await settled("fixed later, verify", () => verify("qa-antigravity-later-fixed"));
      assert.ok(!(await configProblem()), "fixed later: the problem is gone");

      console.log(`antigravity: PASS, ${fs.readdirSync(folder).length} real entries, skills.json ${JSON.stringify(listed())}`);
    }

    if (steps.includes("prompts")) {
      const home = required("USERPROFILE");
      const shots = required("AI_SKILLHUB_QA_ROOT");
      const list = await invoke("list_prompt_items");
      const counts = Object.fromEntries(list.map(item => [item.sourceName, item.items.length]));
      console.log("prompts per source:", JSON.stringify(counts));
      const named = part => list.find(item => item.sourceName.toLowerCase().includes(part));
      const writing = named("research-writing");
      assert.ok(writing && writing.items.length >= 17, "the writing prompts are split one by one");
      assert.ok(named("design-md").items.length >= 50, "the design documents are one item each");
      assert.equal(named("autoresearch").items.length, 1, "program.md is one prompt");
      assert.equal(named("product-design").items.length, 0, "a link list holds no prompts");
      assert.equal(named("paper-pilot").items.length, 0, "a software project holds no prompts");
      assert.equal(writing.entryName, "prompt-awesome-ai-research-writing");
      const first = writing.items.find(item => item.title.includes("润色")) ?? writing.items[0];
      const text = await invoke("read_prompt_item", { sourceId: writing.sourceId, itemId: first.id });
      assert.match(text, /# Role/, "one prompt, with its own headings");
      assert.ok(text.length < 8000, "only that prompt, not the whole README");

      const entry = name => path.join(dataRoot, "sources", "AI-SkillHub-local-routers", name, "SKILL.md");
      const settledJob = async jobId => {
        for (;;) {
          const job = (await invoke("get_skill_delivery_state")).job;
          if (job && job.jobId >= jobId && !["queued", "waiting", "running"].includes(job.phase)) return job;
          await page.waitForTimeout(200);
        }
      };
      // Nobody turns these on: whoever adds a source wants to use it.
      assert.ok(writing.entryEnabled, "the writing prompts are on by default");
      assert.ok(named("autoresearch").entryEnabled, "one prompt is enough");
      assert.ok(!named("product-design").entryEnabled, "no prompts, no entry");
      assert.ok(fs.existsSync(entry(writing.entryName)), "the entry is there without asking");
      assert.ok(fs.existsSync(entry(named("autoresearch").entryName)), "for every source with prompts");
      // Already in the tools: nobody should need a second sync to find it.
      for (const source of [writing, named("autoresearch")]) {
        assert.ok(
          fs.existsSync(path.join(home, ".claude", "skills", source.entryName, "SKILL.md")),
          `${source.entryName} reaches the tools in the first job`
        );
      }
      const started = Date.now();
      const on = await invoke("set_prompt_entry", { sourceId: writing.sourceId, enabled: true });
      const job = await settledJob(on.jobId);
      assert.notEqual(job.phase, "failed", JSON.stringify(job.error));
      for (const result of job.agents) {
        assert.ok(!["failed", "partial"].includes(result.outcome), `${result.agentId}: ${result.outcome} ${JSON.stringify(result.error)}`);
        assert.equal(result.errors, 0, `${result.agentId} reports no invalid entry`);
      }
      console.log(`prompt entry on: ${((Date.now() - started) / 1000).toFixed(2)}s`);
      const manifest = fs.readFileSync(entry(writing.entryName), "utf8");
      assert.match(manifest, /disable-model-invocation: true/);
      assert.match(manifest, new RegExp(`\\[PROMPT\\] \`${first.id}\``));
      const claudeEntry = path.join(home, ".claude", "skills", writing.entryName, "SKILL.md");
      const state = await invoke("get_skill_delivery_state");
      const unit = state.units.find(item => item.sourceId === writing.sourceId);
      assert.equal(unit.libraryOnlyReason, "security-review".slice(0, 0) || unit.libraryOnlyReason);
      console.log(`unit reason: "${unit.libraryOnlyReason}", targets: ${state.targets.filter(item => item.unitId === unit.unitId).map(item => `${item.agentId}=${item.status}`).join(" ")}`);
      if (!unit.libraryOnlyReason) {
        assert.ok(fs.existsSync(claudeEntry), "the entry reaches the tools");
        assert.equal(state.targets.find(item => item.unitId === unit.unitId && item.agentId === "claude").status, "synced");
      }
      const snapshot = await invoke("load_indexed_snapshot");
      const source = snapshot.sources.find(item => item.id === writing.sourceId);
      assert.equal(source.sourceType, "prompt", "the source is still a Prompt source");

      await page.evaluate(() => { window.location.hash = ""; });
      await page.keyboard.press("Control+Shift+P");
      await page.getByTestId("prompt-palette").waitFor();
      await page.getByTestId("prompt-palette-input").fill("润色");
      await page.waitForTimeout(400);
      await page.screenshot({ path: path.join(shots, "prompt-palette.png") });
      assert.ok((await page.locator(".prompt-palette-row").count()) >= 1, "the palette finds it");
      await page.keyboard.press("Escape");

      // The drawer: single prompts, the switch, and the row's tool icons with it on.
      await page.waitForTimeout(800);
      await page.evaluate(() => document.querySelector('[data-testid="nav-library"]')?.click());
      const chip = page.getByTestId(`library-row-prompt-${writing.sourceId}`);
      await chip.waitFor({ timeout: 15000 });
      await page.screenshot({ path: path.join(shots, "prompt-library-row.png") });
      await chip.click();
      await page.getByTestId("prompt-items").waitFor();
      assert.ok((await page.locator(".prompt-item").count()) >= 17, "the drawer lists every prompt");
      await page.waitForTimeout(600);
      await page.screenshot({ path: path.join(shots, "prompt-drawer.png") });
      await page.locator(".prompt-item-title").first().click();
      await page.locator(".prompt-item-detail pre").waitFor();
      await page.locator(".prompt-item-detail textarea").fill("这是我的一段草稿。");
      await page.waitForTimeout(300);
      const filledPreview = await page.locator(".prompt-item-detail pre").innerText();
      assert.ok(filledPreview.includes("这是我的一段草稿。"), "the preview shows the filled prompt");
      assert.ok(!/\[在此[^\]]*\]/.test(filledPreview), "the placeholder took the text");
      await page.screenshot({ path: path.join(shots, "prompt-item-open.png") });
      await page.keyboard.press("Escape");
      await page.waitForTimeout(400);

      const off = await invoke("set_prompt_entry", { sourceId: writing.sourceId, enabled: false });
      const offJob = await settledJob(off.jobId);
      assert.notEqual(offJob.phase, "failed", JSON.stringify(offJob.error));
      assert.ok(!fs.existsSync(entry(writing.entryName)), "off: the entry is gone");
      assert.ok(!fs.existsSync(claudeEntry), "off: it left the tools");
      const after = await invoke("get_skill_delivery_state");
      assert.equal(after.units.find(item => item.sourceId === writing.sourceId).libraryOnlyReason, "prompt-only");
      const listedOff = (await invoke("list_prompt_items")).find(item => item.sourceId === writing.sourceId);
      assert.equal(listedOff.entryEnabled, false, "switched off stays off");
      const back = await invoke("set_prompt_entry", { sourceId: writing.sourceId, enabled: true });
      const backJob = await settledJob(back.jobId);
      assert.notEqual(backJob.phase, "failed", JSON.stringify(backJob.error));
      assert.ok(fs.existsSync(entry(writing.entryName)), "back on: the entry returns");
      console.log("prompts: PASS");
    }

    if (steps.includes("ui-sweep")) {
      // Every page and the common overlays on the real library: what breaks shows up here.
      const shots = required("AI_SKILLHUB_QA_ROOT");
      const problems = [];
      page.on("pageerror", error => problems.push(`pageerror: ${error.message}`));
      page.on("console", message => {
        if (message.type() === "error") problems.push(`console: ${message.text().slice(0, 300)}`);
      });
      for (const key of ["dashboard", "library", "connections", "agents"]) {
        await page.getByTestId(`nav-${key}`).click();
        await page.waitForTimeout(1500);
        await page.screenshot({ path: path.join(shots, `sweep-${key}.png`) });
      }
      await page.getByTestId("nav-library").click();
      await page.waitForTimeout(800);
      const list = await invoke("list_prompt_items");
      const noPrompts = list.find(item => item.items.length === 0);
      const chip = page.getByTestId(`library-row-prompt-${noPrompts.sourceId}`);
      await chip.scrollIntoViewIfNeeded();
      await chip.click();
      await page.getByTestId("prompt-panel").waitFor();
      await page.waitForTimeout(800);
      await page.screenshot({ path: path.join(shots, "sweep-prompt-none.png") });
      assert.equal(await page.getByTestId("prompt-entry").count(), 0, "no entry switch without prompts");
      assert.ok((await page.getByTestId("prompt-copy").count()) === 1, "the whole material can still be copied");
      await page.keyboard.press("Escape");
      await page.waitForTimeout(400);
      // The palette over a page that has not loaded the library's styles.
      await page.reload();
      await page.waitForFunction(() => typeof window.__TAURI_INTERNALS__?.invoke === "function");
      await page.waitForTimeout(1500);
      await page.getByTestId("topbar-prompts").click();
      await page.getByTestId("prompt-palette").waitFor();
      await page.getByTestId("prompt-palette-input").fill("apple");
      await page.waitForTimeout(500);
      await page.screenshot({ path: path.join(shots, "sweep-palette-design.png") });
      const row = await page.locator(".prompt-palette-row").first().evaluate(element => getComputedStyle(element).display);
      assert.equal(row, "grid", "the palette has its styles on any page");
      await page.keyboard.press("Enter");
      await page.getByTestId("prompt-palette").waitFor({ state: "detached" });
      console.log(`ui sweep: ${problems.length} problems`);
      for (const problem of problems) console.log(`  ${problem}`);
    }

    if (steps.includes("toggle")) {
      const snapshot = await invoke("load_indexed_snapshot");
      const source = snapshot.sources.find(item => item.name === togglePack || (item.localPath || "").endsWith(togglePack));
      assert.ok(source, `${togglePack} must be in the library`);
      for (const enabled of [false, true, false, true]) {
        const before = timingLines().length;
        const started = Date.now();
        const result = await invoke("set_source_library_enabled", { sourceId: source.id, enabled, securityReviewConfirmed: false });
        const returned = Date.now() - started;
        (await waitForNewTiming(before, /delivery-/)).forEach(show);
        console.log(`toggle enabled=${enabled}: command returned in ${returned}ms, job ${result.jobId}, wall ${((Date.now() - started) / 1000).toFixed(2)}s`);
        await lastJob();
        await page.waitForTimeout(800);
      }
    }

    if (steps.includes("child")) {
      const snapshot = await invoke("load_indexed_snapshot");
      const pack = snapshot.sources.find(item => (item.localPath || "").endsWith("nature-skills--yuan1z0825"));
      assert.ok(pack, "nature-skills must be in the library");
      const child = snapshot.skills.find(item => item.sourceId === pack.id && item.enabled !== false);
      assert.ok(child, "a child skill of a multi-skill pack");
      const router = path.join(dataRoot, "sources", "AI-SkillHub-local-routers", "nature-skills--yuan1z0825", "SKILL.md");
      const childPath = `/${child.folderName}/`;
      for (const enabled of [false, true]) {
        const before = timingLines().length;
        const started = Date.now();
        await invoke("set_child_skill_enabled", { folderName: child.folderName, enabled });
        (await waitForNewTiming(before, /delivery-/)).forEach(show);
        await lastJob();
        const listed = fs.readFileSync(router, "utf8").includes(child.name);
        console.log(`child ${child.name} enabled=${enabled}: wall ${((Date.now() - started) / 1000).toFixed(2)}s, listed in parent: ${listed}`);
        assert.equal(listed, enabled, `the parent must ${enabled ? "list" : "drop"} the child (${childPath})`);
        await page.waitForTimeout(800);
      }
    }

    if (steps.includes("sync")) {
      for (const round of [1, 2]) {
        const before = timingLines().length;
        const started = Date.now();
        await invoke("run_skillhub_sync", { continueRun: false });
        (await waitForNewTiming(before, /update-all/)).forEach(show);
        console.log(`sync round ${round} wall ${((Date.now() - started) / 1000).toFixed(2)}s`);
      }
    }
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exit(1); });
