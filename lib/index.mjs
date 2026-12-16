/**
 * Native Linux X11 + AT-SPI2 Computer Use provider for DeepSeek Harness (@deepseek-ai/dsh-cua).
 * Plugs directly into DeepSeek Harness's shared `installCua` pipeline so Linux X11 users get
 * the native Plugins -> Computer use UI, system permission badges, per-app consent dialogs
 * with Freedesktop PNG icons, live Session Panel app activity, and the full `cua` object API.
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import Schema from '@deepseek-ai/schemastery'
import { installCua } from '@deepseek-ai/dsh-cua'
import { CuaConfigFields } from '@deepseek-ai/dsh-cua/config'
import { linuxGuidance } from './guidance.mjs'

const CAPABILITIES = {
  platform: 'linux',
  systemInput: true,
  methods: [
    'activate', 'click', 'drag', 'findApps', 'getActionSchema', 'getApp', 'getCapabilities',
    'getState', 'invoke', 'launchApp', 'listActions', 'listApps', 'listWindows', 'mouseMove',
    'paste', 'performAction', 'pressKey', 'screenshot', 'scroll', 'selectText', 'sendKeyEvent',
    'setValue', 'show', 'toggleMouse', 'typeText',
  ],
  appLevelAccessibility: true,
  keyboard: ['app', 'window'],
  browser: false,
  coordinateSpace: 'screenshot-pixels',
}

/** Cordis plugin identity. */
export const name = 'cua-linux'

/** Host services required by shared CUA execution. */
export const inject = ['computerUse', 'tools', 'systemPrompt', 'subprocess', 'agents']

export const Config = Schema.object({
  ...CuaConfigFields,
  maxElements: CuaConfigFields.maxElements.max(10000).default(5000),
  maxDepth: CuaConfigFields.maxDepth.max(100).default(50),
})

function buildHelperEnv() {
  const env = {
    ...process.env,
    DISPLAY: process.env.DISPLAY || ':0',
    PYTHONUNBUFFERED: '1',
  }
  if (!env.XAUTHORITY) {
    const defaultXauth = join(homedir(), '.Xauthority')
    if (existsSync(defaultXauth)) {
      env.XAUTHORITY = defaultXauth
    }
  }
  return env
}

function createStdioNativeChannel(_owner, nativeConfig) {
  const child = spawn(nativeConfig.helperPath, [], {
    cwd: nativeConfig.cwd,
    env: buildHelperEnv(),
    stdio: ['pipe', 'pipe', 'pipe'],
  })

  // Drain stderr continuously so diagnostic messages never stall the helper pipe.
  child.stderr.on('data', () => {})

  let settled = false
  let resolveDone
  let rejectDone
  const done = new Promise((res, rej) => {
    resolveDone = res
    rejectDone = rej
  })
  done.catch(() => {})

  child.once('error', (err) => {
    if (!settled) {
      settled = true
      rejectDone(err)
    }
  })

  child.once('close', (code, sig) => {
    if (!settled) {
      settled = true
      if (code === 0 || sig === 'SIGTERM' || sig === 'SIGINT') resolveDone()
      else rejectDone(new Error(`dsh-cua-linux-helper exited with code=${code} signal=${sig}`))
    }
  })

  let closing = false
  let killTimer
  const close = () => {
    if (closing) return
    closing = true
    try { child.stdin.end() } catch {}
    killTimer = setTimeout(() => {
      try { child.kill('SIGTERM') } catch {}
      setTimeout(() => { try { child.kill('SIGKILL') } catch {} }, 1500).unref()
    }, Math.min(nativeConfig.graceMs ?? 5000, 3000))
    killTimer.unref()
  }

  const waitForClose = async () => {
    close()
    try { await done } catch {}
    clearTimeout(killTimer)
  }

  return {
    stdin: child.stdin,
    stdout: child.stdout,
    done,
    close,
    waitForClose,
  }
}

export async function apply(ctx, config) {
  const defaultHelper = resolve(fileURLToPath(new URL('../bin/dsh-cua-linux-helper', import.meta.url)))
  const helperPath = config.helperPath ?? defaultHelper
  if (!isAbsolute(helperPath)) {
    throw new Error('Linux CUA helperPath must be absolute')
  }

  installCua(ctx, config, {
    helperPath,
    createChannel: createStdioNativeChannel,
    heldInputState: true,
    acceptsPidSelector: true,
    capabilities: CAPABILITIES,
    getGuidance: (kind, systemInput) => linuxGuidance(kind, systemInput),
    permissionParameters: (_method, permission, _locale) => ({ permission }),
  })
}
