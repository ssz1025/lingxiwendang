const { app, BrowserWindow, ipcMain, clipboard, dialog, shell, protocol, net } = require('electron')
const fs = require('node:fs')
const fsp = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { execFile } = require('node:child_process')
const { retrieve, invalidate: invalidateIndex } = require('./retrieval.cjs')

function cliBaseDir() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'lingxi')
    : path.join(__dirname, '..', 'tools', 'lingxi')
}

const kbLib = require(path.join(cliBaseDir(), 'lib', 'kb.cjs'))
const agentsLib = require(path.join(cliBaseDir(), 'lib', 'agents.cjs'))
const kbConfigLib = require(path.join(cliBaseDir(), 'lib', 'config.cjs'))

const isDev = Boolean(process.env.VITE_DEV_SERVER_URL)

app.setName('灵犀文档')

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'kbasset',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true }
  }
])

const MIME = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif'
}

const DEFAULT_AI = {
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: '',
  model: 'deepseek-chat',
  temperature: 0.7
}

let mainWindow = null
let config = null
const aiControllers = new Map()

/* ---------------------------------- 配置 ---------------------------------- */

function configPath() {
  return path.join(app.getPath('userData'), 'config.json')
}

function defaultRoot() {
  return path.join(app.getPath('documents'), '灵犀知识库')
}

function migrateLegacyRoot() {
  const legacy = path.join(app.getPath('documents'), '墨记知识库')
  const next = defaultRoot()
  try {
    if (!fs.existsSync(legacy)) return null
    if (!fs.existsSync(next)) fs.renameSync(legacy, next)
    return fs.existsSync(next) ? next : null
  } catch {
    return null
  }
}

function migrateLegacyConfig() {
  try {
    if (fs.existsSync(configPath())) return
    const legacy = path.join(app.getPath('appData'), '墨记 Markdown', 'config.json')
    if (!fs.existsSync(legacy)) return
    fs.mkdirSync(path.dirname(configPath()), { recursive: true })
    fs.copyFileSync(legacy, configPath())
  } catch {
    /* 迁移失败时使用默认配置 */
  }
}

function loadConfig() {
  migrateLegacyConfig()
  const base = {
    root: defaultRoot(),
    kbs: [],
    recents: [],
    theme: 'light',
    lastDoc: null,
    ai: { ...DEFAULT_AI }
  }
  try {
    const raw = JSON.parse(fs.readFileSync(configPath(), 'utf8'))
    const legacyRoot = path.join(app.getPath('documents'), '墨记知识库')
    if (raw.root && path.resolve(raw.root) === legacyRoot) {
      const migrated = migrateLegacyRoot()
      if (migrated) raw.root = migrated
    }
    const fixLegacyPath = (value) =>
      typeof value === 'string' && value.startsWith(legacyRoot)
        ? path.join(defaultRoot(), path.relative(legacyRoot, value))
        : value
    raw.lastDoc = fixLegacyPath(raw.lastDoc)
    if (Array.isArray(raw.recents)) raw.recents = raw.recents.map(fixLegacyPath)
    const merged = {
      ...base,
      ...raw,
      ai: { ...base.ai, ...(raw.ai || {}) }
    }
    merged.kbs = normalizeKbs(raw.kbs, merged.root)
    return merged
  } catch {
    return { ...base, kbs: normalizeKbs([], base.root) }
  }
}

function normalizeKbs(list, activeRoot) {
  const result = []
  const seen = new Set()
  for (const item of Array.isArray(list) ? list : []) {
    const value = typeof item === 'string' ? item : item && item.path
    if (!value) continue
    const abs = path.resolve(value)
    if (seen.has(abs)) continue
    seen.add(abs)
    result.push({ name: path.basename(abs) || '知识库', path: abs })
  }
  if (activeRoot) {
    const abs = path.resolve(activeRoot)
    if (!seen.has(abs)) result.unshift({ name: path.basename(abs) || '知识库', path: abs })
  }
  return result
}

function configView() {
  return {
    ...config,
    configFile: configPath(),
    secretsFile: kbConfigLib.secretsFile(),
    hasSecretApiKey: Boolean(kbConfigLib.readSecrets().LINGXI_AI_API_KEY)
  }
}

function saveConfig() {
  fs.mkdirSync(path.dirname(configPath()), { recursive: true })
  fs.writeFileSync(configPath(), JSON.stringify(config, null, 2), { encoding: 'utf8', mode: 0o600 })
  try {
    fs.chmodSync(configPath(), 0o600)
  } catch {
    /* Windows 等平台可能不支持 chmod，忽略 */
  }
  syncBridge()
}

/* ------------------------------ IDE / CLI 桥接 ------------------------------ */

function bridgeHome() {
  return path.join(os.homedir(), '.lingxi')
}

function bridgeConfigPath() {
  return path.join(bridgeHome(), 'config.json')
}

function bridgeLauncherPath() {
  return path.join(bridgeHome(), 'bin', process.platform === 'win32' ? 'lingxi.cmd' : 'lingxi')
}

function cliEntryPath() {
  return path.join(cliBaseDir(), 'bin', 'lingxi.mjs')
}

