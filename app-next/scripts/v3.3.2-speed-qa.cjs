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
    page.setDefaultTimeout(600000);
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
