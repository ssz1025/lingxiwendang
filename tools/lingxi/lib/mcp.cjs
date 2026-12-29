'use strict'

/**
 * 灵犀知识库 MCP Server（stdio，换行分隔 JSON-RPC 2.0）
 * 兼容 Claude Code / Claude Desktop / Cursor / Codex / VS Code 等 MCP 客户端。
 */

const fsp = require('node:fs/promises')
const path = require('node:path')
const kb = require('./kb.cjs')
const config = require('./config.cjs')
const retrieval = require('./retrieval.cjs')

const SERVER_INFO = { name: 'lingxi-kb', version: config.VERSION }

const TOOLS = [
  {
    name: 'search_notes',
    description:
      '全文搜索个人知识库。支持 Obsidian 风格操作符：tag:标签、file:文件名、path:路径、section:标题、task:todo/done、"精确短语"、-排除词、/正则/。返回匹配行、摘要与相对路径。',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '搜索表达式，例如 tag:读书 或 "双向链接" -草稿' },
        limit: { type: 'number', description: '返回结果数量上限，默认 20' }
      },
      required: ['query']
    }
  },
  {
    name: 'read_note',
    description: '按相对路径、标题或别名读取一篇笔记的全文、frontmatter、标签、标题大纲与链接。可用 heading 只读取某个章节。',
    inputSchema: {
      type: 'object',
      properties: {
        note: { type: 'string', description: '笔记的相对路径（可省略 .md）、标题或别名' },
        heading: { type: 'string', description: '可选：仅返回该标题下的章节内容' }
      },
      required: ['note']
    }
  },
  {
    name: 'list_notes',
    description: '列出知识库中的笔记（可按目录或标签筛选），返回路径、标题、标签、字数和摘要。',
    inputSchema: {
      type: 'object',
      properties: {
        folder: { type: 'string', description: '只列出指定目录下（含子目录）的笔记，例如 02-Knowledge' },
        tag: { type: 'string', description: '只列出包含某个标签的笔记，例如 读书 或 领域/知识管理' },
        limit: { type: 'number', description: '最多返回数量，默认 200' }
      }
    }
  },
  {
    name: 'retrieve_notes',
    description: '基于 BM25 的中文/英文混合检索，按问题返回最相关的知识片段，适合在回答前收集上下文用于 RAG。',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '自然语言问题或关键词' },
        limit: { type: 'number', description: '返回片段数量，默认 6' }
      },
      required: ['query']
    }
  },
  {
    name: 'write_note',
    description: '写入知识库内已有或新的 Markdown 笔记。path 必须是知识库内的相对路径。mode 支持 overwrite（覆盖，默认）、append（追加）、prepend（前置）。',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: '知识库内的相对路径，例如 00-Inbox/灵感.md' },
        content: { type: 'string', description: '要写入的 Markdown 内容' },
        mode: { type: 'string', enum: ['overwrite', 'append', 'prepend'], description: '写入方式，默认 overwrite' }
      },
      required: ['path', 'content']
    }
  },
  {
    name: 'create_note',
    description: '新建一篇笔记。可指定目录、模板（99-Templates 下的模板名）或初始内容；文件名会自动去重。默认放到 00-Inbox。',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: '笔记标题（同时作为文件名）' },
        folder: { type: 'string', description: '目标目录，相对于知识库根目录，默认 00-Inbox' },
        template: { type: 'string', description: '模板名称，例如 每日笔记 或 会议记录' },
        content: { type: 'string', description: '初始 Markdown 内容；提供 template 时作为模板变量之外的补充内容忽略' }
      },
      required: ['title']
    }
  },
  {
    name: 'get_links',
    description: '查询一篇笔记的双链关系：出链（含是否已解析）、反向链接（谁引用了它）以及未解析链接。',
    inputSchema: {
      type: 'object',
      properties: {
        note: { type: 'string', description: '笔记的相对路径、标题或别名' }
      },
      required: ['note']
    }
  },
  {
    name: 'list_tags',
    description: '列出知识库中的全部标签及出现次数。',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'get_graph',
    description: '获取知识库的双链关系图谱（节点与边），可用于发现知识簇与孤立笔记。',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: '最多返回节点数量，默认 200（按连接数排序）' }
      }
    }
  },
  {
    name: 'get_daily_note',
    description: '打开或创建某一天的每日日记（默认今天，位于 04-Daily/YYYY-MM-DD.md，使用 99-Templates/每日笔记.md 模板）。',
    inputSchema: {
      type: 'object',
      properties: {
        date: { type: 'string', description: '日期 YYYY-MM-DD，默认今天' }
      }
    }
  }
]