function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`
}

/**
 * 把当前知识库信息与可执行启动器写入 ~/.lingxi，
 * 让任意外部 IDE / AI 客户端无需了解 Electron 即可通过 CLI / MCP 使用知识库。
 */
function syncBridge() {
  try {
    const home = bridgeHome()
    const binDir = path.join(home, 'bin')
    fs.mkdirSync(binDir, { recursive: true })
    let existing = {}
    try {
      const raw = fs.readFileSync(bridgeConfigPath(), 'utf8')
      if (raw) existing = JSON.parse(raw) || {}
    } catch {
      existing = {}
    }
    const merged = {
      ...existing,
      root: config?.root || defaultRoot(),
      kbs: (config?.kbs || []).map((item) => ({ name: item.name, path: item.path })),
      entry: cliEntryPath(),
      launcher: bridgeLauncherPath(),
      app: 'lingxi-docs',
      appVersion: app.getVersion(),
      updatedAt: new Date().toISOString()
    }
    fs.writeFileSync(bridgeConfigPath(), `${JSON.stringify(merged, null, 2)}\n`, 'utf8')
    const entry = cliEntryPath()
    if (!fs.existsSync(entry)) return
    if (process.platform === 'win32') {
      const content = `@echo off\r\nset ELECTRON_RUN_AS_NODE=1\r\n"${process.execPath}" "${entry}" %*\r\n`
      fs.writeFileSync(bridgeLauncherPath(), content, 'utf8')
    } else {
      const content = `#!/bin/sh\n# 由灵犀文档自动生成：让任意 IDE / AI 客户端通过 CLI 或 MCP 使用个人知识库\nexport ELECTRON_RUN_AS_NODE=1\nexec ${shellQuote(
        process.execPath
      )} ${shellQuote(entry)} "$@"\n`
      fs.writeFileSync(bridgeLauncherPath(), content, { encoding: 'utf8', mode: 0o755 })
      fs.chmodSync(bridgeLauncherPath(), 0o755)
    }
  } catch (error) {
    console.warn('同步 CLI/MCP 桥接配置失败：', error?.message || error)
  }
}

function bridgeInfo() {
  const root = config.root
  const launcher = bridgeLauncherPath()
  const entry = cliEntryPath()
  const launcherExists = fs.existsSync(launcher)
  const server = { command: launcher, args: ['mcp', '--kb', root] }
  const snippets = {
    cursor: JSON.stringify({ mcpServers: { lingxi: server } }, null, 2),
    claudeDesktop: JSON.stringify({ mcpServers: { lingxi: server } }, null, 2),
    claudeCode: JSON.stringify({ mcpServers: { lingxi: server } }, null, 2),
    vscode: JSON.stringify({ servers: { lingxi: { type: 'stdio', ...server } } }, null, 2),
    codex: `[mcp_servers.lingxi]\ncommand = ${JSON.stringify(launcher)}\nargs = ["mcp", "--kb", ${JSON.stringify(
      root
    )}]\n`,
    claudeAdd: `claude mcp add lingxi -- ${shellQuote(launcher)} mcp --kb ${shellQuote(root)}`,
    http: `${shellQuote(launcher)} serve --kb ${shellQuote(root)} --port 3789`,
    cliSearch: `${shellQuote(launcher)} search "关键词" --json`
  }
  return {
    root,
    launcher,
    launcherExists,
    entry,
    configFile: bridgeConfigPath(),
    agentsFile: path.join(root, 'AGENTS.md'),
    agentsExists: fs.existsSync(path.join(root, 'AGENTS.md')),
    indexFile: path.join(root, 'AI-INDEX.md'),
    indexExists: fs.existsSync(path.join(root, 'AI-INDEX.md')),
    mcpConfig: bridgeConfigPath(),
    server,
    snippets,
    version: app.getVersion()
  }
}

async function ensureRoot(root) {
  await fsp.mkdir(root, { recursive: true })
  let entries = []
  try {
    entries = (await fsp.readdir(root)).filter((name) => !name.startsWith('.') && name !== 'node_modules')
  } catch {
    entries = []
  }
  if (entries.length) return

  // 新知识库采用与 Obsidian 兼容的标准目录结构，开箱即可使用模板、日记与双链
  for (const item of agentsLib.RECOMMENDED_STRUCTURE) {
    await fsp.mkdir(path.join(root, item.name), { recursive: true })
  }
  await fsp.writeFile(path.join(root, '00-Inbox', '欢迎使用灵犀.md'), WELCOME_DOC, 'utf8')
  await fsp.writeFile(path.join(root, '02-Knowledge', 'Markdown 语法速查.md'), SYNTAX_DOC, 'utf8')
  await fsp.writeFile(path.join(root, '02-Knowledge', '双向链接与知识网络.md'), LINKS_DOC, 'utf8')
  await fsp.writeFile(path.join(root, 'Dashboard.md'), DASHBOARD_DOC, 'utf8')
  await fsp.writeFile(path.join(root, '99-Templates', '每日笔记.md'), DAILY_TEMPLATE, 'utf8')
  await fsp.writeFile(path.join(root, '99-Templates', '会议记录.md'), MEETING_TEMPLATE, 'utf8')
  await fsp.writeFile(path.join(root, '99-Templates', '读书笔记.md'), READING_TEMPLATE, 'utf8')
  await fsp.writeFile(
    path.join(root, 'AGENTS.md'),
    agentsLib.buildAgentsDoc({ root, kbName: path.basename(root), launcher: bridgeLauncherPath() }),
    'utf8'
  )
  await agentsLib.writeIndexDoc({ root, kbName: path.basename(root) })
}

async function initRecommendedStructure(root) {
  const targetRoot = path.resolve(root || config.root)
  await fsp.mkdir(targetRoot, { recursive: true })
  const created = []
  for (const item of agentsLib.RECOMMENDED_STRUCTURE) {
    const dir = path.join(targetRoot, item.name)
    if (!fs.existsSync(dir)) {
      await fsp.mkdir(dir, { recursive: true })
      created.push(`${item.name}/`)
    }
  }
  const dashboard = path.join(targetRoot, 'Dashboard.md')
  if (!fs.existsSync(dashboard)) {
    await fsp.writeFile(dashboard, DASHBOARD_DOC, 'utf8')
    created.push('Dashboard.md')
  }
  const agentsFile = path.join(targetRoot, 'AGENTS.md')
  if (!fs.existsSync(agentsFile)) {
    await fsp.writeFile(
      agentsFile,
      agentsLib.buildAgentsDoc({
        root: targetRoot,
        kbName: path.basename(targetRoot),
        launcher: bridgeLauncherPath()
      }),
      'utf8'
    )
    created.push('AGENTS.md')
  }
  return { root: targetRoot, created }
}

/* --------------------------------- 文件系统 -------------------------------- */

function isMarkdown(name) {
  return /\.(md|markdown)$/i.test(name)
}

async function walkTree(dir) {
  let entries = []
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true })
  } catch {
    return []
  }
  const nodes = []
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue
    const abs = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      nodes.push({
        type: 'dir',
        name: entry.name,
        path: abs,
        children: await walkTree(abs)
      })
    } else if (entry.isFile() && isMarkdown(entry.name)) {
      let stat = null
      try {
        stat = await fsp.stat(abs)
      } catch {
        continue
      }
      nodes.push({
        type: 'file',
        name: entry.name,
        title: entry.name.replace(/\.(md|markdown)$/i, ''),
        path: abs,
        mtime: stat.mtimeMs,
        size: stat.size
      })
    }
  }
  nodes.sort((a, b) => {
    if (a.type !== b.type) return a.type === 'dir' ? -1 : 1
    return a.name.localeCompare(b.name, 'zh-CN', { numeric: true })
  })
  return nodes
}

async function collectFiles(dir, out = []) {
  let entries = []
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue
    const abs = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      await collectFiles(abs, out)
    } else if (entry.isFile() && isMarkdown(entry.name)) {
      out.push(abs)
    }
  }
  return out
}

function safeName(name) {
  return String(name || '')
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

async function uniquePath(dir, base, ext) {
  let candidate = path.join(dir, `${base}${ext}`)
  let i = 2
  while (true) {
    try {
      await fsp.access(candidate)
      candidate = path.join(dir, `${base} ${i}${ext}`)
      i += 1
    } catch {
      return candidate
    }
  }
}

async function searchFiles(root, query) {
  const q = String(query || '').trim().toLowerCase()
  if (!q) return []
  const files = await collectFiles(root)
  const results = []
  for (const file of files) {
    let content = ''
    try {
      content = await fsp.readFile(file, 'utf8')
    } catch {
      continue
    }
    const lines = content.split(/\r?\n/)
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i]
      const idx = line.toLowerCase().indexOf(q)
      if (idx !== -1) {
        const start = Math.max(0, idx - 30)
        const snippet = line.slice(start, start + 120)
        results.push({
          path: file,
          title: path.basename(file).replace(/\.(md|markdown)$/i, ''),
          line: i + 1,
          snippet: (start > 0 ? '…' : '') + snippet
        })
        if (results.length >= 80) return results
        break
      }
    }
  }
  return results
}

function resolveChatUrl(baseUrl) {
  const raw = String(baseUrl || '').trim().replace(/\/+$/, '')
  if (!raw) throw new Error('请先在设置中配置 AI 接口地址')
  if (/\/chat\/completions$/.test(raw)) return raw
  if (/\/v\d+$/.test(raw) || /\/api\/paas\/v4$/.test(raw)) return `${raw}/chat/completions`
  return `${raw}/v1/chat/completions`
}

/* ---------------------------------- 主进程 --------------------------------- */

async function createWindow() {
  const isMac = process.platform === 'darwin'
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1040,
    minHeight: 680,
    backgroundColor: config.theme === 'dark' ? '#16181d' : '#ffffff',
    titleBarStyle: isMac ? 'hiddenInset' : 'default',
    trafficLightPosition: isMac ? { x: 16, y: 20 } : undefined,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false
    }
  })

  mainWindow.once('ready-to-show', () => mainWindow.show())
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const current = mainWindow.webContents.getURL()
    if (url !== current) event.preventDefault()
  })

  if (isDev) {
    await mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL)
    if (process.env.OPEN_DEVTOOLS) mainWindow.webContents.openDevTools({ mode: 'detach' })
  } else {
    await mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
  }
}

function registerIpc() {
  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    platform: process.platform,
    isDev
  }))

  ipcMain.handle('config:get', async () => {
    await ensureRoot(config.root)
    return configView()
  })

  ipcMain.handle('config:set', (_event, patch) => {
    const prevRoot = config.root
    const next = { ...config, ...(patch || {}) }
    if (patch && patch.ai) next.ai = { ...config.ai, ...patch.ai }
    if (patch && Array.isArray(patch.recents)) next.recents = patch.recents.slice(0, 8)
    next.kbs = normalizeKbs(next.kbs, next.root)
    config = next
    saveConfig()
    if (config.root !== prevRoot) invalidateIndex()
    return configView()
  })

  ipcMain.handle('root:choose', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '选择知识库目录',
      properties: ['openDirectory', 'createDirectory']
    })
    if (result.canceled || !result.filePaths[0]) return null
    const root = result.filePaths[0]
    await ensureRoot(root)
    const recents = [root, ...config.recents.filter((item) => item !== root)].slice(0, 8)
    const kbs = normalizeKbs([...config.kbs, { name: path.basename(root), path: root }], root)
    config = { ...config, root, kbs, recents, lastDoc: null }
    saveConfig()
    invalidateIndex()
    return { ...config, configFile: configPath() }
  })

  ipcMain.handle('kb:add', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '添加知识库目录',
      properties: ['openDirectory', 'createDirectory']
    })
    if (result.canceled || !result.filePaths[0]) return null
    const root = result.filePaths[0]
    await ensureRoot(root)
    config = { ...config, kbs: normalizeKbs([...config.kbs, { name: path.basename(root), path: root }], config.root) }
    saveConfig()
    return { ...config, configFile: configPath() }
  })

  ipcMain.handle('kb:switch', async (_event, kbPath) => {
    const target = (config.kbs || []).find((item) => path.resolve(item.path) === path.resolve(kbPath))
    if (!target) throw new Error('知识库不存在')
    await ensureRoot(target.path)
    config = { ...config, root: target.path, lastDoc: null }
    saveConfig()
    invalidateIndex()
    return { ...config, configFile: configPath() }
  })

  ipcMain.handle('kb:remove', async (_event, kbPath) => {
    const target = path.resolve(kbPath)
    const kbs = (config.kbs || []).filter((item) => path.resolve(item.path) !== target)
    if (!kbs.length) throw new Error('至少保留一个知识库')
    let root = config.root
    let lastDoc = config.lastDoc
    if (path.resolve(root) === target) {
      root = kbs[0].path
      lastDoc = null
      await ensureRoot(root)
      invalidateIndex()
    }
    config = { ...config, kbs, root, lastDoc }
    saveConfig()
    return { ...config, configFile: configPath() }
  })

  ipcMain.handle('kb:tree', async () => {
    await ensureRoot(config.root)
    return {
      root: config.root,
      tree: await walkTree(config.root)
    }
  })

  ipcMain.handle('kb:search', async (_event, query, options) => {
    try {
      return await kbLib.searchNotes(config.root, query, options || {})
    } catch {
      return searchFiles(config.root, query)
    }
  })

  ipcMain.handle('kb:index', async () => {
    try {
      return await kbLib.buildVault(config.root)
    } catch (error) {
      return {
        root: config.root,
        notes: [],
        assets: [],
        backlinks: {},
        unresolved: [],
        edges: [],
        tags: [],
        graph: { nodes: [], edges: [] },
        error: String(error?.message || error)
      }
    }
  })

  ipcMain.handle('daily:open', async (_event, dateStr) => {
    const result = await kbLib.ensureDailyNote(config.root, dateStr)
    invalidateIndex()
    return result
  })

  ipcMain.handle('bridge:info', () => {
    syncBridge()
    return bridgeInfo()
  })

  ipcMain.handle('bridge:initAgents', async () => {
    const target = path.join(config.root, 'AGENTS.md')
    const content = agentsLib.buildAgentsDoc({
      root: config.root,
      kbName: path.basename(config.root),
      launcher: bridgeLauncherPath()
    })
    await fsp.writeFile(target, content, 'utf8')
    return { ok: true, path: target }
  })

  ipcMain.handle('kb:initStructure', async () => {
    const result = await initRecommendedStructure(config.root)
    invalidateIndex()
    return result
  })

  ipcMain.handle('kb:writeAiIndex', async () => {
    const result = await agentsLib.writeIndexDoc({
      root: config.root,
      kbName: path.basename(config.root)
    })
    invalidateIndex()
    return { ok: true, path: result.path }
  })

  ipcMain.handle('bridge:test', () => {
    syncBridge()
    return new Promise((resolve) => {
      execFile(
        bridgeLauncherPath(),
        ['version'],
        { timeout: 10000, shell: process.platform === 'win32' },
        (error, stdout, stderr) => {
          if (error) {
            resolve({ ok: false, error: String(stderr || error.message || error).trim() })
          } else {
            resolve({ ok: true, output: String(stdout || '').trim() })
          }
        }
      )
    })
  })

  ipcMain.handle('kb:retrieve', async (_event, query, options) => {
    try {
      const result = await retrieve(config.root, query, options || {})
      return { ...result, root: config.root }
    } catch (error) {
      return { chunks: [], docs: 0, error: String(error?.message || error) }
    }
  })

  ipcMain.handle('file:read', async (_event, filePath) => {
    const content = await fsp.readFile(filePath, 'utf8')
    return { path: filePath, content }
  })

  ipcMain.handle('file:write', async (_event, { filePath, content }) => {
    await fsp.mkdir(path.dirname(filePath), { recursive: true })
    await fsp.writeFile(filePath, content, 'utf8')
    invalidateIndex()
    return { path: filePath, savedAt: Date.now() }
  })

  ipcMain.handle('file:create', async (_event, { dir, name, content }) => {
    const targetDir = dir || config.root
    await fsp.mkdir(targetDir, { recursive: true })
    const base = safeName(name) || '未命名文档'
    const cleanBase = base.replace(/\.(md|markdown)$/i, '') || '未命名文档'
    const filePath = await uniquePath(targetDir, cleanBase, '.md')
    const body = typeof content === 'string' ? content : `# ${path.basename(filePath, '.md')}\n\n`
    await fsp.writeFile(filePath, body, 'utf8')
    invalidateIndex()
    return { path: filePath, title: path.basename(filePath, '.md'), content: body }
  })

  ipcMain.handle('folder:create', async (_event, { dir, name }) => {
    const targetDir = dir || config.root
    await fsp.mkdir(targetDir, { recursive: true })
    const base = safeName(name) || '新建文件夹'
    let candidate = path.join(targetDir, base)
    let i = 2
    while (true) {
      try {
        await fsp.access(candidate)
        candidate = path.join(targetDir, `${base} ${i}`)
        i += 1
      } catch {
        break
      }
    }
    await fsp.mkdir(candidate, { recursive: true })
    return { path: candidate, name: path.basename(candidate) }
  })

  ipcMain.handle('node:rename', async (_event, { nodePath, newName }) => {
    const stat = await fsp.stat(nodePath)
    const isDir = stat.isDirectory()
    const clean = safeName(newName)
    if (!clean) throw new Error('名称不能为空')
    let target
    let title
    if (isDir) {
      target = path.join(path.dirname(nodePath), clean)
      title = path.basename(target)
    } else {
      const base = clean.replace(/\.(md|markdown)$/i, '') || '未命名文档'
      target = path.join(path.dirname(nodePath), `${base}.md`)
      title = base
    }
    let updatedLinks = 0
    let changedPaths = []
    if (target !== nodePath) {
      try {
        await fsp.access(target)
        throw new Error(isDir ? '同名文件夹已存在' : '同名文档已存在')
      } catch (error) {
        if (error.code !== 'ENOENT') throw error
      }
      const renames = []
      if (isDir) {
        const files = await collectFiles(nodePath)
        for (const file of files) {
          renames.push({ oldPath: file, newPath: path.join(target, path.relative(nodePath, file)) })
        }
      } else if (isMarkdown(nodePath)) {
        renames.push({ oldPath: nodePath, newPath: target })
      }
      await fsp.rename(nodePath, target)
      if (renames.length) {
        try {
          const result = await kbLib.renameLinks(config.root, renames)
          updatedLinks = result.updatedLinks
          changedPaths = result.updatedFiles
        } catch (error) {
          console.warn('更新双链失败：', error?.message || error)
        }
      }
      invalidateIndex()
    }
    return { path: target, title, updatedLinks, changedPaths, isDir }
  })

  ipcMain.handle('node:delete', async (_event, nodePath) => {
    if (!nodePath.startsWith(config.root)) throw new Error('只能删除知识库内的文件')
    await shell.trashItem(nodePath)
    invalidateIndex()
    return { ok: true }
  })

  ipcMain.handle('asset:save', async (_event, { docPath, dataUrl, fileName }) => {
    if (!docPath) throw new Error('请先打开一篇文档')
    const match = /^data:([^;]+);base64,(.*)$/.exec(String(dataUrl || ''))
    if (!match) throw new Error('图片数据无效')
    const mime = match[1]
    const ext = Object.entries(MIME).find(([, value]) => value === mime)?.[0] || '.png'
    const docDir = path.dirname(docPath)
    const assetDir = path.join(docDir, '.assets')
    await fsp.mkdir(assetDir, { recursive: true })
    const base = safeName(String(fileName || '').replace(/\.[a-zA-Z0-9]+$/, '')) || `image-${Date.now()}`
    const name = `${base}-${Date.now().toString(36)}${ext}`
    const abs = path.join(assetDir, name)
    await fsp.writeFile(abs, Buffer.from(match[2], 'base64'))
    return {
      abs,
      rel: `./.assets/${name}`,
      markdown: `![${base}](./.assets/${name})`
    }
  })

  ipcMain.handle('clipboard:readImage', async () => {
    let items = []
    try {
      items = await clipboard.read()
    } catch {
      return null
    }
    const candidates = []
    for (const item of items) {
      for (const type of item.types || []) {
        const lower = String(type).toLowerCase()
        if (lower === 'image/png' || lower.includes('apple png') || lower.includes('png pasteboard')) {
          candidates.push({ item, type, mime: 'image/png' })
        }
      }
    }
    for (const item of items) {
      for (const type of item.types || []) {
        const lower = String(type).toLowerCase()
        if (lower === 'image/jpeg' || lower.includes('jpeg pasteboard')) {
          candidates.push({ item, type, mime: 'image/jpeg' })
        }
      }
    }
    for (const candidate of candidates) {
      try {
        const blob = await candidate.item.getType(candidate.type)
        if (!blob || !blob.size) continue
        const buffer = Buffer.from(await blob.arrayBuffer())
        if (buffer.length) return `data:${candidate.mime};base64,${buffer.toString('base64')}`
      } catch {
        /* 尝试下一个格式 */
      }
    }
    return null
  })

  ipcMain.handle('dialog:save', async (_event, { defaultName, type }) => {
    const filters =
      type === 'html'
        ? [{ name: 'HTML 文档', extensions: ['html'] }]
        : type === 'markdown'
          ? [{ name: 'Markdown 文档', extensions: ['md'] }]
          : [{ name: '所有文件', extensions: ['*'] }]
    const result = await dialog.showSaveDialog(mainWindow, {
      title: '导出知识库',
      defaultPath: path.join(app.getPath('downloads'), defaultName || '知识库导出'),
      filters
    })
    if (result.canceled || !result.filePath) return null
    return result.filePath
  })

  ipcMain.handle('file:writePath', async (_event, { filePath, content }) => {
    await fsp.mkdir(path.dirname(filePath), { recursive: true })
    await fsp.writeFile(filePath, content, 'utf8')
    return { path: filePath }
  })

  ipcMain.handle('export:zip', async () => {
    const root = config.root
    const result = await dialog.showSaveDialog(mainWindow, {
      title: '导出知识库压缩包',
      defaultPath: path.join(app.getPath('downloads'), `${path.basename(root)}.zip`),
      filters: [{ name: 'ZIP 压缩包', extensions: ['zip'] }]
    })
    if (result.canceled || !result.filePath) return null
    await zipFolder(root, result.filePath)
    return { path: result.filePath }
  })

  ipcMain.handle('shell:openPath', async (_event, target) => {
    if (!target) return
    await shell.openPath(target)
  })

  ipcMain.handle('shell:showItem', async (_event, target) => {
    if (!target) return
    shell.showItemInFolder(target)
  })

  ipcMain.handle('shell:openExternal', async (_event, url) => {
    if (/^https?:/i.test(url)) await shell.openExternal(url)
  })

  ipcMain.handle('ai:chat', async (event, payload) => runAiChat(event, payload))
  ipcMain.handle('ai:test', async () => testAi())
  ipcMain.handle('ai:abort', (_event, id) => {
    const controller = aiControllers.get(id)
    if (controller) controller.abort()
    aiControllers.delete(id)
    return { ok: true }
  })
}

