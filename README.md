# AI Companion Desktop

A Windows desktop companion built with Tauri and Gemini. Open a floating text assistant from a global shortcut, or use the clipboard hub to search recent items and pin frequently used text.

## Features

### Text assistant

- Translate selected text with professional, casual or concise tones.
- Polish English, draft replies, explain code errors, summarize or proofread text.
- Copy or listen to results, and optionally replace selected text in the active application.

### Clipboard hub

- Keep a history of the last 20 copied text items and search it.
- Pin up to four items for quick access.
- Join broken PDF lines and apply local text transformations.
- Pause floating popups while presenting.

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `Alt+T` or `Alt+V` | Open the floating assistant with the selected text |
| `Alt+Shift+V` | Open or hide the clipboard hub and settings |
| `Alt+1` to `Alt+4` | Paste a pinned item |
| `Esc` | Close the floating window |

## Install and configure

1. Download the Windows portable ZIP from [Releases](https://github.com/enrelu/ai-companion-desktop/releases/latest).
2. Extract it and run `ai-companion-desktop.exe`.
3. Open settings with `Alt+Shift+V`, enter a Gemini API key from [Google AI Studio](https://aistudio.google.com/), check the available models and save your selection.

The interface currently uses Spanish labels. Provider availability and pricing can change; check Google's terms before using the API.

## Privacy

Text submitted to AI actions is sent to Google Gemini. Avoid sending confidential information unless authorized.

The app stores its settings, Gemini API key, clipboard history and pins in a local `settings.json` file. The key is not encrypted by the application in the current implementation. Clipboard history can include sensitive copied text; clear it when needed and protect access to your Windows account and backups.

## Development

Install Node.js, Rust and the [Tauri prerequisites for Windows](https://v2.tauri.app/start/prerequisites/). Then:

```bash
git clone https://github.com/enrelu/ai-companion-desktop.git
cd ai-companion-desktop
npm install
npm run tauri dev
```

To build the frontend and release executable:

```bash
npm run build
cd src-tauri
cargo build --release
```

The executable is generated under `src-tauri/target/release/`.
