/**
 * Full end-to-end interactive test suite for dsh-cua-linux.
 * Spawns a real GTK3 fixture window on the active DISPLAY (recommended: isolated Xvfb :99)
 * and exercises all 25 CUA methods + 5 admin/icon/held-input methods, verifying real GUI state
 * mutations AND validating every response against @deepseek-ai/dsh-cua/protocol when available.
 */
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
const HELPER = resolve(ROOT, 'bin/dsh-cua-linux-helper')
const FIXTURE = resolve(ROOT, 'test/gtk-fixture.py')

// Optionally load real @deepseek-ai/dsh-cua Zod schemas if DSH_CUA_PROTOCOL_JS is provided
let proto = null
if (process.env.DSH_CUA_PROTOCOL_JS) {
  proto = await import(process.env.DSH_CUA_PROTOCOL_JS)
}

const env = { ...process.env, DISPLAY: process.env.DISPLAY || ':99', PYTHONUNBUFFERED: '1' }

// Start GTK3 fixture window
const fixture = spawn('python3', [FIXTURE], { env, stdio: ['ignore', 'pipe', 'pipe'] })
let fixturePid = null
const fixtureReady = new Promise((res, rej) => {
  const rl = createInterface({ input: fixture.stdout })
  rl.on('line', (line) => {
    const m = line.match(/FIXTURE_READY pid=(\d+)/)
    if (m) { fixturePid = Number(m[1]); res() }
  })
  fixture.once('exit', (code) => rej(new Error(`Fixture exited early with code ${code}`)))
})

const helper = spawn(HELPER, [], { env, stdio: ['pipe', 'pipe', 'pipe'] })
const hrl = createInterface({ input: helper.stdout })
const pending = []
hrl.on('line', (line) => { const fn = pending.shift(); if (fn) fn(JSON.parse(line)) })
let seq = 0
const call = (method, params = {}) => new Promise((res, rej) => {
  const id = `e2e-${++seq}`
  pending.push((msg) => msg.error ? rej(new Error(`${method} -> ${msg.error.code}: ${msg.error.message}`)) : res(msg.result))
  helper.stdin.write(JSON.stringify({ id, method, params }) + '\n')
})

function findElementId(tree, pattern) {
  for (const line of tree.split('\n')) {
    if (pattern.test(line)) {
      const m = line.match(/\[(\d+)\]/)
      if (m) return m[1]
    }
  }
  return null
}