/* ----------------------------------- AI ---------------------------------- */

function aiApiKey() {
  return config.ai.apiKey || kbConfigLib.readSecrets().LINGXI_AI_API_KEY || ''
}

function aiHttpError(status, text) {
  const raw = String(text || '')
  let detail = ''
  try {
    const json = JSON.parse(raw)
    detail = json?.error?.message || json?.message || ''
  } catch {
    detail = raw.trim()
  }
  if (status === 401 || status === 403 || /invalid_api_key|invalid api-key/i.test(raw)) {
    return 'AI 接口认证失败：API Key 无效或已过期，请在「设置 → AI 大模型」中重新填写有效的 API Key，然后点击「测试连接」'
  }
  if (status === 404) {
    return 'AI 接口地址或模型名称不正确（HTTP 404），请检查「设置 → AI 大模型」中的接口地址与模型名称'
  }
  if (status === 429) {
    return 'AI 接口请求过于频繁或账户额度不足（HTTP 429），请稍后重试或检查账户额度'
  }
  if (status >= 500) {
    return `AI 服务暂时不可用（HTTP ${status}），请稍后重试`
  }
  return `AI 接口返回 HTTP ${status}${detail ? `：${detail.slice(0, 200)}` : ''}`
}

async function testAi() {
  const { baseUrl, model } = config.ai
  const apiKey = aiApiKey()
  const response = await fetch(resolveChatUrl(baseUrl), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {})
    },
    body: JSON.stringify({
      model,
      messages: [{ role: 'user', content: '回复“连接成功”四个字' }],
      temperature: 0,
      max_tokens: 20,
      stream: false
    })
  })
  if (!response.ok) {
    const text = await response.text()
    throw new Error(aiHttpError(response.status, text))
  }
  const data = await response.json()
  return { ok: true, text: data.choices?.[0]?.message?.content || '' }
}

