// The page. index.html holds the markup; src/app.js exports initApp(document),
// which wires up the behavior. These tests load index.html into jsdom, call
// initApp, simulate choosing files, and check what a screen-reader user gets.
//
// Conventions the tests rely on:
// - Downloads are object URLs made with the global URL.createObjectURL.
// - Copying uses doc.defaultView.navigator.clipboard.writeText.
// - Each converted file gets an <h2> naming the file; the h2's parent element
//   holds that file's results (text, buttons, messages, links).
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { initApp } from "../src/app.js";
import { makeKwb } from "./helpers/make-kwb.js";

const END = "\x1a";
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

// ---------- helpers ----------

let blobs;
beforeEach(() => {
  blobs = new Map();
  let n = 0;
  URL.createObjectURL = (blob) => {
    const url = `blob:test/${n++}`;
    blobs.set(url, blob);
    return url;
  };
  URL.revokeObjectURL = (url) => blobs.delete(url);
});

function setup() {
  const dom = new JSDOM(html);
  const doc = dom.window.document;
  initApp(doc);
  return { doc, win: dom.window };
}

const kwbFile = (name, title, body) => new File([makeKwb(title, body + END)], name);

function choose(doc, files) {
  const input = doc.querySelector('input[type="file"]');
  Object.defineProperty(input, "files", { value: files, configurable: true });
  input.dispatchEvent(new doc.defaultView.Event("change", { bubbles: true }));
}

const status = (doc) => doc.querySelector('[aria-live="polite"]').textContent.replace(/\s+/g, " ").trim();

async function waitFor(check, what) {
  const deadline = Date.now() + 10000;
  for (;;) {
    try {
      const value = await check();
      if (value) return value;
    } catch {}
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

const waitForStatus = (doc, re) =>
  waitFor(() => re.test(status(doc)), `status to match ${re} (it is "${status(doc)}")`);

function resultFor(doc, fileName) {
  const h2 = [...doc.querySelectorAll("h2")].find((h) => h.textContent.includes(fileName));
  assert.ok(h2, `there should be an h2 naming ${fileName}`);
  return h2.parentElement;
}

function link(section, text) {
  const a = [...section.querySelectorAll("a")].find((el) => el.textContent.replace(/\s+/g, " ").trim() === text);
  assert.ok(a, `there should be a link named "${text}"`);
  return a;
}

async function blobBytes(win, href) {
  const blob = blobs.get(href);
  assert.ok(blob, `${href} should be a live object URL`);
  if (typeof blob.arrayBuffer === "function") return new Uint8Array(await blob.arrayBuffer());
  return new Promise((resolve, reject) => {
    const reader = new win.FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result));
    reader.onerror = reject;
    reader.readAsArrayBuffer(blob);
  });
}

const blobText = async (win, href) => new TextDecoder().decode(await blobBytes(win, href));

// ---------- static page ----------

test("the page has a language, a title and one main heading", () => {
  const { doc } = setup();
  assert.equal(doc.documentElement.getAttribute("lang"), "en");
  assert.ok(doc.title.trim().length > 0, "page should have a <title>");
  assert.equal(doc.querySelectorAll("h1").length, 1);
});

test("the file picker is a labelled native input that accepts several .kwb files", () => {
  const { doc } = setup();
  const input = doc.querySelector('input[type="file"]');
  assert.ok(input, "there should be a file input");
  assert.ok(input.multiple, "it should accept several files");
  assert.match(input.getAttribute("accept") ?? "", /\.kwb/);
  const label = (input.id && doc.querySelector(`label[for="${input.id}"]`)) || input.closest("label");
  assert.ok(label && label.textContent.trim().length > 0, "the input should have a visible label");
});

test("there is exactly one polite live region for announcements", () => {
  const { doc } = setup();
  assert.equal(doc.querySelectorAll('[aria-live="polite"]').length, 1);
});

// ---------- converting ----------

test("choosing a file announces progress, then the result", async () => {
  const { doc } = setup();
  choose(doc, [kwbFile("My_Notes.kwb", ",MY ,NOTES", ",! CAT SAT4\r")]);
  assert.match(status(doc), /converting/i);
  await waitForStatus(doc, /converted 1 file\b/i);
});

