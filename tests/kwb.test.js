import { test } from "node:test";
import assert from "node:assert/strict";
import { parseKwb, detectCode, convertKwb, toPlainText } from "../src/kwb.js";
import { makeKwb, BODY_START } from "./helpers/make-kwb.js";

const END = "\x1a";

async function translate(braille, options) {
  const result = await convertKwb(makeKwb("", braille + "\r" + END), options);
  return result.paragraphs.map((p) => p.text);
}

// ---------- parsing ----------

test("parseKwb reads the title from the header", () => {
  const parsed = parseKwb(makeKwb(",MY ,NOTES", ",HELLO\r" + END));
  assert.equal(parsed.titleBraille, ",MY ,NOTES");
});

test("parseKwb splits paragraphs on hard returns and keeps indent and blank lines", () => {
  const body = "  ,! CAT SAT4\r  ,IT WAS\nHAPPY4\r\r,END4\r" + END;
  const parsed = parseKwb(makeKwb("", body));
  assert.deepEqual(parsed.paragraphs, [
    { braille: ",! CAT SAT4", indent: 2, blankBefore: false },
    { braille: ",IT WAS HAPPY4", indent: 2, blankBefore: false },
    { braille: ",END4", indent: 0, blankBefore: true },
  ]);
  assert.deepEqual(parsed.strayCodes, []);
});

test("parseKwb stops at the end-of-document byte", () => {
  const parsed = parseKwb(makeKwb("", ",HELLO\r" + END + ",IGNORED TEXT\r"));
  assert.deepEqual(parsed.paragraphs.map((p) => p.braille), [",HELLO"]);
});

test("parseKwb ignores blank lines at the start of the body", () => {
  const parsed = parseKwb(makeKwb("", "\r\r,HELLO\r" + END));
  assert.deepEqual(parsed.paragraphs, [{ braille: ",HELLO", indent: 0, blankBefore: false }]);
});

test("parseKwb reports unknown control bytes with their file offset", () => {
  const body = ",HELLO WORLD\x01 AGAIN\r" + END;
  const parsed = parseKwb(makeKwb("", body));
  assert.deepEqual(parsed.strayCodes, [{ offset: BODY_START + 12, byte: 0x01 }]);
  assert.equal(parsed.paragraphs[0].braille, ",HELLO WORLD AGAIN");
});

test("parseKwb throws a clear error for a file with no document text", () => {
  assert.throws(() => parseKwb(new Uint8Array(0x400)), /text/i);
  assert.throws(() => parseKwb(new Uint8Array(10)), Error);
});

// ---------- braille code detection ----------

test("detectCode picks EBAE for unspaced 'to'", () => {
  assert.equal(detectCode(",WE WENT 6! /ORE4"), "ebae");
});

test("detectCode picks EBAE for unspaced 'by'", () => {
  assert.equal(detectCode("GO 0! HOUSE"), "ebae");
});

test("detectCode picks EBAE for mid-word 'ble'", () => {
  assert.equal(detectCode("A T# AND CHAIR"), "ebae");
});

test("detectCode picks UEB when no EBAE-only signs appear", () => {
  assert.equal(detectCode(",HELLO 8WORLD0 ,! CAT SAT4"), "ueb");
});

test("detectCode does not treat an opening quote (8) as a marker", () => {
  assert.equal(detectCode("8HELLO0 SHE SAID"), "ueb");
});

// ---------- conversion ----------

test("convertKwb translates the title and paragraphs", async () => {
  const body = "  ,! CAT SAT4\r  ,IT WAS\nHAPPY4\r\r,END4\r" + END;
  const result = await convertKwb(makeKwb(",MY ,NOTES", body));
  assert.equal(result.title, "My Notes");
  assert.equal(result.code, "ueb");
  assert.deepEqual(result.paragraphs.map(({ text, indent, blankBefore }) => ({ text, indent, blankBefore })), [
    { text: "The cat sat.", indent: 2, blankBefore: false },
    { text: "It was happy.", indent: 2, blankBefore: false },
    { text: "End.", indent: 0, blankBefore: true },
  ]);
  assert.deepEqual(result.strayCodes, []);
});

test("convertKwb gives an empty title when the header has none", async () => {
  const result = await convertKwb(makeKwb("", ",HELLO\r" + END));
  assert.equal(result.title, "");
});

test("convertKwb passes through stray codes", async () => {
  const result = await convertKwb(makeKwb("", ",HELLO\x01\r" + END));
  assert.deepEqual(result.strayCodes, [{ offset: BODY_START + 6, byte: 0x01 }]);
});

test("convertKwb rejects a file with no document text", async () => {
  await assert.rejects(convertKwb(new Uint8Array(0x400)), /text/i);
});

test("braille ASCII symbols are mapped for liblouis (] is 'er')", async () => {
  assert.deepEqual(await translate(",H]E IS ! H\\SE4"), ["Here is the house."]);
});

test("all-caps words keep their capitals", async () => {
  assert.deepEqual(await translate(",,PM"), ["PM"]);
});

test("short form followed by period and closing quote", async () => {
  assert.deepEqual(await translate(",P40"), ["People.\""]);
});

test("quoted phrase", async () => {
  assert.deepEqual(await translate("8,AB ,=EIGN ,L&S & ,PEOPLE0"), ["\"About Foreign Lands and People\""]);
});