async function runAiChat(event, payload) {
  const { id, messages, maxTokens } = payload || {}
  const { baseUrl, model, temperature } = config.ai
  const apiKey = aiApiKey()
  if (!baseUrl) throw new Error('请先在设置中配置 AI 接口地址')
  if (!apiKey && !/localhost|127\.0\.0\.1/.test(baseUrl)) {
    throw new Error('请先在设置中填写 API Key，或在 ~/.lingxi/secrets.env 中设置 LINGXI_AI_API_KEY')
  }

  const controller = new AbortController()
  if (id) aiControllers.set(id, controller)
  const send = (data) => {
    if (!event.sender.isDestroyed()) event.sender.send('ai:event', { id, ...data })
  }

  try {
    const response = await fetch(resolveChatUrl(baseUrl), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {})
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: typeof temperature === 'number' ? temperature : 0.7,
        max_tokens: maxTokens,
        stream: true
      }),
      signal: controller.signal
    })

    if (!response.ok) {
      const text = await response.text()
      throw new Error(aiHttpError(response.status, text))
    }

    const contentType = response.headers.get('content-type') || ''
    if (!contentType.includes('text/event-stream')) {
      const data = await response.json()
      const text = data.choices?.[0]?.message?.content || ''
      send({ type: 'delta', text })
      send({ type: 'done' })
      return { ok: true, text }
    }

    const decoder = new TextDecoder()
    let buffer = ''
    let full = ''
    for await (const chunk of response.body) {
      buffer += decoder.decode(chunk, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() || ''
      for (const rawLine of lines) {
        const line = rawLine.trim()
        if (!line.startsWith('data:')) continue
        const data = line.slice(5).trim()
        if (!data || data === '[DONE]') continue
        try {
          const json = JSON.parse(data)
          const delta = json.choices?.[0]?.delta?.content || ''
          if (delta) {
            full += delta
            send({ type: 'delta', text: delta })
          }
        } catch {
          /* 忽略不完整的数据帧 */
        }
      }
    }
    send({ type: 'done' })
    return { ok: true, text: full }
  } catch (error) {
    const message = error.name === 'AbortError' ? '已停止生成' : error.message
    send({ type: 'error', message })
    return { ok: false, error: message }
  } finally {
    if (id) aiControllers.delete(id)
  }
}

