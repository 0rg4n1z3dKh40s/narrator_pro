# Notes for Claude

## The owner can't open the live site link right now

The owner can't see the GitHub Pages link (https://0rg4n1z3dkh40s.github.io/narrator_pro/) at the moment.
They view the site through a private Claude artifact instead:

- Artifact: NARRATOR PRO, https://claude.ai/artifact/1J9SWP4p5cJhBQuk5g6MJT
- Artifact slug: `0264d864-668f-439c-ba82-8c0433bda33c`

**Whenever you change the site, also update that artifact so the owner can see the change.**
Pushing still goes straight to this GitHub repo as usual; the artifact is only a preview copy.

### How to update the artifact

1. Copy these files to a scratch folder (keep the same paths): `index.html`, `studio.html`, `voice.html`,
   `app.css`, `ui.js`, `w.js`, `text.js`, `cast.js`, `clone.js`, `book.js`, `align.js`, `listen.js`, `capture.js`, `vocab.json`,
   `manifest.webmanifest`, `fonts/fonts.css`, `fonts/lexend.woff2`, `lib/pdf.min.mjs`, `lib/pdf.worker.min.mjs`, `icons/*`.
2. In the scratch copies of `index.html`, `studio.html` and `voice.html`, add a `<meta name="claude:search" ...>`
   right after `<title>` (artifact rule). Don't add it to the repo's own files.
3. Republish with `publish_files` (slug above, `base_version` from `get_artifact`), naming every changed file.
   If a file was added or removed in the repo, add or remove it in the artifact too.

### What doesn't work in the artifact preview (and why)

The artifact runs in a locked-down frame, so it shows the page and its layout but can't do everything:

- **No voice can be created, including the cloned one**: the model downloads from huggingface.co are blocked there.
  `kokoro.web.js` (2 MB) is left out of the artifact for the same reason.
- Downloads (WAV, MP3, video), dictation and "Make my voice" (microphone, and its listening model
  from huggingface.co) and the offline service worker are blocked.
- Opening books (PDF.js in `lib/`) may or may not work there, depending on what the frame allows.

To test the voice for real, use the GitHub Pages site or open `index.html` from a local web server.