test("each converted file gets a heading and named download links for text and Word", async () => {
  const { doc, win } = setup();
  choose(doc, [kwbFile("My_Notes.kwb", ",MY ,NOTES", "  ,! CAT SAT4\r\r,END4\r")]);
  await waitForStatus(doc, /converted 1 file\b/i);
  const section = resultFor(doc, "My_Notes.kwb");

  const txt = link(section, "Download My_Notes.txt");
  assert.equal(txt.getAttribute("download"), "My_Notes.txt");
  assert.equal(await blobText(win, txt.getAttribute("href")), "The cat sat.\n\nEnd.\n");

  const docx = link(section, "Download My_Notes.docx");
  assert.equal(docx.getAttribute("download"), "My_Notes.docx");
  const bytes = await blobBytes(win, docx.getAttribute("href"));
  assert.equal(String.fromCharCode(bytes[0], bytes[1]), "PK", "the .docx should be a zip file");
});

test("each result shows a readable preview of the converted text", async () => {
  const { doc } = setup();
  choose(doc, [kwbFile("My_Notes.kwb", "", ",! CAT SAT4\r,IT WAS HAPPY4\r")]);
  await waitForStatus(doc, /converted 1 file\b/i);
  const text = resultFor(doc, "My_Notes.kwb").textContent;
  assert.match(text, /The cat sat\./);
  assert.match(text, /It was happy\./);
});

test("each result is laid out as: text, copy button, code note, Download heading, links", async () => {
  const { doc } = setup();
  choose(doc, [kwbFile("Trip.kwb", "", ",WE WENT 6! /ORE4\r,! CAT SAT4\r")]);
  await waitForStatus(doc, /converted 1 file\b/i);
  const section = resultFor(doc, "Trip.kwb");

  const all = [...section.querySelectorAll("*")];
  const text = all.find((el) => el.children.length === 0 && el.textContent.includes("We went to the store."));
  const copy = [...section.querySelectorAll("button")].find((b) => b.textContent.trim() === "Copy text");
  const note = switchButton(section, /^Try converting from/);
  const heading = [...section.querySelectorAll("h3")].find((h) => h.textContent.trim() === "Download");
  const txt = link(section, "Download Trip.txt");
  const docx = link(section, "Download Trip.docx");

  assert.ok(text, "the converted text should be shown");
  assert.ok(copy, 'there should be a "Copy text" button');
  assert.ok(note, "there should be a button to try the other braille code");
  assert.ok(heading, 'there should be an h3 "Download"');
  const order = [text, copy, note, heading, txt, docx];
  for (let i = 1; i < order.length; i++) {
    assert.ok(order[i - 1].compareDocumentPosition(order[i]) & doc.defaultView.Node.DOCUMENT_POSITION_FOLLOWING,
      `item ${i} should come after item ${i - 1} (text, copy, note, Download heading, .txt link, .docx link)`);
  }
});

test("Copy text copies the converted text and announces it", async () => {
  const { doc, win } = setup();
  let copied;
  Object.defineProperty(win.navigator, "clipboard", { value: { writeText: async (t) => { copied = t; } }, configurable: true });
  choose(doc, [kwbFile("My_Notes.kwb", "", "  ,! CAT SAT4\r\r,END4\r")]);
  await waitForStatus(doc, /converted 1 file\b/i);
  const copy = [...resultFor(doc, "My_Notes.kwb").querySelectorAll("button")].find((b) => b.textContent.trim() === "Copy text");
  copy.click();
  await waitForStatus(doc, /copied/i);
  assert.equal(copied, "The cat sat.\n\nEnd.\n");
});

test("a failed copy is announced", async () => {
  const { doc, win } = setup();
  Object.defineProperty(win.navigator, "clipboard", {
    value: { writeText: async () => { throw new Error("denied"); } }, configurable: true,
  });
  choose(doc, [kwbFile("My_Notes.kwb", "", ",! CAT SAT4\r")]);
  await waitForStatus(doc, /converted 1 file\b/i);
  [...resultFor(doc, "My_Notes.kwb").querySelectorAll("button")].find((b) => b.textContent.trim() === "Copy text").click();
  await waitForStatus(doc, /could not copy/i);
});

test("several files are converted in one go", async () => {
  const { doc } = setup();
  choose(doc, [
    kwbFile("First.kwb", "", ",! CAT SAT4\r"),
    kwbFile("Second.kwb", "", ",IT WAS HAPPY4\r"),
  ]);
  await waitForStatus(doc, /converted 2 files/i);
  link(resultFor(doc, "First.kwb"), "Download First.txt");
  link(resultFor(doc, "Second.kwb"), "Download Second.txt");
});

test("choosing new files replaces the previous results", async () => {
  const { doc } = setup();
  choose(doc, [kwbFile("First.kwb", "", ",! CAT SAT4\r")]);
  await waitForStatus(doc, /converted 1 file\b/i);
  choose(doc, [kwbFile("Second.kwb", "", ",IT WAS HAPPY4\r")]);
  await waitFor(() => [...doc.querySelectorAll("h2")].some((h) => h.textContent.includes("Second.kwb")), "Second.kwb result");
  assert.ok(![...doc.querySelectorAll("h2")].some((h) => h.textContent.includes("First.kwb")), "First.kwb result should be gone");
});