/* ---------------------------------- 压缩包 --------------------------------- */

function zipFolder(source, target) {
  return new Promise((resolve, reject) => {
    const archiver = require('archiver')
    const output = fs.createWriteStream(target)
    const archive = archiver('zip', { zlib: { level: 9 } })
    output.on('close', resolve)
    output.on('error', reject)
    archive.on('error', reject)
    archive.pipe(output)
    archive.directory(source, path.basename(source))
    archive.finalize()
  })
}

/* --------------------------------- 示例文档 --------------------------------- */

const WELCOME_DOC = `---
title: 欢迎使用灵犀
tags: [灵犀/指南]
---

# 欢迎使用灵犀文档

灵犀文档是一个**本地优先**的个人知识库：所有笔记都是普通 Markdown 文件（\`.md\`），存放在你自己的电脑里，可以用任何编辑器打开，也可以直接交给 AI 助手和 IDE 使用。

## 三步开始

1. 在左侧目录树中新建文档或文件夹，或按 \`⌘/Ctrl + P\` 快速切换笔记
2. 在中间区域书写 Markdown，右侧实时预览；支持 \`[[双向链接]]\`、标签、Callout 与模板
3. 打开 AI 助手并勾选「使用本地知识库」，直接向知识库提问；也可在「IDE 接入」把知识库接入 Claude Code、Cursor、Codex、VS Code

> 小提示：直接粘贴截图，图片会自动保存到当前文档旁的 \`.assets\` 目录；\`![[图片.png]]\` 也可以嵌入附件。

## 常用能力

- **双向链接**：使用 \`[[笔记标题]]\`、\`[[笔记#标题|显示文字]]\` 建立知识网络，右侧面板查看出链与反向链接
- **标签与属性**：frontmatter 与正文 \`#标签\` 都会被识别，侧边栏「标签」标签页可跨目录筛选
- **关系图谱**：点击目录区上方的图谱按钮，查看全局双链网络
- **模板与日记**：\`99-Templates/\` 中的模板支持 \`{{title}}\`、\`{{date:YYYY-MM-DD}}\`；一键打开今日日记
- **全文搜索**：支持 \`tag:\`、\`file:\`、\`path:\`、\`section:\`、\`"精确短语"\`、\`-排除\`、\`/正则/\`
- **知识库问答**：AI 自动检索本地知识库的相关片段，回答附带来源文档
- **AI 对话沉淀**：开启「自动总结存入知识库」后，每轮对话会自动总结并保存到 \`06-AI/\`
- **给其他 AI 阅读**：导出「AI 阅读包」或复制到剪贴板，也可以生成根目录 \`AI-INDEX.md\` 全库索引
- **完整导出**：导出 HTML 合集、Markdown 合集或整库 ZIP
- **开放接入**：内置 MCP Server、命令行工具与本地 HTTP API，让其他人和 IDE 方便使用个人知识库

## 代码示例

\`\`\`js
function greet(name) {
  return \`你好，\${name}！\`
}

console.log(greet('灵犀'))
\`\`\`

## 快捷操作

| 操作 | 快捷键 |
| --- | --- |
| 保存 | ⌘ / Ctrl + S |
| 新建文档 | ⌘ / Ctrl + N |
| 快速切换笔记 | ⌘ / Ctrl + P 或 ⌘ / Ctrl + O |
| 切换预览 | ⌘ / Ctrl + Shift + P |
| 自动排版 | ⌘ / Ctrl + Shift + L |
| 打开今日日记 | ⌘ / Ctrl + Shift + D |
| 大纲 / 双链面板 | ⌘ / Ctrl + Shift + I |
| 关系图谱 | ⌘ / Ctrl + G |
`

