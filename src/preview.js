import MarkdownIt from 'markdown-it'
import hljs from 'highlight.js'
import { assetUrl, dirname, isExternalUrl, resolvePath } from './utils.js'
import { parseFrontmatter, slugify } from './markdown-utils.js'

const CALLOUT_TITLES = {
  note: '笔记',
  abstract: '摘要',
  summary: '摘要',
  info: '信息',
  todo: '待办',
  tip: '提示',
  hint: '提示',
  important: '重要',
  success: '成功',
  check: '完成',
  done: '完成',
  question: '问题',
  help: '帮助',
  faq: '常见问题',
  warning: '注意',
  caution: '注意',
  attention: '注意',
  failure: '失败',
  fail: '失败',
  missing: '缺失',
  danger: '危险',
  error: '错误',
  bug: '缺陷',
  example: '示例',
  quote: '引用',
  cite: '引用'
}

function markPlugin(md) {
  md.inline.ruler.before('emphasis', 'mark', (state, silent) => {
    const start = state.pos
    if (state.src.charCodeAt(start) !== 0x3d || state.src.charCodeAt(start + 1) !== 0x3d) return false
    const end = state.src.indexOf('==', start + 2)
    if (end === -1 || end === start + 2) return false
    if (!silent) {
      state.push('mark_open', 'mark', 1)
      const token = state.push('text', '', 0)
      token.content = state.src.slice(start + 2, end)
      state.push('mark_close', 'mark', -1)
    }
    state.pos = end + 2
    return true
  })
  md.renderer.rules.mark_open = () => '<mark>'
  md.renderer.rules.mark_close = () => '</mark>'
}

const HL_COLORS = ['yellow', 'green', 'blue', 'pink', 'purple', 'gray']

function hlBlockPlugin(md) {
  md.block.ruler.before(
    'fence',
    'hl_block',
    (state, startLine, endLine, silent) => {
      if (state.sCount[startLine] - state.blkIndent >= 4) return false
      const start = state.bMarks[startLine] + state.tShift[startLine]
      const max = state.eMarks[startLine]
      const match = /^:::\s*hl(?:[\s-]+([a-zA-Z]+))?\s*$/.exec(state.src.slice(start, max).trim())
      if (!match) return false

      let closeLine = -1
      for (let line = startLine + 1; line < endLine; line += 1) {
        const from = state.bMarks[line] + state.tShift[line]
        const to = state.eMarks[line]
        if (/^:::\s*$/.test(state.src.slice(from, to).trim())) {
          closeLine = line
          break
        }
      }
      if (closeLine === -1) return false
      if (silent) return true

      const colorName = (match[1] || '').toLowerCase()
      const color = HL_COLORS.includes(colorName) ? colorName : 'yellow'

      const open = state.push('hl_block_open', 'div', 1)
      open.block = true
      open.attrSet('class', `hl-block hl-${color}`)

      const oldParent = state.parentType
      const oldLineMax = state.lineMax
      state.parentType = 'hl_block'
      state.lineMax = closeLine
      state.md.block.tokenize(state, startLine + 1, closeLine)
      state.parentType = oldParent
      state.lineMax = oldLineMax

      const close = state.push('hl_block_close', 'div', -1)
      close.block = true
      state.line = closeLine + 1
      return true
    },
    { alt: ['paragraph'] }
  )
}

function taskListPlugin(md) {
  md.core.ruler.after('inline', 'task-lists', (state) => {
    const tokens = state.tokens
    for (let i = 0; i < tokens.length; i += 1) {
      if (tokens[i].type !== 'inline') continue
      const paragraph = tokens[i - 1]
      const listItem = tokens[i - 2]
      if (!paragraph || paragraph.type !== 'paragraph_open') continue
      if (!listItem || listItem.type !== 'list_item_open') continue
      const match = /^\[([ xX])\]\s+/.exec(tokens[i].content)
      if (!match) continue
      const checked = match[1].toLowerCase() === 'x'
      const checkbox = new state.Token('html_inline', '', 0)
      checkbox.content = `<input type="checkbox" class="task-checkbox" disabled${checked ? ' checked' : ''}>`
      tokens[i].content = tokens[i].content.slice(match[0].length)
      const firstText = tokens[i].children.find((token) => token.type === 'text')
      if (firstText) firstText.content = firstText.content.replace(/^\[[ xX]\]\s+/, '')
      tokens[i].children.unshift(checkbox)
      listItem.attrJoin('class', 'task-item')
      if (checked) listItem.attrJoin('class', 'task-done')
    }
  })
}

