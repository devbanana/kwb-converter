# KWB Converter

Convert BrailleNote **KeyWord Braille (.kwb)** files into readable print: Word (.docx) and plain text (.txt).

KWB is the default save format of KeyWord, the word processor on HumanWare (formerly Pulse Data) BrailleNote notetakers. Files are stored in contracted braille, so converting them means parsing the file and then **back-translating** braille into print.

## Status

- **Live:** https://devbanana.github.io/kwb-converter/ (GitHub Pages from `main`, repo `devbanana/kwb-converter`, public). Pushing to `main` deploys.
- The JS converter matches all four samples (3 journals + Bread). The Python prototype in `prototype/` (local, gitignored) is superseded: it predates the fraction and joined-word fixes. Keep or delete it as you like.
- More sample files are coming. All samples so far are plain text, so formatting (bold, headings, centering, tables) is still unknown territory.
- Ideas not done yet: "Download all as zip", output-format choice.
- Possible later scope: other braille formats (BRF etc.) and Windows/Mac apps.

## Layout

```
index.html, styles.css    The page (no build step; served as-is)
src/kwb.js                KWB parser, code detection, fix-up rules, back-translation, plain text
src/docx.js               Hand-built .docx writer (jszip)
src/app.js                Page behavior: initApp(document)
vendor/liblouis/          liblouis 3.29.0 as WebAssembly; rebuild with scripts/build-liblouis.sh (Docker)
vendor/jszip/             jszip browser build + ES module wrapper (mapped by an import map)
tests/                    node --test; synthetic data only (tests/helpers/make-kwb.js)
.github/ISSUE_TEMPLATE/   "Wrong conversion result" form (asks for no personal info)
samples/*.kwb             Real sample files                          (gitignored: private)
samples/expected/*.txt    Verified correct output for each sample    (gitignored: private)
prototype/                Python reference implementation            (gitignored: local only)
```

The repo is **public**. Anything containing real sample content stays out of it (see Privacy).

## Running the prototype (local reference only)

Needs liblouis (3.29 was used) with its Python bindings, plus Node with the `docx` package for Word output.

- Ubuntu/Debian: `apt install liblouis-bin liblouis-data python3-louis`
- macOS: `brew install liblouis`. The Python bindings may need separate setup: they ship in the liblouis source tree under `python/`.

```
python3 prototype/kwb2docx.py samples/Journal_Entry_2.kwb                 # print text
python3 prototype/kwb2docx.py FILE.kwb --txt out.txt --json out.json      # write files
node prototype/build_docx.js out.json out.docx                            # Word file
python3 prototype/test_prototype.py                                        # regression test
```

Expected-output format: one paragraph per line, with a blank line wherever the original had a blank line. Indentation is dropped.

## The KWB format (reverse-engineered from 3 files)

| Offset | Contents |
|---|---|
| `0x000–0x1FF` | Document title as **UTF-16LE braille ASCII**, NUL-padded. Example: `,J\RNAL ,5TRY #B` = "Journal Entry 2". |
| `0x200–0x257` | Settings block, meaning unknown. Starts `1a 00 60 06 0c 00`. Bytes `0x206`–`0x209` vary between files (`23 00 06 00`, `00 00 00 00`, `00 00 0a 00`), maybe cursor position. Then `03`×10 and `54`×10 (`TTTTTTTTTT`, maybe tab stops), then `b0 0d`, then NUL padding. |
| `0x258–0x26D` | Identical in all samples: `02 d8 04 09 84 09 04 02 00 00 00 03 00 00 00 00 00 00 00 04 d8 02`. `0xD8` might be a format-code marker. Unconfirmed. |
| `0x26E–end` | **Body**: uppercase braille ASCII (same character set as BRF). |

Body control bytes:

- `0x0D` — hard return, i.e. a paragraph break. Two in a row means a blank line.
- `0x0A` — soft line break inside a paragraph. Treat it as a space.
- `0x1A` — end of document. All samples end with it.
- Leading spaces after `0x0D` are a paragraph indent (2 spaces in the samples).
- No other control bytes appear inside the bodies yet. The parser logs any unknown byte as a "stray code". Watch for these when new samples with formatting arrive.

The prototype finds the body start with a heuristic: the first run of 12 printable bytes after `0x200`, backed up to just after the last NUL before it, then skipping non-printable bytes. That gives `0x26E` for all three samples. Hard-coding `0x26E` would also work for now, but a variable-length header is possible.

## Translation pipeline

1. Split the body into paragraphs (above). Collapse whitespace, but remember the indent and blank lines.
2. **Detect the braille code.** If the text uses signs that only exist in old US grade 2 (EBAE), use `en-us-g2.ctb`. Otherwise use `en-ueb-g2.ctb`. EBAE-only markers:
   - `6` joined to the next word ("to")
   - `0` joined to the next word ("by")
   - `#` in the middle of a word (the "ble" contraction)

   Do **not** treat `8` at the start of a word as a marker: that's an opening quotation mark. Journal Entry 2 is EBAE and reads differently under UEB in two paragraphs ("to bounce" becomes "!bounce", "Ensemble" becomes "Ensem"), so the code choice matters.
3. **Convert to liblouis input form.** liblouis's English tables expect the *lowercase* form of braille ASCII, so lowercase the letters and map `]→}`, `\→|`, `[→{`, `@→`` ` ``, `^→~`. Without this, for example, `]` ("er") is not recognized.
4. Apply the fix-up rules (next section), then back-translate the remaining text with liblouis.

## Fix-up rules and why each exists

Grade 2 braille depends on context: the same cell means different things depending on where it sits. liblouis guesses wrong in these cases. Each fix is automatic.

