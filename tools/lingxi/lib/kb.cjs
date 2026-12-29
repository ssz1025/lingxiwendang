'use strict'

/**
 * 灵犀知识库核心库
 * 不依赖 Electron，可供桌面端、CLI、MCP Server、HTTP API 共同使用。
 * 所有笔记均为普通 Markdown 文件（可选 YAML frontmatter）。
 */

const fsp = require('node:fs/promises')
const path = require('node:path')

const MD_RE = /\.(md|markdown)$/i
const IMAGE_RE = /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i
const SKIP_DIRS = new Set(['node_modules', '.git', '.obsidian', '.trash', '.assets', '.lingxi'])
// 图片资源需要包含应用自动归档的 .assets 目录；笔记与搜索仍忽略所有隐藏目录
const IMAGE_EXTRA_DIRS = new Set(['.assets'])

/* --------------------------------- 路径工具 -------------------------------- */

function toPosix(value) {
  return String(value || '').replace(/\\/g, '/')
}

function stripMd(name) {
  return String(name || '').replace(MD_RE, '')
}

function posixDirname(rel) {
  const idx = rel.lastIndexOf('/')
  return idx === -1 ? '' : rel.slice(0, idx)
}

function isInside(root, target) {
  const relative = path.relative(path.resolve(root), path.resolve(target))
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))
}

function safeRel(rel) {
  const normalized = toPosix(String(rel || '')).replace(/^\/+/, '')
  const parts = []
  for (const segment of normalized.split('/')) {
    if (!segment || segment === '.') continue
    if (segment === '..') return null
    parts.push(segment)
  }
  return parts.join('/')
}

/* --------------------------------- 文件遍历 -------------------------------- */

async function walkFiles(dir, predicate, out = [], limit = 4000, extraDirs = null) {
  if (out.length >= limit) return out
  let entries = []
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const entry of entries) {
    if (out.length >= limit) break
    const allowHidden = extraDirs && extraDirs.has(entry.name)
    if (entry.name.startsWith('.') && !allowHidden) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name) && !allowHidden) continue
      await walkFiles(full, predicate, out, limit, extraDirs)
    } else if (entry.isFile() && predicate(entry.name)) {
      out.push(full)
    }
  }
  return out
}

async function listNoteFiles(root) {
  const files = await walkFiles(root, (name) => MD_RE.test(name))
  return files.sort((a, b) => a.localeCompare(b, 'zh-CN', { numeric: true }))
}

async function listImages(root) {
  return walkFiles(root, (name) => IMAGE_RE.test(name), [], 4000, IMAGE_EXTRA_DIRS)
}

/* -------------------------------- frontmatter ------------------------------- */