// ---------- errors ----------

test("a file that can't be converted is reported in text, and the others still convert", async () => {
  const { doc } = setup();
  choose(doc, [
    new File([new Uint8Array(0x400)], "Broken.kwb"),
    kwbFile("Good.kwb", "", ",! CAT SAT4\r"),
  ]);
  await waitForStatus(doc, /1 file could not be converted/i);

  const broken = resultFor(doc, "Broken.kwb");
  assert.match(broken.textContent, /could not/i);
  assert.match(broken.textContent, /text/i, "the reason should be given");
  assert.equal(broken.querySelectorAll("a[download]").length, 0, "no downloads for a failed file");

  link(resultFor(doc, "Good.kwb"), "Download Good.txt");
});

// ---------- braille code choice ----------
// Code names are spelled out: "older US braille (EBAE)" and
// "Unified English Braille (UEB)".

const switchButton = (section, re) => [...section.querySelectorAll("button")].find((b) => re.test(b.textContent.trim()));

test("when the codes disagree, a note paragraph is followed by a separate switch button", async () => {
  const { doc } = setup();
  choose(doc, [kwbFile("Trip.kwb", "", ",WE WENT 6! /ORE4\r,! CAT SAT4\r")]);
  await waitForStatus(doc, /converted 1 file\b/i);
  const section = resultFor(doc, "Trip.kwb");

  const note = [...section.querySelectorAll("p")].find((p) => /^\s*Doesn.t look right\?\s*$/.test(p.textContent));
  assert.ok(note, 'there should be a paragraph that just says "Doesn\'t look right?"');
  assert.equal(note.querySelector("button"), null, "the button should not be inside the sentence");

  const button = switchButton(section, /^Try converting from Unified English Braille \(UEB\)$/);
  assert.ok(button, 'there should be a button "Try converting from Unified English Braille (UEB)"');
  assert.ok(note.compareDocumentPosition(button) & doc.defaultView.Node.DOCUMENT_POSITION_FOLLOWING,
    "the button should come after the note");
});

test("switching code re-converts, announces, and keeps focus on the new switch button", async () => {
  const { doc, win } = setup();
  choose(doc, [kwbFile("Trip.kwb", "", ",WE WENT 6! /ORE4\r,! CAT SAT4\r")]);
  await waitForStatus(doc, /converted 1 file\b/i);
  switchButton(resultFor(doc, "Trip.kwb"), /Unified English Braille \(UEB\)/).click();

  await waitFor(async () => (await blobText(win, link(resultFor(doc, "Trip.kwb"), "Download Trip.txt").getAttribute("href")))
    === "We went !the store.\nThe cat sat.\n", "the text download to switch to the UEB reading");
  assert.match(status(doc), /UEB/, "the switch should be announced");
  const again = resultFor(doc, "Trip.kwb");
  assert.match(again.textContent, /We went !the store\./, "the shown text should update too");
  const back = switchButton(again, /^Try converting from older US braille \(EBAE\)$/);
  assert.ok(back, "after switching, the sentence should offer older US braille (EBAE)");
  assert.equal(doc.activeElement, back, "focus should land on the new switch button, not jump to the top of the page");
});

test("when the codes agree, no switch is offered", async () => {
  const { doc } = setup();
  choose(doc, [kwbFile("Plain.kwb", "", ",! CAT SAT4\r")]);
  await waitForStatus(doc, /converted 1 file\b/i);
  const section = resultFor(doc, "Plain.kwb");
  assert.equal(switchButton(section, /EBAE|UEB/), undefined);
  assert.doesNotMatch(section.textContent, /look right/);
});

test("there is no braille code picker before the file input", () => {
  const { doc } = setup();
  assert.equal(doc.querySelectorAll("select").length, 0);
});

// ---------- reporting problems ----------

test("the page says how to report wrong results, with a privacy warning", () => {
  const { doc } = setup();
  const a = [...doc.querySelectorAll("a")].find((el) =>
    (el.getAttribute("href") ?? "").startsWith("https://github.com/devbanana/kwb-converter/issues/new"));
  assert.ok(a, "there should be a link to open a GitHub issue");
  assert.match(a.textContent, /report/i, "the link text should say what it does");
  const note = a.closest("p, section, footer, aside") ?? a.parentElement;
  assert.match(note.textContent, /public/i, "it should warn that issues are public");
  assert.match(note.textContent, /personal/i, "it should warn against attaching personal information");
});