const LINKS_DOC = `---
title: 双向链接与知识网络
tags: [灵犀/指南, 知识管理]
---

# 双向链接与知识网络

灵犀文档兼容 Obsidian 风格的双链语法，所有链接都会自动索引。

## 链接语法

- 普通链接：\`[[笔记标题]]\`
- 显示别名：\`[[笔记标题|显示文字]]\`
- 定位到标题：\`[[笔记标题#二级标题]]\`
- 嵌入笔记：\`![[笔记标题]]\`
- 嵌入图片：\`![[图片.png]]\` 或 \`![说明](./.assets/图片.png)\`

点击预览中的蓝色链接即可跳转；输入 \`[[\` 时编辑器会提示全库笔记标题。

## 反向链接

打开任意笔记，点击右上角的信息按钮（或按 \`⌘/Ctrl + Shift + I\`），切换到「反向链接」即可看到谁引用了当前笔记、引用发生在哪一行。点击即可跳回来源位置。

## 重命名联动

在灵犀文档中重命名笔记或文件夹时，会**自动更新全库所有指向它的 \`[[双链]]\` 与 Markdown 相对链接**，不会留下断链。

## 关系图谱

按 \`⌘/Ctrl + G\` 打开关系图谱，查看笔记之间的连接。孤立节点会提示你补充链接，让知识网络更连通。

> [!tip] 建议
> 新建笔记后，回到相关的旧笔记里加上一条 \`[[新笔记]]\` 链接。双向链接会被自动计算，不需要手动维护反向链接列表。

## 相关笔记

- [[Markdown 语法速查]]
- [[Dashboard]]
`

