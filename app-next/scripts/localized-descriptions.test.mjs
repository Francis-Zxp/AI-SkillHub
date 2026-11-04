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
  assert.equal(say("design-taste-frontend", long), "用于界面设计、前端实现与体验优化。");
  assert.equal(say("bgpt-paper-search", ""), "用于文献检索、研究分析与综述整理。");
  assert.equal(say("paper-framework-figure-studio-pro", ""), "用于科研图表的规划、生成、编辑与质量优化。");
  assert.equal(say("code-review", ""), "用于代码实现、调试、测试与工程质量改进。");
  assert.equal(say("paper-review", ""), "用于论文评审、修改建议与审稿回复。");
  assert.equal(say("web-design-engineer", ""), "用于界面设计、前端实现与体验优化。");
});

test("otherwise its first sentence does, and what comes first counts", () => {
  assert.equal(
    say("skills", "MinerU document extraction: convert PDFs and images."),
    "用于文档解析、格式转换与内容提取。"
  );
  assert.equal(
    say("impeccable", "Use for frontend work, then check its security."),
    "用于界面设计、前端实现与体验优化。"
  );
  assert.equal(say("tool", "Helpers, e.g. for plotting results."), "用于科研图表的规划、生成、编辑与质量优化。");
  assert.equal(say("tool", "U.S. patents vs. their plots."), "用于科研图表的规划、生成、编辑与质量优化。");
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
  assert.equal(say("figure-spec", "", "ko"), "연구용 도표를 기획·생성·편집하고 품질을 개선합니다.");
});

test("the app and the parent entries read the same table", () => {
  const list = text => [...text.matchAll(/"([^"]+)"/g)].map(match => match[1]);
  const inRust = [
    ...rust.matchAll(/RouterCapability \{\s*label: "[^"]+",\s*summary: "([^"]+)",\s*keywords: &\[([^\]]*)\]/g)
  ].map(match => ({ summary: match[1], keywords: list(match[2]) }));
  const inApp = [
    ...source.matchAll(/\{\s*zh: "([^"]+)",\s*ko: "[^"]+",\s*keywords: \[([^\]]*)\]/g)
  ].map(match => ({ summary: match[1], keywords: list(match[2]) }));
  assert.equal(inRust.length, 13);
  assert.deepEqual(inApp, inRust);
});
