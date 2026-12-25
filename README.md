# NARRATOR PRO

**Free, private text-to-speech that runs entirely on your device.**

Type, paste or dictate text, or open a whole book (PDF, EPUB, TXT or Markdown), pick a voice, and hear it read aloud by a natural open-source AI voice. Nothing you type or open is ever sent anywhere.

**Try it:** https://0rg4n1z3dkh40s.github.io/narrator_pro/

## Features

The site has four tabs (**Read**, **Books**, **Voices**, **Saved**) plus **Settings**, and a player at the bottom of the screen that stays put while you move between them.

- **Books:** open a whole book as a **PDF, EPUB, TXT or Markdown** file and listen chapter by chapter. Chapters come from the book's own table of contents (EPUB), its bookmarks (PDF) or its chapter headings; the next chapter starts by itself, and the book remembers where you stopped. PDFs are cleaned up for listening: lines are joined into paragraphs, words broken by a hyphen are rejoined, and page numbers and running headers are skipped. Project Gutenberg's licence text is skipped too. Scanned PDFs (pictures of pages) and copy-protected books can't be read.
- **Character voices:** dialogue in quotation marks can be read in another voice, and a character the text names ("said Tom") gets a voice of their own. Scripts written as `TOM: line` work too (the names aren't read aloud). Works on the Read tab and for books.
- **Mix your own voices:** blend two built-in voices (for example 70% Bella and 30% Fenrir) into a new one. Mixed voices appear with the others everywhere you pick a voice.
- **Easy to read:** the Lexend font (designed for easier reading, including for people with dyslexia), a soft background and dark gray text. In Settings you can change the font, text size, line spacing, highlight color and theme (device, light, paper or dark).
- **Time left:** downloads, creating the voice, opening a book and making a video show a percentage and the estimated time left. Books show how long is left to listen.
- 15 natural voices (American and British); tap ▶ to hear any voice before picking it
- Open a **.txt** or **.md** file (button or drag and drop, up to 1 MB). The file is read in your browser, not uploaded.
- Markdown reads naturally: headings and list items get their own pause, list markers aren't read, and links are read as their text
- Adjustable speed; a new voice or speed is used from the current sentence on
- Pause and resume (button or space bar)
- Follow along: the sentence being read is highlighted and kept in view, also when replaying saved readings
- Tap any sentence to jump there (or use the left and right arrow keys). Sentences not created yet are created from that point.
- Lock screen, Control Center and headphone controls (play, pause, stop, and skip one sentence back or forward)
- Natural pauses: follows punctuation, ignores line breaks inside sentences, and understands abbreviations like *Dr.* and *U.S.*
- Saved readings: every reading made on the Read tab is kept on your device so it replays instantly
- Download any reading as **WAV** or **MP3**
- **Make a video:** add a picture or video to a reading and download one MP4 (you choose whether a video keeps its own sound or uses only the voiceover)
- Dictation (speech to text) where the browser supports it
- Compare with your device's built-in voice
- **Clone your own voice:** read a short script aloud once (about 30 seconds), then type anything, or open a book, and hear it in a close copy of your own voice. It appears as "My voice" with the other voices, works with character voices, books, speed and downloads, and speaks English. It's a close likeness, not a perfect copy.
- **Make my voice** (the recording page): watch each word light up as it's heard. Sentences you stumble on turn red so you can read them again; only the clean ones are kept. It warns when you're too quiet, rejects sentences that were so loud they distorted, keeps the screen on while recording, and lets you tap a finished sentence to hear it or read it again.
- Works offline after the first time you press Speak, and plays even when an iPhone is on silent
- Can be added to your home screen and opens like an app

## Privacy

- No accounts, no tracking, no analytics, no ads.
- Your text never leaves your device. The voice is generated in your browser.
- The voice model (about 88 MB, one time) is downloaded straight from its official Hugging Face page. The site asks before downloading it.
- Your own cloned voice needs a second model (Pocket TTS, about 140 MB, one time), also from Hugging Face and only after asking. Your recording, and what the model learns from it, stay in your browser and are deleted together.
- **Make my voice** downloads a small speech-recognition model (Moonshine Tiny, about 35 MB with its engine, one time, after asking) so it can hear which words you read. Your recording is processed in your browser and never uploaded; the clean sample is saved only on your device.
- Books are read in your browser (PDF.js for PDFs) and their text is saved only in your browser, never uploaded.
- The model, books and saved readings are stored only in your browser. You can delete them any time from **Settings → Storage**.
- Fonts are part of the site itself, so no font service sees your visit.
- A Content Security Policy limits the page to the few sources listed below.

## How it works

1. Your text is cleaned up and split into sentences (`text.js`).
2. Each sentence is converted to phonemes (pronunciation symbols) with eSpeak NG.
3. With character voices on, `cast.js` first decides which voice reads each part (narrator, dialogue, or a named character).
4. The [Kokoro-82M](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX) model (8-bit ONNX version) turns the phonemes into speech using ONNX Runtime Web, inside a Web Worker.
   A mixed voice is a weighted average of two of Kokoro's voice style vectors.
5. Pauses are added based on punctuation, and the audio is played and saved. The first group is kept short so speech starts sooner. A long book chapter keeps only the last 12 minutes of audio in memory, so phones don't run out.
6. Each sentence remembers where it came from in your text, so the page can highlight it while it's read. The model reads several sentences at once, so the timing within a group is estimated from each sentence's length in pronunciation symbols, plus an allowance for the pause at each sentence end. Measured against the model's own timings, the highlight is typically within about 0.15 seconds of the voice.

## How "Make my voice" works

1. `voice.html` shows the script (`align.js`) in gray and records the microphone with an AudioWorklet (`capture.js`), keeping the audio in memory.
2. The audio is split into stretches at pauses (350 ms of quiet).
3. `listen.js` runs [Moonshine Tiny](https://huggingface.co/onnx-community/moonshine-tiny-ONNX) with transformers.js in a Web Worker. While you speak, it transcribes the current stretch about twice a second so words light up; when the stretch ends, it transcribes it once more to decide.
4. `align.js` lines the heard words up with the script. It ignores fillers like "um", accepts sound-alikes ("red" for "read") and close spellings, and forgives the recognizer dropping one word per sentence. A stretch with a stumble or extra words is thrown away, and that sentence turns red to be read again.
5. Loudness is checked per stretch: a stretch with distortion (samples at the top of the range) is thrown away, and a quiet one is kept with a hint to move closer.
6. The kept stretches are joined in script order, with short pauses and fades, and saved as a WAV file in the browser's Cache Storage.

## How voice cloning works

Kokoro can only use its built-in voices, so "My voice" is read by a second model, [Pocket TTS](https://kyutai.org) by Kyutai (100 million parameters, 8-bit ONNX version), in `clone.js`:

1. The first 20 seconds or so of your recording (ending at a pause) go through the model's audio encoder once. The result is saved next to the recording, so later visits skip this step.
2. The model is given that, then your text, and continues speaking in the same voice, 80 milliseconds at a time.
3. Text is given in groups of up to 50 tokens (about two sentences). Speed changes are made afterwards, without changing the pitch.
4. The size of the model's working memory is lowered when it's opened, which makes it about 15% faster, and the recording is encoded in short overlapping pieces, which halves the memory needed.

On one processor thread (GitHub Pages can't turn on more) it creates speech at about the speed it's spoken, so a long reading takes a moment to start. Phones are slower, and older ones may run out of memory.

## Files

| File | What it is |
| --- | --- |
| `index.html` | The main page: Read, Books, Voices, Saved and Settings tabs, and the player |
| `app.css` | The look shared by every page (colors, font, menu, buttons, progress bars) |
| `ui.js` | Helpers shared by every page: the menu, progress bars, time-left estimates, reading settings |
| `book.js` | Opens books: PDF (with PDF.js), EPUB (a zip of web pages), TXT and Markdown, and finds the chapters |
| `cast.js` | Character voices: finds dialogue, who says it, and script lines |
| `lib/` | PDF.js 6.5.438 (legacy build, unmodified, Apache 2.0), used only when a PDF is opened |
| `studio.html` | The video maker page (picture or video + voiceover → MP4) |
| `voice.html` | The "Make my voice" page: record a voice sample by reading a script |
| `align.js` | The script, and the rules that match heard words to it |
| `listen.js` | Speech recognition (runs in a Web Worker) |
| `capture.js` | Microphone capture (an AudioWorklet) |
| `w.js` | The voice engine (runs in a Web Worker) |
| `clone.js` | Voice cloning: speaks in the person's own recorded voice (used by `w.js`) |
| `text.js` | Text rules: cleans up text and decides where the voice pauses |
| `tests/` | Tests: text rules, script matching, books (including a small PDF in `tests/fixtures/`), character voices, voice cloning helpers, and a syntax check of every script |
| `package.json` | Only there so `node --test` works; the site needs no install or build |
| `kokoro.web.js` | kokoro-js 1.2.1, unmodified except that its built-in `phonemize` function is exported |
| `vocab.json` | Kokoro's phoneme-to-token table, from the model's `tokenizer.json` |
| `sw.js` | Offline helper (service worker): keeps the site's files so it opens without internet |
| `manifest.webmanifest`, `icons/` | App name and icons for "Add to Home Screen" |
| `og.png` | The preview image shown when the link is shared |
| `fonts/` | The Lexend font (SIL Open Font License) |

When you change any site file, bump `SHELL` in `sw.js` (for example `narrator-shell-v2`) so returning visitors get the new version.

## Tests

The text rules (abbreviations, decimals, paragraphs, pauses), opening books and character voices have tests. With Node 18 or newer, run this in the project folder:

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
- **Pocket TTS** voice cloning model by [Kyutai](https://huggingface.co/kyutai/pocket-tts), CC BY 4.0. ONNX version by [KevinAHM](https://huggingface.co/KevinAHM/pocket-tts-onnx). Its terms forbid cloning a voice without that person's consent.
- **kokoro-js** by Xenova, Apache 2.0.
- **eSpeak NG** (bundled in kokoro-js through the `phonemizer` package), GPL-3.0.
- **ONNX Runtime Web** by Microsoft, MIT.
- **lamejs** (MP3 export), LGPL-3.0.
- **Moonshine Tiny** speech recognition by [Useful Sensors](https://github.com/usefulsensors/moonshine), MIT. ONNX version from [onnx-community](https://huggingface.co/onnx-community/moonshine-tiny-ONNX).
- **transformers.js** by Hugging Face, Apache 2.0.
- **PDF.js** by Mozilla, Apache 2.0 (see `lib/LICENSE-pdfjs.txt`).
- **Lexend** font by the Lexend Project, SIL Open Font License 1.1 (see `fonts/`).

Because it includes eSpeak NG, NARRATOR PRO is released under the **GNU GPL v3.0**. See `LICENSE`.

## Responsible use

Please don't use NARRATOR PRO to impersonate real people or to mislead anyone. Only record your own voice on the "Make my voice" page. It asks you to confirm that, its script includes a consent line, and it records only from the microphone (it doesn't take uploaded audio files).

## Reporting a problem

See [SECURITY.md](SECURITY.md) for security issues. For anything else, open an issue.