function log(...args) {
  if (process.env.LINGXI_DEBUG) console.error('[lingxi-mcp]', ...args)
}

function textResult(data) {
  const text = typeof data === 'string' ? data : JSON.stringify(data, null, 2)
  return { content: [{ type: 'text', text }] }
}

function errorResult(message) {
  return { content: [{ type: 'text', text: `错误：${message}` }], isError: true }
}

function extractSection(content, heading) {
  const lines = content.replace(/\r\n/g, '\n').split('\n')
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
    if (start !== -1 && match[1].length <= level) {
      return lines.slice(start, i).join('\n').trim()
    }
  }
  if (start !== -1) return lines.slice(start).join('\n').trim()
  return null
}

function uniquePathFor(root, folder, title) {
  const cleanTitle = String(title || '未命名笔记')
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || '未命名笔记'
  const baseDir = folder ? path.join(root, kb.safeRel(folder) || '') : root
  let candidate = path.join(baseDir, `${cleanTitle}.md`)
  let index = 2
  while (true) {
    try {
      require('node:fs').accessSync(candidate)
      candidate = path.join(baseDir, `${cleanTitle} ${index}.md`)
      index += 1
    } catch {
      return candidate
    }
  }
}

function findTemplate(root, name) {
  if (!name) return ''
  const cleaned = String(name).replace(/\.md$/i, '').replace(/[\\/]/g, '')
  const candidates = [
    path.join(root, '99-Templates', `${cleaned}.md`),
    path.join(root, 'Templates', `${cleaned}.md`)
  ]
  const fs = require('node:fs')
  for (const file of candidates) {
    if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8')
  }
  return ''
}

