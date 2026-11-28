// Page behavior. index.html holds the markup; initApp wires it up.
import { convertKwb, toPlainText } from "./kwb.js";
import { toDocx } from "./docx.js";

const CODE_NAMES = { ebae: "older US braille (EBAE)", ueb: "Unified English Braille (UEB)" };
const DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

function readBytes(file) {
  if (typeof file.arrayBuffer === "function") return file.arrayBuffer().then((b) => new Uint8Array(b));
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(file);
  });
}

export function initApp(doc) {
  const input = doc.querySelector('input[type="file"]');
  const statusEl = doc.querySelector('[aria-live="polite"]');
  const resultsEl = doc.getElementById("results");
  let urls = [];
  let generation = 0;

  const announce = (msg) => {
    statusEl.textContent = msg;
  };

  function revokeAll() {
    urls.forEach((u) => URL.revokeObjectURL(u));
    urls = [];
  }

  function makeLink(name, blob) {
    const url = URL.createObjectURL(blob);
    urls.push(url);
    const a = doc.createElement("a");
    a.href = url;
    a.setAttribute("download", name);
    a.textContent = `Download ${name}`;
    return a;
  }

  const baseName = (name) => name.replace(/\.kwb$/i, "");

  async function render(entry) {
    const { file, section } = entry;
    section.textContent = "";
    const h2 = doc.createElement("h2");
    h2.textContent = file.name;
    section.append(h2);

    if (entry.error) {
      const p = doc.createElement("p");
      p.textContent = `This file could not be converted: ${entry.error}`;
      section.append(p);
      return;
    }

    const { result } = entry;
    const base = baseName(file.name);
    const text = toPlainText(result);
    const docx = await toDocx(result);

    const preview = doc.createElement("div");
    for (const para of result.paragraphs) {
      const p = doc.createElement("p");
      p.textContent = para.text;
      preview.append(p);
    }
    section.append(preview);

    const copy = doc.createElement("button");
    copy.type = "button";
    copy.textContent = "Copy text";
    copy.addEventListener("click", async () => {
      try {
        await doc.defaultView.navigator.clipboard.writeText(text);
        announce(`Copied the text of ${file.name}.`);
      } catch {
        announce(`Could not copy the text of ${file.name}.`);
      }
    });
    section.append(copy);

    let switchButton = null;
    if (result.comparison.differences.length > 0) {
      const other = CODE_NAMES[result.comparison.code];
      const note = doc.createElement("p");
      switchButton = doc.createElement("button");
      switchButton.type = "button";
      switchButton.textContent = `Try converting from ${other}`;
      switchButton.addEventListener("click", async () => {
        const gen = generation;
        try {
          entry.result = await convertKwb(entry.data, { code: result.comparison.code });
        } catch (err) {
          announce(`${file.name} could not be converted from ${other}: ${err.message}`);
          return;
        }
        if (gen !== generation) return;
        await render(entry);
        // The pressed button was replaced; keep focus on its successor for
        // keyboard and screen-reader users.
        entry.switchButton?.focus();
        announce(`${file.name} is now converted from ${other}.`);
      });
      note.textContent = "If this doesn\u2019t look right, the file may be written in a different braille code.";
      const buttonRow = doc.createElement("p");
      buttonRow.append(switchButton);
      section.append(note, buttonRow);
    }
    entry.switchButton = switchButton;

    const heading = doc.createElement("h3");
    heading.textContent = "Download";
    const list = doc.createElement("ul");
    for (const link of [
      makeLink(`${base}.txt`, new Blob([text], { type: "text/plain" })),
      makeLink(`${base}.docx`, new Blob([docx], { type: DOCX_TYPE })),
    ]) {
      const li = doc.createElement("li");
      li.append(link);
      list.append(li);
    }
    section.append(heading, list);
  }

  input.addEventListener("change", async () => {
    const files = [...input.files];
    const gen = ++generation;
    revokeAll();
    resultsEl.textContent = "";
    if (files.length === 0) {
      announce("");
      return;
    }
    announce(`Converting ${plural(files.length, "file")}...`);

    const entries = files.map((file) => {
      const section = doc.createElement("section");
      resultsEl.append(section);
      return { file, section };
    });

    for (const entry of entries) {
      try {
        entry.data = await readBytes(entry.file);
        entry.result = await convertKwb(entry.data);
      } catch (err) {
        entry.error = err.message;
      }
      if (gen !== generation) return;
      await render(entry);
      if (gen !== generation) return;
    }

    const failed = entries.filter((e) => e.error).length;
    const ok = entries.length - failed;
    const parts = [];
    if (ok > 0) parts.push(`Converted ${plural(ok, "file")}.`);
    if (failed > 0) parts.push(`${plural(failed, "file")} could not be converted.`);
    announce(parts.join(" "));
  });
}
