# `dsh-cua-linux`

Native **Linux X11 + AT-SPI2 Computer Use provider** for [DeepSeek Harness (`@deepseek-ai/dsh`)](https://github.com/deepseek-ai/deepseek-harness), built on the same `@deepseek-ai/dsh-cua` architecture as DeepSeek's macOS and Windows native providers.

Instead of crude full-screen click wrappers, `dsh-cua-linux` plugs directly into DeepSeek Harness's shared `installCua()` pipeline — unlocking the full native experience on Linux X11:

- **Full `Plugins → Computer use` UI** — live Enable/Disable toggle, System Permissions status, Application Permissions (Allowed / Blocked), and **Allow requests to use the system mouse and keyboard** preference.
- **Native Per-App Consent & Freedesktop PNG Icons** — application approval cards in chat and live **Session Panel** app activity rows (`Active` / `Idle` / `Finished`) using real GTK/Freedesktop icons.
- **Native DeepSeek `cua` Object Runtime (`cua_run_code` / PTC)** — `CuaApp` and `CuaWindow` handles, `getAccessibilityTree()`, `screenshot()`, `invoke()`, `setValue()`, `selectText()`, `click()`, `drag()`, `scroll()`, `typeText()`, clipboard-preserving `paste()`, `pressKey()`, and `sendKeyEvent()`.
- **AT-SPI2 Accessibility Tree in DeepSeek AX Syntax** — maps Linux AT-SPI2 roles, states, actions, values, and screen bounds into the exact compact AX format DeepSeek-V4.1 was trained on (`AXWindow`, `AXButton`, `AXTextField`, `AXCheckBox`, `AXMenuBar`, etc.), with `showDiff` support and bounded traversal budgets.
- **Zero Compilation, Minimal Dependencies** — pure ESM Cordis plugin + a single-file Python 3 helper using standard Linux desktop libraries (`Wnck-3.0`, `Atspi-2.0`, `GdkX11-3.0`, `GdkPixbuf-2.0`, `Gio-2.0`, `Gtk-3.0`, `xdotool`, `xclip`).

---

## System Prerequisites (Linux X11)

`dsh-cua-linux` targets **X11 desktop sessions** (XFCE, MATE, Cinnamon, KDE/GNOME on Xorg, Openbox, i3, or isolated `Xvfb` sandboxes).

### Ubuntu / Debian
```bash
sudo apt-get update
sudo apt-get install -y \
  python3 python3-gi gir1.2-gtk-3.0 gir1.2-wnck-3.0 gir1.2-atspi-2.0 \
  at-spi2-core xdotool xclip
```

### Fedora
```bash
sudo dnf install -y \
  python3 python3-gobject gtk3 libwnck3 at-spi2-core xdotool xclip
```

### Arch Linux
```bash
sudo pacman -S --needed \
  python python-gobject gtk3 libwnck3 at-spi2-core xdotool xclip
```

Verify your environment at any time:
```bash
python3 bin/dsh-cua-linux-helper --check
```

---

## Quick Start with DeepSeek Harness (`@deepseek-ai/dsh`)

1. **Install the plugin into your `web` (or `tui`) profile:**
   ```bash
   dsh plugin --profile web add github:midhatn/dsh-cua-linux
   ```
   *(Or from a local clone: `dsh plugin --profile web add /path/to/dsh-cua-linux`)*

2. **Launch DeepSeek Harness with the included patch (`examples/cordis.patch.yml`):**
   ```bash
   dsh --profile web --patch examples/cordis.patch.yml
   ```
   Open the printed `http://127.0.0.1:3080/?token=...` URL in your browser and open **Plugins → Computer use** — you should see Computer Use enabled with **Accessibility: Allowed** and **Screen Recording: Allowed**.

   > **Using a local multimodal server (Project Maya, llama.cpp, vLLM)?**
   > See [`examples/local-openai.patch.yml`](examples/local-openai.patch.yml) for a complete patch routing DeepSeek Harness to a local OpenAI-compatible `/v1` endpoint with `input: [text, image]`.

---

## Implemented Protocol Surface

All **25** `@deepseek-ai/dsh-cua` model operations + **5** host/UI operations are implemented and schema-validated against `@deepseek-ai/dsh-cua/protocol`:

| Category | Methods | Linux Implementation |
| :--- | :--- | :--- |
| **Discovery & Lifecycle** | `getCapabilities`, `listApps`, `findApps`, `getApp`, `launchApp` | `Gio.DesktopAppInfo` + `Wnck.Screen` + `/proc/<pid>` tree matching, deterministic SHA-256 app identity, `gtk-launch` / `Gio.DesktopAppInfo.launch` |
| **Windows & Capture** | `listWindows`, `activate`, `show`, `screenshot` | `Wnck` geometry/workspace/active tracking, `xdotool windowactivate`, `GdkX11` window capture with root-crop fallback |
| **Accessibility (AT-SPI2)** | `getState` (`details`, `includeMenus`, `showDiff`, `maxElements`, `maxDepth`), `listActions`, `getActionSchema`, `invoke`, `performAction`, `setValue`, `selectText` | `Atspi-2.0` tree traversal formatted in DeepSeek AX syntax, `Action` / `EditableText` / `Text` / `Value` interfaces with X11 fallback |
| **Mouse & Keyboard** | `click` (element or pixel/relative), `mouseMove`, `toggleMouse`, `drag`, `scroll`, `typeText`, `paste`, `pressKey`, `sendKeyEvent` | `xdotool` (XTest) with modifier management, stepped smooth drags, and clipboard-preserving `xclip` paste |
| **UI & Safety** | `permissionStatus`, `requestPermission`, `openPermissionSettings`, `applicationIcons`, `getHeldInputs`, `releaseHeldInputs` | Live X11/AT-SPI checks, `Gtk.IconTheme` + `Wnck` 48×48 PNG data URLs, per-connection held input cleanup on exit |

---

## Testing

The included end-to-end suite launches a real GTK3 fixture app (`test/gtk-fixture.py`) and exercises all 30 protocol methods (including live button clicks, checkbox toggles, text editing, clipboard-preserving paste, drags, scrolls, screenshots, and held-input cleanup):

```bash
# Recommended: run inside an isolated Xvfb display so tests never touch your main desktop
Xvfb :99 -screen 0 1280x720x24 -ac &
DISPLAY=:99 openbox &
DISPLAY=:99 npm test
```

To also validate every helper response against `@deepseek-ai/dsh-cua`'s live Zod schemas:
```bash
DISPLAY=:99 DSH_CUA_PROTOCOL_JS=/path/to/node_modules/@deepseek-ai/dsh-cua/lib/protocol.js npm test
```

---

## Known Limitations

- **X11 only (for now):** Wayland compositors restrict global pointer injection and arbitrary window capture outside xdg-desktop-portal / compositor protocols. Use an X11 session or `Xvfb` sandbox.
- **Electron-only previews/animations:** `@deepseek-ai/dsh-app-cast` (shared GPU texture previews) and `@deepseek-ai/dsh-cua-animations` require Electron Desktop shared-texture / native animator binaries shipped only for macOS and Windows; `dsh-cua-linux` intentionally omits them in `cua-runtime` so web/TUI/CLI profiles start with zero warnings.
- **Non-AT-SPI apps:** Pure OpenGL/SDL/custom canvas apps expose minimal AT-SPI2 children; DeepSeek falls back naturally to `win.screenshot()` + pixel/relative `[0..999]` coordinates (guided by `lib/guidance.mjs`).

---

## License

[MIT](LICENSE)