function calloutPlugin(md) {
  md.core.ruler.after('inline', 'callouts', (state) => {
    const tokens = state.tokens
    for (let i = 0; i < tokens.length; i += 1) {
      const open = tokens[i]
      if (open.type !== 'blockquote_open') continue
      let inlineIndex = -1
      for (let j = i + 1; j < tokens.length; j += 1) {
        if (tokens[j].type === 'blockquote_close') break
        if (tokens[j].type === 'inline') {
          inlineIndex = j
          break
        }
      }
      if (inlineIndex === -1) continue
      const inline = tokens[inlineIndex]
      const marker = /^\[!([A-Za-z0-9_-]+)\][+-]?(?:[ \t]+([^\n]*))?(?:\n|$)?/.exec(inline.content)
      if (!marker) continue
      const type = marker[1].toLowerCase()
      const title = (marker[2] || '').trim() || CALLOUT_TITLES[type] || marker[1]
      const tail = inline.content.slice(marker[0].length)
      inline.content = tail
      inline.children = []
      if (tail) state.md.inline.parse(tail, state.md, state.env, inline.children)
      open.meta = { ...(open.meta || {}), callout: type, calloutTitle: title }
    }
  })
}

function wikiLinkPlugin(md) {
  md.inline.ruler.before('link', 'wikilink', (state, silent) => {
    const start = state.pos
    const src = state.src
    const isEmbed = src.charCodeAt(start) === 0x21 && src.charCodeAt(start + 1) === 0x5b && src.charCodeAt(start + 2) === 0x5b
    const bracketPos = isEmbed ? start + 1 : start
    if (src.charCodeAt(bracketPos) !== 0x5b || src.charCodeAt(bracketPos + 1) !== 0x5b) return false
    const end = src.indexOf(']]', bracketPos + 2)
    if (end === -1) return false
    const inner = src.slice(bracketPos + 2, end)
    if (!inner || inner.includes('\n') || inner.includes('[')) return false
    if (!silent) {
      if (isEmbed) {
        const token = state.push('wiki_embed', 'span', 0)
        token.meta = { inner: inner.trim() }
        token.content = inner.trim()
      } else {
        const token = state.push('wiki_link', 'a', 0)
        const [beforeAlias, ...aliasRest] = inner.split('|')
        const alias = aliasRest.join('|').trim()
        const hashIndex = beforeAlias.indexOf('#')
        const target = (hashIndex === -1 ? beforeAlias : beforeAlias.slice(0, hashIndex)).trim()
        const heading = hashIndex === -1 ? '' : beforeAlias.slice(hashIndex + 1).trim()
        token.meta = { target, heading, alias }
        token.content = alias || (heading ? (target ? `${target} > ${heading}` : heading) : target)
      }
    }
    state.pos = end + 2
    return true
  })

  md.renderer.rules.wiki_link = (tokens, idx, _options, env) => {
    const token = tokens[idx]
    const { target = '', heading = '', alias = '' } = token.meta || {}
    const display = alias || (heading ? (target ? `${target} › ${heading}` : heading) : target || '本页')
    const exists = !target || !env.wikiExists || env.wikiExists(target)
    const title = `${target || '当前笔记'}${heading ? `#${heading}` : ''}`
    return `<a href="#" class="wiki-link${exists ? '' : ' unresolved'}" data-wiki-target="${md.utils.escapeHtml(
      target
    )}" data-wiki-heading="${md.utils.escapeHtml(heading)}" title="${md.utils.escapeHtml(title)}">${md.utils.escapeHtml(
      display
    )}</a>`
  }

  md.renderer.rules.wiki_embed = (tokens, idx, _options, env) => {
    const token = tokens[idx]
    const inner = (token.meta && token.meta.inner) || token.content || ''
    const [beforeAlias] = inner.split('|')
    const hashIndex = beforeAlias.indexOf('#')
    const target = (hashIndex === -1 ? beforeAlias : beforeAlias.slice(0, hashIndex)).trim()
    const heading = hashIndex === -1 ? '' : beforeAlias.slice(hashIndex + 1).trim()
    if (/\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i.test(target)) {
      const resolved =
        (env.resolveAsset && env.resolveAsset(target)) ||
        (env.docPath ? assetUrl(resolvePath(dirname(env.docPath), target)) : target)
      return `<img class="wiki-image" src="${md.utils.escapeHtml(resolved)}" alt="${md.utils.escapeHtml(
        target
      )}" loading="lazy">`
    }
    return `<span class="wiki-embed" data-wiki-embed="${md.utils.escapeHtml(target)}" data-wiki-heading="${md.utils.escapeHtml(
      heading
    )}"><span class="wiki-embed-loading">正在加载嵌入笔记：${md.utils.escapeHtml(target)}…</span></span>`
  }
}

function propertiesHtml(data) {
  const entries = Object.entries(data || {}).filter(([key]) => key)
  if (!entries.length) return ''
  const rows = entries
    .map(([key, value]) => {
      let content = ''
      if (Array.isArray(value)) {
        const isTags = /^tags?$/i.test(key)
        content = value
          .map((item) => {
            const text = String(item)
            return isTags
              ? `<button type="button" class="fm-tag" data-filter-tag="${escapeAttr(text)}">#${escapeHtml(text)}</button>`
              : `<span class="fm-chip">${escapeHtml(text)}</span>`
          })
          .join('')
      } else if (value === null || value === undefined || value === '') {
        content = '<span class="fm-empty">—</span>'
      } else if (typeof value === 'boolean') {
        content = `<span class="fm-chip">${value ? '是' : '否'}</span>`
      } else {
        content = `<span class="fm-value">${escapeHtml(String(value))}</span>`
      }
      return `<div class="fm-row"><div class="fm-key">${escapeHtml(key)}</div><div class="fm-val">${content}</div></div>`
    })
    .join('')
  return `<div class="frontmatter-card"><div class="fm-head">属性</div><div class="fm-grid">${rows}</div></div>`
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function escapeAttr(text) {
  return escapeHtml(text)
}

const md = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: false,
  typographer: false,
  highlight(code, lang) {
    if (lang && hljs.getLanguage(lang)) {
      try {
        return hljs.highlight(code, { language: lang, ignoreIllegals: true }).value
      } catch {
        /* 忽略高亮失败 */
      }
    }
    return md.utils.escapeHtml(code)
  }
})

