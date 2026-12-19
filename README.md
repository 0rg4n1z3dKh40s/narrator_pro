# NARRATOR PRO

**Free, private text-to-speech that runs entirely on your device.**

Type, paste, dictate or open a text file, pick a voice, and hear it read aloud by a natural open-source AI voice. Nothing you type is ever sent anywhere.

**Try it:** https://0rg4n1z3dkh40s.github.io/narrator_pro/

## Features

- 15 natural voices (American and British)
- Open a **.txt** or **.md** file (button or drag and drop, up to 1 MB). The file is read in your browser, not uploaded.
- Markdown reads naturally: headings and list items get their own pause, list markers aren't read, and links are read as their text
- Adjustable speed
- Pause and resume (button or space bar)
- Follow along: the sentence being read is highlighted and kept in view, also when replaying saved readings
- Tap any sentence to jump there (or use the left and right arrow keys). Sentences not created yet are created from that point.
- Lock screen, Control Center and headphone controls (play, pause, stop, and skip one sentence back or forward)
- Natural pauses: follows punctuation, ignores line breaks inside sentences, and understands abbreviations like *Dr.* and *U.S.*
- Saved readings: every reading is kept on your device so it replays instantly
- Download any reading as **WAV** or **MP3**
- **Make a video:** add a picture or video to a reading and download one MP4 (you choose whether a video keeps its own sound or uses only the voiceover)
- Dictation (speech to text) where the browser supports it
- Compare with your device's built-in voice
- Works offline after the first time you press Speak, and plays even when an iPhone is on silent
- Can be added to your home screen and opens like an app

## Privacy

- No accounts, no tracking, no analytics, no ads.
- Your text never leaves your device. The voice is generated in your browser.
- The only download is the voice model itself (about 88 MB, one time), straight from its official Hugging Face page. The site asks before downloading it.
- The model and saved readings are stored only in your browser. You can delete them any time from the **Storage** section of the page.
- Fonts are part of the site itself, so no font service sees your visit.
- A Content Security Policy limits the page to the few sources listed below.

## How it works

1. Your text is cleaned up and split into sentences (`text.js`).
2. Each sentence is converted to phonemes (pronunciation symbols) with eSpeak NG.
3. The [Kokoro-82M](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX) model (8-bit ONNX version) turns the phonemes into speech using ONNX Runtime Web, inside a Web Worker.
4. Pauses are added based on punctuation, and the audio is played and saved.
5. Each sentence remembers where it came from in your text, so the page can highlight it while it's read. The model reads several sentences at once, so the timing within a group is estimated from each sentence's length in pronunciation symbols, plus an allowance for the pause at each sentence end. Measured against the model's own timings, the highlight is typically within about 0.15 seconds of the voice.

## Files

| File | What it is |
| --- | --- |
| `index.html` | The page and its interface |
| `studio.html` | The video maker page (picture or video + voiceover → MP4) |
| `w.js` | The voice engine (runs in a Web Worker) |
| `text.js` | Text rules: cleans up text and decides where the voice pauses |
| `tests/` | Tests: text rules and a syntax check of every script |
| `package.json` | Only there so `node --test` works; the site needs no install or build |
| `kokoro.web.js` | kokoro-js 1.2.1, unmodified except that its built-in `phonemize` function is exported |
| `vocab.json` | Kokoro's phoneme-to-token table, from the model's `tokenizer.json` |
| `sw.js` | Offline helper (service worker): keeps the site's files so it opens without internet |
| `manifest.webmanifest`, `icons/` | App name and icons for "Add to Home Screen" |
| `og.png` | The preview image shown when the link is shared |
| `fonts/` | Inter and Sora fonts (SIL Open Font License) |

When you change any site file, bump `SHELL` in `sw.js` (for example `narrator-shell-v2`) so returning visitors get the new version.

## Tests

The text rules (abbreviations, decimals, paragraphs, pauses) have tests. With Node 18 or newer, run this in the project folder:

```
node --test
```

Nothing to install. They check the text rules and that no script in the site has a syntax error.

GitHub also runs them automatically on every push and pull request (`.github/workflows/tests.yml`). A green check or red X appears next to each commit; click a red X to see which test failed.

## Run it yourself

It's a static site with no build step. Serve the folder with any web server, for example:

```
python3 -m http.server
```

Then open http://localhost:8000.

## Credits and licenses

- **Kokoro-82M** voice model by [hexgrad](https://huggingface.co/hexgrad/Kokoro-82M), Apache 2.0. ONNX version from [onnx-community](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX).
- **kokoro-js** by Xenova, Apache 2.0.
- **eSpeak NG** (bundled in kokoro-js through the `phonemizer` package), GPL-3.0.
- **ONNX Runtime Web** by Microsoft, MIT.
- **lamejs** (MP3 export), LGPL-3.0.
- **Inter** and **Sora** fonts, SIL Open Font License 1.1 (see `fonts/`).

Because it includes eSpeak NG, NARRATOR PRO is released under the **GNU GPL v3.0**. See `LICENSE`.

## Responsible use

Please don't use NARRATOR PRO to impersonate real people or to mislead anyone.

## Reporting a problem

See [SECURITY.md](SECURITY.md) for security issues. For anything else, open an issue.
