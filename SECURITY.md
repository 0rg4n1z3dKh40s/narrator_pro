# Security

NARRATOR PRO is a static website. It has no server, no accounts and no database, and it does not collect any data.

## Reporting a vulnerability

If you find a security problem, please open a private report through GitHub's **Security → Report a vulnerability** tab on this repository instead of a public issue. Include what you found and how to reproduce it.

## What the site loads

- Its own files from this repository
- ONNX Runtime Web 1.22.0 and lamejs 1.2.1 from cdn.jsdelivr.net (pinned versions)
- The Kokoro-82M model and voice files from huggingface.co
- Fonts from Google Fonts

Everything else is blocked by the page's Content Security Policy.
