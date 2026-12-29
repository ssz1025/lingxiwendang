/* 前端使用的 Markdown 元数据 / 模板工具（与主进程 kb.cjs 保持语义一致） */

export const MD_EXT_RE = /\.(md|markdown)$/i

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

export function parseFrontmatter(rawContent) {
  const text = String(rawContent ?? '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
  const match = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(text)
  if (!match) return { data: {}, body: text, raw: '', startLine: 0 }
  const data = {}
  let currentKey = null
  for (const line of match[1].split('\n')) {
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
  const body = text.slice(match[0].length)
  const startLine = match[0].split('\n').length - 1
  return { data, body, raw: match[0], startLine }
}

export function normalizeTagList(value) {
  const result = []
  const push = (item) => {
    if (item === null || item === undefined) return
    const text = String(item).trim().replace(/^#/, '')
    if (!text) return
    if (/[,\s]/.test(text)) {
      for (const piece of text.split(/[,\s]+/)) push(piece)
    } else {
      result.push(text)
    }
  }
  if (Array.isArray(value)) value.forEach(push)
  else push(value)
  return [...new Set(result)]
}

export function normalizeAliases(value) {
  if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean)
  if (typeof value === 'string' && value.trim()) {
    return value
      .split(/[,\n]/)
      .map((item) => item.trim())
      .filter(Boolean)
  }
  return []
}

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

function lineNumberAt(text, index) {
  let line = 1
  for (let i = 0; i < index && i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) line += 1
  }
  return line
}

export function extractHeadings(body, offset = 0) {
  const headings = []
  let inFence = false
  let fenceChar = ''
  String(body || '')
    .split('\n')
    .forEach((line, index) => {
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

export function extractWikiLinks(body, offset = 0) {
  const clean = stripCode(body)
  const links = []
  const regex = /(!?)\[\[([^\[\]\n]+?)\]\]/g
  let match
  while ((match = regex.exec(clean))) {
    const inner = match[2].trim()
    if (!inner) continue
    const pipeIndex = inner.indexOf('|')
    const beforeAlias = pipeIndex === -1 ? inner : inner.slice(0, pipeIndex)
    const alias = pipeIndex === -1 ? '' : inner.slice(pipeIndex + 1).trim()
    const hashIndex = beforeAlias.indexOf('#')
    const target = (hashIndex === -1 ? beforeAlias : beforeAlias.slice(0, hashIndex)).trim()
    const heading = hashIndex === -1 ? '' : beforeAlias.slice(hashIndex + 1).trim()
    links.push({
      raw: match[0],
      target,
      alias,
      heading,
      embed: match[1] === '!',
      line: lineNumberAt(clean, match.index) + offset
    })
  }
  return links
}

export function extractInlineTags(body) {
  const clean = stripCode(body)
  const tags = new Set()
  const regex = /(^|[\s(（【[，,;；:：])#([\p{L}\p{N}_][\p{L}\p{N}_\-/]*)/gu
  let match
  while ((match = regex.exec(clean))) {
    const tag = match[2].replace(/[./]+$/, '')
    if (!tag || /^[\d/]+$/.test(tag)) continue
    tags.add(tag)
  }
  return [...tags]
}

export function slugify(text) {
  const base = String(text || '')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s+/g, '-')
  return base || 'section'
}

export function formatDate(date, pattern) {
  const d = date instanceof Date ? date : new Date(date)
  const pad = (value) => String(value).padStart(2, '0')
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

export function applyTemplate(template, options = {}) {
  const date = options.date instanceof Date ? options.date : options.date ? new Date(options.date) : new Date()
  const timeDate = options.time instanceof Date ? options.time : options.time ? new Date(options.time) : date
  const title = options.title ?? ''
  return String(template ?? '').replace(/\{\{\s*(title|date|time)(?::([^}]+))?\s*\}\}/g, (_m, key, format) => {
    if (key === 'title') return title
    if (key === 'date') return formatDate(date, format || 'YYYY-MM-DD')
    return formatDate(timeDate, format || 'HH:mm')
  })
}

export function todayString(date = new Date()) {
  return formatDate(date, 'YYYY-MM-DD')
}

/**
 * 从搜索表达式中提取用于侧边栏文件名过滤的普通关键词。
 */
export function plainSearchQuery(raw) {
  let text = String(raw || '')
  text = text.replace(/\/((?:\\.|[^/\n])+)\/[gimsuy]*/g, ' ')
  const parts = []
  for (const match of text.matchAll(/"([^"]+)"|'([^']+)'|(\S+)/g)) {
    const token = match[1] || match[2] || match[3] || ''
    if (!token || token.startsWith('-') || /^[a-z]+:/i.test(token)) continue
    parts.push(token)
  }
  return parts.join(' ').trim()
}

export function firstSearchTerm(raw) {
  const parsed = String(raw || '').replace(/\/((?:\\.|[^/\n])+)\/[gimsuy]*/g, ' ')
  for (const match of parsed.matchAll(/"([^"]+)"|'([^']+)'|(\S+)/g)) {
    const token = match[1] || match[2] || match[3] || ''
    if (!token || token.startsWith('-') || /^[a-z]+:/i.test(token)) continue
    return token
  }
  return ''
}
