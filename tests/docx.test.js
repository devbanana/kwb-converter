// Word output. The .docx is a zip; we open it and check the XML inside.
import { test } from "node:test";
import assert from "node:assert/strict";
import JSZip from "jszip";
import { convertKwb } from "../src/kwb.js";
import { toDocx } from "../src/docx.js";
import { makeKwb } from "./helpers/make-kwb.js";

const END = "\x1a";
const BODY = "  ,! CAT SAT4\r  ,IT WAS\nHAPPY4\r\r,END4\r" + END;

async function openDocx(title, body) {
  const bytes = await toDocx(await convertKwb(makeKwb(title, body)));
  assert.ok(bytes instanceof Uint8Array, "toDocx should resolve to a Uint8Array");
  const zip = await JSZip.loadAsync(bytes);
  const read = async (name) => {
    const file = zip.file(name);
    assert.ok(file, `${name} should exist in the .docx`);
    return file.async("string");
  };
  return {
    read,
    document: await read("word/document.xml"),
    styles: await read("word/styles.xml"),
    core: await read("docProps/core.xml"),
  };
}

// Each <w:p>...</w:p> with its visible text joined up.
function paragraphs(documentXml) {
  const body = documentXml.split("<w:body>")[1];
  return [...body.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)].map(([xml]) => ({
    xml,
    text: decode([...xml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join("")),
  }));
}

const ENTITIES = { "&quot;": "\"", "&apos;": "'", "&lt;": "<", "&gt;": ">", "&amp;": "&" };
const decode = (s) => s.replace(/&(quot|apos|lt|gt|amp);/g, (e) => ENTITIES[e]);

test("one Word paragraph per converted paragraph, with no empty paragraphs", async () => {
  const { document } = await openDocx(",MY ,NOTES", BODY);
  assert.deepEqual(paragraphs(document).map((p) => p.text), ["The cat sat.", "It was happy.", "End."]);
});

test("a blank line becomes 12 pt space before the next paragraph", async () => {
  const [first, second, third] = paragraphs((await openDocx("", BODY)).document);
  assert.match(third.xml, /<w:spacing [^>]*w:before="240"/);
  for (const p of [first, second]) {
    assert.doesNotMatch(p.xml, /w:before="(?!0")\d+"/, `"${p.text}" should have no space before`);
  }
});

test("an indented paragraph gets a 0.5 inch first-line indent", async () => {
  const [first, second, third] = paragraphs((await openDocx("", BODY)).document);
  assert.match(first.xml, /<w:ind [^>]*w:firstLine="720"/);
  assert.match(second.xml, /<w:ind [^>]*w:firstLine="720"/);
  assert.doesNotMatch(third.xml, /w:firstLine=/);
});

test("US Letter page with 1 inch margins", async () => {
  const { document } = await openDocx("", BODY);
  assert.match(document, /<w:pgSz [^>]*w:w="12240"/);
  assert.match(document, /<w:pgSz [^>]*w:h="15840"/);
  for (const side of ["top", "right", "bottom", "left"]) {
    assert.match(document, new RegExp(`<w:pgMar [^>]*w:${side}="1440"`));
  }
});

test("default font is Calibri 12 pt", async () => {
  const { styles } = await openDocx("", BODY);
  const defaults = styles.match(/<w:docDefaults>[\s\S]*?<\/w:docDefaults>/)?.[0] ?? "";
  assert.match(defaults, /w:ascii="Calibri"/);
  assert.match(defaults, /<w:sz w:val="24"/);
});

test("text is marked as US English so screen readers pick the right voice", async () => {
  const { styles } = await openDocx("", BODY);
  const defaults = styles.match(/<w:docDefaults>[\s\S]*?<\/w:docDefaults>/)?.[0] ?? "";
  assert.match(defaults, /<w:lang [^>]*w:val="en-US"/);
});

test("Word opens the file in current mode, not compatibility mode", async () => {
  const { read } = await openDocx("", BODY);
  assert.match(await read("word/settings.xml"),
    /<w:compatSetting [^>]*w:name="compatibilityMode"[^>]*w:val="15"/);
  assert.match(await read("word/_rels/document.xml.rels"),
    /<Relationship [^>]*relationships\/settings"[^>]*Target="settings.xml"/);
  assert.match(await read("[Content_Types].xml"),
    /<Override PartName="\/word\/settings.xml" ContentType="application\/vnd.openxmlformats-officedocument.wordprocessingml.settings\+xml"\/>/);
});

test("the KWB title goes in the document properties", async () => {
  const { core } = await openDocx(",MY ,NOTES", BODY);
  assert.match(core, /<dc:title>My Notes<\/dc:title>/);
});

test("a document with no KWB title gets a generic title", async () => {
  const { core } = await openDocx("", BODY);
  assert.match(core, /<dc:title>Converted KeyWord document<\/dc:title>/);
});

test("special characters in the text survive", async () => {
  const { document } = await openDocx("", "8,AB ,=EIGN ,L&S & ,PEOPLE0\r" + END);
  assert.deepEqual(paragraphs(document).map((p) => p.text), ["\"About Foreign Lands and People\""]);
});