test("EBAE text is detected and translated with the EBAE table", async () => {
  const result = await convertKwb(makeKwb("", ",WE WENT 6! /ORE4\r" + END));
  assert.equal(result.code, "ebae");
  assert.equal(result.paragraphs[0].text, "We went to the store.");
});

test("the braille code can be overridden", async () => {
  const result = await convertKwb(makeKwb("", ",! CAT SAT4\r" + END), { code: "ebae" });
  assert.equal(result.code, "ebae");
  assert.equal(result.paragraphs[0].text, "The cat sat.");
});

// ---------- fix-up rules ----------

test("phone number keeps number mode across hyphens", async () => {
  assert.deepEqual(await translate(",CALL #EEE-ABC-DEFG TODAY4"), ["Call 555-123-4567 today."]);
});

test("letter-period abbreviations are letters and periods", async () => {
  assert.deepEqual(await translate("AT #H ,P4,M4"), ["at 8 P.M."]);
  assert.deepEqual(await translate(",A4,M4"), ["A.M."]);
});

test("email addresses are copied literally in lowercase", async () => {
  assert.deepEqual(await translate(",EMAIL ME AT JOHN@EXAMPLE.NET"), ["Email me at john@example.net"]);
});

test("web addresses are copied literally in lowercase", async () => {
  assert.deepEqual(await translate(",SEE WWW.EXAMPLE.ORG"), ["See www.example.org"]);
});

test("context is kept for the text around a literal token", async () => {
  assert.deepEqual(await translate(",! CAT SAT JOHN@EXAMPLE.NET ,! CAT SAT4"),
    ["The cat sat john@example.net The cat sat."]);
});

test("a fraction keeps number mode across the slash", async () => {
  assert.deepEqual(await translate("#A_/B CUP", { code: "ebae" }), ["1/2 cup"]);
  assert.deepEqual(await translate("#C_/#D CUP", { code: "ebae" }), ["3/4 cup"]);
  assert.deepEqual(await translate("#AB_/CD", { code: "ebae" }), ["12/34"]);
});

test("a mixed number is a whole number, a space, then a fraction", async () => {
  assert.deepEqual(await translate(",USE #B #A_/D CUPS SUG>4", { code: "ebae" }), ["Use 2 1/4 cups sugar."]);
});

test("a fraction inside parentheses", async () => {
  assert.deepEqual(await translate("7#A_/B AT A \"T7", { code: "ebae" }), ["(1/2 at a time)"]);
});

test("a slash between words is left alone", async () => {
  assert.deepEqual(await translate("TEA &_/OR COFFEE", { code: "ebae" }), ["tea and/or coffee"]);
});

// Old US braille (EBAE) let "a", "and", "for", "of", "the" and "with" be
// written with no space between them, e.g. "with a" as )A.
test("EBAE joined words: with a, with the", async () => {
  assert.deepEqual(await translate(",STIR )A SPOON4", { code: "ebae" }), ["Stir with a spoon."]);
  assert.deepEqual(await translate(",STIR )! SPOON4", { code: "ebae" }), ["Stir with the spoon."]);
});

test("EBAE joined words: and a, and the", async () => {
  assert.deepEqual(await translate("A CAT &A DOG", { code: "ebae" }), ["a cat and a dog"]);
  assert.deepEqual(await translate("! CAT &! DOG", { code: "ebae" }), ["the cat and the dog"]);
});

test("EBAE joined words: for the, of the, of a, for a", async () => {
  assert.deepEqual(await translate("WAIT =! BUS", { code: "ebae" }), ["wait for the bus"]);
  assert.deepEqual(await translate("TOP (! HILL", { code: "ebae" }), ["top of the hill"]);
  assert.deepEqual(await translate("CUP (A TEA", { code: "ebae" }), ["cup of a tea"]);
  assert.deepEqual(await translate("ROOM =A BED", { code: "ebae" }), ["room for a bed"]);
});

test("EBAE joined words: three in a row", async () => {
  assert.deepEqual(await translate("BREAD &)! JAM", { code: "ebae" }), ["bread and with the jam"]);
});

test("EBAE joined words keep a capital and trailing punctuation", async () => {
  assert.deepEqual(await translate(",)A SMILE4", { code: "ebae" }), ["With a smile."]);
  assert.deepEqual(await translate("BREAD &A4", { code: "ebae" }), ["bread and a."]);
});

test("EBAE joined words: to the, into the, by the", async () => {
  assert.deepEqual(await translate("G 6! DOOR", { code: "ebae" }), ["go to the door"]);
  assert.deepEqual(await translate("G 96! ROOM", { code: "ebae" }), ["go into the room"]);
  assert.deepEqual(await translate("SAT 0! FIRE", { code: "ebae" }), ["sat by the fire"]);
});

test("the same signs inside ordinary words are not split", async () => {
  assert.deepEqual(await translate("A =K &! SPOON", { code: "ebae" }), ["a fork and the spoon"]);
  assert.deepEqual(await translate("!N !Y H !M", { code: "ebae" }), ["then they have them"]);
  assert.deepEqual(await translate("S& (F ! ROAD", { code: "ebae" }), ["sand off the road"]);
});

// ---------- plain text output ----------

test("toPlainText writes one paragraph per line, blank lines kept, indent dropped", async () => {
  const body = "  ,! CAT SAT4\r  ,IT WAS\nHAPPY4\r\r,END4\r" + END;
  const result = await convertKwb(makeKwb(",MY ,NOTES", body));
  assert.equal(toPlainText(result), "The cat sat.\nIt was happy.\n\nEnd.\n");
});
