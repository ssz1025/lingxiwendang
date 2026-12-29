#!/usr/bin/env node
import { createRequire } from 'node:module'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const kb = require('../lib/kb.cjs')
const config = require('../lib/config.cjs')
const retrieval = require('../lib/retrieval.cjs')
const { buildAgentsDoc, buildIndexDoc } = require('../lib/agents.cjs')

const SCRIPT_PATH = fileURLToPath(import.meta.url)

function parseArgs(argv) {
  const positionals = []
  const flags = {}
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--') {
      positionals.push(...argv.slice(i + 1))
      break
    }
    if (arg === '-h') {
      flags.help = true
      continue
    }
    if (arg === '-v' || arg === '-V') {
      flags.version = true
      continue
    }
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=')
      if (eq !== -1) {
        flags[arg.slice(2, eq)] = arg.slice(eq + 1)
        continue
      }
      const key = arg.slice(2)
      const next = argv[i + 1]
      if (next !== undefined && !next.startsWith('--')) {
        flags[key] = next
        i += 1
      } else {
        flags[key] = true
      }
      continue
    }
    positionals.push(arg)
  }
  return { positionals, flags }
}

function printHelp() {
  console.log(`灵犀知识库 CLI v${config.VERSION}

用法：lingxi <命令> [参数]

常用命令：
  list [--folder 目录] [--tag 标签] [--json]        列出笔记
  search <查询> [--limit N] [--json]              全文搜索（tag: file: path: "短语" -排除 /正则/）
  read <笔记> [--heading 标题] [--json]           读取笔记（按路径/标题/别名）
  write <路径或标题> --content 文本 | --stdin      写入笔记 [--append | --prepend]
  new <标题> [--folder 00-Inbox] [--template 模板]  新建笔记
  links <笔记> [--json]                           出链 / 反向链接 / 未解析链接
  tags [--json]                                   标签列表
  graph [--format mermaid|json]                   双链图谱
  stats [--json]                                  知识库统计
  daily [YYYY-MM-DD] [--json]                     打开或创建每日日记
  agents [--write]                                输出 / 写入 AGENTS.md 协作规范
  index [--write]                                 输出 / 写入 AI-INDEX.md 全库索引（给其他 AI 阅读）

对接人与 IDE：
  mcp [--kb 路径]                                 启动 MCP Server（stdio）
  serve [--port 3789] [--write] [--token 令牌]     启动本地 HTTP API
  setup [claude-code|cursor|vscode|codex|claude-desktop|http] [--write] [--kb 路径]
                                                  生成 IDE / AI 客户端接入配置
  kb [路径]                                       查看或设置默认知识库
  doctor [--json]                                 环境自检

全局参数：
  --kb <路径>     指定知识库目录（优先级最高；也可用环境变量 LINGXI_KB）
  --json          以 JSON 输出
  --config <路径> 指定配置文件（默认 ~/.lingxi/config.json）
  -h, --help      显示帮助
  -v, --version   显示版本

示例：
  lingxi search "双向链接" --kb ~/Documents/灵犀知识库
  lingxi search "tag:读书 -草稿 file:卡片"
  lingxi setup cursor --write
  lingxi mcp --kb ~/Documents/灵犀知识库`)
}

function readStdin() {
  return new Promise((resolve, reject) => {
    let data = ''
    process.stdin.setEncoding('utf8')
    process.stdin.on('data', (chunk) => (data += chunk))
    process.stdin.on('end', () => resolve(data))
    process.stdin.on('error', reject)
  })
}