function unquote(value) {
  const text = value.trim()
  if (
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith("'") && text.endsWith("'"))
  ) {
    return text.slice(1, -1).replace(/\\(["'\\])/g, '$1')
  }
  return text
}

function parseScalar(raw) {
  const text = raw.trim()
  if (!text) return ''
  if (text.startsWith('[') && text.endsWith(']')) {
    return text
      .slice(1, -1)
      .split(',')
      .map((item) => unquote(item))
      .filter((item) => item !== '')
  }
  if (text === 'true') return true
  if (text === 'false') return false
  if (text === 'null' || text === '~') return null
  if (/^-?\d+(\.\d+)?$/.test(text)) return Number(text)
  return unquote(text)
}

/**
 * 解析笔记头部 YAML frontmatter。
 * 支持标量、行内数组 [a, b] 与多行数组（- item）。
 */
function parseFrontmatter(rawContent) {
  const text = String(rawContent ?? '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
  const match = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(text)
  if (!match) {
    return { data: {}, body: text, raw: '', startLine: 0 }
  }
  const data = {}
  const lines = match[1].split('\n')
  let currentKey = null
  for (const line of lines) {
    if (!line.trim() || /^\s*#/.test(line)) continue
    const listMatch = /^\s*-\s+(.*)$/.exec(line)
    if (listMatch && currentKey) {
      if (!Array.isArray(data[currentKey])) data[currentKey] = []
      data[currentKey].push(parseScalar(listMatch[1]))
      continue
    }
    const keyMatch = /^([^\s:#][^:]*?)\s*:(?:\s*(.*))?$/.exec(line)
    if (keyMatch) {
      currentKey = keyMatch[1].trim()
      const value = keyMatch[2]
      data[currentKey] = value === undefined || value.trim() === '' ? '' : parseScalar(value)
    }
  }
  // 空值且没有任何子项的字段回到空字符串
  for (const key of Object.keys(data)) {
    if (Array.isArray(data[key]) && data[key].length === 0) data[key] = []
  }
  const body = text.slice(match[0].length)
  const startLine = match[0].split('\n').length - 1
  return { data, body, raw: match[0], startLine }
}

function normalizeTagList(value) {
  const result = []
  const push = (item) => {
    if (item === null || item === undefined) return
    const text = String(item).trim().replace(/^#/, '')
    if (!text) return
    if (text.includes(',') || /\s/.test(text)) {
      for (const piece of text.split(/[,\s]+/)) push(piece)
    } else {
      result.push(text)
    }
  }
  if (Array.isArray(value)) value.forEach(push)
  else push(value)
  return [...new Set(result)]
}

function normalizeAliases(value) {
  if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean)
  if (typeof value === 'string' && value.trim()) {
    return value
      .split(/[,\n]/)
      .map((item) => item.trim())
      .filter(Boolean)
  }
  return []
}

/* ------------------------------- Markdown 解析 ------------------------------ */

function stripCode(text) {
  let inFence = false
  let fenceChar = ''
  return String(text || '')
    .split('\n')
    .map((line) => {
      const fence = /^\s*(```+|~~~+)/.exec(line)
      if (fence) {
        if (!inFence) {
          inFence = true
          fenceChar = fence[1][0]
        } else if (fence[1][0] === fenceChar) {
          inFence = false
        }
        return ''
      }
      if (inFence) return ''
      return line.replace(/`[^`\n]*`/g, (m) => ' '.repeat(m.length))
    })
    .join('\n')
}

function extractHeadings(body, offset = 0) {
  const headings = []
  let inFence = false
  let fenceChar = ''
  const lines = String(body || '').split('\n')
  lines.forEach((line, index) => {
    const fence = /^\s*(```+|~~~+)/.exec(line)
    if (fence) {
      if (!inFence) {
        inFence = true
        fenceChar = fence[1][0]
      } else if (fence[1][0] === fenceChar) {
        inFence = false
      }
      return
    }
    if (inFence) return
    const match = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line)
    if (!match) return
    headings.push({
      level: match[1].length,
      text: match[2].replace(/[*_`~]/g, '').trim(),
      line: index + 1 + offset
    })
  })
  return headings
}

function lineNumberAt(text, index) {
  let line = 1
  for (let i = 0; i < index && i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) line += 1
  }
  return line
}

function extractWikiLinks(body, offset = 0) {
  const clean = stripCode(body)
  const links = []
  const regex = /(!?)\[\[([^\[\]\n]+?)\]\]/g
  let match
  while ((match = regex.exec(clean))) {
    const inner = match[2].trim()
    if (!inner) continue
    const [beforeAlias, ...aliasRest] = inner.split('|')
    const alias = aliasRest.join('|').trim()
    const hashIndex = beforeAlias.indexOf('#')
    const target = (hashIndex === -1 ? beforeAlias : beforeAlias.slice(0, hashIndex)).trim()
    const heading = hashIndex === -1 ? '' : beforeAlias.slice(hashIndex + 1).trim()
    const line = lineNumberAt(clean, match.index) + offset
    const rawLine = String(body).split('\n')[line - offset - 1] || ''
    links.push({
      raw: match[0],
      target,
      alias,
      heading,
      embed: match[1] === '!',
      line,
      context: rawLine.trim().slice(0, 180)
    })
  }
  return links
}

function extractInlineTags(body, offset = 0) {
  const clean = stripCode(body)
  const tags = new Set()
  // 标签前不能紧跟文字、数字、下划线、斜杠或 &，但允许空白与任意中英文标点（如 。，、（）
  const regex = /(?<![\p{L}\p{N}_/&#])#([\p{L}\p{N}_][\p{L}\p{N}_\-/]*)/gu
  let match
  while ((match = regex.exec(clean))) {
    const tag = match[1].replace(/[./]+$/, '')
    if (!tag || /^[\d/]+$/.test(tag)) continue
    tags.add(tag)
  }
  return [...tags]
}

function countWords(text) {
  return String(text || '').replace(/\s+/g, '').length
}

function makeExcerpt(body, max = 160) {
  const plain = String(body || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, target, alias) => alias || target)
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+>]\s+/gm, '')
    .replace(/[*_~`>#]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return plain.length > max ? `${plain.slice(0, max)}…` : plain
}

function parseNote(root, filePath, content, stat = null) {
  const relPath = toPosix(path.relative(root, filePath))
  const fm = parseFrontmatter(content)
  const data = fm.data || {}
  const tags = [
    ...new Set([...normalizeTagList(data.tags ?? data.tag), ...extractInlineTags(fm.body, fm.startLine)])
  ]
  const aliases = normalizeAliases(data.aliases ?? data.alias)
  const created =
    typeof data.created === 'string' ? data.created : typeof data.date === 'string' ? data.date : ''
  return {
    path: filePath,
    relPath,
    title: stripMd(path.basename(filePath)),
    folder: posixDirname(relPath),
    aliases,
    tags,
    properties: data,
    created,
    headings: extractHeadings(fm.body, fm.startLine),
    links: extractWikiLinks(fm.body, fm.startLine),
    words: countWords(fm.body),
    excerpt: makeExcerpt(fm.body),
    mtime: stat ? stat.mtimeMs : 0,
    size: stat ? stat.size : Buffer.byteLength(content, 'utf8')
  }
}

/* --------------------------------- 知识库索引 -------------------------------- */

function buildLookup(notes) {
  const byRel = new Map()
  const byTitle = new Map()
  const byAlias = new Map()
  for (const note of notes) {
    const relKey = stripMd(note.relPath).toLowerCase()
    byRel.set(relKey, note)
    const titleKey = note.title.toLowerCase()
    if (!byTitle.has(titleKey)) byTitle.set(titleKey, [])
    byTitle.get(titleKey).push(note)
    for (const alias of note.aliases) {
      const key = alias.toLowerCase()
      if (!byAlias.has(key)) byAlias.set(key, [])
      byAlias.get(key).push(note)
    }
  }
  return { byRel, byTitle, byAlias }
}

function pickBest(candidates, fromRel = '') {
  if (!candidates || !candidates.length) return null
  if (candidates.length === 1) return candidates[0]
  const fromFolder = posixDirname(fromRel).toLowerCase()
  const scored = candidates
    .map((note) => {
      const folder = note.folder.toLowerCase()
      let score = 0
      if (folder === fromFolder) score += 10
      else if (fromFolder && folder.startsWith(`${fromFolder}/`)) score += 5
      score -= note.relPath.split('/').length
      return { note, score }
    })
    .sort((a, b) => b.score - a.score || a.note.relPath.localeCompare(b.note.relPath))
  return scored[0].note
}

function resolveTargetInLookup(lookup, target, fromRel = '') {
  const raw = String(target || '').trim()
  if (!raw) return null
  const clean = toPosix(raw).replace(/^\.?\//, '')
  const noExt = stripMd(clean).toLowerCase()
  const fromFolder = posixDirname(fromRel)
  if (fromFolder) {
    const joined = path.posix.normalize(`${fromFolder}/${stripMd(clean)}`).toLowerCase()
    if (lookup.byRel.has(joined)) return lookup.byRel.get(joined)
  }
  if (lookup.byRel.has(noExt)) return lookup.byRel.get(noExt)
  // 仅文件名（无目录）
  if (!noExt.includes('/')) {
    const byName = []
    for (const note of lookup.byRel.values()) {
      if (note.title.toLowerCase() === noExt) byName.push(note)
    }
    if (byName.length) return pickBest(byName, fromRel)
    const byTitle = lookup.byTitle.get(noExt)
    if (byTitle && byTitle.length) return pickBest(byTitle, fromRel)
    const byAlias = lookup.byAlias.get(noExt)
    if (byAlias && byAlias.length) return pickBest(byAlias, fromRel)
  } else {
    const base = path.posix.basename(noExt)
    const byTitle = lookup.byTitle.get(base)
    if (byTitle && byTitle.length) return pickBest(byTitle, fromRel)
  }
  return null
}

function resolveImageTarget(images, target, fromRel = '') {
  const clean = toPosix(String(target || '').trim()).replace(/^\.?\//, '')
  if (!clean) return null
  const lower = clean.toLowerCase()
  const fromFolder = posixDirname(fromRel)
  if (fromFolder) {
    const joined = path.posix.normalize(`${fromFolder}/${clean}`).toLowerCase()
    const hit = images.find((item) => item.relPath.toLowerCase() === joined)
    if (hit) return hit
  }
  const rootHit = images.find((item) => item.relPath.toLowerCase() === lower)
  if (rootHit) return rootHit
  const base = path.posix.basename(lower)
  return images.find((item) => item.name.toLowerCase() === base) || null
}

function resolveNoteByKey(vault, key) {
  const raw = String(key || '').trim()
  if (!raw) return null
  if (path.isAbsolute(raw)) {
    const abs = path.resolve(raw)
    for (const note of vault.notes) {
      if (path.resolve(note.path) === abs) return note
    }
  }
  const clean = toPosix(raw).replace(/^\.?\//, '')
  const lower = clean.toLowerCase()
  if (vault.byRel) {
    const relKey = stripMd(lower)
    if (vault.byRel.has(relKey)) return vault.byRel.get(relKey)
  }
  const direct = vault.notes.find(
    (note) => note.relPath.toLowerCase() === lower || stripMd(note.relPath).toLowerCase() === stripMd(lower)
  )
  if (direct) return direct
  const byTitle = vault.notes.filter((note) => note.title.toLowerCase() === stripMd(lower))
  if (byTitle.length) return pickBest(byTitle, '')
  const byAlias = vault.notes.filter((note) =>
    note.aliases.some((alias) => alias.toLowerCase() === lower || alias.toLowerCase() === stripMd(lower))
  )
  if (byAlias.length) return pickBest(byAlias, '')
  // 模糊：relPath 包含关键词，仅在唯一时返回
  if (lower.length >= 2) {
    const fuzzy = vault.notes.filter(
      (note) => note.relPath.toLowerCase().includes(lower) || note.title.toLowerCase().includes(lower)
    )
    if (fuzzy.length === 1) return fuzzy[0]
  }
  return null
}

async function buildVault(root) {
  const absRoot = path.resolve(root)
  const files = await listNoteFiles(absRoot)
  const notes = []
  for (const file of files) {
    let content = ''
    let stat = null
    try {
      ;[content, stat] = await Promise.all([fsp.readFile(file, 'utf8'), fsp.stat(file)])
    } catch {
      continue
    }
    notes.push(parseNote(absRoot, file, content, stat))
  }

  const imageFiles = await listImages(absRoot)
  const assets = []
  for (const file of imageFiles) {
    assets.push({
      path: file,
      relPath: toPosix(path.relative(absRoot, file)),
      name: path.basename(file)
    })
  }

  const lookup = buildLookup(notes)
  const backlinks = {}
  const unresolved = []
  for (const note of notes) {
    for (const link of note.links) {
      if (IMAGE_RE.test(link.target)) {
        const image = resolveImageTarget(assets, link.target, note.relPath)
        link.resolvedImage = image ? image.relPath : null
        link.exist = Boolean(image)
        continue
      }
      if (!link.target) {
        link.resolvedPath = note.path
        link.resolvedRel = note.relPath
        link.resolvedTitle = note.title
        link.exist = true
        continue
      }
      const target = resolveTargetInLookup(lookup, link.target, note.relPath)
      if (target) {
        link.resolvedPath = target.path
        link.resolvedRel = target.relPath
        link.resolvedTitle = target.title
        link.exist = true
        if (!backlinks[target.path]) backlinks[target.path] = []
        backlinks[target.path].push({
          from: note.path,
          fromRel: note.relPath,
          fromTitle: note.title,
          line: link.line,
          heading: link.heading,
          alias: link.alias,
          embed: link.embed,
          context: link.context
        })
      } else {
        link.exist = false
        unresolved.push({
          from: note.path,
          fromRel: note.relPath,
          fromTitle: note.title,
          target: link.target,
          line: link.line,
          embed: link.embed
        })
      }
    }
  }

  const edgeMap = new Map()
  const degree = new Map()
  for (const note of notes) degree.set(note.path, 0)
  for (const note of notes) {
    for (const link of note.links) {
      if (!link.exist || !link.resolvedPath) continue
      if (link.resolvedPath === note.path) continue
      const key = [note.path, link.resolvedPath].sort().join('\u0000')
      if (!edgeMap.has(key)) edgeMap.set(key, { source: note.path, target: link.resolvedPath, count: 0 })
      edgeMap.get(key).count += 1
      degree.set(note.path, (degree.get(note.path) || 0) + 1)
      degree.set(link.resolvedPath, (degree.get(link.resolvedPath) || 0) + 1)
    }
  }
  const edges = [...edgeMap.values()]
  const tagCount = new Map()
  for (const note of notes) {
    for (const tag of note.tags) tagCount.set(tag, (tagCount.get(tag) || 0) + 1)
  }

  const vault = {
    root: absRoot,
    generatedAt: Date.now(),
    notes,
    assets,
    backlinks,
    unresolved,
    edges,
    tags: [...tagCount.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN')),
    graph: {
      nodes: notes.map((note) => ({
        id: note.path,
        path: note.path,
        relPath: note.relPath,
        title: note.title,
        folder: note.folder,
        tags: note.tags,
        degree: degree.get(note.path) || 0
      })),
      edges
    },
    totalWords: notes.reduce((sum, note) => sum + note.words, 0)
  }
  // 内部查找表不参与 JSON / IPC 序列化
  Object.defineProperty(vault, 'byRel', { value: lookup.byRel, enumerable: false })
  return vault
}

/* -------------------------------- 全文搜索 -------------------------------- */

function parseQuery(raw) {
  const filters = { file: [], path: [], tag: [], section: [], task: '' }
  const includes = []
  const excludes = []
  const regexes = []
  let text = String(raw || '').trim()
  text = text.replace(/\/((?:\\.|[^/\n])+)\/([gimsuy]*)/g, (_match, pattern, flags) => {
    try {
      regexes.push(new RegExp(pattern, flags.replace(/g/g, '')))
    } catch {
      includes.push(pattern)
    }
    return ' '
  })
  const tokenRegex = /"([^"]+)"|'([^']+)'|(\S+)/g
  let match
  while ((match = tokenRegex.exec(text))) {
    const token = match[1] || match[2] || match[3] || ''
    if (!token) continue
    let value = token
    let negative = false
    if (value.startsWith('-') && value.length > 1) {
      negative = true
      value = value.slice(1)
    }
    const opMatch = /^(file|path|tag|section|task):(.+)$/i.exec(value)
    if (opMatch) {
      const key = opMatch[1].toLowerCase()
      const val = opMatch[2].replace(/^#/, '').toLowerCase()
      if (negative) {
        // 负向过滤单独支持：标记为 ! 前缀
        if (key !== 'task') filters[key].push(`!${val}`)
      } else if (key === 'task') {
        filters.task = val
      } else {
        filters[key].push(val)
      }
      continue
    }
    if (negative) excludes.push(value.toLowerCase())
    else includes.push(value)
  }
  return { filters, includes, excludes, regexes }
}

function notePassesFilters(note, filters) {
  for (const [key, values] of Object.entries(filters)) {
    if (key === 'task' || !values.length) continue
    for (const value of values) {
      const negative = value.startsWith('!')
      const needle = negative ? value.slice(1) : value
      let hit = true
      if (key === 'file') {
        hit = note.title.toLowerCase().includes(needle) || note.relPath.toLowerCase().includes(needle)
      } else if (key === 'path') {
        hit = note.folder.toLowerCase().includes(needle) || note.relPath.toLowerCase().includes(needle)
      } else if (key === 'tag') {
        hit = note.tags.some((tag) => {
          const lower = tag.toLowerCase()
          return lower === needle || lower.startsWith(`${needle}/`)
        })
      } else if (key === 'section') {
        hit = note.headings.some((heading) => heading.text.toLowerCase().includes(needle))
      }
      if (negative) hit = !hit
      if (!hit) return false
    }
  }
  return true
}

function makeSnippet(line, needle, isRegex = false) {
  const raw = line.trim()
  let index = -1
  if (needle) {
    index = raw.toLowerCase().indexOf(needle.toLowerCase())
  }
  let start = 0
  if (index > 42) start = index - 36
  let snippet = raw.slice(start, start + 150)
  if (start > 0) snippet = `…${snippet}`
  if (raw.length > start + 150) snippet += '…'
  return snippet
}

async function searchVault(vault, rawQuery, options = {}) {
  const parsed = parseQuery(rawQuery)
  const limit = Math.min(Math.max(Number(options.limit) || 80, 1), 300)
  const hasCondition =
    parsed.includes.length || parsed.excludes.length || parsed.regexes.length ||
    parsed.filters.file.length || parsed.filters.path.length || parsed.filters.tag.length ||
    parsed.filters.section.length || parsed.filters.task
  if (!hasCondition) return []

  const results = []
  for (const note of vault.notes) {
    if (results.length >= limit) break
    if (!notePassesFilters(note, parsed.filters)) continue
    let content = ''
    try {
      content = await fsp.readFile(note.path, 'utf8')
    } catch {
      continue
    }
    const lower = content.toLowerCase()
    if (parsed.excludes.some((term) => lower.includes(term))) continue
    if (parsed.includes.some((term) => !lower.includes(term.toLowerCase()))) continue
    if (parsed.regexes.some((regex) => !regex.test(content))) continue

    if (parsed.filters.task) {
      const wantDone = /^(done|x|已完成|完成)$/i.test(parsed.filters.task)
      const hasTodo = /^\s*[-*+]\s+\[ \]/m.test(content)
      const hasDone = /^\s*[-*+]\s+\[[xX]\]/m.test(content)
      if (wantDone ? !hasDone : !hasTodo) continue
    }

    const highlight = parsed.includes[0] || ''
    const lines = content.split(/\r?\n/)
    const matchedLines = []
    const terms = [...parsed.includes, ...parsed.filters.section, ...parsed.filters.tag]
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i]
      const lineLower = line.toLowerCase()
      let hit = false
      if (terms.length) hit = terms.some((term) => lineLower.includes(String(term).toLowerCase()))
      if (!hit && parsed.regexes.length) {
        hit = parsed.regexes.some((regex) => {
          regex.lastIndex = 0
          return regex.test(line)
        })
      }
      if (hit) {
        matchedLines.push({
          line: i + 1,
          snippet: makeSnippet(line, terms[0] || highlight, parsed.regexes.length > 0)
        })
        if (matchedLines.length >= 2) break
      }
    }
    if (!matchedLines.length) {
      const firstLine = lines.findIndex((line) => line.trim())
      matchedLines.push({
        line: firstLine === -1 ? 1 : firstLine + 1,
        snippet: note.excerpt || makeSnippet(content, highlight)
      })
    }
    let score = 0
    if (parsed.includes.some((term) => note.title.toLowerCase().includes(term.toLowerCase()))) score += 10
    if (parsed.includes.some((term) => note.relPath.toLowerCase().includes(term.toLowerCase()))) score += 4
    if (parsed.regexes.some((regex) => regex.test(note.title))) score += 8
    if (note.tags.length) score += 1
    for (const item of matchedLines) {
      results.push({
        path: note.path,
        relPath: note.relPath,
        title: note.title,
        line: item.line,
        snippet: item.snippet,
        highlight,
        tags: note.tags,
        mtime: note.mtime,
        _score: score
      })
    }
  }
  results.sort((a, b) => b._score - a._score || b.mtime - a.mtime)
  return results.slice(0, limit).map(({ _score, ...rest }) => rest)
}

async function searchNotes(root, rawQuery, options = {}) {
  const vault = await buildVault(root)
  return searchVault(vault, rawQuery, options)
}

/* ------------------------------- 重命名联动 ------------------------------- */

function rewriteMarkdownLinks(content, oldRel, newRel, fileOldRel, fileNewRel) {
  // 图片/普通链接：更新指向被重命名文件的相对路径
  return content.replace(/(!?\[[^\]]*\]\()([^)\s]+)((?:\s+"[^"]*")?\))/g, (full, open, url, close) => {
    if (/^(https?:|mailto:|data:|kbasset:|#)/i.test(url)) return full
    const hashIdx = url.indexOf('#')
    const urlPath = hashIdx === -1 ? url : url.slice(0, hashIdx)
    const hash = hashIdx === -1 ? '' : url.slice(hashIdx)
    let decoded = urlPath
    try {
      decoded = decodeURIComponent(urlPath)
    } catch {
      /* 保持原样 */
    }
    if (!decoded || decoded.startsWith('/')) return full
    const fromDir = path.posix.dirname(fileOldRel)
    const resolvedOld = path.posix.normalize(path.posix.join(fromDir === '.' ? '' : fromDir, decoded))
    const targetOldNoExt = stripMd(oldRel).toLowerCase()
    const resolvedNoExt = stripMd(resolvedOld).toLowerCase()
    const matches =
      resolvedOld.toLowerCase() === oldRel.toLowerCase() ||
      resolvedNoExt === targetOldNoExt ||
      (MD_RE.test(decoded) && resolvedNoExt === targetOldNoExt)
    if (!matches) return full
    const fromNewDir = path.posix.dirname(fileNewRel)
    let nextPath = path.posix.relative(fromNewDir === '.' ? '' : fromNewDir, newRel)
    if (!nextPath.startsWith('.')) nextPath = `./${nextPath}`
    if (MD_RE.test(newRel) && !MD_RE.test(decoded)) nextPath = stripMd(nextPath)
    return `${open}${nextPath}${hash}${close}`
  })
}

/**
 * 重命名后自动更新全库中指向这些笔记的 [[双链]] 与 Markdown 相对链接。
 * renames: [{ oldPath, newPath }]（目录重命名时请展开为其中每个文件）
 */
async function renameLinks(root, renames) {
  const absRoot = path.resolve(root)
  const entries = (Array.isArray(renames) ? renames : [])
    .filter((item) => item && item.oldPath && item.newPath)
    .map((item) => ({
      oldRel: toPosix(path.relative(absRoot, item.oldPath)),
      newRel: toPosix(path.relative(absRoot, item.newPath))
    }))
    .filter((item) => MD_RE.test(item.oldRel) && MD_RE.test(item.newRel))
  if (!entries.length) return { updatedFiles: [], updatedLinks: 0 }

  const fileMap = new Map(entries.map((item) => [item.oldRel.toLowerCase(), item]))
  const noteFiles = await listNoteFiles(absRoot)
  const changed = []
  let updatedLinks = 0

  for (const file of noteFiles) {
    const relNow = toPosix(path.relative(absRoot, file))
    // 若文件本身被重命名，重命名已发生：通过 newRel 找对应的 oldRel
    const selfEntry = entries.find((item) => item.newRel.toLowerCase() === relNow.toLowerCase())
    const fileOldRel = selfEntry ? selfEntry.oldRel : relNow
    const fileNewRel = relNow

    let content = ''
    try {
      content = await fsp.readFile(file, 'utf8')
    } catch {
      continue
    }
    const original = content
    const fm = parseFrontmatter(content)
    let body = fm.body

    body = body.replace(/(!?)\[\[([^\[\]\n]+?)\]\]/g, (full, bang, inner) => {
      const pipeIdx = inner.indexOf('|')
      const beforeAlias = pipeIdx === -1 ? inner : inner.slice(0, pipeIdx)
      const aliasPart = pipeIdx === -1 ? '' : inner.slice(pipeIdx)
      const hashIdx = beforeAlias.indexOf('#')
      const target = (hashIdx === -1 ? beforeAlias : beforeAlias.slice(0, hashIdx)).trim()
      const headingPart = hashIdx === -1 ? '' : beforeAlias.slice(hashIdx)
      if (!target) return full
      const cleanTarget = toPosix(target).replace(/^\.?\//, '')
      const lower = cleanTarget.toLowerCase()
      const lowerNoExt = stripMd(lower)
      for (const entry of entries) {
        const oldNoExt = stripMd(entry.oldRel).toLowerCase()
        const newNoExt = stripMd(entry.newRel)
        const newTitle = stripMd(path.posix.basename(entry.newRel))
        const oldTitle = stripMd(path.posix.basename(entry.oldRel)).toLowerCase()
        let replacement = null
        if (lower === `${oldNoExt}.md` || (lower === oldNoExt && cleanTarget.includes('/'))) {
          replacement = newNoExt
        } else if (lower === oldNoExt || lower === oldTitle) {
          // 原有写法只写文件名时，保持简洁标题
          replacement = newTitle
        }
        if (replacement) {
          updatedLinks += 1
          return `${bang}[[${replacement}${headingPart}${aliasPart}]]`
        }
      }
      return full
    })

    // 相对 Markdown 链接（仅当文件本身或目标发生移动时需要重算）
    const targetEntries = entries.filter((entry) => entry.oldRel.toLowerCase() !== entry.newRel.toLowerCase())
    if (targetEntries.length) {
      for (const entry of targetEntries) {
        const before = body
        body = rewriteMarkdownLinks(body, entry.oldRel, entry.newRel, fileOldRel, fileNewRel)
        if (body !== before) {
          const count = body.split(entry.newRel).length - 1
          updatedLinks += Math.max(1, count)
        }
      }
    }

    if (body !== fm.body) {
      const next = `${fm.raw}${body}`
      if (next !== original) {
        await fsp.writeFile(file, next, 'utf8')
        changed.push(file)
      }
    }
  }
  return { updatedFiles: changed, updatedLinks }
}

/* --------------------------------- 模板引擎 -------------------------------- */

function pad(value, length = 2) {
  return String(value).padStart(length, '0')
}

function formatDate(date, pattern) {
  const d = date instanceof Date ? date : new Date(date)
  const tokens = {
    YYYY: String(d.getFullYear()),
    YY: String(d.getFullYear()).slice(-2),
    MM: pad(d.getMonth() + 1),
    M: String(d.getMonth() + 1),
    DD: pad(d.getDate()),
    D: String(d.getDate()),
    HH: pad(d.getHours()),
    H: String(d.getHours()),
    mm: pad(d.getMinutes()),
    m: String(d.getMinutes()),
    ss: pad(d.getSeconds()),
    s: String(d.getSeconds())
  }
  return String(pattern || 'YYYY-MM-DD').replace(/YYYY|YY|MM|DD|HH|mm|ss|M|D|H|m|s/g, (token) => tokens[token] ?? token)
}

/**
 * 替换核心模板变量：{{title}}、{{date}}、{{time}}、{{date:YYYY-MM-DD}}、{{time:HH:mm}}
 */
function applyTemplate(template, options = {}) {
  const date = options.date instanceof Date ? options.date : options.date ? new Date(options.date) : new Date()
  const timeDate = options.time instanceof Date ? options.time : options.time ? new Date(options.time) : date
  const title = options.title ?? ''
  return String(template ?? '').replace(/\{\{\s*(title|date|time)(?::([^}]+))?\s*\}\}/g, (_m, key, format) => {
    if (key === 'title') return title
    if (key === 'date') return formatDate(date, format || 'YYYY-MM-DD')
    return formatDate(timeDate, format || 'HH:mm')
  })
}

async function ensureDailyNote(root, dateStr, options = {}) {
  const absRoot = path.resolve(root)
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || ''))
    ? String(dateStr)
    : formatDate(options.now || new Date(), 'YYYY-MM-DD')
  const dailyDir = path.join(absRoot, options.folder || '04-Daily')
  const filePath = path.join(dailyDir, `${date}.md`)
  try {
    const content = await fsp.readFile(filePath, 'utf8')
    return { path: filePath, relPath: toPosix(path.relative(absRoot, filePath)), date, created: false, content }
  } catch {
    /* 创建新日记 */
  }
  // 优先使用库内模板 99-Templates/每日笔记.md，其次 defaults
  let template = ''
  const templateCandidates = [
    path.join(absRoot, options.template || '99-Templates/每日笔记.md'),
    path.join(absRoot, '99-Templates', '每日笔记.md')
  ]
  for (const candidate of templateCandidates) {
    try {
      template = await fsp.readFile(candidate, 'utf8')
      if (template.trim()) break
    } catch {
      /* 尝试下一个 */
    }
  }
  if (!template.trim()) {
    template = `---\ntitle: "{{title}}"\ncreated: "{{date:YYYY-MM-DD}}"\ntags: [日记]\n---\n\n# {{date:YYYY-MM-DD}} 日记\n\n## 今日要事\n- [ ] \n\n## 记录\n\n## 灵感与反思\n\n## 明日计划\n- [ ] \n`
  }
  const content = applyTemplate(template, {
    title: date,
    date: new Date(`${date}T12:00:00`),
    time: options.now || new Date()
  })
  await fsp.mkdir(path.dirname(filePath), { recursive: true })
  await fsp.writeFile(filePath, content, 'utf8')
  return { path: filePath, relPath: toPosix(path.relative(absRoot, filePath)), date, created: true, content }
}

module.exports = {
  MD_RE,
  IMAGE_RE,
  SKIP_DIRS,
  toPosix,
  stripMd,
  isInside,
  safeRel,
  listNoteFiles,
  listImages,
  parseFrontmatter,
  normalizeTagList,
  normalizeAliases,
  stripCode,
  extractHeadings,
  extractWikiLinks,
  extractInlineTags,
  parseNote,
  buildVault,
  resolveNoteByKey,
  resolveTargetInLookup,
  buildLookup,
  parseQuery,
  searchVault,
  searchNotes,
  renameLinks,
  formatDate,
  applyTemplate,
  ensureDailyNote,
  countWords,
  makeExcerpt
}