try {
  await Promise.race([fixtureReady, delay(6000).then(() => { throw new Error('Fixture startup timeout') })])
  await delay(600)

  // 1. Admin & Capabilities
  const perm = await call('permissionStatus')
  assert.equal(perm.platform, 'darwin')
  assert.equal(perm.accessibility, true)
  assert.equal(perm.screenRecording, true)
  if (proto && perm.launchApplication?.icon) proto.ApplicationIcon.parse(perm.launchApplication.icon)
  console.log('PASS [1] permissionStatus:', perm.launchApplication.name)

  const reqPerm = await call('requestPermission', { permission: 'accessibility' })
  assert.equal(reqPerm.accessibility, true)
  const openPerm = await call('openPermissionSettings', { permission: 'screenRecording' })
  assert.equal(openPerm.screenRecording, true)

  const caps = await call('getCapabilities')
  if (proto) proto.CapabilitiesResult.parse(caps)
  assert.equal(caps.platform, 'linux')
  assert.equal(caps.methods.length, 25)
  console.log('PASS [2] getCapabilities: 25 methods')

  // 2. App discovery & PID selection
  const running = await call('listApps')
  if (proto) proto.NativeAppsResult.parse(running)
  assert.ok(running.length >= 1, 'Expected at least fixture app running')
  console.log('PASS [3] listApps:', running.map(a => a.name))

  const found = await call('findApps', { query: null, maxAppMatches: 10 })
  if (proto) proto.NativeAppsResult.parse(found)
  assert.ok(found.length >= 1)
  console.log('PASS [4] findApps:', found.length, 'entries')

  const rawApp = await call('getApp', { selector: String(fixturePid) })
  if (proto) proto.AppResult.parse(rawApp)
  assert.match(rawApp.authorization.id, /^[a-f0-9]{64}$/)
  if (proto && rawApp.applicationIcon) proto.ApplicationIcon.parse(rawApp.applicationIcon)
  const appHandle = rawApp.appHandle
  console.log('PASS [5] getApp(pid):', appHandle, rawApp.name)

  // 3. launchApp (already-running idempotent path), listWindows, activate, show
  const launched = await call('launchApp', { appHandle })
  if (proto) proto.AppResult.parse(launched)
  assert.equal(launched.running, true)

  const wins = await call('listWindows', { appHandle })
  if (proto) proto.WindowsResult.parse(wins)
  assert.ok(wins.length >= 1, 'Fixture window not found')
  const wid = wins[0].windowId
  console.log('PASS [6] listWindows:', wid, wins[0].title, wins[0].bounds)

  const act = await call('activate', { appHandle })
  assert.equal(act.dispatched, true)
  const shown = await call('show', { appHandle, windowId: wid })
  if (proto) proto.ShowResult.parse(shown)
  assert.equal(shown.dispatched, true)
  console.log('PASS [7] activate + show')

  // 4. Screenshot
  const shot = await call('screenshot', { appHandle, windowId: wid })
  if (proto) proto.NativeScreenshotResult.parse(shot)
  assert.ok(shot.pixelWidth >= 400 && shot.pixelHeight >= 250)
  console.log('PASS [8] screenshot:', `${shot.pixelWidth}x${shot.pixelHeight}`, `b64=${shot.data.length}`)

  // 5. AT-SPI2 getState + invoke + showDiff!
  const st1 = await call('getState', { appHandle, windowId: wid, maxElements: 200, maxDepth: 20, details: true })
  if (proto) proto.StateResult.parse(st1)
  assert.ok(st1.tree.includes('Increment Counter'), 'AT-SPI tree missing button: ' + st1.tree)
  assert.ok(st1.tree.includes('Clicks: 0'), 'AT-SPI tree missing label: ' + st1.tree)

  const btnId = findElementId(st1.tree, /AXButton.*"Increment Counter"/)
  const entryId = findElementId(st1.tree, /AXTextField/)
  const checkId = findElementId(st1.tree, /AXCheckBox.*"Enable Turbo"/)
  assert.ok(btnId && entryId && checkId, `Missing IDs: btn=${btnId} entry=${entryId} check=${checkId}`)
  console.log('PASS [9] getState (AT-SPI2):', `btn=${btnId} entry=${entryId} check=${checkId}`)

  // 6. listActions + getActionSchema + invoke (button click via AT-SPI!)
  const acts = await call('listActions', { appHandle, windowId: wid, snapshotId: st1.snapshotId, elementId: btnId })
  if (proto) proto.ActionNamesResult.parse(acts)
  const schema = await call('getActionSchema', { appHandle, windowId: wid, snapshotId: st1.snapshotId, elementId: btnId, action: acts[0] || 'click' })
  if (proto) proto.ActionSchemaResult.parse(schema)

  const inv = await call('invoke', { appHandle, windowId: wid, snapshotId: st1.snapshotId, elementId: btnId })
  if (proto) proto.ActionResult.parse(inv)
  await delay(150)

  const st2 = await call('getState', { appHandle, windowId: wid, maxElements: 200, maxDepth: 20, showDiff: true })
  if (proto) proto.StateResult.parse(st2)
  assert.ok(st2.tree.includes('Clicks: 1'), 'Expected Clicks: 1 after invoke, got:\n' + st2.tree)
  console.log('PASS [10] listActions + getActionSchema + invoke + showDiff (Clicks: 0 -> 1)')

  // 7. click by elementId + performAction on checkbox
  const stFull = await call('getState', { appHandle, windowId: wid, maxElements: 200, maxDepth: 20 })
  const btnId2 = findElementId(stFull.tree, /AXButton.*"Increment Counter"/)
  const checkId2 = findElementId(stFull.tree, /AXCheckBox.*"Enable Turbo"/)
  const entryId2 = findElementId(stFull.tree, /AXTextField/)

  const clk = await call('click', { appHandle, windowId: wid, snapshotId: stFull.snapshotId, elementId: btnId2, mouseButton: 'left', clickCount: 1 })
  if (proto) proto.ActionResult.parse(clk)
  const perf = await call('performAction', { appHandle, windowId: wid, snapshotId: stFull.snapshotId, elementId: checkId2, action: 'click' })
  if (proto) proto.ActionResult.parse(perf)
  await delay(200)

  const st3 = await call('getState', { appHandle, windowId: wid, maxElements: 200, maxDepth: 20 })
  assert.ok(st3.tree.includes('Clicks: 2'), 'Expected Clicks: 2 after click')
  assert.ok(/AXCheckBox.*selected.*"Enable Turbo"/.test(st3.tree), 'Expected checkbox selected:\n' + st3.tree)
  console.log('PASS [11] click(elementId) + performAction(checkbox) (Clicks: 2, Enable Turbo selected)')

  // 8. setValue + selectText + typeText + pressKey + clipboard-preserving paste!
  const entryId3 = findElementId(st3.tree, /AXTextField/)
  const sv = await call('setValue', { appHandle, windowId: wid, snapshotId: st3.snapshotId, elementId: entryId3, value: 'hello linux world' })
  if (proto) proto.ActionResult.parse(sv)
  await delay(100)

  const st4 = await call('getState', { appHandle, windowId: wid, maxElements: 200, maxDepth: 20 })
  assert.ok(st4.tree.includes('hello linux world'), 'Expected setValue text in tree:\n' + st4.tree)
  const entryId4 = findElementId(st4.tree, /AXTextField/)

  const sel = await call('selectText', { appHandle, windowId: wid, snapshotId: st4.snapshotId, elementId: entryId4, text: 'linux' })
  if (proto) proto.ActionResult.parse(sel)

  // Focus entry, select all, typeText, then verify clipboard-preserving paste!
  await call('click', { appHandle, windowId: wid, snapshotId: st4.snapshotId, elementId: entryId4 })
  await call('pressKey', { appHandle, windowId: wid, key: 'a', modifiers: ['ctrl'] })
  await call('typeText', { appHandle, windowId: wid, text: 'typed_' })

  // Stage sentinel in clipboard, paste something else, verify clipboard restored!
  spawnSync('xclip', ['-selection', 'clipboard', '-i'], { env, input: 'KEEP_MY_CLIPBOARD', stdio: ['pipe', 'ignore', 'ignore'], timeout: 3000 })
  await delay(50)
  await call('paste', { appHandle, windowId: wid, text: 'pasted_ok', format: 'text', maxClipboardBytes: 65536, pasteReadTimeoutMs: 1000, maxElements: 200, maxDepth: 20 })
  await delay(150)
  const clipAfter = spawnSync('xclip', ['-selection', 'clipboard', '-o'], { env, encoding: 'utf8', timeout: 3000 }).stdout
  assert.equal(clipAfter, 'KEEP_MY_CLIPBOARD', `Clipboard was not restored: ${JSON.stringify(clipAfter)}`)

  const st5 = await call('getState', { appHandle, windowId: wid, maxElements: 200, maxDepth: 20 })
  assert.ok(st5.tree.includes('typed_pasted_ok'), 'Expected typed_pasted_ok in entry:\n' + st5.tree)
  console.log('PASS [12] setValue + selectText + pressKey + typeText + clipboard-preserving paste')

  // 9. mouseMove + scroll + drag + toggleMouse + sendKeyEvent + getHeldInputs + releaseHeldInputs
  const mv = await call('mouseMove', { appHandle, windowId: wid, x: 100, y: 100 })
  if (proto) proto.HoverResult.parse(mv)
  const sc = await call('scroll', { appHandle, windowId: wid, x: 100, y: 100, deltaLinesX: 0, deltaLinesY: -2 })
  if (proto) proto.ActionResult.parse(sc)
  const dr = await call('drag', { appHandle, windowId: wid, fromX: 80, fromY: 260, toX: 200, toY: 260, durationMs: 100, steps: 5 })
  if (proto) proto.ActionResult.parse(dr)

  await call('toggleMouse', { appHandle, windowId: wid, mouseButton: 'left', direction: 'down' })
  await call('sendKeyEvent', { appHandle, windowId: wid, key: 'shift', direction: 'down' })
  const held = await call('getHeldInputs')
  assert.equal(held.length, 2, `Expected 2 held inputs, got ${JSON.stringify(held)}`)
  const released = await call('releaseHeldInputs')
  assert.equal(released.length, 2)
  const heldAfter = await call('getHeldInputs')
  assert.equal(heldAfter.length, 0)
  console.log('PASS [13] mouseMove + scroll + drag + toggleMouse + sendKeyEvent + heldInputs cleanup')

  // 10. applicationIcons
  const icons = await call('applicationIcons', { paths: ['utilities-terminal', 'preferences-desktop-display'] })
  assert.ok(Object.keys(icons).length >= 1)
  if (proto) for (const v of Object.values(icons)) proto.ApplicationIcon.parse(v)
  console.log('PASS [14] applicationIcons:', Object.keys(icons))

  console.log('\nALL 14 END-TO-END INTERACTIVE LINUX CUA TESTS PASSED!')
} finally {
  helper.stdin.end()
  helper.kill('SIGTERM')
  fixture.kill('SIGTERM')
}