function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`
}

function extractSection(content, heading) {
  const lines = String(content).replace(/\r\n/g, '\n').split('\n')
  const target = String(heading || '').trim().replace(/^#+\s*/, '').toLowerCase()
  if (!target) return null
  let start = -1
  let level = 7
  for (let i = 0; i < lines.length; i += 1) {
    const match = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(lines[i])
    if (!match) continue
    if (start === -1 && match[2].trim().toLowerCase() === target) {
      start = i
      level = match[1].length
      continue
    }
    if (start !== -1 && match[1].length <= level) return lines.slice(start, i).join('\n').trim()
  }
  return start === -1 ? null : lines.slice(start).join('\n').trim()
}

function noteSummary(note) {
  return {
    path: note.path,
    relPath: note.relPath,
    title: note.title,
    folder: note.folder,
    tags: note.tags,
    aliases: note.aliases,
    words: note.words,
    mtime: note.mtime,
    excerpt: note.excerpt
  }
}

function uniqueNotePath(root, folder, title) {
  const clean = String(title || '未命名笔记')
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || '未命名笔记'
  const dir = folder ? path.join(root, kb.safeRel(folder) || '') : root
  let candidate = path.join(dir, `${clean}.md`)
  let index = 2
  while (true) {
    try {
      fs.accessSync(candidate)
      candidate = path.join(dir, `${clean} ${index}.md`)
      index += 1
    } catch {
      return candidate
    }
  }
}

async function createNote(root, { title, folder = '00-Inbox', template = '', content = '' }) {
  const cleanTitle = String(title || '').trim()
  if (!cleanTitle) throw new Error('标题不能为空')
  const safeFolder = kb.safeRel(folder) || ''
  if (!kb.isInside(root, path.resolve(root, safeFolder))) throw new Error('目录不合法')
  let templateText = ''
  if (template) {
    const name = String(template).replace(/\.md$/i, '').replace(/[\\/]/g, '')
    for (const candidate of [
      path.join(root, '99-Templates', `${name}.md`),
      path.join(root, 'Templates', `${name}.md`)
    ]) {
      if (fs.existsSync(candidate)) {
        templateText = await fsp.readFile(candidate, 'utf8')
        break
      }
    }
    if (!templateText) throw new Error(`未找到模板：${name}`)
  }
  const now = new Date()
  const body = templateText.trim()
    ? kb.applyTemplate(templateText, { title: cleanTitle, date: now, time: now })
    : content.trim()
      ? content
      : `# ${cleanTitle}\n\n`
  const abs = uniqueNotePath(root, safeFolder, cleanTitle)
  await fsp.mkdir(path.dirname(abs), { recursive: true })
  await fsp.writeFile(abs, body, 'utf8')
  retrieval.invalidate()
  return {
    ok: true,
    path: abs,
    relPath: kb.toPosix(path.relative(root, abs)),
    title: cleanTitle,
    template: template ? String(template) : '',
    content: body
  }
}

function jsonOut(value) {
  console.log(JSON.stringify(value, null, 2))
}

function setupSnippets(root) {
  const stdio = config.mcpCommand(root)
  const mcpServers = { mcpServers: { lingxi: { command: stdio.command, args: stdio.args } } }
  const vscode = {
    servers: {
      lingxi: { type: 'stdio', command: stdio.command, args: stdio.args }
    }
  }
  const codex = `[mcp_servers.lingxi]\ncommand = ${JSON.stringify(stdio.command)}\nargs = [${stdio.args
    .map((item) => JSON.stringify(item))
    .join(', ')}]\n`
  const launcher = config.launcherPath()
  const claudeAdd = `claude mcp add lingxi -- ${[launcher, ...stdio.args].map(shellQuote).join(' ')}`
  return { stdio, mcpServers, vscode, codex, claudeAdd }
}

function mergeJsonConfig(file, key, serverConfig) {
  let current = {}
  if (fs.existsSync(file)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
      if (parsed && typeof parsed === 'object') current = parsed
    } catch {
      throw new Error(`现有配置文件不是合法 JSON：${file}`)
    }
    const backup = `${file}.bak-${Date.now()}`
    fs.copyFileSync(file, backup)
    current.__backup = backup
  }
  const backup = current.__backup
  delete current.__backup
  if (!current[key] || typeof current[key] !== 'object') current[key] = {}
  current[key].lingxi = serverConfig
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, `${JSON.stringify(current, null, 2)}\n`, 'utf8')
  return { file, backup }
}