const DASHBOARD_DOC = `---
title: Dashboard
tags: [灵犀/导航]
status: active
---

# 知识库导航

> [!note] 这是你的个人知识库首页
> 所有内容都是本地 Markdown 文件。可以修改本页，也可以把它当作每日入口。

## 快速入口

- [[欢迎使用灵犀]]
- [[Markdown 语法速查]]
- [[双向链接与知识网络]]

## 目录结构

| 目录 | 用途 |
| --- | --- |
| \`00-Inbox\` | 快速收集、待整理 |
| \`01-Projects\` | 进行中的项目 |
| \`02-Knowledge\` | 长期知识 |
| \`03-Resources\` | 附件与参考资料 |
| \`04-Daily\` | 每日日记 |
| \`05-Archive\` | 归档 |
| \`06-AI\` | AI 对话总结与问答沉淀 |
| \`99-Templates\` | 模板 |

## AI 协作

- 与 AI 对话时开启「自动总结存入知识库」，摘要会自动保存到 \`06-AI/AI 对话总结-YYYY-MM-DD.md\`。
- 把知识库复制给其他 AI 时，可先生成根目录的 \`AI-INDEX.md\`，让对方 AI 先读索引再查看具体笔记。

## 今日日记

按 \`⌘/Ctrl + Shift + D\` 打开今天的日记；也可以从「更多操作」中选择「从模板新建」。
`

