'use strict'

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const VERSION = '1.1.0'

function lingxiHome() {
  return process.env.LINGXI_HOME || path.join(os.homedir(), '.lingxi')
}

function configFile() {
  return path.join(lingxiHome(), 'config.json')
}

function secretsFile() {
  return path.join(lingxiHome(), 'secrets.env')
}

function parseEnvFile(text) {
  const result = {}
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    let line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    if (line.startsWith('export ')) line = line.slice(7).trim()
    const eq = line.indexOf('=')
    if (eq <= 0) continue
    const key = line.slice(0, eq).trim()
    let value = line.slice(eq + 1).trim()
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1)
    }
    if (key) result[key] = value
  }
  return result
}

function readSecrets() {
  try {
    return parseEnvFile(fs.readFileSync(secretsFile(), 'utf8'))
  } catch {
    return {}
  }
}

function expandHome(input) {
  const value = String(input || '')
  if (value === '~') return os.homedir()
  if (value.startsWith('~/') || value.startsWith('~\\')) return path.join(os.homedir(), value.slice(2))
  return value
}

function defaultKbPath() {
  return path.join(os.homedir(), 'Documents', '灵犀知识库')
}

function readBridgeConfig() {
  try {
    const raw = JSON.parse(fs.readFileSync(configFile(), 'utf8'))
    return raw && typeof raw === 'object' ? raw : {}
  } catch {
    return {}
  }
}

function writeBridgeConfig(patch = {}) {
  const current = readBridgeConfig()
  const next = {
    ...current,
    ...patch,
    updatedAt: new Date().toISOString()
  }
  if (patch.kbs) next.kbs = patch.kbs
  fs.mkdirSync(path.dirname(configFile()), { recursive: true })
  fs.writeFileSync(configFile(), `${JSON.stringify(next, null, 2)}\n`, 'utf8')
  return next
}

function launcherPath() {
  const name = process.platform === 'win32' ? 'lingxi.cmd' : 'lingxi'
  return path.join(lingxiHome(), 'bin', name)
}

function entryPath() {
  return path.resolve(__dirname, '..', 'bin', 'lingxi.mjs')
}

function resolveKb(explicit) {
  const fromArg = explicit && explicit !== true ? expandHome(explicit) : ''
  const fromEnv = process.env.LINGXI_KB ? expandHome(process.env.LINGXI_KB) : ''
  const cfg = readBridgeConfig()
  const fromConfig = cfg.root ? expandHome(cfg.root) : ''
  const chosen = fromArg || fromEnv || fromConfig || defaultKbPath()
  return path.resolve(chosen)
}

/**
 * 生成外部客户端调用 MCP 时使用的命令与参数。
 * 桌面端运行过之后会生成 ~/.lingxi/bin/lingxi 启动器，此时优先使用启动器（无需系统安装 Node）。
 */
function mcpCommand(root, extraArgs = ['mcp']) {
  const launcher = launcherPath()
  const args = [...extraArgs]
  if (root && !args.includes('--kb')) args.push('--kb', root)
  if (fs.existsSync(launcher)) {
    return { command: launcher, args }
  }
  return { command: 'node', args: [entryPath(), ...args] }
}

function summarizeConfig() {
  const cfg = readBridgeConfig()
  return {
    version: VERSION,
    configFile: configFile(),
    home: lingxiHome(),
    launcher: launcherPath(),
    launcherExists: fs.existsSync(launcherPath()),
    root: resolveKb(),
    kbs: Array.isArray(cfg.kbs) ? cfg.kbs : [],
    updatedAt: cfg.updatedAt || ''
  }
}

module.exports = {
  VERSION,
  lingxiHome,
  configFile,
  secretsFile,
  parseEnvFile,
  readSecrets,
  expandHome,
  defaultKbPath,
  readBridgeConfig,
  writeBridgeConfig,
  launcherPath,
  entryPath,
  resolveKb,
  mcpCommand,
  summarizeConfig
}
