# AI Companion Desktop

A lightweight Windows desktop companion built with Tauri 2.0 and Google Gemini. Open a floating AI text assistant from a global shortcut, or use the clipboard hub to search recent items, pin important snippets, and quick-paste from anywhere.

![Clipboard Hub](docs/hub-history.png)

## Features

### Floating AI Assistant (HUD)

![Floating AI HUD](docs/hud-floating.png)

- **6 AI actions**: Asymmetric translation (ES ⇄ EN) with `Professional`, `Casual`, or `Concise` tone, **Make Native**, **Smart Reply** (3 drafts), **Code/Error diagnosis**, **TL;DR summary**, and **Proofreader**.
- **Context explanations**: Inspect idioms and nuances in a separate panel without overwriting your main result.
- **Manual input & original preview**: Type or paste directly when opened without selected text, and toggle the original text preview at any time.
- **One-step actions**: Copy, listen with TTS, or replace the selected text directly in the active application.

### Clipboard Hub

- **Automatic history**: Keeps the last 20 unpinned clipboard entries alongside unlimited pinned (`📌`) items that never expire.
- **Natural workflow**: Single-click (or `Enter`) copies an item; double-click (or `Ctrl+Enter`) hides the hub and pastes directly into your previous window.
- **Search & filters**: Search in real time and filter by `Pinned`, `Text`, `Code`, or `Links/Email`.
- **Direct actions**: Send any history entry straight to the AI HUD, open URLs in your browser, pin/unpin, or delete individual items.
- **Presentation Mode**: Pause clipboard capture and global popup shortcuts from the top bar, Settings, or the System Tray icon.

### Configurable Shortcuts & Settings

![Settings and Shortcuts Editor](docs/hub-settings.png)

- **Custom global hotkeys**: Rebind the HUD, Hub, and quick-paste (`#1`–`#4`) shortcuts interactively in Settings with conflict validation and one-click reset.
- **Quick-paste mode**: Choose whether `Alt+1`–`Alt+4` (or your custom keys) paste the **4 most recent history items** (default) or the **first 4 pinned items**.
- **Gemini model selector**: Fetch and filter stable text-generation Gemini models with Free Tier quota details (`RPM`, `RPD`, context length).
- **Theme & autostart**: Dark, Light, or System theme synced across Hub and HUD, plus optional Windows autostart.

## Default Keyboard Shortcuts

All global shortcuts can be customized in **Ajustes → Atajos de Teclado Globales**:

| Shortcut | Scope | Action |
| --- | --- | --- |
| `Alt+T` / `Alt+V` | Global | Open the floating AI HUD with selected text |
| `Alt+Shift+V` | Global | Show or hide the Clipboard Hub & Settings |
| `Alt+1` – `Alt+4` | Global | Quick-paste item `#1`–`#4` into the active app |
| `↑` / `↓` | Hub | Navigate clipboard items |
| `Enter` | Hub | Copy selected item |
| `Ctrl+Enter` | Hub | Paste selected item into previous window |
| `Ctrl+F` / `Esc` | Hub | Focus search / clear search or hide Hub |
| `1` – `6` | HUD | Switch AI action tab |
| `Ctrl+Enter` | HUD | Process manual text or replace in active app |
| `Ctrl+Shift+C` / `Esc` | HUD | Copy result / close HUD |

## Install and Configure

1. Download the Windows portable ZIP from [Releases](https://github.com/enrelu/ai-companion-desktop/releases/latest).
2. Extract it and run `ai-companion-desktop.exe`.
3. Open **Ajustes** (`Alt+Shift+V`), enter a Gemini API key from [Google AI Studio](https://aistudio.google.com/), click **Comprobar** to load available models, and select one.

> Note: The application UI is currently in Spanish. Gemini API availability and quotas depend on your Google AI Studio tier.

## Privacy

Text submitted to AI actions is sent to Google Gemini. Avoid sending confidential information unless authorized.

Settings, your Gemini API key, custom shortcuts, pinned snippets, and clipboard history are stored locally in `settings.json`. The API key is not encrypted by the application in the current implementation; clear clipboard history when needed (or enable **Modo Presentación** while sharing your screen) and protect access to your Windows account.

## Development

Install Node.js, Rust, and the [Tauri prerequisites for Windows](https://v2.tauri.app/start/prerequisites/). Then:

```bash
git clone https://github.com/enrelu/ai-companion-desktop.git
cd ai-companion-desktop
npm install
npm run tauri dev
```

To build the frontend and Windows release executable:

```bash
npm run build
npm run tauri build -- --no-bundle
```

The executable is generated under `src-tauri/target/release/ai-companion-desktop.exe`.