1. **Phone numbers.** `#EEE-ABC-DEFG` has a number sign only at the start. liblouis ends number mode at a hyphen, so it gives "555-abc-defg". **Fix:** in a run like `#digits-letters-letters` where the letters are a–j, repeat `#` after each hyphen.
2. **Letter-period abbreviations.** `,P4,M4` = "P.M." Dots 2-5-6 (`4`) is a period at the end of a word but "dd" in the middle of one, so liblouis gave "PddM." **Fix:** a token made of 2 or more (optional capital sign + letter + `4`) pairs is translated directly as letters and periods.
3. **Email addresses and URLs.** These were typed letter for letter in computer braille, where dots 4-6 (`.`) is a period and dot 4 (`@`) is @. Nothing in the file marks them as computer braille, so grade 2 reads `.N` as "sion": `EXAMPLE.NET` comes out as "examplesionet". **Fix:** a token containing `@`, `www.`, `http:`, or `.com/.net/.org/.edu/.gov` is copied literally, lowercased.
4. **Fractions.** EBAE writes the slash as `_/` (dots 4-5-6, 3-4), e.g. `#A_/D` = 1/4. liblouis ends number mode at the slash, giving "1/d". **Fix:** in `#digits_/letters` where the letters are a–j, repeat `#` after the slash. A mixed number is a whole number, a space, then a fraction (`#A #A_/D` = 1 1/4).
5. **EBAE joined words.** Old US braille let "a", "and", "for", "of", "the" and "with" be written without spaces between them: `)A` = "with a", `&!` = "and the". liblouis reads them as one word ("witha"). **Fix (EBAE only):** a token made only of `& ) = (` signs followed by `A` or `!` (plus optional capital sign and trailing punctuation) is split into separate words. "to the", "into the" and "by the" (`6!`, `96!`, `0!`) already translate correctly and are not split.

These work on space-separated tokens. Special tokens are pulled out, and the runs of normal tokens between them go to liblouis as whole phrases, so context is preserved.

## Verified quirks: do NOT "fix" these

These are how the authors wrote the braille, not translation errors. The output keeps them on purpose:

- "peddle" (for pedal), "your playing", "base notes", "Minuette"
- "Days Saturday" with no colon (Journal Entry 2)
- "8-30 P.M." — written with a hyphen
- An email address spelled out as one word with "at" and "dot" (Lesson Journal 38)
- Bread: "ad" (for add), "yiest", "kneed", "greece"/"greaced"; `#A_B` (missing `/`) is a typo and stays as "1_b"

Correctly handled cases worth keeping in tests:

- `,P40` = "People."" — P alone is the short form for "people", then a period and a closing quote.
- `8,AB ,=EIGN ,L&S & ,PEOPLE0` = "About Foreign Lands and People" in quotation marks.
- `,,PM` = "PM" (all-caps word).

## Web app (built; original plan kept for reference)

Build a **static, client-side** web app: the conversion runs entirely in the browser, so files never leave the user's computer.

- **Back-translation:** liblouis compiled to JavaScript (liblouis-js, emscripten). It's on npm as `liblouis` (easy API) / `liblouis-build`. The liblouis GitHub releases also ship emscripten builds such as `build-no-tables-utf32.js`. Load `en-us-g2.ctb` and `en-ueb-g2.ctb` plus the tables they include. **Check which liblouis version the npm build bundles.** The prototype used 3.29.0, and older tables may back-translate differently. The expected-output files are the arbiter.
- **Word output:** `src/docx.js` writes a minimal .docx by hand (XML parts zipped with `jszip`, no `docx` library). US Letter, Calibri 12 pt, 1-inch margins, language en-US; a blank line becomes 12 pt space-before (not an empty paragraph, which screen readers announce as "blank"); an indent becomes a 0.5-inch first-line indent; the title from the KWB header goes in the document properties. Verified to open in macOS textutil and LibreOffice; still to check in Word itself.
- **Text output:** `.txt` in the same format as `samples/expected/`.
- **Port** the parser and rules to one JS/TS module used by both the browser and Node tests. Run the `samples/expected` comparisons in Node.
- **Dual-table check:** translate with both EBAE and UEB tables. When they disagree, tell the user which paragraphs differ and which code was picked, and offer an override.

### Accessibility requirements (primary users are blind screen-reader users)

Users rely on VoiceOver on Mac and JAWS or Narrator on Windows.

- Native `<input type="file" multiple accept=".kwb">` with a real label. Never rely on drag-and-drop alone.
- Per-file results with clearly named download links ("Download Journal Entry 2.docx").
- Progress and results announced through an `aria-live="polite"` region. Errors are given in text, saying which file failed and why.
- Everything works from the keyboard. Logical heading structure. No information carried by color or layout alone.
- Nice to have: a readable text preview of each converted file, a choice of output format, and "Download all as zip".

## What new samples should tell us

- How formatting is stored: bold/underline, headings, centered text, page breaks, tables, lists
- Files written mostly in UEB, and older files from other authors
- KeyWord Text (`.kwt`) files, the sibling format
- Larger files, and files with numbers, math or symbols

For each new sample: run it, look for "stray codes", read the output against the braille, and once it's verified, save the output as `samples/expected/NAME.txt`.

## Privacy

The repo is public. The sample files contain a real person's name, a teacher's name, phone numbers and an email address.

- `samples/` (including `samples/expected/`) and `prototype/` are gitignored. Never commit them, and never paste their content into code, comments, tests, fixtures, docs or commit messages.
- Tests that use real samples must **skip** when `samples/` is missing.
- Committed tests use **synthetic** data only: invented text that exercises the same braille patterns (e.g. `#EEE-ABC-DEFG`, `EXAMPLE.NET`).
- Before every push, grep the staged diff for anything that looks like real sample content.