md.use(markPlugin).use(taskListPlugin).use(hlBlockPlugin).use(calloutPlugin).use(wikiLinkPlugin)

md.renderer.rules.blockquote_open = (tokens, idx, options, env, self) => {
  const token = tokens[idx]
  if (token.meta && token.meta.callout) {
    const type = token.meta.callout
    return `<blockquote class="callout callout-${escapeAttr(type)}"><div class="callout-title"><span class="callout-dot"></span>${escapeHtml(
      token.meta.calloutTitle || type
    )}</div>\n`
  }
  return self.renderToken(tokens, idx, options)
}

md.renderer.rules.fence = (tokens, idx) => {
  const token = tokens[idx]
  const info = token.info ? token.info.trim() : ''
  const lang = info.split(/\s+/)[0] || ''
  let highlighted = ''
  if (lang && hljs.getLanguage(lang)) {
    try {
      highlighted = hljs.highlight(token.content, { language: lang, ignoreIllegals: true }).value
    } catch {
      highlighted = md.utils.escapeHtml(token.content)
    }
  } else {
    highlighted = md.utils.escapeHtml(token.content)
  }
  const langLabel = lang || 'text'
  return `<div class="code-block"><div class="code-head"><span class="code-lang">${md.utils.escapeHtml(
    langLabel
  )}</span><button class="code-copy" type="button" data-code-copy>复制</button></div><pre><code class="language-${md.utils.escapeHtml(
    langLabel
  )}">${highlighted}</code></pre></div>`
}

md.renderer.rules.image = (tokens, idx, options, env, self) => {
  const token = tokens[idx]
  const src = token.attrGet('src') || ''
  token.attrSet('src', toDisplaySrc(src, env.docPath))
  token.attrSet('loading', 'lazy')
  return self.renderToken(tokens, idx, options)
}

md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  tokens[idx].attrSet('target', '_blank')
  tokens[idx].attrSet('rel', 'noopener noreferrer')
  return self.renderToken(tokens, idx, options)
}

md.renderer.rules.heading_open = (tokens, idx, options, env, self) => {
  const token = tokens[idx]
  const inline = tokens[idx + 1]
  const text = inline && inline.content ? inline.content : ''
  const seen = env.__headingSlugs || (env.__headingSlugs = new Map())
  const base = slugify(text)
  const count = seen.get(base) || 0
  seen.set(base, count + 1)
  token.attrSet('id', count ? `${base}-${count + 1}` : base)
  token.attrSet('data-heading', text)
  if (token.map && token.map.length) {
    token.attrSet('data-line', String(token.map[0] + 1 + (Number(env.lineOffset) || 0)))
  }
  return self.renderToken(tokens, idx, options)
}

md.renderer.rules.table_open = () => '<div class="table-wrap"><table>'
md.renderer.rules.table_close = () => '</table></div>'

md.renderer.rules.hr = () => '<hr class="md-hr">'

function toDisplaySrc(src, docPath) {
  if (!src) return src
  if (isExternalUrl(src)) return src
  if (src.startsWith('#')) return src
  const clean = src.split(/[?#]/)[0]
  if (!docPath) return clean
  const abs = resolvePath(dirname(docPath), clean)
  return assetUrl(abs)
}

export function renderMarkdown(content, docPath = '', options = {}) {
  const env = { ...options, docPath }
  const text = String(content || '')
  const fm = parseFrontmatter(text)
  const hasFm = Boolean(fm.raw && Object.keys(fm.data).length)
  const properties = hasFm && !options.skipProperties ? propertiesHtml(fm.data) : ''
  env.lineOffset = fm.startLine
  const html = md.render(fm.body, env)
  return `${properties}${html}`
}

export function renderMarkdownTo(element, content, docPath = '', options = {}) {
  element.innerHTML = renderMarkdown(content, docPath, options)
  return element
}

export async function inlineImages(container) {
  const images = Array.from(container.querySelectorAll('img'))
  await Promise.all(
    images.map(async (img) => {
      const src = img.getAttribute('src') || ''
      if (!src.startsWith('kbasset:')) return
      try {
        const response = await fetch(src)
        if (!response.ok) return
        const blob = await response.blob()
        const dataUrl = await new Promise((resolve) => {
          const reader = new FileReader()
          reader.onload = () => resolve(reader.result)
          reader.readAsDataURL(blob)
        })
        img.setAttribute('src', dataUrl)
      } catch {
        /* 图片读取失败时保留原地址 */
      }
    })
  )
}

export { md }
