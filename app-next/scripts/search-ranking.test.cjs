// What the search box finds first (appShared.ts). Only this self-contained part of the file is run.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const ts = require("typescript");

const source = fs.readFileSync(path.join(__dirname, "../src/appShared.ts"), "utf8");
const part = source.slice(source.indexOf("export function normalizeSearch"), source.indexOf("export function skillSearchText"));
const exportsObject = {};
vm.runInNewContext(ts.transpileModule(`${part}\nexport { searchText };`, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2021 }
}).outputText, { exports: exportsObject });
const { searchRank, searchText } = exportsObject;

test("a name counts more than a mention, and the closer the name the better", () => {
  const exact = searchText(["pdf"], ["Read files."]);
  const starts = searchText(["pdf-tools"], []);
  const inside = searchText(["my-pdf"], []);
  const mention = searchText(["docx"], ["Also exports pdf."]);
  const ranks = [exact, starts, inside, mention].map(text => searchRank("pdf", text));
  assert.deepEqual(ranks, [...ranks].sort((a, b) => b - a));
  assert.equal(new Set(ranks).size, 4);
  assert.ok(ranks.at(-1) > 0);
});

test("what is on screen is found: Chinese sentences, names however they are written", () => {
  const skill = searchText(["nature-citation", undefined], ["给段落配参考文献", ["常用"]]);
  for (const query of ["参考文献", "常用", "Nature Citation", "nature_citation", "$nature-citation", "naturecitation", "段落 常用"]) {
    assert.ok(searchRank(query, skill) > 0, query);
  }
  for (const query of ["", "  ", "--", "海报", "nature 海报"]) assert.equal(searchRank(query, skill), 0, query);
});
