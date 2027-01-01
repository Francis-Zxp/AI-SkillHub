// What the app says a skill is for, and that it matches what the parent entries say.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const [source, rust] = await Promise.all([
  readFile(new URL("../src/localizedDescriptions.ts", import.meta.url), "utf8"),
  readFile(new URL("../src-tauri/src/lib.rs", import.meta.url), "utf8")
]);
const javascript = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 }
}).outputText;
const { localizedSkillDescription } = await import(
  `data:text/javascript,${encodeURIComponent(javascript)}`
);

const say = (name, description, lang = "zh") =>
  localizedSkillDescription({ name, description }, lang);

test("a name says what a skill is and ends with it", () => {
  const long = "Preview a page and review the preferences it references.";
  assert.equal(say("design-taste-frontend", long), "界面设计：Preview a page and review the preferences it references");
  assert.equal(say("bgpt-paper-search", ""), "文献检索与综述");
  assert.equal(say("paper-framework-figure-studio-pro", ""), "科研绘图");
  assert.equal(say("code-review", ""), "代码工程");
  assert.equal(say("paper-review", ""), "论文审查");
  assert.equal(say("web-design-engineer", ""), "界面设计");
});

test("otherwise its first sentence does, and what comes first counts", () => {
  assert.equal(
    say("skills", "MinerU document extraction: convert PDFs and images."),
    "文档处理：MinerU document extraction: convert PDFs and images"
  );
  assert.equal(
    say("impeccable", "Use for frontend work, then check its security."),
    "界面设计：Use for frontend work, then check its security"
  );
  assert.equal(say("tool", "Helpers, e.g. for plotting results."), "科研绘图：Helpers, e.g. for plotting results");
  assert.equal(say("tool", "U.S. patents vs. their plots."), "科研绘图：U.S. patents vs. their plots");
});

test("a skill nothing describes keeps its author's words", () => {
  assert.equal(
    say("rdkit", "Cheminformatics toolkit\n  for molecules. Use for figures, papers and code review."),
    "Cheminformatics toolkit for molecules"
  );
  assert.equal(
    say("tool", "Build previews while doing scenarios with the latest decoded output."),
    "Build previews while doing scenarios with the latest decoded output"
  );
  assert.equal(say("csv-helper", "Reads CSV. Examples include security logs."), "Reads CSV");
  assert.equal(say("experimental-design", ""), "用于处理“experimental design”相关任务。");
  assert.equal(say("empty", "", "ko"), "“empty” 관련 작업을 처리합니다.");
  const clipped = say("long", "word ".repeat(100));
  assert.equal(Array.from(clipped).length, 161);
  assert.ok(clipped.endsWith("…"));
});

test("each language keeps what is already in it", () => {
  assert.equal(say("x", "Plots things.", "en"), "Plots things.");
  assert.equal(say("x", "用于润色。"), "用于润色。");
  assert.equal(say("figure-spec", "", "ko"), "연구 도표");
});

test("the app and the parent entries read the same table", () => {
  const list = text => [...text.matchAll(/"([^"]+)"/g)].map(match => match[1]);
  const inRust = [...rust.matchAll(/RouterCapability \{\s*label: "([^"]+)",\s*keywords: &\[([^\]]*)\]/g)]
    .map(match => ({ label: match[1], keywords: list(match[2]) }));
  const inApp = [...source.matchAll(/\{\s*zh: "([^"]+)",\s*ko: "[^"]+",\s*keywords: \[([^\]]*)\]/g)]
    .map(match => ({ label: match[1], keywords: list(match[2]) }));
  assert.equal(inRust.length, 13);
  assert.deepEqual(inApp, inRust);
});

test("the hand-written sentences are complete, short and different", async () => {
  const [zh, ko, en] = await Promise.all(["zh", "ko", "en"].map(async lang =>
    JSON.parse(await readFile(new URL(`../src/skillSummaries/${lang}.json`, import.meta.url), "utf8"))));
  const keys = table => Object.entries(table).flatMap(([pack, skills]) => Object.keys(skills).map(name => `${pack}/${name}`));
  assert.deepEqual(keys(ko), keys(zh));
  assert.ok(keys(en).every(key => keys(zh).includes(key)));
  assert.ok(Object.keys(zh).every(pack => pack === pack.toLowerCase() && pack.includes("--") && zh[pack][""]));
  const sentences = Object.values(zh).flatMap(skills => Object.values(skills));
  assert.equal(new Set(sentences).size, sentences.length);
  assert.deepEqual(sentences.filter(text => text.length > 38 || /用于|该技能|[。；]$/.test(text)), []);
  assert.deepEqual(Object.values(ko).flatMap(skills => Object.values(skills)).filter(text => text.length > 56), []);
});
