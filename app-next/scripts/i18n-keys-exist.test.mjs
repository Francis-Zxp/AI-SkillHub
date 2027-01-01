// A text whose key is missing shows the key itself ("v33.metricSkills") on screen.
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";

test("every text the interface asks for by name exists in all three languages", async () => {
  const root = new URL("../src/", import.meta.url);
  const files = (await readdir(root, { recursive: true })).filter(file => /\.tsx?$/.test(file));
  const texts = await Promise.all(files.map(async file => [file.replaceAll("\\", "/"), await readFile(new URL(file.replaceAll("\\", "/"), root), "utf8")]));
  const defined = new Map();
  for (const [, text] of texts) {
    for (const [, key] of text.matchAll(/^\s*"([a-zA-Z][\w-]*(?:\.[\w-]+)+)":/gm)) defined.set(key, (defined.get(key) ?? 0) + 1);
  }
  const groups = new Set([...defined.keys()].map(key => key.split(".")[0]));
  const missing = texts.flatMap(([file, text]) => [...text.matchAll(/"([a-zA-Z][\w-]*(?:\.[\w-]+)+)"(?!\s*:\s*["{])/g)]
    .filter(([, key]) => groups.has(key.split(".")[0]) && (defined.get(key) ?? 0) < 3)
    .map(([, key]) => `${file}: ${key}`));
  assert.ok(defined.size > 500);
  assert.deepEqual([...new Set(missing)], []);
});
