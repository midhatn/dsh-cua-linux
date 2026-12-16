/** Linux X11 + AT-SPI2 operation guidance for @deepseek-ai/dsh-cua. */
import { COMMON_GUIDANCE, PLATFORM_INPUT_NOTES } from '@deepseek-ai/dsh-cua/guidance'

const LINUX_PLATFORM_NOTES = [
  'You are operating a Linux X11 desktop through the native Computer Use application and window API (Wnck + AT-SPI2 + X11).',
  'Use Linux keyboard shortcuts: use `ctrl` (not `command`) for copy (`ctrl+c`), paste (`ctrl+v`), select all (`ctrl+a`), address bar (`ctrl+l`), new tab (`ctrl+t`), save (`ctrl+s`), and `alt+F4` to close windows.',
  'Prefer reading the accessibility tree (`win.getAccessibilityTree()`) and invoking elements or clicking element IDs first; use `win.screenshot()` with screenshot-pixel or relative `[0..999]` coordinates when a canvas, terminal, or OpenGL viewport exposes few AT-SPI nodes.',
  'Always verify the outcome of actions with a fresh `getAccessibilityTree()` or `screenshot()`.',
].join('\n')

const TREE_ADVICE = {
  raw: 'In persistent PTC, capture a large tree with `const tree = await win.getAccessibilityTree()`. Filter its lines in memory, or save it with `await tools.write({ file_path: path, content: tree })` and search with `tools.grep`.',
  standalone: 'Capture a large tree with `const tree = await win.getAccessibilityTree()`. Filter its lines in memory and use `inspect` to display the matches you need.',
}

export function linuxGuidance(kind, _systemInput = true) {
  const base = COMMON_GUIDANCE.replace(PLATFORM_INPUT_NOTES, LINUX_PLATFORM_NOTES)
  return `${base}\n\n${TREE_ADVICE[kind] ?? TREE_ADVICE.standalone}`
}
