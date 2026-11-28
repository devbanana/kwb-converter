// Regression test against the real samples. samples/ is private and
// gitignored, so this test skips when it isn't present.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { convertKwb, toPlainText } from "../src/kwb.js";

const samples = fileURLToPath(new URL("../samples/", import.meta.url));
const files = existsSync(samples) ? readdirSync(samples).filter((f) => f.endsWith(".kwb")) : [];

if (files.length === 0) {
  test("real samples", { skip: "samples/ not present (private data, not in the repo)" }, () => {});
}

for (const file of files) {
  const expected = `${samples}expected/${file.replace(/\.kwb$/, ".txt")}`;
  test(`sample ${file}`, { skip: !existsSync(expected) && "no expected output yet" }, async () => {
    const result = await convertKwb(new Uint8Array(readFileSync(samples + file)));
    assert.equal(toPlainText(result), readFileSync(expected, "utf8"));
  });
}