function clientConfigTarget(client) {
  const home = os.homedir()
  if (client === 'cursor') return path.join(home, '.cursor', 'mcp.json')
  if (client === 'claude-desktop') {
    if (process.platform === 'darwin') {
      return path.join(home, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json')
    }
    if (process.platform === 'win32') {
      return path.join(process.env.APPDATA || home, 'Claude', 'claude_desktop_config.json')
    }
    return path.join(home, '.config', 'Claude', 'claude_desktop_config.json')
  }
  if (client === 'vscode') return path.join(process.cwd(), '.vscode', 'mcp.json')
  if (client === 'claude-code') return path.join(process.cwd(), '.mcp.json')
  if (client === 'codex') return path.join(home, '.codex', 'config.toml')
  return null
}

function parseClient(raw) {
  const value = String(raw || 'claude-code').toLowerCase()
  const map = {
    claude: 'claude-code',
    'claude-code': 'claude-code',
    claudecode: 'claude-code',
    cursor: 'cursor',
    vscode: 'vscode',
    'vs-code': 'vscode',
    codex: 'codex',
    'claude-desktop': 'claude-desktop',
    desktop: 'claude-desktop',
    http: 'http',
    api: 'http'
  }
  return map[value] || null
}

async function runServe(root, flags) {
  const { startHttpServer } = require('../lib/http.cjs')
  const port = Number(flags.port) || 3789
  const host = flags.host || '127.0.0.1'
  const write = Boolean(flags.write)
  const token =
    typeof flags.token === 'string'
      ? flags.token
      : process.env.LINGXI_HTTP_TOKEN || config.readSecrets().LINGXI_HTTP_TOKEN || ''
  if (write && host !== '127.0.0.1' && host !== 'localhost' && !token) {
    console.error('警告：在非本机地址上开启写入时建议同时设置 --token 令牌')
  }
  const { server, url } = await startHttpServer({ kb: root, port, host, write, token })
  console.log(`灵犀知识库 HTTP API 已启动：${url}`)
  console.log(`知识库目录：${root}`)
  console.log(`写入模式：${write ? '开启' : '关闭（只读）'}`)
  if (process.env.LINGXI_DEBUG) console.error(`[lingxi-http] listening on ${url}`)
  await new Promise((resolve) => {
    const shutdown = () => {
      server.close(() => resolve())
      setTimeout(resolve, 500).unref()
    }
    process.on('SIGINT', shutdown)
    process.on('SIGTERM', shutdown)
  })
}

async function main() {
  const { positionals, flags } = parseArgs(process.argv.slice(2))
  if (flags.config) {
    // 允许测试 / 高级用户把配置指向别处
    const configModulePath = require.resolve('../lib/config.cjs')
    // config.cjs 每次读取环境变量 LINGXI_HOME；这里直接设置
    process.env.LINGXI_HOME = path.dirname(path.resolve(String(flags.config)))
    void configModulePath
  }
  const command = positionals[0]
  if (!command || flags.help || command === 'help') {
    printHelp()
    return
  }
  if (flags.version || command === 'version') {
    console.log(config.VERSION)
    return
  }
  const root = config.resolveKb(flags.kb)
  const wantJson = Boolean(flags.json)

  switch (command) {
    case 'kb': {
      if (positionals[1]) {
        const next = path.resolve(config.expandHome(positionals[1]))
        const current = config.readBridgeConfig()
        const kbs = Array.isArray(current.kbs) ? [...current.kbs] : []
        if (!kbs.some((item) => path.resolve(item.path) === next)) {
          kbs.push({ name: path.basename(next) || '知识库', path: next })
        }
        const saved = config.writeBridgeConfig({ root: next, kbs })
        if (wantJson) jsonOut(saved)
        else console.log(`默认知识库已设置为：${next}`)
        return
      }
      const summary = config.summarizeConfig()
      if (wantJson) jsonOut(summary)
      else {
        console.log(`知识库目录：${summary.root}`)
        console.log(`配置文件：${summary.configFile}`)
        console.log(`启动器：${summary.launcher}${summary.launcherExists ? '（已生成）' : '（尚未生成，可先启动灵犀文档）'}`)
      }
      return
    }

    case 'doctor': {
      const exists = fs.existsSync(root)
      const vault = exists ? await kb.buildVault(root) : null
      const result = {
        version: config.VERSION,
        node: process.version,
        entry: SCRIPT_PATH,
        root,
        rootExists: exists,
        notes: vault ? vault.notes.length : 0,
        tags: vault ? vault.tags.length : 0,
        links: vault ? vault.notes.reduce((sum, note) => sum + note.links.length, 0) : 0,
        unresolved: vault ? vault.unresolved.length : 0,
        launcher: config.launcherPath(),
        launcherExists: fs.existsSync(config.launcherPath())
      }
      if (wantJson) jsonOut(result)
      else {
        console.log(`灵犀知识库 CLI v${result.version}（Node ${result.node}）`)
        console.log(`知识库目录：${result.root} ${exists ? '✓' : '✗ 不存在'}`)
        console.log(`笔记 ${result.notes} 篇 · 标签 ${result.tags} 个 · 链接 ${result.links} 条 · 未解析 ${result.unresolved} 条`)
        console.log(`MCP 启动器：${result.launcher} ${result.launcherExists ? '✓' : '（未生成，将使用 node 直接启动）'}`)
      }
      return
    }

    case 'list': {
      if (!fs.existsSync(root)) throw new Error(`知识库目录不存在：${root}`)
      const vault = await kb.buildVault(root)
      const folder = flags.folder ? kb.safeRel(String(flags.folder)) : ''
      const tag = flags.tag ? String(flags.tag).replace(/^#/, '').toLowerCase() : ''
      const notes = vault.notes
        .filter((note) => {
          if (folder && !(note.folder === folder || note.folder.startsWith(`${folder}/`))) return false
          if (tag) {
            return note.tags.some((item) => {
              const lower = item.toLowerCase()
              return lower === tag || lower.startsWith(`${tag}/`)
            })
          }
          return true
        })
        .map(noteSummary)
      if (wantJson) jsonOut(notes)
      else {
        if (!notes.length) console.log('没有匹配的笔记')
        for (const note of notes) {
          console.log(`${note.relPath}${note.tags.length ? `  [${note.tags.join(', ')}]` : ''}`)
        }
      }
      return
    }

    case 'search': {
      const query = positionals.slice(1).join(' ').trim() || (typeof flags.q === 'string' ? flags.q : '')
      if (!query) throw new Error('请提供搜索关键词，例如：lingxi search "双向链接"')
      if (!fs.existsSync(root)) throw new Error(`知识库目录不存在：${root}`)
      const results = await kb.searchNotes(root, query, { limit: flags.limit })
      if (wantJson) jsonOut(results)
      else {
        if (!results.length) console.log('没有找到匹配内容')
        for (const item of results) {
          console.log(`${item.title}  (${item.relPath}:${item.line})`)
          console.log(`  ${item.snippet}`)
        }
      }
      return
    }

    case 'read': {
      const key = positionals.slice(1).join(' ').trim() || (typeof flags.note === 'string' ? flags.note : '')
      if (!key) throw new Error('请提供笔记路径、标题或别名')
      const vault = await kb.buildVault(root)
      const note = kb.resolveNoteByKey(vault, key)
      if (!note) throw new Error(`未找到笔记：${key}`)
      let content = await fsp.readFile(note.path, 'utf8')
      if (flags.heading) {
        const section = extractSection(content, flags.heading)
        if (!section) throw new Error(`笔记《${note.title}》中未找到标题：${flags.heading}`)
        content = section
      }
      if (wantJson) {
        const { links, ...meta } = note
        jsonOut({ ...meta, content })
      } else {
        console.log(content)
      }
      return
    }

    case 'write': {
      const key = positionals.slice(1).join(' ').trim() || (typeof flags.note === 'string' ? flags.note : '')
      if (!key) throw new Error('请提供笔记路径或标题')
      let content = typeof flags.content === 'string' ? flags.content : null
      if (content === null && flags.stdin) content = await readStdin()
      if (content === null) throw new Error('请通过 --content "文本" 或 --stdin 提供内容')
      const vault = await kb.buildVault(root)
      const existing = kb.resolveNoteByKey(vault, key)
      let abs
      if (existing) abs = existing.path
      else {
        const rel = kb.safeRel(kb.MD_RE.test(key) ? key : `${key}.md`)
        if (!rel) throw new Error('路径必须在知识库目录内')
        abs = path.resolve(root, rel)
      }
      if (!kb.isInside(root, abs)) throw new Error('禁止写入知识库目录之外的文件')
      await fsp.mkdir(path.dirname(abs), { recursive: true })
      let existed = true
      try {
        await fsp.access(abs)
      } catch {
        existed = false
      }
      const mode = flags.append ? 'append' : flags.prepend ? 'prepend' : 'overwrite'
      let finalContent = content
      if (mode === 'append' && existed) {
        const previous = await fsp.readFile(abs, 'utf8')
        finalContent = `${previous.replace(/\s*$/, '')}\n\n${content}`
      } else if (mode === 'prepend' && existed) {
        const previous = await fsp.readFile(abs, 'utf8')
        finalContent = `${content.replace(/\s*$/, '')}\n\n${previous}`
      }
      await fsp.writeFile(abs, finalContent, 'utf8')
      retrieval.invalidate()
      const relPath = kb.toPosix(path.relative(root, abs))
      if (wantJson) jsonOut({ ok: true, path: abs, relPath, mode, created: !existed })
      else console.log(`${existed ? '已更新' : '已创建'}：${relPath}`)
      return
    }

    case 'new': {
      const title = positionals.slice(1).join(' ').trim() || (typeof flags.title === 'string' ? flags.title : '')
      if (!title) throw new Error('请提供笔记标题，例如：lingxi new "灵感" --folder 00-Inbox')
      const result = await createNote(root, {
        title,
        folder: flags.folder || '00-Inbox',
        template: typeof flags.template === 'string' ? flags.template : '',
        content: typeof flags.content === 'string' ? flags.content : ''
      })
      if (wantJson) jsonOut(result)
      else console.log(`已创建：${result.relPath}`)
      return
    }

    case 'links': {
      const key = positionals.slice(1).join(' ').trim() || (typeof flags.note === 'string' ? flags.note : '')
      if (!key) throw new Error('请提供笔记路径、标题或别名')
      const vault = await kb.buildVault(root)
      const note = kb.resolveNoteByKey(vault, key)
      if (!note) throw new Error(`未找到笔记：${key}`)
      const payload = {
        note: { path: note.path, relPath: note.relPath, title: note.title },
        outgoing: note.links,
        backlinks: vault.backlinks[note.path] || [],
        unresolved: vault.unresolved.filter((item) => item.from === note.path)
      }
      if (wantJson) jsonOut(payload)
      else {
        console.log(`《${note.title}》 (${note.relPath})`)
        console.log('\n出链：')
        if (!payload.outgoing.length) console.log('  （无）')
        for (const link of payload.outgoing) {
          console.log(`  ${link.raw}  → ${link.exist ? link.resolvedRel || link.resolvedImage : '未解析'}`)
        }
        console.log('\n反向链接：')
        if (!payload.backlinks.length) console.log('  （无）')
        for (const item of payload.backlinks) {
          console.log(`  《${item.fromTitle}》 第 ${item.line} 行  ${item.context}`)
        }
        if (payload.unresolved.length) {
          console.log('\n未解析链接：')
          for (const item of payload.unresolved) console.log(`  第 ${item.line} 行 → ${item.target}`)
        }
      }
      return
    }

    case 'tags': {
      const vault = await kb.buildVault(root)
      if (wantJson) jsonOut(vault.tags)
      else {
        if (!vault.tags.length) console.log('还没有标签')
        for (const tag of vault.tags) console.log(`${tag.name}  (${tag.count})`)
      }
      return
    }

    case 'graph': {
      const vault = await kb.buildVault(root)
      if (wantJson || flags.format === 'json') {
        jsonOut(vault.graph)
        return
      }
      if (flags.format === 'mermaid') {
        const ids = new Map()
        vault.graph.nodes.forEach((node, index) => ids.set(node.id, `n${index + 1}`))
        console.log('graph LR')
        for (const node of vault.graph.nodes) {
          const label = `${node.title}`.replace(/"/g, "'")
          console.log(`  ${ids.get(node.id)}["${label}"]`)
        }
        for (const edge of vault.graph.edges) {
          console.log(`  ${ids.get(edge.source)} --> ${ids.get(edge.target)}`)
        }
        return
      }
      jsonOut(vault.graph)
      return
    }

    case 'stats': {
      const vault = await kb.buildVault(root)
      const payload = {
        root,
        notes: vault.notes.length,
        assets: vault.assets.length,
        words: vault.totalWords,
        tags: vault.tags.length,
        links: vault.notes.reduce((sum, note) => sum + note.links.length, 0),
        resolvedLinks: vault.notes.reduce(
          (sum, note) => sum + note.links.filter((link) => link.exist).length,
          0
        ),
        unresolvedLinks: vault.unresolved.length,
        edges: vault.graph.edges.length,
        topTags: vault.tags.slice(0, 10),
        orphans: vault.graph.nodes.filter((node) => node.degree === 0).map((node) => node.relPath)
      }
      if (wantJson) jsonOut(payload)
      else {
        console.log(`知识库：${root}`)
        console.log(`笔记 ${payload.notes} 篇 · 附件 ${payload.assets} 个 · 合计 ${payload.words} 字`)
        console.log(`标签 ${payload.tags} 个 · 链接 ${payload.links} 条（已解析 ${payload.resolvedLinks}，未解析 ${payload.unresolvedLinks}）`)
        if (payload.topTags.length) {
          console.log(`常用标签：${payload.topTags.map((tag) => `${tag.name}(${tag.count})`).join('、')}`)
        }
        console.log(`孤立笔记：${payload.orphans.length} 篇${payload.orphans.length ? `（${payload.orphans.slice(0, 5).join('、')}${payload.orphans.length > 5 ? '…' : ''}）` : ''}`)
      }
      return
    }

    case 'daily': {
      const date = positionals[1] || (typeof flags.date === 'string' ? flags.date : '')
      const result = await kb.ensureDailyNote(root, date)
      if (wantJson) jsonOut(result)
      else {
        console.log(`${result.created ? '已创建' : '已存在'}：${result.relPath}`)
        console.log(result.content)
      }
      return
    }

    case 'agents': {
      const content = buildAgentsDoc({ root, kbName: path.basename(root) })
      if (flags.write) {
        const target = path.join(root, 'AGENTS.md')
        await fsp.mkdir(root, { recursive: true })
        await fsp.writeFile(target, content, 'utf8')
        console.log(`已写入：${target}`)
      } else {
        console.log(content)
      }
      return
    }

    case 'index': {
      const content = await buildIndexDoc({ root, kbName: path.basename(root) })
      if (flags.write) {
        const target = path.join(root, 'AI-INDEX.md')
        await fsp.mkdir(root, { recursive: true })
        await fsp.writeFile(target, content, 'utf8')
        if (wantJson) jsonOut({ ok: true, path: target })
        else console.log(`已写入：${target}`)
      } else if (wantJson) {
        jsonOut({ root, content })
      } else {
        console.log(content)
      }
      return
    }

    case 'mcp': {
      const { startMcpServer } = require('../lib/mcp.cjs')
      startMcpServer({ kb: root })
      return
    }

    case 'serve': {
      await runServe(root, flags)
      return
    }

    case 'setup': {
      const client = parseClient(positionals[1] || 'claude-code')
      if (!client) throw new Error(`不支持的客户端：${positionals[1]}（可选 claude-code / cursor / vscode / codex / claude-desktop / http）`)
      const snippets = setupSnippets(root)
      const write = Boolean(flags.write)
      if (client === 'http') {
        console.log(`# 启动 HTTP API`)
        console.log(`${shellQuote(config.launcherPath())} serve --kb ${shellQuote(root)} --port 3789`)
        console.log(`# 或使用 node 直接启动`)
        console.log(`node ${shellQuote(SCRIPT_PATH)} serve --kb ${shellQuote(root)} --port 3789`)
        console.log(`\n启动后访问：http://127.0.0.1:3789/health`)
        return
      }
      let snippet
      if (client === 'codex') {
        snippet = snippets.codex
      } else if (client === 'vscode') {
        snippet = JSON.stringify(snippets.vscode, null, 2)
      } else {
        snippet = JSON.stringify(snippets.mcpServers, null, 2)
      }
      if (!write) {
        console.log(snippet)
        if (client === 'claude-code') {
          console.log(`\n# 也可以直接执行：\n${snippets.claudeAdd}`)
        }
        if (client === 'cursor') {
          console.log('\n# 写入配置：lingxi setup cursor --write')
        } else if (client === 'vscode') {
          console.log('\n# 在当前目录生成 .vscode/mcp.json：lingxi setup vscode --write')
        } else if (client === 'claude-code') {
          console.log('\n# 在当前目录生成 .mcp.json：lingxi setup claude-code --write')
        } else if (client === 'claude-desktop') {
          console.log('\n# 写入配置：lingxi setup claude-desktop --write')
        } else if (client === 'codex') {
          console.log('\n# 追加到 ~/.codex/config.toml：lingxi setup codex --write（或手动粘贴上面内容）')
        }
        return
      }
      const target = clientConfigTarget(client)
      if (!target) throw new Error(`未知的配置目标：${client}`)
      if (client === 'codex') {
        let existing = ''
        if (fs.existsSync(target)) existing = fs.readFileSync(target, 'utf8')
        if (/^\s*\[mcp_servers\.lingxi\]/m.test(existing)) {
          console.log(`已存在 [mcp_servers.lingxi] 配置：${target}（未重复写入）`)
          return
        }
        fs.mkdirSync(path.dirname(target), { recursive: true })
        if (existing) fs.copyFileSync(target, `${target}.bak-${Date.now()}`)
        fs.writeFileSync(target, `${existing.replace(/\s*$/, '')}${existing.trim() ? '\n\n' : ''}${snippets.codex}`, 'utf8')
        console.log(`已写入 Codex 配置：${target}`)
        return
      }
      const serverConfig =
        client === 'vscode'
          ? snippets.vscode.servers.lingxi
          : snippets.mcpServers.mcpServers.lingxi
      const key = client === 'vscode' ? 'servers' : 'mcpServers'
      const result = mergeJsonConfig(target, key, serverConfig)
      console.log(`已写入配置：${result.file}${result.backup ? `（原文件已备份为 ${result.backup}）` : ''}`)
      return
    }

    default:
      throw new Error(`未知命令：${command}（运行 lingxi --help 查看用法）`)
  }
}

main().catch((error) => {
  console.error(`错误：${error && error.message ? error.message : error}`)
  process.exitCode = 1
})