async function handleTool(name, args, root) {
  const safeArgs = args && typeof args === 'object' ? args : {}
  switch (name) {
    case 'search_notes': {
      const query = String(safeArgs.query || '').trim()
      if (!query) return errorResult('query 不能为空')
      const limit = Math.min(Math.max(Number(safeArgs.limit) || 20, 1), 80)
      const results = await kb.searchNotes(root, query, { limit })
      return textResult({ query, count: results.length, results })
    }

    case 'read_note': {
      const key = safeArgs.note || safeArgs.path || safeArgs.title
      if (!key) return errorResult('note 不能为空')
      const vault = await kb.buildVault(root)
      const note = kb.resolveNoteByKey(vault, String(key))
      if (!note) return errorResult(`未找到笔记：${key}`)
      const content = await fsp.readFile(note.path, 'utf8')
      const { links, ...meta } = note
      let body = content
      if (safeArgs.heading) {
        const section = extractSection(content, safeArgs.heading)
        if (!section) return errorResult(`笔记《${note.title}》中未找到标题：${safeArgs.heading}`)
        body = section
      }
      return textResult({ ...meta, content: body })
    }

    case 'list_notes': {
      const vault = await kb.buildVault(root)
      const folder = safeArgs.folder ? kb.safeRel(safeArgs.folder) : ''
      const tag = safeArgs.tag ? String(safeArgs.tag).replace(/^#/, '').toLowerCase() : ''
      const limit = Math.min(Math.max(Number(safeArgs.limit) || 200, 1), 1000)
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
        .slice(0, limit)
        .map((note) => ({
          path: note.path,
          relPath: note.relPath,
          title: note.title,
          folder: note.folder,
          tags: note.tags,
          aliases: note.aliases,
          words: note.words,
          mtime: note.mtime,
          excerpt: note.excerpt
        }))
      return textResult({ root: vault.root, total: vault.notes.length, count: notes.length, notes })
    }

    case 'retrieve_notes': {
      const query = String(safeArgs.query || '').trim()
      if (!query) return errorResult('query 不能为空')
      const result = await retrieval.retrieve(root, query, { limit: safeArgs.limit })
      return textResult(result)
    }

    case 'write_note': {
      const rel = kb.safeRel(safeArgs.path)
      if (!rel) return errorResult('path 必须是知识库内的相对路径')
      const relWithExt = kb.MD_RE.test(rel) ? rel : `${rel}.md`
      const abs = path.resolve(root, relWithExt)
      if (!kb.isInside(root, abs)) return errorResult('禁止写入知识库目录之外的文件')
      if (typeof safeArgs.content !== 'string') return errorResult('content 必须是字符串')
      const mode = ['overwrite', 'append', 'prepend'].includes(safeArgs.mode) ? safeArgs.mode : 'overwrite'
      await fsp.mkdir(path.dirname(abs), { recursive: true })
      let finalContent = safeArgs.content
      let existed = true
      try {
        await fsp.access(abs)
      } catch {
        existed = false
      }
      if (mode === 'append' && existed) {
        const previous = await fsp.readFile(abs, 'utf8')
        finalContent = `${previous.replace(/\s*$/, '')}\n\n${safeArgs.content}`
      } else if (mode === 'prepend' && existed) {
        const previous = await fsp.readFile(abs, 'utf8')
        finalContent = `${safeArgs.content.replace(/\s*$/, '')}\n\n${previous}`
      }
      await fsp.writeFile(abs, finalContent, 'utf8')
      retrieval.invalidate()
      const stat = await fsp.stat(abs)
      return textResult({
        ok: true,
        path: abs,
        relPath: relWithExt,
        mode,
        created: !existed,
        size: stat.size,
        mtime: stat.mtimeMs
      })
    }

    case 'create_note': {
      const title = String(safeArgs.title || '').trim()
      if (!title) return errorResult('title 不能为空')
      const folder = kb.safeRel(safeArgs.folder || '00-Inbox') || ''
      if (!sbFolderAllowed(root, folder)) return errorResult('目录不合法')
      let content = ''
      const template = findTemplate(root, safeArgs.template)
      if (template.trim()) {
        const now = new Date()
        content = kb.applyTemplate(template, { title, date: now, time: now })
      } else if (typeof safeArgs.content === 'string' && safeArgs.content.trim()) {
        content = safeArgs.content
      } else {
        content = `# ${title}\n\n`
      }
      const abs = uniquePathFor(root, folder, title)
      if (!kb.isInside(root, abs)) return errorResult('禁止写入知识库目录之外的文件')
      await fsp.mkdir(path.dirname(abs), { recursive: true })
      await fsp.writeFile(abs, content, 'utf8')
      retrieval.invalidate()
      return textResult({
        ok: true,
        path: abs,
        relPath: kb.toPosix(path.relative(root, abs)),
        title,
        template: template ? String(safeArgs.template) : '',
        content
      })
    }

    case 'get_links': {
      const key = safeArgs.note || safeArgs.path || safeArgs.title
      if (!key) return errorResult('note 不能为空')
      const vault = await kb.buildVault(root)
      const note = kb.resolveNoteByKey(vault, String(key))
      if (!note) return errorResult(`未找到笔记：${key}`)
      const outgoing = note.links.map((link) => ({
        raw: link.raw,
        target: link.target,
        alias: link.alias,
        heading: link.heading,
        embed: link.embed,
        line: link.line,
        exists: link.exist,
        resolvedRel: link.resolvedRel || link.resolvedImage || null
      }))
      const backlinks = vault.backlinks[note.path] || []
      const unresolved = vault.unresolved.filter((item) => item.from === note.path)
      return textResult({
        note: { path: note.path, relPath: note.relPath, title: note.title },
        outgoing,
        backlinks,
        unresolved
      })
    }

    case 'list_tags': {
      const vault = await kb.buildVault(root)
      return textResult({ total: vault.tags.length, tags: vault.tags })
    }

    case 'get_graph': {
      const vault = await kb.buildVault(root)
      const limit = Math.min(Math.max(Number(safeArgs.limit) || 200, 1), 1000)
      const nodes = [...vault.graph.nodes].sort((a, b) => b.degree - a.degree).slice(0, limit)
      const ids = new Set(nodes.map((node) => node.id))
      const edges = vault.graph.edges.filter((edge) => ids.has(edge.source) && ids.has(edge.target))
      return textResult({ totalNodes: vault.graph.nodes.length, nodes, edges })
    }

    case 'get_daily_note': {
      const result = await kb.ensureDailyNote(root, safeArgs.date)
      retrieval.invalidate()
      return textResult({
        ok: true,
        path: result.path,
        relPath: result.relPath,
        date: result.date,
        created: result.created,
        content: result.content
      })
    }

    default:
      return errorResult(`未知工具：${name}`)
  }
}

function sbFolderAllowed(root, folder) {
  if (!folder) return true
  return kb.isInside(root, path.resolve(root, folder))
}

function noteUri(relPath) {
  return `lingxi://note/${encodeURIComponent(relPath)}`
}

function parseNoteUri(uri) {
  const prefix = 'lingxi://note/'
  if (!String(uri || '').startsWith(prefix)) return null
  try {
    return decodeURIComponent(String(uri).slice(prefix.length))
  } catch {
    return null
  }
}

async function handleMessage(message, root) {
  const { id, method, params } = message
  const reply = (result) => ({ jsonrpc: '2.0', id, result })
  const fail = (code, messageText) => ({ jsonrpc: '2.0', id, error: { code, message: messageText } })

  if (!method) return id !== undefined ? fail(-32600, 'Invalid Request') : null

  // 通知类消息无需响应
  if (method.startsWith('notifications/')) return null

  try {
    switch (method) {
      case 'initialize': {
        const version = params && params.protocolVersion ? params.protocolVersion : '2024-11-05'
        return reply({
          protocolVersion: version,
          capabilities: {
            tools: { listChanged: false },
            resources: { subscribe: false, listChanged: false }
          },
          serverInfo: SERVER_INFO,
          instructions:
            '灵犀个人知识库 MCP Server。回答知识库相关问题前，请先调用 search_notes 或 retrieve_notes 检索，并在回答中标注来源笔记。新建笔记默认使用 create_note 写入 00-Inbox。'
        })
      }
      case 'ping':
        return reply({})

      case 'tools/list':
        return reply({ tools: TOOLS })

      case 'tools/call': {
        const name = params && params.name
        const args = (params && params.arguments) || {}
        if (!name) return fail(-32602, 'Missing tool name')
        const result = await handleTool(name, args, root)
        return reply(result)
      }

      case 'resources/list': {
        const vault = await kb.buildVault(root)
        return reply({
          resources: vault.notes.map((note) => ({
            uri: noteUri(note.relPath),
            name: note.title,
            description: note.excerpt || note.relPath,
            mimeType: 'text/markdown'
          }))
        })
      }

      case 'resources/templates/list':
        return reply({
          resourceTemplates: [
            {
              uriTemplate: 'lingxi://note/{path}',
              name: '知识库笔记',
              description: '通过 URL 编码的相对路径读取知识库中的 Markdown 笔记',
              mimeType: 'text/markdown'
            }
          ]
        })

      case 'resources/read': {
        const uri = params && params.uri
        const rel = parseNoteUri(uri)
        if (!rel) return fail(-32602, `不支持的资源 URI：${uri}`)
        const vault = await kb.buildVault(root)
        const note = kb.resolveNoteByKey(vault, rel)
        if (!note) return fail(-32002, `未找到资源：${rel}`)
        const content = await fsp.readFile(note.path, 'utf8')
        return reply({
          contents: [{ uri, mimeType: 'text/markdown', text: content }]
        })
      }

      case 'prompts/list':
        return reply({ prompts: [] })

      default:
        return id !== undefined ? fail(-32601, `Method not found: ${method}`) : null
    }
  } catch (error) {
    log('handler error', error)
    return id !== undefined ? fail(-32603, String(error && error.message ? error.message : error)) : null
  }
}

function startMcpServer(options = {}) {
  const root = path.resolve(options.kb || config.resolveKb())
  // 使用 Point 路径延迟解析，确保切库后依然有效；此处启动时固定并提示到 stderr
  if (process.env.LINGXI_DEBUG) console.error(`[lingxi-mcp] vault=${root}`)

  let buffer = ''
  let chain = Promise.resolve()
  const send = (payload) => {
    if (!payload) return
    process.stdout.write(`${JSON.stringify(payload)}\n`)
  }

  const processLine = async (line) => {
    const trimmed = line.trim()
    if (!trimmed) return
    let message
    try {
      message = JSON.parse(trimmed)
    } catch {
      send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })
      return
    }
    if (Array.isArray(message)) {
      const responses = []
      for (const item of message) {
        const response = await handleMessage(item, root)
        if (response) responses.push(response)
      }
      if (responses.length) send(responses)
      return
    }
    const response = await handleMessage(message, root)
    send(response)
  }

  process.stdin.setEncoding('utf8')
  process.stdin.on('data', (chunk) => {
    buffer += chunk
    let index
    while ((index = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, index)
      buffer = buffer.slice(index + 1)
      chain = chain.then(() => processLine(line)).catch((error) => log('line error', error))
    }
  })
  process.stdin.on('end', () => {
    if (buffer.trim()) {
      const line = buffer
      buffer = ''
      chain = chain.then(() => processLine(line))
    }
    chain.finally(() => process.exit(0))
  })
  process.stdin.resume()

  return { root }
}

module.exports = { startMcpServer, TOOLS, handleMessage }
