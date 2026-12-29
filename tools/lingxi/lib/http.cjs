'use strict'

/**
 * 灵犀知识库本地 HTTP API（默认只监听 127.0.0.1，只读；--write 可开启写入）
 * 便于任意语言、脚本、IDE 插件或浏览器扩展直接访问个人知识库。
 */

const http = require('node:http')
const fsp = require('node:fs/promises')
const path = require('node:path')
const kb = require('./kb.cjs')
const config = require('./config.cjs')
const retrieval = require('./retrieval.cjs')

function buildCorsHeaders(extra = {}) {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Lingxi-Token',
    ...extra
  }
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload, null, 2)
  res.writeHead(status, buildCorsHeaders({ 'Content-Type': 'application/json; charset=utf-8' }))
  res.end(body)
}

function readBody(req, limit = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(new Error('请求体过大（上限 2MB）'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

function uniquePath(dir, title) {
  const fs = require('node:fs')
  const clean = String(title || '未命名笔记')
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || '未命名笔记'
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

function startHttpServer(options = {}) {
  const root = path.resolve(options.kb || config.resolveKb())
  const requestedPort = options.port === undefined || options.port === null || options.port === '' ? 3789 : Number(options.port)
  const port = Number.isFinite(requestedPort) && requestedPort >= 0 ? requestedPort : 3789
  const host = options.host || '127.0.0.1'
  const allowWrite = Boolean(options.write)
  const token = String(options.token || '')

  const server = http.createServer(async (req, res) => {
    const requestUrl = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`)
    const pathname = requestUrl.pathname
    const query = requestUrl.searchParams

    if (req.method === 'OPTIONS') {
      res.writeHead(204, buildCorsHeaders())
      res.end()
      return
    }

    try {
      if (pathname === '/' || pathname === '/health') {
        sendJson(res, 200, {
          ok: true,
          name: '灵犀知识库 HTTP API',
          version: config.VERSION,
          root,
          write: allowWrite,
          endpoints: [
            'GET /health',
            'GET /api/notes?folder=&tag=',
            'GET /api/note?path=',
            'GET /api/search?q=&limit=',
            'GET /api/retrieve?q=&limit=',
            'GET /api/links?path=',
            'GET /api/tags',
            'GET /api/graph',
            'POST /api/notes  (需 --write)'
          ]
        })
        return
      }

      if (pathname === '/api/notes' && req.method === 'GET') {
        const vault = await kb.buildVault(root)
        const folder = query.get('folder') ? kb.safeRel(query.get('folder')) : ''
        const tag = query.get('tag') ? query.get('tag').replace(/^#/, '').toLowerCase() : ''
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
          .map(({ links, ...rest }) => rest)
        sendJson(res, 200, { root, total: vault.notes.length, count: notes.length, notes })
        return
      }

      if (pathname === '/api/note' && req.method === 'GET') {
        const key = query.get('path') || query.get('title') || query.get('note')
        if (!key) {
          sendJson(res, 400, { error: '缺少 path 参数' })
          return
        }
        const vault = await kb.buildVault(root)
        const note = kb.resolveNoteByKey(vault, key)
        if (!note) {
          sendJson(res, 404, { error: `未找到笔记：${key}` })
          return
        }
        const content = await fsp.readFile(note.path, 'utf8')
        sendJson(res, 200, { ...note, content })
        return
      }

      if (pathname === '/api/search' && req.method === 'GET') {
        const q = query.get('q') || query.get('query') || ''
        if (!q.trim()) {
          sendJson(res, 400, { error: '缺少 q 参数' })
          return
        }
        const limit = Math.min(Math.max(Number(query.get('limit')) || 20, 1), 100)
        const results = await kb.searchNotes(root, q, { limit })
        sendJson(res, 200, { query: q, count: results.length, results })
        return
      }

      if (pathname === '/api/retrieve' && req.method === 'GET') {
        const q = query.get('q') || query.get('query') || ''
        if (!q.trim()) {
          sendJson(res, 400, { error: '缺少 q 参数' })
          return
        }
        const result = await retrieval.retrieve(root, q, { limit: query.get('limit') })
        sendJson(res, 200, { query: q, ...result })
        return
      }

      if (pathname === '/api/links' && req.method === 'GET') {
        const key = query.get('path') || query.get('note') || query.get('title')
        if (!key) {
          sendJson(res, 400, { error: '缺少 path 参数' })
          return
        }
        const vault = await kb.buildVault(root)
        const note = kb.resolveNoteByKey(vault, key)
        if (!note) {
          sendJson(res, 404, { error: `未找到笔记：${key}` })
          return
        }
        sendJson(res, 200, {
          note: { path: note.path, relPath: note.relPath, title: note.title },
          outgoing: note.links,
          backlinks: vault.backlinks[note.path] || [],
          unresolved: vault.unresolved.filter((item) => item.from === note.path)
        })
        return
      }

      if (pathname === '/api/tags' && req.method === 'GET') {
        const vault = await kb.buildVault(root)
        sendJson(res, 200, { total: vault.tags.length, tags: vault.tags })
        return
      }

      if (pathname === '/api/graph' && req.method === 'GET') {
        const vault = await kb.buildVault(root)
        sendJson(res, 200, { totalNodes: vault.graph.nodes.length, ...vault.graph })
        return
      }

      if (pathname === '/api/notes' && (req.method === 'POST' || req.method === 'PUT')) {
        if (!allowWrite) {
          sendJson(res, 403, { error: '当前为只读模式，启动 serve 时添加 --write 可开启写入' })
          return
        }
        if (token) {
          const provided = req.headers['x-lingxi-token'] || query.get('token')
          if (provided !== token) {
            sendJson(res, 401, { error: '缺少或错误的 X-Lingxi-Token' })
            return
          }
        }
        let body
        try {
          body = JSON.parse((await readBody(req)) || '{}')
        } catch (error) {
          sendJson(res, 400, { error: `无效的 JSON 请求体：${error.message}` })
          return
        }
        if (body.path) {
          const rel = kb.safeRel(body.path)
          if (!rel) {
            sendJson(res, 400, { error: 'path 必须是知识库内的相对路径' })
            return
          }
          const relWithExt = kb.MD_RE.test(rel) ? rel : `${rel}.md`
          const abs = path.resolve(root, relWithExt)
          if (!kb.isInside(root, abs)) {
            sendJson(res, 400, { error: '禁止写入知识库目录之外的文件' })
            return
          }
          if (typeof body.content !== 'string') {
            sendJson(res, 400, { error: 'content 必须是字符串' })
            return
          }
          await fsp.mkdir(path.dirname(abs), { recursive: true })
          let existed = true
          try {
            await fsp.access(abs)
          } catch {
            existed = false
          }
          let finalContent = body.content
          if (body.mode === 'append' && existed) {
            const prev = await fsp.readFile(abs, 'utf8')
            finalContent = `${prev.replace(/\s*$/, '')}\n\n${body.content}`
          } else if (body.mode === 'prepend' && existed) {
            const prev = await fsp.readFile(abs, 'utf8')
            finalContent = `${body.content.replace(/\s*$/, '')}\n\n${prev}`
          }
          await fsp.writeFile(abs, finalContent, 'utf8')
          retrieval.invalidate()
          sendJson(res, existed ? 200 : 201, {
            ok: true,
            path: abs,
            relPath: relWithExt,
            created: !existed,
            mode: body.mode || 'overwrite'
          })
          return
        }
        if (body.title) {
          const folder = kb.safeRel(body.folder || '00-Inbox') || ''
          const dir = path.resolve(root, folder)
          if (!kb.isInside(root, dir)) {
            sendJson(res, 400, { error: '目录不合法' })
            return
          }
          await fsp.mkdir(dir, { recursive: true })
          const content =
            typeof body.content === 'string' && body.content.trim()
              ? body.content
              : `# ${String(body.title).trim()}\n\n`
          const abs = uniquePath(dir, body.title)
          await fsp.writeFile(abs, content, 'utf8')
          retrieval.invalidate()
          sendJson(res, 201, {
            ok: true,
            path: abs,
            relPath: kb.toPosix(path.relative(root, abs)),
            title: String(body.title).trim(),
            content
          })
          return
        }
        sendJson(res, 400, { error: '需要 path + content，或 title' })
        return
      }

      sendJson(res, 404, { error: '接口不存在', path: pathname })
    } catch (error) {
      sendJson(res, 500, { error: String((error && error.message) || error) })
    }
  })

  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, () => {
      const address = server.address()
      const actualPort = typeof address === 'object' && address ? address.port : port
      const url = `http://${host}:${actualPort}`
      resolve({ server, url, port: actualPort, root, write: allowWrite })
    })
  })
}

module.exports = { startHttpServer }