const DAILY_TEMPLATE = `---
title: "{{title}}"
created: "{{date:YYYY-MM-DD}}"
updated: "{{date:YYYY-MM-DD}}"
tags: [日记]
---

# {{date:YYYY-MM-DD}} 日记

## 今日要事

- [ ] 

## 记录

## 灵感与反思

## 明日计划

- [ ] 
`

const MEETING_TEMPLATE = `---
title: "{{title}}"
created: "{{date:YYYY-MM-DD}}"
tags: [会议]
---

# {{title}}

- 时间：{{date:YYYY-MM-DD}} {{time:HH:mm}}
- 参与人：
- 主题：

## 议题

## 结论

## 行动项

- [ ] 
`

const READING_TEMPLATE = `---
title: "{{title}}"
created: "{{date:YYYY-MM-DD}}"
tags: [读书笔记]
status: reading
---

# {{title}}

- 作者：
- 来源：
- 评分：

## 核心观点

## 精彩摘录

## 我的思考

## 行动清单

- [ ] 
`

const SYNTAX_DOC = `# Markdown 语法速查

## 标题

\`\`\`markdown
# 一级标题
## 二级标题
### 三级标题
\`\`\`

## 强调与标记

\`\`\`markdown
**加粗文本**
*斜体文本*
~~删除线~~
==高亮文本==
\`\`\`

## 列表

\`\`\`markdown
- 无序列表
- 第二项

1. 有序列表
2. 第二项

- [ ] 待办事项
- [x] 已完成事项
\`\`\`

## 引用与 Callout

\`\`\`markdown
> 这是一段引用文字。

> [!tip] 提示标题
> 支持 note、tip、info、warning、danger、question、example、success、todo、quote 等类型。
\`\`\`

## 双向链接

\`\`\`markdown
[[笔记标题]]
[[笔记标题|显示文字]]
[[笔记标题#标题]]
![[笔记标题]]
![[图片.png]]
\`\`\`

## 标签与属性

\`\`\`markdown
---
title: 笔记标题
created: "2026-01-01"
tags: [领域/知识管理, 类型/笔记]
status: active
---

正文里也可以写 #标签 和 #领域/知识管理。
\`\`\`

## 表格

| 名称 | 说明 |
| --- | --- |
| 文档 | 以 .md 文件保存 |
| 图片 | 粘贴后自动归档到 .assets |

## 代码

行内代码：\`npm run dev\`

\`\`\`bash
npm install
npm run dev
\`\`\`

## 链接与图片

\`\`\`markdown
[链接文字](https://example.com)
![图片说明](./.assets/example.png)
\`\`\`
`

/* ---------------------------------- 启动 ---------------------------------- */

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })

  app.whenReady().then(async () => {
    config = loadConfig()
    saveConfig()
    await ensureRoot(config.root)
    protocol.handle('kbasset', async (request) => {
      try {
        const url = new URL(request.url)
        const filePath = url.searchParams.get('p')
        if (!filePath) return new Response('Missing path', { status: 400 })
        const data = await fsp.readFile(filePath)
        const type = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream'
        return new Response(data, { headers: { 'Content-Type': type } })
      } catch {
        return new Response('Not found', { status: 404 })
      }
    })
    registerIpc()
    await createWindow()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
