// KWB parser and braille back-translation. Shared by the browser and Node.
// Mirrors prototype/kwb2docx.py; see CLAUDE.md for the format and the rules.
import createLiblouis from "../vendor/liblouis/liblouis.js";

const HEADER_SIZE = 0x200;
const BODY_START = 0x26e;
const TABLE_DIR = "/liblouis/tables/";
const TABLES = { ebae: "en-us-g2.ctb", ueb: "en-ueb-g2.ctb" };

// liblouis' English tables expect the lowercase form of braille ASCII.
const LOWER_MAP = { "]": "}", "\\": "|", "[": "{", "@": "`", "^": "~" };

const isPrintable = (b) => b >= 0x20 && b < 0x7f;

export function parseKwb(data) {
  if (data.length <= BODY_START) throw new Error("Could not find the document text in this file.");

  let titleBraille = "";
  for (let i = 0; i + 1 < HEADER_SIZE; i += 2) {
    const unit = data[i] | (data[i + 1] << 8);
    if (unit === 0) break;
    titleBraille += String.fromCharCode(unit);
  }

  const paragraphs = [];
  const strayCodes = [];
  let cur = "";
  let blankPending = false;

  const flush = () => {
    if (cur.trim()) {
      paragraphs.push({
        braille: cur.replace(/\s+/g, " ").trim(),
        indent: cur.length - cur.trimStart().length,
        blankBefore: blankPending,
      });
      blankPending = false;
    } else if (paragraphs.length > 0) {
      blankPending = true;
    }
    cur = "";
  };

  for (let pos = BODY_START; pos < data.length; pos++) {
    const b = data[pos];
    if (b === 0x1a) break; // end of document
    if (b === 0x0d) flush(); // hard return
    else if (b === 0x0a) cur += " "; // soft line break
    else if (isPrintable(b)) cur += String.fromCharCode(b);
    else strayCodes.push({ offset: pos, byte: b });
  }
  flush();

  if (paragraphs.length === 0) throw new Error("Could not find any document text in this file.");
  return { titleBraille, paragraphs, strayCodes };
}

// Signs that only exist in old US grade 2 (EBAE): unspaced "to" and "by",
// and "ble" in the middle of a word. A leading 8 is an opening quote, not one.
const EBAE_MARKERS = [/(^|[\s-])[60][a-z!&=(*<%?:$\]\\[/+>]/, /[a-z]#/];

export function detectCode(braille) {
  const low = braille.toLowerCase();
  return EBAE_MARKERS.some((re) => re.test(low)) ? "ebae" : "ueb";
}

const EMAIL_OR_URL = /(@|www\.|https?:|\.(com|net|org|edu|gov)\b)/i;
const ABBREV = /^(,?[a-z]4){2,}$/i; // e.g. ,P4,M4 -> P.M.

function abbrevToken(tok) {
  let out = "";
  let cap = false;
  for (const ch of tok) {
    if (ch === ",") cap = true;
    else if (ch === "4") out += ".";
    else {
      out += cap ? ch.toUpperCase() : ch.toLowerCase();
      cap = false;
    }
  }
  return out;
}

// "#EEE-ABC-DEFG": liblouis ends number mode at a hyphen, so repeat the sign.
function fixNumbers(braille) {
  return braille.replace(/#[a-j]+(?:-[a-j]+)+\b/gi, (m) => m.replace(/-(?=[a-j])/gi, "-#"));
}

// "#A_/B": the slash (dots 456, 34) ends number mode, so repeat the sign
// before the denominator.
function fixFractions(braille) {
  return braille.replace(/(#[a-j]+_\/)(?=[a-j])/gi, "$1#");
}

// Old US braille joined "and", "for", "of" and "with" to a following "a" or
// "the" with no space (")A" = "with a"). Split them into separate words.
const JOINED_WORDS = /^(,?)([&)=(]+)([a!])([^a-z!\s]*)$/i;

function splitJoinedWords(tok) {
  const m = JOINED_WORDS.exec(tok);
  if (!m) return [tok];
  const [, cap, signs, last, rest] = m;
  return [...Array.from(signs, (c, i) => (i === 0 ? cap : "") + c), last + rest];
}

let louisPromise;
const getLouis = () => (louisPromise ??= createLiblouis());

function louisBackTranslate(louis, table, text) {
  const outMax = Math.max(1000, text.length * 20);
  const inPtr = louis._malloc(2 * (text.length + 1));
  const outPtr = louis._malloc(2 * outMax);
  const lens = louis._malloc(8);
  try {
    for (let i = 0; i < text.length; i++) louis.HEAPU16[inPtr / 2 + i] = text.charCodeAt(i);
    louis.HEAP32[lens / 4] = text.length;
    louis.HEAP32[lens / 4 + 1] = outMax;
    const ok = louis.ccall(
      "lou_backTranslateString",
      "number",
      ["string", "number", "number", "number", "number", "number", "number", "number"],
      [TABLE_DIR + table, inPtr, lens, outPtr, lens + 4, 0, 0, 0],
    );
    if (!ok) throw new Error("Braille translation failed.");
    const n = louis.HEAP32[lens / 4 + 1];
    return String.fromCharCode(...louis.HEAPU16.subarray(outPtr / 2, outPtr / 2 + n));
  } finally {
    louis._free(inPtr);
    louis._free(outPtr);
    louis._free(lens);
  }
}

function backTranslate(louis, braille, code) {
  const table = TABLES[code];
  const out = [];
  let run = [];
  const flushRun = () => {
    if (run.length === 0) return;
    const src = run.join(" ").toLowerCase().replace(/[\]\\[@^]/g, (c) => LOWER_MAP[c]);
    out.push(louisBackTranslate(louis, table, src));
    run = [];
  };

  const toks = fixFractions(fixNumbers(braille)).split(" ");
  for (const tok of toks.flatMap(code === "ebae" ? splitJoinedWords : (t) => [t])) {
    if (EMAIL_OR_URL.test(tok)) {
      flushRun();
      out.push(tok.toLowerCase());
    } else if (ABBREV.test(tok)) {
      flushRun();
      out.push(abbrevToken(tok));
    } else {
      run.push(tok);
    }
  }
  flushRun();
  return out.join(" ");
}

export async function convertKwb(data, options = {}) {
  const parsed = parseKwb(data);
  const louis = await getLouis();
  const code = options.code ?? detectCode(parsed.paragraphs.map((p) => p.braille).join(" "));
  const title = parsed.titleBraille.trim() ? backTranslate(louis, parsed.titleBraille, code) : "";
  const paragraphs = parsed.paragraphs.map((p) => ({ ...p, text: backTranslate(louis, p.braille, code) }));

  // Translate again with the other code and report paragraphs that differ.
  const otherCode = code === "ebae" ? "ueb" : "ebae";
  const differences = [];
  parsed.paragraphs.forEach((p, index) => {
    const otherText = backTranslate(louis, p.braille, otherCode);
    if (otherText !== paragraphs[index].text) differences.push({ index, text: paragraphs[index].text, otherText });
  });

  return {
    title,
    titleBraille: parsed.titleBraille,
    code,
    paragraphs,
    strayCodes: parsed.strayCodes,
    comparison: { code: otherCode, differences },
  };
}

// One paragraph per line, a blank line wherever the original had one.
export function toPlainText(result) {
  const lines = [];
  for (const p of result.paragraphs) {
    if (p.blankBefore && lines.length > 0) lines.push("");
    lines.push(p.text);
  }
  return lines.join("\n") + "\n";
}
