// The person's text goes into a prompt's placeholder once, literally, or at the end.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("../src/promptFill.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 }
}).outputText;
const { fillPrompt } = await import(`data:text/javascript,${encodeURIComponent(javascript)}`);

test("a single placeholder takes the text", () => {
  const filled = fillPrompt("# Input\n[在此处粘贴你的中文草稿]\n", "第一段");
  assert.deepEqual(filled, { text: "# Input\n第一段\n", replaced: true });
  assert.equal(fillPrompt("Rewrite: {input}", "x").text, "Rewrite: x");
  assert.equal(fillPrompt("Rewrite: {{ text }}", "x").text, "Rewrite: x");
});

test("special characters in the text stay as typed", () => {
  assert.equal(fillPrompt("[在此粘贴]", "价格 $& $1 ${x}").text, "价格 $& $1 ${x}");
});

test("no text leaves the prompt as it is", () => {
  assert.deepEqual(fillPrompt("[在此粘贴]", "  "), { text: "[在此粘贴]", replaced: false });
});

test("brackets that are not placeholders are not touched", () => {
  const prompt = "Cite as [12]. Use {\"key\": 1} and \cite{x}.";
  const filled = fillPrompt(prompt, "正文");
  assert.equal(filled.replaced, false);
  assert.equal(filled.text, `${prompt}\n\n正文`);
});

test("several placeholders are not guessed at", () => {
  const filled = fillPrompt("[在此粘贴摘要]\n[在此粘贴方法]", "内容");
  assert.equal(filled.replaced, false);
  assert.ok(filled.text.startsWith("[在此粘贴摘要]\n[在此粘贴方法]"));
  assert.ok(filled.text.endsWith("内容"));
});
