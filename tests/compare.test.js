// Dual-table check: every conversion is also translated with the other
// braille code, and paragraphs that come out differently are reported.
import { test } from "node:test";
import assert from "node:assert/strict";
import { convertKwb } from "../src/kwb.js";
import { makeKwb } from "./helpers/make-kwb.js";

const END = "\x1a";

test("a document that reads the same in both codes reports no differences", async () => {
  const result = await convertKwb(makeKwb("", ",! CAT SAT4\r,IT WAS HAPPY4\r" + END));
  assert.equal(result.code, "ueb");
  assert.deepEqual(result.comparison, { code: "ebae", differences: [] });
});

test("paragraphs that differ between the codes are listed with both readings", async () => {
  const result = await convertKwb(makeKwb("", ",! CAT SAT4\r,WE WENT 6! /ORE4\r" + END));
  assert.equal(result.code, "ebae");
  assert.deepEqual(result.comparison, {
    code: "ueb",
    differences: [{ index: 1, text: "We went to the store.", otherText: "We went !the store." }],
  });
});

test("with a code override, the comparison uses the code that was not picked", async () => {
  const result = await convertKwb(makeKwb("", ",WE WENT 6! /ORE4\r" + END), { code: "ueb" });
  assert.equal(result.code, "ueb");
  assert.equal(result.paragraphs[0].text, "We went !the store.");
  assert.deepEqual(result.comparison, {
    code: "ebae",
    differences: [{ index: 0, text: "We went !the store.", otherText: "We went to the store." }],
  });
});
