# KWB Converter

Convert BrailleNote **KeyWord Braille (.kwb)** files into readable print: plain text (.txt) or Word (.docx).

**Use it here: [devbanana.github.io/kwb-converter](https://devbanana.github.io/kwb-converter/)**

KWB is the default save format of KeyWord, the word processor on HumanWare BrailleNote notetakers. The files are stored in contracted braille, so this tool reads the file and translates the braille back into print.

## Privacy

Everything happens in your browser. Your files are never uploaded anywhere.

## How to use it

1. Choose one or more .kwb files.
2. Read the converted text on the page, copy it, or download it as a text file or Word document.
3. If the text doesn't look right, press the "Try converting from…" button. Older files are often written in older US braille (EBAE) instead of Unified English Braille (UEB). The converter guesses which one a file uses and offers the other when they'd give different results.

The page is designed for screen readers (VoiceOver, JAWS, NVDA, Narrator) and works fully from the keyboard.

## Wrong results?

Please [open an issue](https://github.com/devbanana/kwb-converter/issues/new?template=wrong-result.yml). Issues are public, so **don't attach your files or include personal information**. Copy the sentence that came out wrong and say what it should be.

## Limitations

- Tested so far on plain-text documents. Formatting such as bold, headings and tables isn't handled yet.
- Back-translation from contracted braille is never perfect. Unusual words, names and computer-braille passages may come out wrong.

## Development

No build step: the site is plain HTML and JavaScript modules, served as-is.

```
npm install          # test dependencies (jsdom, jszip)
npm test             # run the tests
python3 -m http.server 8000   # then open http://localhost:8000
```

- `src/kwb.js` parses .kwb files and back-translates the braille.
- `src/docx.js` writes Word documents.
- `src/app.js` and `index.html` are the page.
- `vendor/liblouis/liblouis.js` is [liblouis](https://liblouis.io/) 3.29.0 compiled to WebAssembly. Rebuild it with `scripts/build-liblouis.sh` (needs Docker).

Tests use only invented example text. The real sample files used during development contain personal information and are not in this repository.

## License

MIT, see [LICENSE](LICENSE). Includes liblouis (LGPL-2.1-or-later) and JSZip (MIT).
