import './styles.css'
import { mountIcons, icon } from './icons.js'
import { createEditor } from './editor.js'
import { renderMarkdown } from './preview.js'
import { formatMarkdown } from './format.js'
import { buildAiBundle, buildHtmlBundle, buildMarkdownBundle, countDocs } from './exporter.js'
import {
  applyTemplate,
  extractHeadings,
  extractInlineTags,
  extractWikiLinks,
  firstSearchTerm,
  normalizeTagList,
  parseFrontmatter,
  plainSearchQuery,
  todayString
} from './markdown-utils.js'
import {
  assetUrl,
  basename,
  blobToDataUrl,
  countWords,
  dirname,
  escapeHtml,
  formatTime,
  resolvePath,
  stripMdExtension
} from './utils.js'

const $ = (selector) => document.querySelector(selector)

const els = {
  app: $('#app'),
  kbName: $('#kbName'),
  rootPath: $('#rootPath'),
  searchInput: $('#searchInput'),
  searchClear: $('#searchClear'),
  searchPanel: $('#searchPanel'),
  searchResults: $('#searchResults'),
  searchCount: $('#searchCount'),
  fileTree: $('#fileTree'),
  treeEmpty: $('#treeEmpty'),
  breadcrumb: $('#breadcrumb'),
  docTitleRow: $('#docTitleRow'),
  docTitle: $('#docTitle'),
  saveState: $('#saveState'),
  content: $('#content'),
  editor: $('#editor'),
  preview: $('#preview'),
  previewPane: $('#previewPane'),
  resizer: $('#paneResizer'),
  indexView: $('#indexView'),
  indexLogo: $('#indexLogo'),
  indexTitle: $('#indexTitle'),
  indexPath: $('#indexPath'),
  indexMeta: $('#indexMeta'),
  indexRecentSection: $('#indexRecentSection'),
  indexRecentList: $('#indexRecentList'),
  indexDirsSection: $('#indexDirsSection'),
  indexDirs: $('#indexDirs'),
  indexDirCount: $('#indexDirCount'),
  indexDocsSection: $('#indexDocsSection'),
  indexDocs: $('#indexDocs'),
  indexDocCount: $('#indexDocCount'),
  indexEmpty: $('#indexEmpty'),
  kbListView: $('#kbListView'),
  kbList: $('#kbList'),
  kbListMeta: $('#kbListMeta'),
  kbListCount: $('#kbListCount'),
  kbSideList: $('#kbSideList'),
  kbSideCount: $('#kbSideCount'),
  kbSide: $('.kb-side'),
  treeScroll: $('#treeScroll'),
  tagsPanel: $('#tagsPanel'),
  sideTabs: $('#sideTabs'),
  sideTagCount: $('#sideTagCount'),
  infoPanel: $('#infoPanel'),
  infoTabs: $('#infoTabs'),
  infoBody: $('#infoBody'),
  infoBacklinkCount: $('#infoBacklinkCount'),
  quickSwitcher: $('#quickSwitcher'),
  quickInput: $('#quickInput'),
  quickList: $('#quickList'),
  viewToggle: $('#viewToggle'),
  wordCount: $('#wordCount'),
  lineCount: $('#lineCount'),
  readTime: $('#readTime'),
  statusMsg: $('#statusMsg'),
  aiPanel: $('#aiPanel'),
  aiContext: $('#aiContext'),
  aiQuick: $('#aiQuick'),
  aiMessages: $('#aiMessages'),
  aiInput: $('#aiInput'),
  aiUseKb: $('#aiUseKb'),
  aiKbStatus: $('#aiKbStatus'),
  aiAutoSummary: $('#aiAutoSummary'),
  btnAiSummary: $('#btnAiSummary'),
  btnAiSend: $('#btnAiSend'),
  modalRoot: $('#modalRoot'),
  contextMenu: $('#contextMenu'),
  toast: $('#toast')
}

const AI_PRESETS = [
  { id: 'deepseek', name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  { id: 'openai', name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  { id: 'moonshot', name: 'Moonshot 月之暗面', baseUrl: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k' },
  { id: 'zhipu', name: '智谱 GLM', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4-flash' },
  { id: 'qwen', name: '通义千问', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
  { id: 'ollama', name: 'Ollama 本地', baseUrl: 'http://localhost:11434/v1', model: 'llama3.1' },
  { id: 'custom', name: '自定义接口', baseUrl: '', model: '' }
]

const RECOMMENDED_STRUCTURE = [
  { name: '00-Inbox', desc: '快速收集、待整理的想法与摘录' },
  { name: '01-Projects', desc: '进行中的项目资料' },
  { name: '02-Knowledge', desc: '已整理的长期知识（原子笔记）' },
  { name: '03-Resources', desc: '参考资料、附件与剪藏' },
  { name: '04-Daily', desc: '每日日记，文件名 YYYY-MM-DD.md' },
  { name: '05-Archive', desc: '已完成项目、归档与停用内容' },
  { name: '06-AI', desc: 'AI 对话总结与问答沉淀' },
  { name: '99-Templates', desc: '笔记模板（核心模板语法）' }
]

const AI_QUICK_ACTIONS = [
  {
    id: 'polish',
    label: '润色',
    build: (content, selected) =>
      `请润色下面${selected ? '选中的' : ''} Markdown 内容，保持原有结构、语言与 Markdown 格式，让表达更清晰、准确、专业。只输出润色后的内容，不要任何解释。\n\n${content}`
  },
  {
    id: 'continue',
    label: '续写',
    build: (content) =>
      `请阅读下面的 Markdown 文档，并按相同的主题、语气与格式继续续写 300 字左右的内容。只输出续写部分，不要重复原文。\n\n${content}`
  },
  {
    id: 'summary',
    label: '总结',
    build: (content) =>
      `请用简明的中文总结下面的文档，输出 Markdown 要点列表，不超过 8 条。\n\n${content}`
  },
  {
    id: 'outline',
    label: '生成大纲',
    build: (content) =>
      `请为下面的内容生成一份层次清晰的 Markdown 大纲，使用多级标题与列表，只输出大纲。\n\n${content}`
  },
  {
    id: 'translate',
    label: '译为英文',
    build: (content) =>
      `请把下面的 Markdown 内容翻译成地道的英文，保留 Markdown 结构与代码块，只输出译文。\n\n${content}`
  }
]

const state = {
  config: null,
  platform: 'darwin',
  root: '',
  tree: [],
  expanded: new Set(JSON.parse(localStorage.getItem('moji:expanded') || '[]')),
  recentDocs: JSON.parse(localStorage.getItem('moji:recent') || '[]'),
  currentPath: null,
  currentTitle: '',
  savedContent: '',
  dirty: false,
  viewMode: localStorage.getItem('moji:viewMode') || 'split',
  theme: localStorage.getItem('moji:theme') || 'light',
  aiOpen: false,
  aiMessages: [],
  aiUseKb: localStorage.getItem('moji:useKb') !== '0',
  aiAutoSummary: localStorage.getItem('moji:aiAutoSummary') !== '0',
  aiSummaryBusy: false,
  aiSuppressSummary: false,
  aiStreaming: false,
  aiRequestId: null,
  aiStreamingId: null,
  searchQuery: '',
  selectedDir: '',
  indexOpen: false,
  indexPath: '',
  kbListOpen: false,
  kbs: [],
  sidebarCollapsed: localStorage.getItem('moji:sidebarCollapsed') === '1',
  split: Number(localStorage.getItem('moji:split') || 50),
  index: {
    notes: [],
    assets: [],
    backlinks: {},
    unresolved: [],
    edges: [],
    tags: [],
    graph: { nodes: [], edges: [] }
  },
  indexSeq: 0,
  infoOpen: localStorage.getItem('moji:infoOpen') === '1',
  infoTab: localStorage.getItem('moji:infoTab') || 'outline',
  sidebarView: localStorage.getItem('moji:sidebarView') || 'files',
  tagFilter: '',
  quickOpen: false,
  quickActive: 0,
  quickResults: [],
  currentHeadings: []
}

let editor = null
let toastTimer = null
let saveTimer = null
let searchTimer = null
let previewTimer = null
let indexTimer = null
let infoTimer = null
let searchSeq = 0
let msgSeq = 0
let modalState = null

/* --------------------------------- 工具函数 -------------------------------- */

function errText(error) {
  const message = error?.message || String(error || '未知错误')
  const cleaned = message
    .replace(/^Error invoking remote method '[^']+':\s*/, '')
    .replace(/^TypeError:\s*/, '')
    .replace(/^Error:\s*/, '')
  if (/fetch failed|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|network/i.test(cleaned)) {
    return '无法连接到 AI 服务，请检查接口地址与网络'
  }
  return cleaned
}

function isPathInside(child, parent) {
  if (!child || !parent) return false
  const norm = (value) => value.replace(/\\/g, '/').replace(/\/+$/, '')
  const a = norm(child)
  const b = norm(parent)
  return a === b || a.startsWith(`${b}/`)
}

function highlightText(text, query) {
  if (!query) return escapeHtml(text)
  const index = String(text).toLowerCase().indexOf(String(query).toLowerCase())
  if (index === -1) return escapeHtml(text)
  return `${escapeHtml(text.slice(0, index))}<mark>${escapeHtml(
    text.slice(index, index + query.length)
  )}</mark>${escapeHtml(text.slice(index + query.length))}`
}

function toast(message, type = 'success', action = null) {
  clearTimeout(toastTimer)
  const el = els.toast
  el.className = `toast ${type === 'error' ? 'error' : ''}`
  el.innerHTML = `${icon(type === 'error' ? 'alert' : 'check')}<span>${escapeHtml(message)}</span>`
  if (action) {
    const button = document.createElement('button')
    button.textContent = action.label
    button.onclick = () => {
      action.onClick()
      hideToast()
    }
    el.appendChild(button)
  }
  el.classList.remove('hidden')
  toastTimer = setTimeout(hideToast, action ? 6000 : 2600)
}

function hideToast() {
  els.toast.classList.add('hidden')
}

function persistExpanded() {
  localStorage.setItem('moji:expanded', JSON.stringify([...state.expanded]))
}

function rememberRecent(path, title) {
  state.recentDocs = [
    { path, title, at: Date.now() },
    ...state.recentDocs.filter((item) => item && item.path !== path)
  ].slice(0, 8)
  localStorage.setItem('moji:recent', JSON.stringify(state.recentDocs))
  renderRecents()
}

function updateAiContext() {
  if (!els.aiContext) return
  const kb = state.aiUseKb ? '知识库检索已开启' : '未使用知识库'
  if (els.aiQuick) els.aiQuick.classList.toggle('hidden', !state.currentPath)
  if (!state.currentPath) {
    els.aiContext.textContent = state.kbListOpen ? `通用对话 · ${kb}` : `灵犀知识库 · ${kb}`
    return
  }
  const selection = editor.getSelection()
  els.aiContext.textContent = selection.text.trim()
    ? `${state.currentTitle} · 已选中 ${selection.text.trim().length} 字`
    : `${state.currentTitle} · ${kb}`
}

/* --------------------------------- 主题/视图 -------------------------------- */

function applyTheme(theme) {
  const next = theme === 'dark' ? 'dark' : 'light'
  state.theme = next
  document.documentElement.dataset.theme = next
  const button = $('#btnTheme')
  if (button) button.innerHTML = icon(next === 'dark' ? 'sun' : 'moon')
  localStorage.setItem('moji:theme', next)
}

async function toggleTheme() {
  const next = state.theme === 'dark' ? 'light' : 'dark'
  applyTheme(next)
  try {
    state.config = await window.api.setConfig({ theme: next })
  } catch {
    /* 忽略持久化失败 */
  }
}

function applySidebarCollapsed(collapsed) {
  state.sidebarCollapsed = Boolean(collapsed)
  els.app.classList.toggle('sidebar-collapsed', state.sidebarCollapsed)
  const expandBtn = $('#btnExpandSidebar')
  if (expandBtn) expandBtn.classList.toggle('hidden', !state.sidebarCollapsed)
  localStorage.setItem('moji:sidebarCollapsed', state.sidebarCollapsed ? '1' : '0')
}

function setViewMode(mode, { persist = true } = {}) {
  if (!['split', 'edit', 'preview'].includes(mode)) return
  state.viewMode = mode
  els.content.classList.remove('mode-split', 'mode-edit', 'mode-preview')
  els.content.classList.add(`mode-${mode}`)
  els.viewToggle.querySelectorAll('button').forEach((button) => {
    button.classList.toggle('active', button.dataset.mode === mode)
  })
  if (persist) localStorage.setItem('moji:viewMode', mode)
  updatePreview()
}

function togglePreview() {
  if (!state.currentPath) return
  setViewMode(state.viewMode === 'edit' ? 'split' : 'edit')
}

function applySplit() {
  const value = Math.min(80, Math.max(24, Number.isFinite(state.split) ? state.split : 50))
  els.content.style.setProperty('--split', `${value}%`)
}

function setupResizer() {
  let dragging = false
  els.resizer.addEventListener('mousedown', (event) => {
    if (state.viewMode !== 'split') return
    dragging = true
    els.resizer.classList.add('dragging')
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    event.preventDefault()
  })
  document.addEventListener('mousemove', (event) => {
    if (!dragging) return
    const rect = els.content.getBoundingClientRect()
    const percent = Math.min(80, Math.max(24, ((event.clientX - rect.left) / rect.width) * 100))
    state.split = percent
    els.content.style.setProperty('--split', `${percent}%`)
  })
  document.addEventListener('mouseup', () => {
    if (!dragging) return
    dragging = false
    els.resizer.classList.remove('dragging')
    document.body.style.cursor = ''
    document.body.style.userSelect = ''
    localStorage.setItem('moji:split', String(Math.round(state.split)))
  })
}

/* --------------------------------- 目录树 --------------------------------- */

function filterTree(nodes, query) {
  return nodes
    .map((node) => {
      if (node.type === 'dir') {
        const children = filterTree(node.children || [], query)
        if (node.name.toLowerCase().includes(query) || children.length) {
          return { ...node, children }
        }
        return null
      }
      return node.title.toLowerCase().includes(query) || node.name.toLowerCase().includes(query)
        ? node
        : null
    })
    .filter(Boolean)
}

function renderTreeNodes(nodes, depth) {
  return nodes
    .map((node) => {
      const pathAttr = escapeHtml(node.path)
      if (node.type === 'dir') {
        const expanded = state.expanded.has(node.path) || Boolean(state.searchQuery)
        const selected = state.indexOpen && node.path === state.indexPath ? 'selected' : ''
        return `<div class="tree-row dir ${expanded ? 'expanded' : ''} ${selected}" data-path="${pathAttr}" data-type="dir" style="--depth:${depth}" title="${escapeHtml(
          node.name
        )}">
          <span class="tree-twisty">${icon('chevron-right')}</span>
          <span class="tree-icon">${icon(expanded ? 'folder-open' : 'folder')}</span>
          <span class="tree-name">${escapeHtml(node.name)}</span>
          <span class="tree-actions-hover"><button data-action="new-doc" data-path="${pathAttr}" title="在此新建文档">${icon(
            'file-plus'
          )}</button></span>
        </div>
        ${
          expanded
            ? `<div class="tree-children">${renderTreeNodes(node.children || [], depth + 1)}</div>`
            : ''
        }`
      }
      const active = node.path === state.currentPath ? 'active' : ''
      return `<div class="tree-row file ${active}" data-path="${pathAttr}" data-type="file" style="--depth:${depth}" title="${escapeHtml(
        `${node.title} · ${formatTime(node.mtime)}`
      )}">
        <span class="tree-twisty placeholder"></span>
        <span class="tree-icon">${icon('file-text')}</span>
        <span class="tree-name">${escapeHtml(node.title)}</span>
      </div>`
    })
    .join('')
}

function renderTree() {
  const query = plainSearchQuery(state.searchQuery).toLowerCase()
  const nodes = query ? filterTree(state.tree, query) : state.tree
  els.fileTree.innerHTML = renderTreeNodes(nodes, 0)
  els.treeEmpty.classList.toggle('hidden', state.tree.length > 0)
  els.searchPanel.classList.toggle('hidden', !state.searchQuery)
}

async function refreshTree() {
  const data = await window.api.getTree()
  state.root = data.root
  state.tree = data.tree
  if (!state.selectedDir || !isPathInside(state.selectedDir, state.root)) {
    state.selectedDir = state.root
  }
  const kbLabel = basename(state.root) || '知识库'
  els.rootPath.textContent = kbLabel
  els.rootPath.title = state.root
  els.kbName.textContent = '灵犀文档'
  renderTree()
  if (state.indexOpen) {
    if (!isPathInside(state.indexPath, state.root)) state.indexPath = state.root
    renderIndex()
    updateIndexBreadcrumb()
  }
  scheduleIndexRefresh()
}

function toggleExpand(path) {
  if (state.expanded.has(path)) state.expanded.delete(path)
  else state.expanded.add(path)
  persistExpanded()
  renderTree()
}

function expandAncestors(filePath) {
  let dir = dirname(filePath)
  while (dir && isPathInside(dir, state.root) && dir !== state.root) {
    state.expanded.add(dir)
    const next = dirname(dir)
    if (next === dir) break
    dir = next
  }
  persistExpanded()
}

function currentTargetDir() {
  if (state.selectedDir && isPathInside(state.selectedDir, state.root)) return state.selectedDir
  if (state.currentPath) return dirname(state.currentPath)
  return state.root
}

/* ----------------------------- 索引与解析工具 ----------------------------- */

function emptyIndex() {
  return {
    notes: [],
    assets: [],
    backlinks: {},
    unresolved: [],
    edges: [],
    tags: [],
    graph: { nodes: [], edges: [] }
  }
}

function normalizeIndex(raw) {
  const data = raw && typeof raw === 'object' ? raw : {}
  const graph = data.graph && typeof data.graph === 'object' ? data.graph : {}
  return {
    notes: Array.isArray(data.notes) ? data.notes : [],
    assets: Array.isArray(data.assets) ? data.assets : [],
    backlinks: data.backlinks && typeof data.backlinks === 'object' ? data.backlinks : {},
    unresolved: Array.isArray(data.unresolved) ? data.unresolved : [],
    edges: Array.isArray(data.edges) ? data.edges : [],
    tags: Array.isArray(data.tags) ? data.tags : [],
    graph: {
      nodes: Array.isArray(graph.nodes) ? graph.nodes : [],
      edges: Array.isArray(graph.edges) ? graph.edges : []
    }
  }
}

function resetIndex() {
  state.indexSeq += 1
  state.index = emptyIndex()
  if (els.sideTagCount) els.sideTagCount.textContent = ''
  state.currentHeadings = []
  renderTagsPanel()
  if (state.infoOpen) renderInfoPanel()
}

async function refreshIndex() {
  if (!window.api?.getIndex) return
  const seq = ++state.indexSeq
  try {
    const raw = await window.api.getIndex()
    if (seq !== state.indexSeq) return
    state.index = normalizeIndex(raw)
    if (els.sideTagCount) {
      els.sideTagCount.textContent = state.index.tags.length ? String(state.index.tags.length) : ''
    }
    renderTagsPanel()
    if (state.infoOpen) renderInfoPanel()
    if (state.quickOpen) renderQuickList(els.quickInput?.value || '')
  } catch (error) {
    if (seq === state.indexSeq) {
      console.warn('刷新知识库索引失败', error)
    }
  }
}

function scheduleIndexRefresh() {
  clearTimeout(indexTimer)
  indexTimer = setTimeout(() => {
    indexTimer = null
    refreshIndex()
  }, 180)
}

function normalizeFsPath(value) {
  return String(value || '').replace(/\\/g, '/')
}

function noteByPath(pathValue) {
  const target = normalizeFsPath(pathValue)
  if (!target) return null
  return (
    (state.index.notes || []).find(
      (note) => note.path === pathValue || normalizeFsPath(note.path) === target
    ) || null
  )
}

function resolveNote(key, docPath = state.currentPath) {
  const raw = String(key || '').trim()
  if (!raw) return null
  const notes = state.index.notes || []
  if (!notes.length) return null
  const normKey = normalizeFsPath(raw)
  if (normKey.startsWith('/') || /^[a-zA-Z]:\//.test(normKey)) {
    const absHit = notes.find(
      (note) => note.path === raw || normalizeFsPath(note.path) === normKey
    )
    if (absHit) return absHit
  }
  const clean = normKey.replace(/^\.?\//, '')
  const lower = clean.toLowerCase()
  const noExt = stripMdExtension(lower)

  // 相对当前文档的路径（含 ./、../ 或显式目录）
  if (docPath) {
    const abs = resolvePath(dirname(docPath), clean)
    const absHit = notes.find((note) => {
      const notePath = normalizeFsPath(note.path)
      return notePath === abs || notePath === `${abs}.md` || notePath === `${abs}.markdown`
    })
    if (absHit) return absHit
  }

  // 相对知识库根目录的路径
  const relHit = notes.find((note) => {
    const rel = String(note.relPath || '').toLowerCase()
    return rel === lower || stripMdExtension(rel) === noExt
  })
  if (relHit) return relHit

  // 仅写文件名或标题
  if (!noExt.includes('/')) {
    const byTitle = notes.filter((note) => String(note.title || '').toLowerCase() === noExt)
    if (byTitle.length) {
      if (docPath) {
        const folder = dirname(docPath)
        const sameFolder = byTitle.find((note) => dirname(note.path) === folder)
        if (sameFolder) return sameFolder
      }
      return byTitle[0]
    }
    const byAlias = notes.filter((note) =>
      (note.aliases || []).some((alias) => {
        const aliasLower = String(alias).toLowerCase()
        return aliasLower === lower || aliasLower === noExt
      })
    )
    if (byAlias.length) {
      if (docPath) {
        const folder = dirname(docPath)
        const sameFolder = byAlias.find((note) => dirname(note.path) === folder)
        if (sameFolder) return sameFolder
      }
      return byAlias[0]
    }
  } else {
    const base = basename(noExt)
    const byTitle = notes.filter((note) => String(note.title || '').toLowerCase() === base)
    if (byTitle.length) return byTitle[0]
  }
  return null
}

function findAsset(target, docPath = state.currentPath) {
  const clean = String(target || '').trim().replace(/^\.?\//, '')
  if (!clean) return null
  const lower = clean.toLowerCase()
  const assets = state.index.assets || []
  if (docPath) {
    const abs = resolvePath(dirname(docPath), clean)
    const absHit = assets.find((asset) => normalizeFsPath(asset.path) === abs)
    if (absHit) return absHit
  }
  const relHit = assets.find((asset) => String(asset.relPath || '').toLowerCase() === lower)
  if (relHit) return relHit
  if (!lower.includes('/')) {
    const nameHit = assets.find((asset) => String(asset.name || '').toLowerCase() === lower)
    if (nameHit) return nameHit
  }
  return null
}

function resolveAssetUrl(target, docPath = state.currentPath) {
  const asset = findAsset(target, docPath)
  if (asset) return assetUrl(asset.path)
  if (!docPath) return ''
  return assetUrl(resolvePath(dirname(docPath), String(target || '').trim()))
}

function previewEnvFor(docPath) {
  return {
    docPath,
    wikiExists: (target) => Boolean(resolveNote(target, docPath)),
    resolveAsset: (target) => resolveAssetUrl(target, docPath)
  }
}

function extractSectionText(content, heading) {
  const lines = String(content || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
  const target = String(heading || '')
    .trim()
    .replace(/^#+\s*/, '')
    .toLowerCase()
  if (!target) return content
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
  return start === -1 ? '' : lines.slice(start).join('\n').trim()
}

async function hydrateEmbedsIn(rootEl, contextPath, activeDoc, depth) {
  if (!rootEl || !contextPath || depth > 2) return
  const nodes = Array.from(
    rootEl.querySelectorAll('[data-wiki-embed]:not(.loaded):not(.loading)')
  )
  if (!nodes.length) return
  await Promise.all(
    nodes.map(async (el) => {
      if (state.currentPath !== activeDoc) return
      const target = el.dataset.wikiEmbed || ''
      const heading = el.dataset.wikiHeading || ''
      el.classList.add('loading')
      try {
        const note = target ? resolveNote(target, contextPath) : noteByPath(contextPath)
        if (!note) throw new Error(`未找到笔记：${target}`)
        if (contextPath === activeDoc && note.path === activeDoc) {
          throw new Error('不能嵌入当前笔记自身')
        }
        const file = await window.api.readFile(note.path)
        if (state.currentPath !== activeDoc) return
        let content = file.content
        if (heading) {
          const section = extractSectionText(content, heading)
          content = section || content
        }
        const inner = document.createElement('div')
        inner.className = 'wiki-embed-inner'
        inner.innerHTML = renderMarkdown(content, note.path, {
          ...previewEnvFor(note.path),
          skipProperties: true,
          embed: true
        })
        el.innerHTML = ''
        el.classList.remove('loading')
        el.classList.add('loaded')
        const head = document.createElement('div')
        head.className = 'wiki-embed-head'
        head.innerHTML = `<span class="wiki-embed-title">${icon('file-text')}<span>${escapeHtml(
          note.title
        )}</span></span><button type="button" class="wiki-embed-open" data-open-path="${escapeHtml(
          note.path
        )}">打开</button>`
        el.append(head, inner)
        await hydrateEmbedsIn(inner, note.path, activeDoc, depth + 1)
      } catch (error) {
        if (state.currentPath !== activeDoc) return
        el.classList.remove('loading')
        el.classList.add('loaded', 'error')
        el.innerHTML = `<span class="wiki-embed-error">${icon('alert')}<span>无法嵌入：${escapeHtml(
          errText(error)
        )}</span></span>`
      }
    })
  )
}

function hydrateWikiEmbeds(depth = 0) {
  const activeDoc = state.currentPath
  if (!activeDoc) return
  hydrateEmbedsIn(els.preview, activeDoc, activeDoc, depth).catch((error) => {
    console.warn('加载嵌入笔记失败', error)
  })
}

/* ------------------------------- 侧边栏标签 ------------------------------- */

function renderTagsPanel() {
  if (!els.tagsPanel) return
  const tags = state.index.tags || []
  if (state.tagFilter && !tags.some((tag) => tag.name === state.tagFilter)) {
    state.tagFilter = ''
  }
  const tagMatch = (tag) =>
    tag === state.tagFilter ||
    tag.startsWith(`${state.tagFilter}/`) ||
    state.tagFilter.startsWith(`${tag}/`)
  const notesForTag = state.tagFilter
    ? (state.index.notes || []).filter((note) => (note.tags || []).some(tagMatch))
    : []
  const cloud = tags.length
    ? `<div class="tag-cloud">${tags
        .map(
          (tag) =>
            `<button class="tag-chip ${state.tagFilter === tag.name ? 'active' : ''}" data-tag="${escapeHtml(
              tag.name
            )}" title="#${escapeHtml(tag.name)}"><span class="tag-chip-name">#${escapeHtml(
              tag.name
            )}</span><em>${tag.count}</em></button>`
        )
        .join('')}</div>`
    : `<div class="tags-empty">${icon('tag')}<p>还没有标签</p><span>在正文中写 #标签，或在 frontmatter 中填写 tags</span></div>`
  const noteList = state.tagFilter
    ? `<div class="tag-notes">
        <div class="tag-notes-head"><span>#${escapeHtml(state.tagFilter)}</span><span class="muted">${notesForTag.length} 篇</span></div>
        ${
          notesForTag.length
            ? notesForTag
                .map(
                  (note) =>
                    `<button class="tag-note" data-tag-note="${escapeHtml(note.path)}" title="${escapeHtml(
                      note.relPath
                    )}">
                      <span class="tag-note-icon">${icon('file-text')}</span>
                      <span class="tag-note-main">
                        <span class="tag-note-title">${escapeHtml(note.title)}</span>
                        <span class="tag-note-path">${escapeHtml(note.relPath)}</span>
                      </span>
                    </button>`
                )
                .join('')
            : `<div class="tags-empty small">该标签下暂无笔记</div>`
        }
      </div>`
    : ''
  els.tagsPanel.innerHTML = `
    <div class="tags-head"><span>全部标签</span><span class="muted">${tags.length}</span></div>
    ${cloud}
    ${noteList}
  `
}

function setSidebarView(view) {
  const next = view === 'tags' ? 'tags' : 'files'
  state.sidebarView = next
  localStorage.setItem('moji:sidebarView', next)
  if (els.treeScroll) els.treeScroll.classList.toggle('hidden', next !== 'files')
  if (els.tagsPanel) els.tagsPanel.classList.toggle('hidden', next !== 'tags')
  if (els.sideTabs) {
    els.sideTabs.querySelectorAll('[data-side-tab]').forEach((button) => {
      button.classList.toggle('active', button.dataset.sideTab === next)
    })
  }
  if (next === 'tags') {
    renderTagsPanel()
    if (!state.index.notes.length) refreshIndex()
  }
}

/* ------------------------------- 大纲 / 双链面板 ------------------------------ */

function scrollPreviewToHeading(heading) {
  const target = String(heading || '')
    .trim()
    .toLowerCase()
  if (!target) return
  const nodes = Array.from(els.preview.querySelectorAll('[data-heading]'))
  const hit = nodes.find((node) => {
    const dataHeading = String(node.dataset.heading || '').trim().toLowerCase()
    const text = String(node.textContent || '').trim().toLowerCase()
    return dataHeading === target || text === target
  })
  if (hit) {
    hit.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }
}

async function openWikiTarget(target, heading = '') {
  const raw = String(target || '').trim()
  const targetHeading = String(heading || '').trim()
  if (!raw) {
    scrollPreviewToHeading(targetHeading)
    return
  }
  const note = resolveNote(raw, state.currentPath)
  if (!note) {
    toast(`未找到笔记：${raw}`, 'error')
    return
  }
  let line = 0
  if (targetHeading) {
    const hit = (note.headings || []).find(
      (item) => String(item.text || '').trim().toLowerCase() === targetHeading.toLowerCase()
    )
    if (hit) line = hit.line || 0
  }
  await openDoc(note.path, { line, heading: targetHeading })
}

function toggleInfo(force) {
  const next = typeof force === 'boolean' ? force : !state.infoOpen
  state.infoOpen = next
  localStorage.setItem('moji:infoOpen', next ? '1' : '0')
  if (els.infoPanel) els.infoPanel.classList.toggle('hidden', !next)
  const button = $('#btnInfo')
  if (button) button.classList.toggle('active', next)
  if (next) {
    renderInfoPanel()
    if (!state.index.notes.length) refreshIndex()
  }
}

function setInfoTab(tab) {
  if (!['outline', 'backlinks', 'links', 'props'].includes(tab)) return
  state.infoTab = tab
  localStorage.setItem('moji:infoTab', tab)
  renderInfoPanel()
}

function renderPropValue(value) {
  if (value === null || value === undefined || value === '') {
    return '<span class="prop-empty">—</span>'
  }
  if (Array.isArray(value)) {
    if (!value.length) return '<span class="prop-empty">—</span>'
    return `<span class="prop-chips">${value
      .map((item) => `<span class="prop-chip">${escapeHtml(String(item))}</span>`)
      .join('')}</span>`
  }
  if (typeof value === 'boolean') {
    return `<span class="prop-chip">${value ? '是' : '否'}</span>`
  }
  return `<span class="prop-value">${escapeHtml(String(value))}</span>`
}

function infoEmptyState(message, hint = '') {
  return `<div class="info-empty">${icon('panel-right')}<p>${escapeHtml(message)}</p>${
    hint ? `<span>${escapeHtml(hint)}</span>` : ''
  }</div>`
}

function renderInfoPanel() {
  if (!els.infoBody) return
  if (els.infoTabs) {
    els.infoTabs.querySelectorAll('[data-info-tab]').forEach((button) => {
      button.classList.toggle('active', button.dataset.infoTab === state.infoTab)
    })
  }
  if (!state.currentPath) {
    if (els.infoBacklinkCount) els.infoBacklinkCount.textContent = ''
    els.infoBody.innerHTML = infoEmptyState(
      '打开一篇笔记后查看大纲、双向链接与属性',
      '双链用 [[笔记标题]] 编写'
    )
    return
  }
  const content = editor ? editor.getContent() : ''
  const fm = parseFrontmatter(content)
  const headings = extractHeadings(fm.body, fm.startLine)
  state.currentHeadings = headings
  const note = noteByPath(state.currentPath)
  const backlinks = note ? state.index.backlinks[note.path] || [] : []
  if (els.infoBacklinkCount) {
    els.infoBacklinkCount.textContent = backlinks.length ? String(backlinks.length) : ''
  }

  if (state.infoTab === 'outline') {
    els.infoBody.innerHTML = headings.length
      ? `<div class="outline-list">${headings
          .map(
            (heading) =>
              `<button class="outline-item" style="--level:${heading.level}" data-outline-line="${
                heading.line
              }" data-outline-text="${escapeHtml(heading.text)}" title="${escapeHtml(
                heading.text
              )}">
                <span class="outline-hash">${'#'.repeat(heading.level)}</span>
                <span class="outline-text">${escapeHtml(heading.text)}</span>
                <span class="outline-line">${heading.line}</span>
              </button>`
          )
          .join('')}</div>`
      : infoEmptyState('当前笔记还没有标题', '使用 # 一级标题、## 二级标题组织内容')
    return
  }

  if (state.infoTab === 'backlinks') {
    els.infoBody.innerHTML = backlinks.length
      ? `<div class="info-section-title">引用了当前笔记的 ${backlinks.length} 处内容</div>
         <div class="link-list">${backlinks
           .map(
             (item) =>
               `<button class="link-item" data-open-path="${escapeHtml(
                 item.from
               )}" data-open-line="${item.line}">
                  <span class="link-item-title">${icon(item.embed ? 'image' : 'link')}<span>${escapeHtml(
                    item.fromTitle
                  )}</span></span>
                  <span class="link-item-meta">第 ${item.line} 行${
                    item.heading ? ` · #${escapeHtml(item.heading)}` : ''
                  }${item.embed ? ' · 嵌入' : ''}</span>
                  <span class="link-item-context">${escapeHtml(item.context || '')}</span>
                </button>`
           )
           .join('')}</div>`
      : infoEmptyState(
          '还没有笔记链接到这里',
          `在其它笔记中加入 [[${state.currentTitle}]] 即可建立双向链接`
        )
    return
  }

  if (state.infoTab === 'links') {
    const links = extractWikiLinks(fm.body, fm.startLine)
    if (!links.length) {
      els.infoBody.innerHTML = infoEmptyState(
        '当前笔记还没有出链',
        '输入 [[ 可以补全并链接到知识库中的其它笔记'
      )
      return
    }
    const isImageTarget = (target) => /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i.test(target)
    els.infoBody.innerHTML = `<div class="info-section-title">当前笔记的 ${links.length} 条链接</div>
      <div class="link-list">${links
        .map((link) => {
          const isImage = isImageTarget(link.target)
          const exists = !link.target
            ? true
            : isImage
              ? Boolean(findAsset(link.target, state.currentPath))
              : Boolean(resolveNote(link.target, state.currentPath))
          const label = link.alias || link.target || '当前笔记'
          const dest = link.target
            ? `${link.target}${link.heading ? `#${link.heading}` : ''}`
            : link.heading
              ? `#${link.heading}`
              : ''
          return `<button class="link-item ${exists ? '' : 'unresolved'}" data-open-wiki="${escapeHtml(
            link.target
          )}" data-open-heading="${escapeHtml(link.heading)}">
            <span class="link-item-title">${icon(link.embed ? (isImage ? 'image' : 'file-text') : 'link')}<span>${escapeHtml(
              label
            )}</span>${exists ? '' : '<em class="badge-unresolved">未解析</em>'}</span>
            <span class="link-item-meta">第 ${link.line} 行${link.embed ? ' · 嵌入' : ''}${
              dest && dest !== label ? ` → ${escapeHtml(dest)}` : ''
            }</span>
          </button>`
        })
        .join('')}</div>`
    return
  }

  // 属性 tab
  const fmTags = normalizeTagList(fm.data.tags ?? fm.data.tag)
  const inlineTags = extractInlineTags(fm.body)
  const tags = [...new Set([...fmTags, ...inlineTags])]
  const entries = Object.entries(fm.data || {}).filter(([key]) => key)
  const lineCount = content ? content.split('\n').length : 0
  const charCount = countWords(fm.body)
  els.infoBody.innerHTML = `
    <div class="props-stats">
      <div><strong>${charCount}</strong><span>字数</span></div>
      <div><strong>${lineCount}</strong><span>行数</span></div>
      <div><strong>${extractWikiLinks(fm.body, fm.startLine).length}</strong><span>出链</span></div>
      <div><strong>${backlinks.length}</strong><span>反链</span></div>
    </div>
    <div class="info-section">
      <div class="info-section-title">标签</div>
      ${
        tags.length
          ? `<div class="tag-cloud compact">${tags
              .map(
                (tag) =>
                  `<button class="tag-chip" data-filter-tag="${escapeHtml(tag)}">#${escapeHtml(
                    tag
                  )}</button>`
              )
              .join('')}</div>`
          : '<div class="info-empty-line">还没有标签</div>'
      }
    </div>
    <div class="info-section">
      <div class="info-section-title">Frontmatter 属性</div>
      ${
        entries.length
          ? `<div class="prop-grid">${entries
              .map(
                ([key, value]) =>
                  `<div class="prop-row"><div class="prop-key">${escapeHtml(
                    key
                  )}</div><div class="prop-val">${renderPropValue(value)}</div></div>`
              )
              .join('')}</div>`
          : '<div class="info-empty-line">在笔记顶部添加 --- YAML --- 即可设置属性</div>'
      }
    </div>
    ${
      note
        ? `<div class="info-section"><div class="info-section-title">文件信息</div>
            <div class="prop-grid">
              <div class="prop-row"><div class="prop-key">相对路径</div><div class="prop-val"><span class="prop-value">${escapeHtml(
                note.relPath
              )}</span></div></div>
              <div class="prop-row"><div class="prop-key">更新时间</div><div class="prop-val"><span class="prop-value">${escapeHtml(
                formatTime(note.mtime)
              )}</span></div></div>
            </div>
          </div>`
        : ''
    }
  `
}

/* -------------------------------- 快速切换 ------------------------------- */

function subsequenceScore(text, query) {
  let pos = 0
  for (const ch of query) {
    const idx = text.indexOf(ch, pos)
    if (idx === -1) return 0
    pos = idx + 1
  }
  return 12
}

function scoreQuickNote(note, query) {
  const title = String(note.title || '').toLowerCase()
  const rel = String(note.relPath || '').toLowerCase()
  const aliases = (note.aliases || []).map((alias) => String(alias).toLowerCase())
  const tokens = String(query || '')
    .split(/\s+/)
    .filter(Boolean)
  if (!tokens.length) return 1
  let total = 0
  for (const token of tokens) {
    let score = 0
    if (title === token) score = 140
    else if (title.startsWith(token)) score = 100
    else if (title.includes(token)) score = 60
    else if (aliases.some((alias) => alias === token)) score = 90
    else if (aliases.some((alias) => alias.startsWith(token))) score = 72
    else if (aliases.some((alias) => alias.includes(token))) score = 50
    else if (rel.includes(token)) score = 30
    else score = subsequenceScore(title, token) ? 12 : 0
    if (!score) return 0
    if (score >= 60 && token.length > 1) score += 5
    total += score
  }
  return total
}

function highlightQuickTitle(title, query) {
  if (!query) return escapeHtml(title)
  const lower = String(title).toLowerCase()
  const idx = lower.indexOf(query)
  if (idx === -1) return escapeHtml(title)
  return `${escapeHtml(title.slice(0, idx))}<mark>${escapeHtml(
    title.slice(idx, idx + query.length)
  )}</mark>${escapeHtml(title.slice(idx + query.length))}`
}

function renderQuickList(query = '') {
  if (!els.quickList) return
  const q = String(query || '')
    .trim()
    .toLowerCase()
  let results
  if (!q) {
    results = [...(state.index.notes || [])].sort(
      (a, b) => (b.mtime || 0) - (a.mtime || 0)
    )
  } else {
    results = (state.index.notes || [])
      .map((note) => ({ note, score: scoreQuickNote(note, q) }))
      .filter((item) => item.score > 0)
      .sort(
        (a, b) =>
          b.score - a.score ||
          (b.note.mtime || 0) - (a.note.mtime || 0) ||
          String(a.note.title).localeCompare(String(b.note.title), 'zh-CN')
      )
      .map((item) => item.note)
  }
  state.quickResults = results.slice(0, 60)
  if (!state.quickResults.length) {
    state.quickActive = 0
    els.quickList.innerHTML = `<div class="quick-empty">${icon('file-search')}<p>${
      q ? '没有匹配的笔记' : '知识库中还没有笔记'
    }</p></div>`
    return
  }
  if (state.quickActive >= state.quickResults.length) state.quickActive = 0
  els.quickList.innerHTML = state.quickResults
    .map((note, index) => {
      const active = index === state.quickActive ? 'active' : ''
      const tags = (note.tags || []).slice(0, 2).map((tag) => `#${tag}`).join(' ')
      const aliases = (note.aliases || []).join(', ')
      return `<button class="quick-item ${active}" data-quick-index="${index}">
        <span class="quick-item-icon">${icon('file-text')}</span>
        <span class="quick-item-main">
          <span class="quick-item-title">${highlightQuickTitle(note.title, q)}</span>
          <span class="quick-item-path">${escapeHtml(note.relPath || '')}${
            aliases ? ` · ${escapeHtml(aliases)}` : ''
          }</span>
        </span>
        ${tags ? `<span class="quick-item-tags">${escapeHtml(tags)}</span>` : ''}
      </button>`
    })
    .join('')
  const activeEl = els.quickList.querySelector('.quick-item.active')
  if (activeEl) activeEl.scrollIntoView({ block: 'nearest' })
}

function updateQuickActive() {
  if (!els.quickList) return
  els.quickList.querySelectorAll('.quick-item').forEach((item) => {
    const active = Number(item.dataset.quickIndex) === state.quickActive
    item.classList.toggle('active', active)
    if (active) item.scrollIntoView({ block: 'nearest' })
  })
}

function openQuickSwitcher() {
  if (!els.quickSwitcher || !els.quickInput) return
  if (state.quickOpen) {
    els.quickInput.focus()
    els.quickInput.select()
    return
  }
  state.quickOpen = true
  state.quickActive = 0
  els.quickInput.value = ''
  els.quickSwitcher.classList.remove('hidden')
  renderQuickList('')
  requestAnimationFrame(() => {
    els.quickInput.focus()
    els.quickInput.select()
  })
  if (!state.index.notes.length) {
    refreshIndex().then(() => {
      if (state.quickOpen) renderQuickList(els.quickInput.value)
    })
  }
}

function closeQuickSwitcher() {
  if (!els.quickSwitcher) return
  state.quickOpen = false
  state.quickResults = []
  els.quickSwitcher.classList.add('hidden')
}

async function openQuickResult(index) {
  const note = state.quickResults[index]
  if (!note) return
  closeQuickSwitcher()
  await openDoc(note.path)
}

/* -------------------------------- 关系图谱 ------------------------------- */

function folderColor(folder) {
  const palette = ['#0aa06e', '#3b82f6', '#e5a33c', '#d6458f', '#8b5cf6', '#14b8a6', '#ef6b4a']
  const key = String(folder || '').split('/')[0] || ''
  let hash = 0
  for (let i = 0; i < key.length; i += 1) hash = (hash * 31 + key.charCodeAt(i)) >>> 0
  return palette[hash % palette.length]
}

async function openGraphModal() {
  await refreshIndex()
  const graph = state.index.graph || { nodes: [], edges: [] }
  const allNodes =
    Array.isArray(graph.nodes) && graph.nodes.length
      ? graph.nodes
      : (state.index.notes || []).map((note) => ({
          id: note.path,
          path: note.path,
          title: note.title,
          relPath: note.relPath,
          folder: note.folder,
          tags: note.tags || [],
          degree: 0
        }))
  const allEdges = Array.isArray(state.index.edges) && state.index.edges.length
    ? state.index.edges
    : Array.isArray(graph.edges)
      ? graph.edges
      : []
  let nodes = allNodes.map((node) => ({ ...node }))
  if (nodes.length > 160) {
    nodes = [...nodes].sort((a, b) => (b.degree || 0) - (a.degree || 0)).slice(0, 160)
  }
  const nodeIds = new Set(nodes.map((node) => node.id))
  const edges = allEdges.filter((edge) => nodeIds.has(edge.source) && nodeIds.has(edge.target))
  const totalNodes = allNodes.length
  const totalEdges = allEdges.length

  const topFolders = new Map()
  for (const node of nodes) {
    const key = String(node.folder || '').split('/')[0] || '根目录'
    topFolders.set(key, (topFolders.get(key) || 0) + 1)
  }
  const legend = [...topFolders.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(
      ([name, count]) =>
        `<span class="graph-legend-item"><i style="background:${folderColor(name)}"></i>${escapeHtml(
          name
        )} <em>${count}</em></span>`
    )
    .join('')

  const body = `
    <div class="graph-meta">
      <span>${totalNodes} 篇笔记 · ${totalEdges} 条链接${
        totalNodes > nodes.length ? ` · 仅显示连接数前 ${nodes.length} 篇` : ''
      }</span>
      <div class="graph-legend">${legend}</div>
    </div>
    <div class="graph-wrap">
      <canvas id="graphCanvas"></canvas>
      <div class="graph-tip hidden" id="graphTip"></div>
      ${
        nodes.length
          ? ''
          : `<div class="graph-empty">${icon('network')}<p>还没有可以展示的知识网络</p><span>在笔记中用 [[双链]] 连接彼此，图谱就会出现连接</span></div>`
      }
    </div>
    <div class="graph-foot-hint">悬停查看标题、路径与连接数；点击节点打开笔记；描边节点为当前打开的文档。</div>
  `
  const backdrop = openModal({
    title: '关系图谱',
    iconName: 'network',
    width: 'graph',
    body,
    footer: `<span class="hint-inline">${totalNodes} 篇笔记</span><span class="spacer"></span><button class="ghost-btn" data-cancel>关闭</button>`
  })
  backdrop.querySelector('[data-cancel]').onclick = () => closeModal()
  if (!nodes.length) return

  const canvas = backdrop.querySelector('#graphCanvas')
  const wrap = backdrop.querySelector('.graph-wrap')
  const tip = backdrop.querySelector('#graphTip')
  const ctx = canvas.getContext('2d')
  const rootStyles = getComputedStyle(document.documentElement)
  const readColor = (name, fallback) =>
    (rootStyles.getPropertyValue(name) || '').trim() || fallback
  const colors = {
    accent: readColor('--accent', '#0aa06e'),
    text: readColor('--text', '#1d2129'),
    text2: readColor('--text-2', '#5c6370'),
    border: readColor('--border', '#e7e9ee')
  }
  const nodeByPath = new Map(nodes.map((node) => [node.path || node.id, node]))
  let width = 640
  let height = 440
  let hoverNode = null
  let neighbors = new Set()
  let resizeTimer = null

  const nodeRadius = (node) => 4.5 + Math.min(7, Math.sqrt(Math.max(0, node.degree || 0)) * 2.1)

  function layout() {
    const count = nodes.length
    const cx = width / 2
    const cy = height / 2
    const pad = 44
    const maxR = Math.max(40, Math.min(width, height) / 2 - pad)
    nodes.forEach((node, index) => {
      const angle = index * 2.399963229728653
      const r = count === 1 ? 0 : maxR * Math.sqrt((index + 0.5) / count)
      const id = String(node.path || node.id || '')
      let seed = 0
      for (let i = 0; i < id.length; i += 1) seed = (seed * 33 + id.charCodeAt(i)) >>> 0
      const jitter = ((seed % 1000) / 1000 - 0.5) * 8
      node.x = cx + Math.cos(angle) * r + jitter
      node.y = cy + Math.sin(angle) * r - jitter
    })
    if (count <= 1) return
    const k = Math.sqrt((width * height) / count) * 0.62
    const area = Math.min(width, height)
    const iterations = count > 100 ? 170 : 260
    const indexByPath = new Map(nodes.map((node, index) => [node.path || node.id, index]))
    const edgePairs = []
    for (const edge of edges) {
      const a = indexByPath.get(edge.source)
      const b = indexByPath.get(edge.target)
      if (a !== undefined && b !== undefined && a !== b) edgePairs.push([a, b])
    }
    const dispX = new Float64Array(count)
    const dispY = new Float64Array(count)
    for (let iter = 0; iter < iterations; iter += 1) {
      dispX.fill(0)
      dispY.fill(0)
      const temp = (area / 9) * (1 - iter / iterations) + 1
      for (let i = 0; i < count; i += 1) {
        const a = nodes[i]
        for (let j = i + 1; j < count; j += 1) {
          const b = nodes[j]
          let dx = a.x - b.x
          let dy = a.y - b.y
          let dist = Math.sqrt(dx * dx + dy * dy)
          if (dist < 0.01) {
            dx = (i % 3) - 1 + 0.1
            dy = (j % 3) - 1 + 0.1
            dist = Math.sqrt(dx * dx + dy * dy) || 0.1
          }
          const force = (k * k) / dist
          const fx = (dx / dist) * force
          const fy = (dy / dist) * force
          dispX[i] += fx
          dispY[i] += fy
          dispX[j] -= fx
          dispY[j] -= fy
        }
      }
      for (const [a, b] of edgePairs) {
        const dx = nodes[a].x - nodes[b].x
        const dy = nodes[a].y - nodes[b].y
        const dist = Math.sqrt(dx * dx + dy * dy) || 0.01
        const target = Math.max(46, k * 0.85)
        const force = (dist - target) * 0.06
        const fx = (dx / dist) * force
        const fy = (dy / dist) * force
        dispX[a] -= fx
        dispY[a] -= fy
        dispX[b] += fx
        dispY[b] += fy
      }
      for (let i = 0; i < count; i += 1) {
        dispX[i] += (cx - nodes[i].x) * 0.035
        dispY[i] += (cy - nodes[i].y) * 0.035
        const mag = Math.sqrt(dispX[i] * dispX[i] + dispY[i] * dispY[i])
        if (mag > 0) {
          const step = Math.min(mag, temp)
          nodes[i].x += (dispX[i] / mag) * step
          nodes[i].y += (dispY[i] / mag) * step
        }
        nodes[i].x = Math.max(14, Math.min(width - 14, nodes[i].x))
        nodes[i].y = Math.max(14, Math.min(height - 14, nodes[i].y))
      }
    }
  }

  function draw() {
    ctx.clearRect(0, 0, width, height)
    ctx.lineCap = 'round'
    for (const edge of edges) {
      const a = nodeByPath.get(edge.source)
      const b = nodeByPath.get(edge.target)
      if (!a || !b || a === b) continue
      const related = hoverNode && (a === hoverNode || b === hoverNode)
      ctx.beginPath()
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(b.x, b.y)
      ctx.lineWidth = related ? 1.6 : 1
      ctx.strokeStyle = related ? colors.accent : colors.border
      ctx.globalAlpha = hoverNode ? (related ? 0.85 : 0.22) : 0.62
      ctx.stroke()
    }
    ctx.globalAlpha = 1
    for (const node of nodes) {
      const r = nodeRadius(node)
      const id = node.path || node.id
      const highlighted = hoverNode === node
      const connected = hoverNode && (highlighted || neighbors.has(id))
      const dimmed = hoverNode && !connected
      ctx.globalAlpha = dimmed ? 0.22 : 1
      ctx.beginPath()
      ctx.arc(node.x, node.y, r, 0, Math.PI * 2)
      ctx.fillStyle = folderColor(node.folder)
      ctx.fill()
      if (id === state.currentPath) {
        ctx.lineWidth = 2
        ctx.strokeStyle = colors.text
        ctx.stroke()
      }
      if (highlighted) {
        ctx.lineWidth = 2.5
        ctx.strokeStyle = colors.accent
        ctx.stroke()
      }
    }
    ctx.font =
      '12px -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'
    for (const node of nodes) {
      const id = node.path || node.id
      const connected = hoverNode && (hoverNode === node || neighbors.has(id))
      if (hoverNode && !connected) continue
      const showLabel =
        nodes.length <= 40 ||
        (hoverNode ? Boolean(connected) || nodes.length <= 120 : (node.degree || 0) >= 2)
      if (!showLabel) continue
      const r = nodeRadius(node)
      const maxChars = nodes.length > 80 ? 9 : 14
      const rawTitle = String(node.title || '')
      const label = rawTitle.length > maxChars ? `${rawTitle.slice(0, maxChars)}…` : rawTitle
      ctx.globalAlpha = hoverNode && !connected ? 0.2 : 0.9
      ctx.fillStyle = node === hoverNode ? colors.text : colors.text2
      ctx.fillText(label, node.x, node.y + r + 5)
    }
    ctx.globalAlpha = 1
  }

  function resizeCanvas({ relayout = false } = {}) {
    const rect = wrap.getBoundingClientRect()
    const nextW = Math.max(280, Math.round(rect.width))
    const nextH = Math.max(220, Math.round(rect.height))
    if (nextW === width && nextH === height && !relayout) return
    width = nextW
    height = nextH
    const dpr = window.devicePixelRatio || 1
    canvas.width = Math.round(width * dpr)
    canvas.height = Math.round(height * dpr)
    canvas.style.width = `${width}px`
    canvas.style.height = `${height}px`
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    if (relayout) layout()
    draw()
  }

  function findNodeAt(px, py) {
    let best = null
    let bestDist = Infinity
    for (const node of nodes) {
      const r = nodeRadius(node) + 7
      const dx = px - node.x
      const dy = py - node.y
      const d2 = dx * dx + dy * dy
      if (d2 <= r * r && d2 < bestDist) {
        best = node
        bestDist = d2
      }
    }
    return best
  }

  const initialRect = wrap.getBoundingClientRect()
  width = Math.max(280, Math.round(initialRect.width))
  height = Math.max(220, Math.round(initialRect.height))
  resizeCanvas({ relayout: true })

  const onResize = () => {
    clearTimeout(resizeTimer)
    resizeTimer = setTimeout(() => {
      if (!wrap.isConnected) return
      resizeCanvas({ relayout: true })
    }, 140)
  }
  window.addEventListener('resize', onResize)

  const updateNeighbors = (node) => {
    neighbors = new Set()
    if (!node) return
    const id = node.path || node.id
    for (const edge of edges) {
      if (edge.source === id) neighbors.add(edge.target)
      else if (edge.target === id) neighbors.add(edge.source)
    }
  }

  canvas.addEventListener('mousemove', (event) => {
    const rectNow = canvas.getBoundingClientRect()
    const px = event.clientX - rectNow.left
    const py = event.clientY - rectNow.top
    const hit = findNodeAt(px, py)
    canvas.style.cursor = hit ? 'pointer' : 'default'
    if (hit !== hoverNode) {
      hoverNode = hit
      updateNeighbors(hit)
      draw()
    }
    if (hit) {
      const tagText = (hit.tags || [])
        .slice(0, 3)
        .map((tag) => `#${tag}`)
        .join(' ')
      tip.innerHTML = `<strong>${escapeHtml(hit.title || '')}</strong><span>${escapeHtml(
        hit.relPath || ''
      )}</span><span>${hit.degree || 0} 条连接${tagText ? ` · ${escapeHtml(tagText)}` : ''}</span>`
      tip.classList.remove('hidden')
      const wrapRect = wrap.getBoundingClientRect()
      const tipRect = tip.getBoundingClientRect()
      let left = event.clientX - wrapRect.left + 14
      let top = event.clientY - wrapRect.top + 14
      if (left + tipRect.width > wrapRect.width - 8) {
        left = event.clientX - wrapRect.left - tipRect.width - 12
      }
      if (top + tipRect.height > wrapRect.height - 8) {
        top = event.clientY - wrapRect.top - tipRect.height - 12
      }
      tip.style.left = `${Math.max(8, left)}px`
      tip.style.top = `${Math.max(8, top)}px`
    } else {
      tip.classList.add('hidden')
    }
  })

  canvas.addEventListener('mouseleave', () => {
    if (hoverNode) {
      hoverNode = null
      neighbors = new Set()
      draw()
    }
    tip.classList.add('hidden')
    canvas.style.cursor = 'default'
  })

  canvas.addEventListener('click', () => {
    if (!hoverNode) return
    const targetPath = hoverNode.path || hoverNode.id
    closeModal()
    openDoc(targetPath)
  })

  if (modalState) {
    modalState.onClose = () => {
      window.removeEventListener('resize', onResize)
      clearTimeout(resizeTimer)
    }
  }
}

/* ------------------------------ 模板与每日日记 ----------------------------- */

function stripMdExtensionLocal(name) {
  return stripMdExtension(name)
}

function listTemplates() {
  const dirs = []
  const findDirs = (nodes) => {
    for (const node of nodes || []) {
      if (node.type !== 'dir') continue
      if (node.name === '99-Templates' || node.name === 'Templates') {
        dirs.push(node)
      } else {
        findDirs(node.children)
      }
    }
  }
  findDirs(state.tree)
  const templates = []
  const collect = (dir) => {
    for (const child of dir.children || []) {
      if (child.type === 'file') templates.push(child)
      else collect(child)
    }
  }
  dirs.forEach(collect)
  return templates
}

function openTemplateModal() {
  const templates = listTemplates()
  const body = templates.length
    ? `<div class="template-list">${templates
        .map((template) => {
          const relative = template.path.slice(state.root.length).replace(/^[\\/]/, '')
          return `<button class="template-item" data-template-path="${escapeHtml(template.path)}">
            <span class="template-icon">${icon('layout-template')}</span>
            <span class="template-main">
              <span class="template-name">${escapeHtml(template.title)}</span>
              <span class="template-path">${escapeHtml(relative)}</span>
            </span>
            <span class="template-arrow">${icon('chevron-right')}</span>
          </button>`
        })
        .join('')}</div>`
    : `<div class="modal-empty">${icon('layout-template')}<p>还没有模板</p><span>在 <code>99-Templates</code> 文件夹中新建 Markdown 文档即可作为模板，支持 {{title}}、{{date:YYYY-MM-DD}}、{{time:HH:mm}} 等变量。</span></div>`
  const modal = openModal({
    title: '从模板新建',
    iconName: 'layout-template',
    body,
    footer: `<span class="hint-inline">支持 {{title}}、{{date:YYYY-MM-DD}}、{{time:HH:mm}}</span><span class="spacer"></span><button class="ghost-btn" data-cancel>取消</button>`
  })
  modal.querySelector('[data-cancel]').onclick = () => closeModal()
  modal.querySelectorAll('[data-template-path]').forEach((button) => {
    button.onclick = () => {
      const templatePath = button.dataset.templatePath
      closeModal()
      createFromTemplate(templatePath)
    }
  })
}

async function createFromTemplate(templatePath) {
  if (!templatePath) return
  try {
    const file = await window.api.readFile(templatePath)
    const baseName = stripMdExtensionLocal(basename(templatePath))
    const title = await promptModal({
      title: `从「${baseName}」新建`,
      label: '文档标题',
      value: `${baseName}-${todayString()}`,
      placeholder: '输入文档标题',
      confirmText: '创建'
    })
    if (!title) return
    const now = new Date()
    const content = applyTemplate(file.content, { title, date: now, time: now })
    const targetDir = currentTargetDir()
    const result = await window.api.createDoc(targetDir, title, content)
    state.expanded.add(targetDir)
    persistExpanded()
    await refreshTree()
    await openDoc(result.path)
    toast('已从模板创建文档')
  } catch (error) {
    toast(errText(error), 'error')
  }
}

async function openDaily(dateStr) {
  if (!window.api?.openDaily) return
  try {
    const result = await window.api.openDaily(dateStr)
    state.expanded.add(dirname(result.path))
    persistExpanded()
    await refreshTree()
    await openDoc(result.path)
    toast(result.created ? '已创建今日日记' : '已打开今日日记')
  } catch (error) {
    toast(errText(error), 'error')
  }
}

/* ------------------------------ IDE / AI 接入 ------------------------------ */

async function openBridgeModal() {
  let info
  try {
    info = await window.api.bridgeInfo()
    state.bridgeInfo = info
  } catch (error) {
    toast(`读取接入信息失败：${errText(error)}`, 'error')
    return
  }
  const snippets = info.snippets || {}
  const httpText = [
    '# 1) 启动本地 HTTP API（默认只读，仅监听 127.0.0.1）',
    snippets.http || `${info.launcher} serve --kb "${info.root}" --port 3789`,
    '',
    '# 2) 健康检查与查询示例',
    'curl http://127.0.0.1:3789/health',
    'curl "http://127.0.0.1:3789/api/search?q=关键词"',
    'curl "http://127.0.0.1:3789/api/retrieve?q=问题"',
    'curl "http://127.0.0.1:3789/api/notes"',
    '',
    '# 3) 需要写入时：启动命令追加 --write（可再加 --token 令牌）',
    '# POST /api/notes  {"path":"00-Inbox/新笔记.md","content":"# 标题\\n\\n正文"}'
  ].join('\n')

  const launcher = info.launcher || '~/.lingxi/bin/lingxi'
  const root = info.root || ''
  const indexFile = info.indexFile || `${root}/AI-INDEX.md`
  const agentsFile = info.agentsFile || `${root}/AGENTS.md`
  const genericPrompt = `你是我的个人知识库助手，可以检索并写入我的本地灵犀知识库。

【知识库信息】
- 知识库根目录：${root}
- 全库索引：${indexFile}
- 协作规范：${agentsFile}
- 命令行工具：${launcher}

【使用规则】
1. 回答与我的项目、资料或历史决策相关的问题前，先了解知识库内容：
   - 先阅读 AI-INDEX.md 或 Dashboard.md；
   - 用命令行检索和读取（在终端执行）：
     "${launcher}" search "关键词" --json
     "${launcher}" read "笔记标题" --json
     "${launcher}" list --folder 01-Projects --json
2. 引用知识库内容时标注来源，例如 [[笔记标题]] 或相对路径 00-Inbox/xxx.md。
3. 当我要求“总结 / 记录 / 沉淀 / 保存到知识库”时，把总结整理成 Markdown 笔记并写回知识库：
   - 对话总结、问答结论默认放到 06-AI/；项目信息放到 01-Projects/；长期知识放到 02-Knowledge/；
   - 新建笔记："${launcher}" new "笔记标题" --folder 06-AI
   - 写入或覆盖："${launcher}" write "06-AI/笔记标题.md" --content "内容"
   - 追加内容：在 write 命令后加 --append；多行内容可用 --stdin
   - 笔记包含 frontmatter（title、created、tags）和清晰要点，并在相关笔记中补充 [[双链]]
   - 项目总结建议包含：项目背景、当前进展、关键决策、待办事项、相关文档链接
4. 修改已有笔记前先读取原文，保留已有内容和格式，不要随意删除或移动文件。
5. 不要读取、输出或写入 API Key、密码、Token 等敏感信息。
6. 如果知识库中没有找到相关内容，请明确说明，再基于通用知识回答。

如果你支持 MCP，也可以直接使用 lingxi MCP Server，优先调用 search_notes / read_note / create_note / write_note 等工具。
如果当前环境不能执行终端命令，请直接说明，并把总结输出为可保存的 Markdown。`

  const clients = [
    {
      id: 'prompt',
      label: '通用提示词（粘贴给 AI）',
      text: genericPrompt,
      hint: '直接粘贴到 Trae、DeepSeek Harness、ChatGPT、Claude 等任何 AI 的系统提示词或对话开头；AI 会按规范检索知识库，并把总结写回 06-AI / 01-Projects。'
    },
    {
      id: 'trae',
      label: 'Trae / 通用 MCP',
      text: snippets.cursor || '',
      hint: '在 Trae 的 MCP 设置中粘贴此配置（或按 Trae 文档写入 .trae/mcp.json）；其他支持 mcpServers 格式的 IDE 也可直接使用。'
    },
    {
      id: 'claude-code',
      label: 'Claude Code',
      text: snippets.claudeCode || '',
      hint: `写入项目根目录 .mcp.json，或直接运行：${snippets.claudeAdd || ''}`
    },
    {
      id: 'cursor',
      label: 'Cursor',
      text: snippets.cursor || '',
      hint: '写入 ~/.cursor/mcp.json（全局）或项目 .cursor/mcp.json，重启 Cursor 后生效'
    },
    {
      id: 'vscode',
      label: 'VS Code',
      text: snippets.vscode || '',
      hint: '写入项目 .vscode/mcp.json，在 Copilot Chat 的 Agent 模式中使用'
    },
    {
      id: 'codex',
      label: 'Codex',
      text: snippets.codex || '',
      hint: '追加到 ~/.codex/config.toml，重启 Codex CLI 后生效'
    },
    {
      id: 'claude-desktop',
      label: 'Claude Desktop',
      text: snippets.claudeDesktop || '',
      hint: 'macOS：~/Library/Application Support/Claude/claude_desktop_config.json；Windows：%APPDATA%\\Claude\\claude_desktop_config.json。修改后重启应用'
    },
    {
      id: 'http',
      label: 'HTTP API',
      text: httpText,
      hint: `也可以直接使用 CLI：${snippets.cliSearch || ''}`
    }
  ]

  const body = `
    <div class="modal-section">
      <div class="modal-section-title">${icon('plug')} 本地桥接</div>
      <div class="bridge-status">
        <span class="bridge-pill ${info.launcherExists ? 'ok' : 'warn'}">${
          info.launcherExists ? '启动器已就绪' : '启动器尚未生成'
        }</span>
        <span class="bridge-version">灵犀 CLI v${escapeHtml(info.version || '')}</span>
      </div>
      <div class="bridge-info-row"><span>当前知识库</span><code>${escapeHtml(
        info.root || ''
      )}</code></div>
      <div class="bridge-info-row"><span>命令行入口</span><code>${escapeHtml(
        info.launcher || ''
      )}</code></div>
      <div class="bridge-info-row"><span>协作规范</span><code>${escapeHtml(
        info.agentsFile || 'AGENTS.md'
      )}</code><em class="bridge-badge ${info.agentsExists ? 'ok' : ''}" data-agents-state>${
        info.agentsExists ? '已生成' : '未生成'
      }</em></div>
      <div class="bridge-info-row"><span>AI 索引</span><code>${escapeHtml(
        info.indexFile || 'AI-INDEX.md'
      )}</code><em class="bridge-badge ${info.indexExists ? 'ok' : ''}" data-index-state>${
        info.indexExists ? '已生成' : '未生成'
      }</em></div>
      <div class="bridge-actions">
        <button class="ghost-btn small" data-bridge-test>${icon('check')}测试连接</button>
        <button class="ghost-btn small" data-bridge-agents>${icon('edit')}${
          info.agentsExists ? '重建 AGENTS.md' : '写入 AGENTS.md'
        }</button>
        <button class="ghost-btn small" data-bridge-index>${icon('list')}${
          info.indexExists ? '重建 AI-INDEX.md' : '生成 AI-INDEX.md'
        }</button>
        <span class="test-status" id="bridgeTestStatus">内置 MCP Server、CLI 与本地 HTTP API</span>
      </div>
      <div class="hint">MCP Server 通过 stdio 供 IDE / AI 客户端调用，数据始终是本地 Markdown 文件；AGENTS.md 会告诉 AI 助手如何检索、引用与写回你的知识库。</div>
    </div>
    <div class="modal-section">
      <div class="modal-section-title">${icon('code')} 客户端配置</div>
      <div class="bridge-tabs" role="tablist">
        ${clients
          .map(
            (client, index) =>
              `<button class="bridge-tab ${index === 0 ? 'active' : ''}" data-bridge-tab="${
                client.id
              }">${escapeHtml(client.label)}</button>`
          )
          .join('')}
      </div>
      <div class="bridge-snippet-head">
        <span id="bridgeSnippetLabel"></span>
        <button class="ghost-btn small" data-bridge-copy>${icon('copy')}<span>复制配置</span></button>
      </div>
      <pre class="bridge-snippet" id="bridgeSnippet"></pre>
      <div class="hint" id="bridgeHint"></div>
    </div>
  `
  const modal = openModal({
    title: 'IDE / AI 工具接入',
    iconName: 'plug',
    width: 'wide',
    body,
    footer: `<span class="hint-inline">配置写入并重启对应客户端后即可生效</span><span class="spacer"></span><button class="ghost-btn" data-cancel>关闭</button>`
  })
  modal.querySelector('[data-cancel]').onclick = () => closeModal()

  let activeId = clients[0].id
  const pre = modal.querySelector('#bridgeSnippet')
  const labelEl = modal.querySelector('#bridgeSnippetLabel')
  const hintEl = modal.querySelector('#bridgeHint')
  const copyBtn = modal.querySelector('[data-bridge-copy]')

  const renderClient = () => {
    const client = clients.find((item) => item.id === activeId) || clients[0]
    modal.querySelectorAll('[data-bridge-tab]').forEach((button) => {
      button.classList.toggle('active', button.dataset.bridgeTab === activeId)
    })
    labelEl.textContent = client.label
    pre.textContent = client.text || ''
    hintEl.textContent = client.hint || ''
    copyBtn.innerHTML = `${icon('copy')}<span>复制配置</span>`
  }

  modal.querySelectorAll('[data-bridge-tab]').forEach((button) => {
    button.onclick = () => {
      activeId = button.dataset.bridgeTab
      renderClient()
    }
  })

  copyBtn.onclick = async () => {
    try {
      await navigator.clipboard.writeText(pre.textContent || '')
      copyBtn.innerHTML = `${icon('check')}<span>已复制</span>`
      setTimeout(() => {
        if (!copyBtn.isConnected) return
        copyBtn.innerHTML = `${icon('copy')}<span>复制配置</span>`
      }, 1600)
    } catch {
      toast('复制失败，请手动选择文本复制', 'error')
    }
  }

  const statusEl = modal.querySelector('#bridgeTestStatus')
  const testBtn = modal.querySelector('[data-bridge-test]')
  testBtn.onclick = async () => {
    testBtn.disabled = true
    statusEl.className = 'test-status'
    statusEl.textContent = '正在测试启动器…'
    try {
      const result = await window.api.bridgeTest()
      if (result?.ok) {
        statusEl.className = 'test-status ok'
        statusEl.textContent = `连接正常 · CLI v${String(result.output || '').trim() || '?'}`
      } else {
        statusEl.className = 'test-status err'
        statusEl.textContent = `测试失败：${result?.error || '无法执行启动器'}`
      }
    } catch (error) {
      statusEl.className = 'test-status err'
      statusEl.textContent = `测试失败：${errText(error)}`
    } finally {
      testBtn.disabled = false
    }
  }

  const agentsBtn = modal.querySelector('[data-bridge-agents]')
  agentsBtn.onclick = async () => {
    agentsBtn.disabled = true
    try {
      const result = await window.api.bridgeInitAgents()
      statusEl.className = 'test-status ok'
      statusEl.textContent = `已写入：${result.path}`
      agentsBtn.innerHTML = `${icon('edit')}重建 AGENTS.md`
      const badge = modal.querySelector('[data-agents-state]')
      if (badge) {
        badge.textContent = '已生成'
        badge.classList.add('ok')
      }
      toast('已写入 AGENTS.md')
      scheduleIndexRefresh()
    } catch (error) {
      statusEl.className = 'test-status err'
      statusEl.textContent = `写入失败：${errText(error)}`
    } finally {
      agentsBtn.disabled = false
    }
  }

  const indexBtn = modal.querySelector('[data-bridge-index]')
  if (indexBtn) {
    indexBtn.onclick = async () => {
      indexBtn.disabled = true
      try {
        const result = await window.api.writeAiIndex()
        statusEl.className = 'test-status ok'
        statusEl.textContent = `已写入：${result.path}`
        indexBtn.innerHTML = `${icon('list')}重建 AI-INDEX.md`
        const badge = modal.querySelector('[data-index-state]')
        if (badge) {
          badge.textContent = '已生成'
          badge.classList.add('ok')
        }
        toast('已生成 AI-INDEX.md')
        scheduleIndexRefresh()
      } catch (error) {
        statusEl.className = 'test-status err'
        statusEl.textContent = `写入失败：${errText(error)}`
      } finally {
        indexBtn.disabled = false
      }
    }
  }

  renderClient()
}

function openStructureModal() {
  const rows = RECOMMENDED_STRUCTURE.map(
    (item) =>
      `<div class="structure-row"><code>${escapeHtml(item.name)}/</code><span>${escapeHtml(
        item.desc
      )}</span></div>`
  ).join('')
  const body = `
    <div class="modal-section">
      <div class="modal-section-title">${icon('folder')} 推荐知识库结构</div>
      <div class="structure-list">${rows}</div>
      <div class="hint">根目录还会包含 <code>Dashboard.md</code>（知识库导航）、<code>AGENTS.md</code>（AI 协作规范）与 <code>AI-INDEX.md</code>（给其他 AI 阅读的全库索引）。已有文档不会被改动。</div>
    </div>
    <div class="modal-section">
      <div class="modal-section-title">${icon('sparkles')} 给其他 AI 使用</div>
      <div class="hint">把知识库复制给其他 AI 时，可先生成 <code>AI-INDEX.md</code>；在「导出知识库」中还可以导出「AI 阅读包」或直接复制到剪贴板。AI 对话总结会保存在 <code>06-AI/</code> 目录。</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="ghost-btn small" data-structure-init>${icon('folder-plus')}创建缺失目录</button>
        <button class="ghost-btn small" data-structure-index>${icon('list')}生成 AI 索引</button>
      </div>
      <span class="test-status" id="structureStatus">可以一键补齐推荐目录，不会覆盖已有文件</span>
    </div>
  `
  const modal = openModal({
    title: '推荐目录结构',
    iconName: 'folder',
    width: 'wide',
    body,
    footer: `<span class="spacer"></span><button class="ghost-btn" data-cancel>关闭</button>`
  })
  modal.querySelector('[data-cancel]').onclick = () => closeModal()
  const status = modal.querySelector('#structureStatus')
  modal.querySelector('[data-structure-init]').onclick = async () => {
    try {
      const result = await window.api.initStructure()
      await refreshTree()
      if (state.indexOpen) renderIndex()
      status.className = 'test-status ok'
      status.textContent = result.created?.length
        ? `已创建：${result.created.join('、')}`
        : '推荐目录已完整，无需创建'
      toast(result.created?.length ? '已创建缺失的推荐目录' : '推荐目录已完整')
    } catch (error) {
      status.className = 'test-status err'
      status.textContent = `创建失败：${errText(error)}`
    }
  }
  modal.querySelector('[data-structure-index]').onclick = async () => {
    try {
      const result = await window.api.writeAiIndex()
      await refreshTree()
      if (state.indexOpen) renderIndex()
      status.className = 'test-status ok'
      status.textContent = `已生成：${result.path}`
      toast('已生成 AI-INDEX.md')
    } catch (error) {
      status.className = 'test-status err'
      status.textContent = `生成失败：${errText(error)}`
    }
  }
}

/* ------------------------------- 知识库索引 ------------------------------- */

function findNode(nodePath, nodes = state.tree) {
  for (const node of nodes) {
    if (node.path === nodePath) return node
    if (node.type === 'dir') {
      const found = findNode(nodePath, node.children || [])
      if (found) return found
    }
  }
  return null
}

function countTreeDocs(node) {
  if (!node) return 0
  if (node.type === 'file') return 1
  return (node.children || []).reduce((sum, child) => sum + countTreeDocs(child), 0)
}

function latestTime(node) {
  if (!node) return 0
  if (node.type === 'file') return node.mtime || 0
  return (node.children || []).reduce((max, child) => Math.max(max, latestTime(child)), 0)
}

function indexRow({ type, path, name, desc = '', meta = '' }) {
  if (type === 'dir') {
    return `<button class="index-row" data-index-dir="${escapeHtml(path)}">
      <span class="index-row-icon dir">${icon('folder-open')}</span>
      <span class="index-row-main">
        <span class="index-row-name">${escapeHtml(name)}</span>
        <span class="index-row-desc">${escapeHtml(desc)}</span>
      </span>
      <span class="index-row-meta">${escapeHtml(meta)}</span>
      <span class="index-row-arrow">${icon('chevron-right')}</span>
    </button>`
  }
  return `<button class="index-row" data-index-file="${escapeHtml(path)}">
    <span class="index-row-icon">${icon('file-text')}</span>
    <span class="index-row-main">
      <span class="index-row-name">${escapeHtml(name)}</span>
    </span>
    <span class="index-row-meta">${escapeHtml(meta)}</span>
    <span class="index-row-arrow">${icon('chevron-right')}</span>
  </button>`
}

function renderIndex() {
  const dirPath = state.indexPath || state.root
  const isRoot = dirPath === state.root
  const node = isRoot ? null : findNode(dirPath)
  if (!isRoot && !node) {
    state.indexPath = state.root
    renderIndex()
    return
  }

  const children = isRoot ? state.tree : node.children || []
  const dirs = children.filter((child) => child.type === 'dir')
  const files = children.filter((child) => child.type === 'file')
  const totalDocs = isRoot
    ? dirs.reduce((sum, dir) => sum + countTreeDocs(dir), 0) + files.length
    : countTreeDocs(node)

  els.indexTitle.textContent = isRoot ? basename(state.root) || '灵犀知识库' : node.name
  els.indexTitle.title = els.indexTitle.textContent
  els.indexLogo.innerHTML = isRoot ? '灵' : icon('folder-open')
  els.indexLogo.classList.toggle('is-folder', !isRoot)
  els.indexPath.textContent = dirPath
  els.indexPath.title = dirPath
  els.indexMeta.textContent = isRoot
    ? `共 ${totalDocs} 篇文档 · ${dirs.length} 个文件夹`
    : `${totalDocs} 篇文档 · ${dirs.length} 个子文件夹`

  els.indexDirCount.textContent = dirs.length ? String(dirs.length) : ''
  els.indexDocCount.textContent = files.length ? String(files.length) : ''
  els.indexDirsSection.classList.toggle('hidden', !dirs.length)
  els.indexDocsSection.classList.toggle('hidden', !files.length)
  els.indexEmpty.classList.toggle('hidden', Boolean(dirs.length || files.length))
  els.indexDirs.innerHTML = dirs
    .map((dir) => {
      const docs = countTreeDocs(dir)
      return indexRow({
        type: 'dir',
        path: dir.path,
        name: dir.name,
        desc: docs ? `${docs} 篇文档` : '空文件夹',
        meta: formatTime(latestTime(dir))
      })
    })
    .join('')
  els.indexDocs.innerHTML = files
    .map((file) =>
      indexRow({ type: 'file', path: file.path, name: file.title, meta: formatTime(file.mtime) })
    )
    .join('')

  renderRecents()
  if (state.indexOpen) document.title = `${els.indexTitle.textContent} · 灵犀文档`
}

function updateIndexBreadcrumb() {
  const target = state.indexPath || state.root
  const chain = [{ label: basename(state.root) || '知识库', path: state.root }]
  let nodes = state.tree
  const relative =
    target === state.root
      ? []
      : target.slice(state.root.length).replace(/^[\\/]/, '').split(/[\\/]/).filter(Boolean)
  for (const segment of relative) {
    const next = (nodes || []).find((item) => item.type === 'dir' && item.name === segment)
    if (!next) break
    chain.push({ label: next.name, path: next.path })
    nodes = next.children || []
  }
  const chainHtml = chain
    .map((crumb, index) => {
      const isLast = index === chain.length - 1
      return isLast
        ? `<span class="crumb current" title="${escapeHtml(crumb.path)}">${escapeHtml(crumb.label)}</span>`
        : `<button class="crumb crumb-link" data-crumb-path="${escapeHtml(crumb.path)}" title="${
            escapeHtml(crumb.label)
          }">${escapeHtml(crumb.label)}</button>`
    })
    .join(icon('chevron-right'))
  els.breadcrumb.innerHTML =
    `<button class="crumb crumb-link" data-crumb-kb="1" title="知识库列表">知识库</button>` +
    icon('chevron-right') +
    chainHtml
}

function showIndex(dirPath, { expand = true } = {}) {
  const target = isPathInside(dirPath, state.root) ? dirPath : state.root
  hideKbList()
  state.indexPath = target === state.root || findNode(target) ? target : state.root
  state.indexOpen = true
  state.selectedDir = state.indexPath
  if (expand && state.indexPath !== state.root) {
    expandAncestors(state.indexPath)
    state.expanded.add(state.indexPath)
    persistExpanded()
  }
  els.indexView.classList.remove('hidden')
  els.docTitleRow.classList.add('hidden')
  updateStats('')
  renderIndex()
  updateIndexBreadcrumb()
  renderTree()
  updateAiContext()
}

function hideIndex() {
  state.indexOpen = false
  els.indexView.classList.add('hidden')
}

/* ------------------------------- 知识库列表 ------------------------------- */

function samePath(a, b) {
  if (!a || !b) return false
  const norm = (value) => value.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
  return norm(a) === norm(b)
}

function renderKbList() {
  const kbs = state.kbs || []
  els.kbListMeta.textContent = `共 ${kbs.length} 个本地知识库`
  els.kbListCount.textContent = String(kbs.length)
  els.kbList.innerHTML = kbs
    .map((kb) => {
      const active = samePath(kb.path, state.root)
      const removeBtn =
        kbs.length > 1
          ? `<button class="icon-btn kb-remove" data-kb-remove="${escapeHtml(kb.path)}" title="从列表移除">${icon(
              'trash'
            )}</button>`
          : ''
      return `<div class="kb-card" data-kb-path="${escapeHtml(kb.path)}" role="button" tabindex="0">
        <span class="kb-card-icon">${icon('book-open')}</span>
        <span class="kb-card-main">
          <span class="kb-card-name">${escapeHtml(kb.name)}${
            active ? '<em class="kb-current">当前</em>' : ''
          }</span>
          <span class="kb-card-path">${escapeHtml(kb.path)}</span>
        </span>
        ${removeBtn}
      </div>`
    })
    .join('')
  renderKbSideList()
}

function renderKbSideList() {
  const kbs = state.kbs || []
  els.kbSideCount.textContent = String(kbs.length)
  els.kbSideList.innerHTML = kbs
    .map((kb) => {
      const active = samePath(kb.path, state.root)
      return `<button class="kb-side-item${active ? ' active' : ''}" data-kb-side="${escapeHtml(
        kb.path
      )}" title="${escapeHtml(kb.path)}">
        <span class="kb-side-icon">${icon('book-open')}</span>
        <span class="kb-side-name">${escapeHtml(kb.name)}</span>
      </button>`
    })
    .join('')
}

function showKbList() {
  hideIndex()
  state.kbListOpen = true
  els.app.classList.add('kb-home')
  els.docTitleRow.classList.add('hidden')
  els.kbListView.classList.remove('hidden')
  updateStats('')
  renderKbList()
  els.breadcrumb.innerHTML = `<span class="crumb current">知识库</span>`
  document.title = '知识库 · 灵犀文档'
  updateAiContext()
}

function hideKbList() {
  state.kbListOpen = false
  els.app.classList.remove('kb-home')
  els.kbListView.classList.add('hidden')
}

function resetDocState() {
  cancelSave()
  state.currentPath = null
  state.currentTitle = ''
  state.savedContent = ''
  state.dirty = false
  state.currentHeadings = []
  editor.setContent('')
  els.preview.innerHTML = ''
  els.docTitle.value = ''
  updateStats('')
  if (state.infoOpen) renderInfoPanel()
}

async function enterKb(kbPath) {
  if (!samePath(kbPath, state.root)) {
    try {
      const config = await window.api.switchKb(kbPath)
      state.config = config
      state.kbs = config.kbs || state.kbs
      state.root = config.root
      state.tree = []
      state.expanded.clear()
      persistExpanded()
      state.selectedDir = config.root
      state.indexPath = config.root
      state.tagFilter = ''
      resetIndex()
      resetDocState()
      await refreshTree()
      await refreshIndex()
      renderRecents()
    } catch (error) {
      toast(errText(error), 'error')
      return
    }
  }
  showIndex(state.root)
}

async function addKnowledgeBase() {
  const before = (state.kbs || []).length
  try {
    const config = await window.api.addKb()
    if (!config) return
    state.config = config
    state.kbs = config.kbs || state.kbs
    renderKbList()
    if ((state.kbs || []).length === before) {
      toast('该目录已在知识库列表中')
    } else {
      const added = state.kbs[state.kbs.length - 1]
      toast(`已添加知识库「${added ? added.name : ''}」`)
    }
  } catch (error) {
    toast(errText(error), 'error')
  }
}

async function removeKnowledgeBase(kbPath) {
  const kb = (state.kbs || []).find((item) => samePath(item.path, kbPath))
  if (!kb) return
  if (!window.confirm(`仅从列表移除「${kb.name}」，不会删除磁盘文件。确定继续吗？`)) return
  try {
    const config = await window.api.removeKb(kbPath)
    const rootChanged = !samePath(config.root, state.root)
    state.config = config
    state.kbs = config.kbs || []
    if (rootChanged) {
      state.root = config.root
      state.tree = []
      state.expanded.clear()
      persistExpanded()
      state.selectedDir = config.root
      state.indexPath = config.root
      state.tagFilter = ''
      resetIndex()
      resetDocState()
      await refreshTree()
      await refreshIndex()
      renderRecents()
    }
    renderKbList()
    toast('已移除知识库')
  } catch (error) {
    toast(errText(error), 'error')
  }
}

function showSearchResults(results, highlight = '') {
  els.searchPanel.classList.remove('hidden')
  els.searchCount.textContent = `${results.length} 条`
  if (!results.length) {
    els.searchResults.innerHTML = `<div class="search-result-snippet" style="padding:12px 8px">没有找到匹配内容</div>`
    return
  }
  els.searchResults.innerHTML = results
    .map((item) => {
      const term = item.highlight || highlight || ''
      return `<button class="search-result" data-path="${escapeHtml(item.path)}" data-line="${item.line}">
        <div class="search-result-title"><span>${escapeHtml(item.title)}</span><span class="search-result-line">第 ${item.line} 行</span></div>
        <div class="search-result-snippet">${highlightText(item.snippet || '', term)}</div>
      </button>`
    })
    .join('')
}

async function runFullTextSearch(query) {
  const seq = ++searchSeq
  try {
    const results = await window.api.search(query)
    if (seq !== searchSeq) return
    const highlight = firstSearchTerm(query) || plainSearchQuery(query) || query
    showSearchResults(results, highlight)
  } catch (error) {
    if (seq !== searchSeq) return
    showSearchResults([], query)
  }
}

function applyTagFilter(tag) {
  const value = `tag:${String(tag || '').replace(/^#/, '')}`
  els.searchInput.value = value
  els.searchInput.dispatchEvent(new Event('input'))
  els.searchInput.focus()
}

/* --------------------------------- 文档操作 -------------------------------- */

function setSaveState(kind) {
  const labels = { saved: '已保存', dirty: '未保存', saving: '保存中…', error: '保存失败' }
  els.saveState.className = `save-state ${kind === 'saved' ? '' : kind}`.trim()
  els.saveState.innerHTML = `<i></i>${labels[kind] || ''}`
}

function updateStats(content = '') {
  const chars = countWords(content)
  const lines = content ? content.split('\n').length : 0
  els.wordCount.textContent = `${chars} 字`
  els.lineCount.textContent = `${lines} 行`
  els.readTime.textContent = `约 ${Math.max(1, Math.ceil(chars / 400))} 分钟阅读`
}

function renderPreviewNow({ resetScroll = false } = {}) {
  if (!state.currentPath) {
    els.preview.innerHTML = ''
    return
  }
  els.preview.innerHTML = renderMarkdown(
    editor.getContent(),
    state.currentPath,
    previewEnvFor(state.currentPath)
  )
  if (resetScroll) els.previewPane.scrollTop = 0
  hydrateWikiEmbeds()
}

function updatePreview() {
  clearTimeout(previewTimer)
  if (!state.currentPath) {
    els.preview.innerHTML = ''
    return
  }
  previewTimer = setTimeout(() => renderPreviewNow(), 90)
}

function scheduleSave() {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    saveTimer = null
    saveDoc()
  }, 900)
}

async function saveDoc() {
  if (!state.currentPath) return
  const content = editor.getContent()
  if (content === state.savedContent) {
    state.dirty = false
    setSaveState('saved')
    return
  }
  setSaveState('saving')
  try {
    await window.api.writeFile(state.currentPath, content)
    state.savedContent = content
    state.dirty = false
    setSaveState('saved')
    els.statusMsg.textContent = ''
    scheduleIndexRefresh()
  } catch (error) {
    setSaveState('error')
    toast(`保存失败：${errText(error)}`, 'error')
  }
}

function handleContentChange(content) {
  state.dirty = content !== state.savedContent
  setSaveState(state.dirty ? 'dirty' : 'saved')
  updateStats(content)
  updatePreview()
  updateAiContext()
  clearTimeout(infoTimer)
  infoTimer = setTimeout(() => {
    infoTimer = null
    if (state.infoOpen) renderInfoPanel()
  }, 180)
  if (state.dirty) scheduleSave()
}

function updateBreadcrumb() {
  if (!state.currentPath) {
    els.breadcrumb.innerHTML = ''
    return
  }
  const relative = state.currentPath
    .slice(state.root.length)
    .replace(/^[\\/]/, '')
  const parts = relative.split(/[\\/]/)
  els.breadcrumb.innerHTML = parts
    .map((part, index) => {
      const isLast = index === parts.length - 1
      const label = isLast ? stripMdExtension(part) : part
      return `<span class="crumb ${isLast ? 'current' : ''}" title="${escapeHtml(label)}">${escapeHtml(
        label
      )}</span>`
    })
    .join(icon('chevron-right'))
}

function closeDoc() {
  cancelSave()
  state.currentPath = null
  state.currentTitle = ''
  state.savedContent = ''
  state.dirty = false
  state.currentHeadings = []
  editor.setContent('')
  els.preview.innerHTML = ''
  els.docTitle.value = ''
  updateStats('')
  if (state.infoOpen) renderInfoPanel()
  const dir = state.selectedDir && isPathInside(state.selectedDir, state.root) ? state.selectedDir : state.root
  showIndex(dir)
  updateAiContext()
}

function cancelSave() {
  clearTimeout(saveTimer)
  saveTimer = null
}

async function openDoc(filePath, { line = 0, silent = false, heading = '' } = {}) {
  if (state.currentPath === filePath) {
    hideIndex()
    hideKbList()
    els.docTitleRow.classList.remove('hidden')
    updateBreadcrumb()
    if (line) editor.setCursorLine(line)
    if (heading) requestAnimationFrame(() => scrollPreviewToHeading(heading))
    if (state.infoOpen) renderInfoPanel()
    editor.focus()
    return
  }
  if (state.currentPath && state.dirty) {
    cancelSave()
    await saveDoc()
  }
  try {
    const file = await window.api.readFile(filePath)
    state.currentPath = filePath
    state.currentTitle = stripMdExtension(basename(filePath))
    state.savedContent = file.content
    state.dirty = false
    state.selectedDir = dirname(filePath)
    editor.setContent(file.content)
    els.docTitle.value = state.currentTitle
    hideIndex()
    hideKbList()
    els.docTitleRow.classList.remove('hidden')
    setSaveState('saved')
    updateStats(file.content)
    updateBreadcrumb()
    renderPreviewNow({ resetScroll: true })
    if (heading) requestAnimationFrame(() => scrollPreviewToHeading(heading))
    if (state.infoOpen) renderInfoPanel()
    expandAncestors(filePath)
    renderTree()
    rememberRecent(filePath, state.currentTitle)
    updateAiContext()
    document.title = `${state.currentTitle} · 灵犀文档`
    window.api.setConfig({ lastDoc: filePath }).then((config) => {
      state.config = config
    }).catch(() => {})
    if (line) {
      setTimeout(() => editor.setCursorLine(line), 60)
    } else {
      editor.focus()
    }
    requestAnimationFrame(() => {
      els.fileTree.querySelector('.tree-row.active')?.scrollIntoView({ block: 'nearest' })
    })
  } catch (error) {
    if (!silent) toast(`打开失败：${errText(error)}`, 'error')
    state.recentDocs = state.recentDocs.filter((item) => item.path !== filePath)
    localStorage.setItem('moji:recent', JSON.stringify(state.recentDocs))
    renderRecents()
    showIndex(state.root)
  }
}

async function reloadCurrentIfChanged(changedPaths) {
  if (
    !state.currentPath ||
    !Array.isArray(changedPaths) ||
    !changedPaths.includes(state.currentPath) ||
    state.dirty
  ) {
    return
  }
  try {
    const file = await window.api.readFile(state.currentPath)
    if (file.content === state.savedContent) return
    state.savedContent = file.content
    editor.setContent(file.content)
    updateStats(file.content)
    renderPreviewNow()
    if (state.infoOpen) renderInfoPanel()
  } catch {
    /* 忽略重新读取失败 */
  }
}

async function commitTitle() {
  if (!state.currentPath) return
  const next = els.docTitle.value.trim()
  if (!next) {
    els.docTitle.value = state.currentTitle
    return
  }
  if (next === state.currentTitle) {
    els.docTitle.value = state.currentTitle
    return
  }
  try {
    const result = await window.api.renameNode(state.currentPath, next)
    state.currentPath = result.path
    state.currentTitle = result.title
    state.savedContent = editor.getContent()
    state.dirty = false
    els.docTitle.value = result.title
    updateBreadcrumb()
    document.title = `${result.title} · 灵犀文档`
    rememberRecent(result.path, result.title)
    await refreshTree()
    await refreshIndex()
    await reloadCurrentIfChanged(result.changedPaths)
    renderPreviewNow()
    if (state.infoOpen) renderInfoPanel()
    const updated = Number(result.updatedLinks) || 0
    toast(updated ? `已重命名并更新 ${updated} 处链接` : '已重命名')
  } catch (error) {
    els.docTitle.value = state.currentTitle
    toast(errText(error), 'error')
  }
}

async function createDocIn(dir) {
  const name = await promptModal({
    title: '新建文档',
    label: '文档名称',
    value: '未命名文档',
    confirmText: '创建'
  })
  if (!name) return
  try {
    const targetDir = isPathInside(dir || state.root, state.root) ? dir || state.root : state.root
    const result = await window.api.createDoc(targetDir, name)
    state.expanded.add(targetDir)
    persistExpanded()
    await refreshTree()
    await openDoc(result.path)
    setTimeout(() => {
      els.docTitle.focus()
      els.docTitle.select()
    }, 80)
  } catch (error) {
    toast(errText(error), 'error')
  }
}

async function createFolderIn(dir) {
  const name = await promptModal({
    title: '新建文件夹',
    label: '文件夹名称',
    value: '新建文件夹',
    confirmText: '创建'
  })
  if (!name) return
  try {
    const targetDir = isPathInside(dir || state.root, state.root) ? dir || state.root : state.root
    const result = await window.api.createFolder(targetDir, name)
    state.expanded.add(targetDir)
    state.expanded.add(result.path)
    state.selectedDir = result.path
    persistExpanded()
    await refreshTree()
    toast('文件夹已创建')
  } catch (error) {
    toast(errText(error), 'error')
  }
}

async function renameNode(nodePath, currentName, isDir) {
  const name = await promptModal({
    title: isDir ? '重命名文件夹' : '重命名文档',
    label: '新名称',
    value: currentName,
    confirmText: '保存'
  })
  if (!name) return
  try {
    const result = await window.api.renameNode(nodePath, name)
    if (state.currentPath === nodePath) {
      state.currentPath = result.path
      state.currentTitle = isDir ? state.currentTitle : result.title
      if (!isDir) {
        els.docTitle.value = result.title
        updateBreadcrumb()
        document.title = `${result.title} · 灵犀文档`
        rememberRecent(result.path, result.title)
      }
    } else if (isDir && state.currentPath && isPathInside(state.currentPath, nodePath)) {
      state.currentPath = result.path + state.currentPath.slice(nodePath.length)
      updateBreadcrumb()
    }
    if (state.selectedDir === nodePath) state.selectedDir = result.path
    if (state.indexOpen && isPathInside(state.indexPath, nodePath)) {
      state.indexPath = result.path + state.indexPath.slice(nodePath.length)
    }
    await refreshTree()
    await refreshIndex()
    await reloadCurrentIfChanged(result.changedPaths)
    renderPreviewNow()
    if (state.infoOpen) renderInfoPanel()
    const updated = Number(result.updatedLinks) || 0
    toast(updated ? `已重命名并更新 ${updated} 处链接` : '已重命名')
  } catch (error) {
    toast(errText(error), 'error')
  }
}

async function deleteNode(nodePath, name, isDir) {
  const confirmed = await confirmModal({
    title: isDir ? '删除文件夹' : '删除文档',
    message: `确定要删除${isDir ? '文件夹' : '文档'} <strong>${escapeHtml(name)}</strong> 吗？<br>内容会被移到系统废纸篓，可在废纸篓中恢复。`,
    confirmText: '移到废纸篓',
    danger: true
  })
  if (!confirmed) return
  try {
    cancelSave()
    await window.api.deleteNode(nodePath)
    if (state.currentPath && isPathInside(state.currentPath, nodePath)) {
      closeDoc()
    }
    if (state.selectedDir === nodePath || (isDir && isPathInside(state.selectedDir, nodePath))) {
      state.selectedDir = state.root
    }
    if (state.indexOpen && isPathInside(state.indexPath, nodePath)) {
      state.indexPath = state.root
      state.selectedDir = state.root
    }
    state.recentDocs = state.recentDocs.filter(
      (item) => !item || !isPathInside(item.path, nodePath)
    )
    localStorage.setItem('moji:recent', JSON.stringify(state.recentDocs))
    renderRecents()
    await refreshTree()
    toast('已移到废纸篓')
  } catch (error) {
    toast(errText(error), 'error')
  }
}

/* --------------------------------- 菜单/弹窗 -------------------------------- */

function hideContextMenu() {
  els.contextMenu.classList.add('hidden')
  els.contextMenu.onclick = null
}

function showContextMenu(x, y, items) {
  els.contextMenu.innerHTML = items
    .map((item, index) =>
      item.separator
        ? '<div class="context-sep"></div>'
        : `<button class="context-item ${item.danger ? 'danger' : ''}" data-index="${index}">${
            item.color ? `<i class="context-dot" style="background:${item.color}"></i>` : item.icon ? icon(item.icon) : ''
          }<span>${escapeHtml(item.label)}</span>${
            item.shortcut ? `<span class="shortcut">${escapeHtml(item.shortcut)}</span>` : ''
          }</button>`
    )
    .join('')
  els.contextMenu.classList.remove('hidden')
  els.contextMenu.style.visibility = 'hidden'
  els.contextMenu.style.left = '0px'
  els.contextMenu.style.top = '0px'
  const rect = els.contextMenu.getBoundingClientRect()
  const left = Math.max(8, Math.min(x, window.innerWidth - rect.width - 10))
  const top = Math.max(8, Math.min(y, window.innerHeight - rect.height - 10))
  els.contextMenu.style.left = `${left}px`
  els.contextMenu.style.top = `${top}px`
  els.contextMenu.style.visibility = ''
  els.contextMenu.onclick = (event) => {
    const button = event.target.closest('[data-index]')
    if (!button) return
    const item = items[Number(button.dataset.index)]
    hideContextMenu()
    item?.onClick?.()
  }
}

function openModal({ title, iconName = 'info', body, footer = '', width = '' }) {
  closeModal()
  const backdrop = document.createElement('div')
  backdrop.className = 'modal-backdrop'
  backdrop.innerHTML = `<div class="modal ${width}">
    <div class="modal-head">
      <h2>${iconName ? icon(iconName) : ''}${escapeHtml(title)}</h2>
      <button class="icon-btn" data-close>${icon('close')}</button>
    </div>
    <div class="modal-body">${body}</div>
    ${footer ? `<div class="modal-foot">${footer}</div>` : ''}
  </div>`
  els.modalRoot.appendChild(backdrop)
  modalState = { backdrop, onClose: null }
  backdrop.querySelector('[data-close]').onclick = () => closeModal()
  backdrop.addEventListener('mousedown', (event) => {
    if (event.target === backdrop) closeModal()
  })
  return backdrop
}

function closeModal() {
  const current = modalState
  modalState = null
  if (!current) return
  current.backdrop.remove()
  current.onClose?.()
}

function promptModal({ title, label = '名称', value = '', placeholder = '', confirmText = '确定' }) {
  return new Promise((resolve) => {
    const backdrop = openModal({
      title,
      iconName: 'edit',
      width: 'narrow',
      body: `<div class="field"><label>${escapeHtml(label)}</label><input class="prompt-input" id="promptInput" value="${escapeHtml(
        value
      )}" placeholder="${escapeHtml(placeholder)}"></div>`,
      footer: `<button class="ghost-btn" data-cancel>取消</button><button class="primary-btn" data-ok>${escapeHtml(
        confirmText
      )}</button>`
    })
    let settled = false
    const input = backdrop.querySelector('#promptInput')
    const settle = (result) => {
      if (settled) return
      settled = true
      resolve(result)
      closeModal()
    }
    modalState.onClose = () => {
      if (!settled) {
        settled = true
        resolve(null)
      }
    }
    backdrop.querySelector('[data-cancel]').onclick = () => settle(null)
    backdrop.querySelector('[data-ok]').onclick = () => settle(input.value.trim() || null)
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault()
        settle(input.value.trim() || null)
      }
    })
    setTimeout(() => {
      input.focus()
      input.select()
    }, 30)
  })
}

function confirmModal({ title, message, confirmText = '确定', danger = false }) {
  return new Promise((resolve) => {
    const backdrop = openModal({
      title,
      iconName: danger ? 'alert' : 'info',
      width: 'narrow',
      body: `<div class="confirm-text">${message}</div>`,
      footer: `<button class="ghost-btn" data-cancel>取消</button><button class="${
        danger ? 'danger-btn' : 'primary-btn'
      }" data-ok>${escapeHtml(confirmText)}</button>`
    })
    let settled = false
    const settle = (value) => {
      if (settled) return
      settled = true
      resolve(value)
      closeModal()
    }
    modalState.onClose = () => {
      if (!settled) {
        settled = true
        resolve(false)
      }
    }
    backdrop.querySelector('[data-cancel]').onclick = () => settle(false)
    backdrop.querySelector('[data-ok]').onclick = () => settle(true)
  })
}

/* ---------------------------------- AI ---------------------------------- */

function updateAiSendButton() {
  if (state.aiStreaming) {
    els.btnAiSend.innerHTML = `${icon('stop')}<span>停止</span>`
    els.btnAiSend.classList.add('stopping')
  } else {
    els.btnAiSend.innerHTML = `${icon('send')}<span>发送</span>`
    els.btnAiSend.classList.remove('stopping')
  }
}

function renderAiMessage(message) {
  if (message.role === 'user') {
    return `<div class="ai-msg user" data-msg-id="${message.id}"><div class="ai-bubble">${escapeHtml(
      message.content
    )}</div></div>`
  }
  const tools =
    message.content && !message.streaming
      ? `<div class="ai-msg-tools">
          <button data-insert="${message.id}">${icon('plus')}插入文档</button>
          <button data-copy="${message.id}">${icon('copy')}复制</button>
        </div>`
      : ''
  const error = message.error ? `<div class="ai-error">${escapeHtml(message.error)}</div>` : ''
  const sources =
    message.sources && message.sources.length
      ? `<div class="ai-sources"><span class="ai-sources-label">参考来源</span>${message.sources
          .map(
            (source, index) =>
              `<button class="ai-source" data-source-path="${escapeHtml(source.path)}" title="打开文档">[${index + 1}] ${escapeHtml(
                source.title
              )}${source.heading ? ` · ${escapeHtml(source.heading)}` : ''}</button>`
          )
          .join('')}</div>`
      : ''
  return `<div class="ai-msg assistant" data-msg-id="${message.id}">
    <div class="ai-bubble ${message.streaming ? 'streaming' : ''}">${escapeHtml(message.content)}</div>
    ${error}${sources}${tools}
  </div>`
}

function renderAiMessages() {
  if (!state.aiMessages.length) {
    els.aiMessages.innerHTML = `<div class="ai-empty">${icon(
      'sparkles'
    )}<p>直接向 AI 提问，开启「使用本地知识库回答」时会检索本地文档并标注来源<br>打开文档后，也可以用上方快捷操作处理当前文档</p></div>`
    return
  }
  const stick =
    els.aiMessages.scrollHeight - els.aiMessages.scrollTop - els.aiMessages.clientHeight < 120
  els.aiMessages.innerHTML = state.aiMessages.map(renderAiMessage).join('')
  if (stick) els.aiMessages.scrollTop = els.aiMessages.scrollHeight
}

function findAiMessage(id) {
  return state.aiMessages.find((message) => message.id === id)
}

function toggleAi(force) {
  const open = typeof force === 'boolean' ? force : !state.aiOpen
  state.aiOpen = open
  els.aiPanel.classList.toggle('hidden', !open)
  els.app.classList.toggle('ai-open', open)
  $('#btnAi').classList.toggle('active', open)
  $('#kbAi')?.classList.toggle('active', open)
  if (open) {
    updateAiContext()
    if (!state.aiMessages.length) renderAiMessages()
    setTimeout(() => els.aiInput.focus(), 60)
    els.aiMessages.scrollTop = els.aiMessages.scrollHeight
  }
}

function aiConfigured() {
  const ai = state.config?.ai || {}
  const isLocal = /localhost|127\.0\.0\.1/.test(ai.baseUrl || '')
  const hasKey = Boolean(ai.apiKey) || Boolean(state.config?.hasSecretApiKey)
  return Boolean(ai.baseUrl) && (hasKey || isLocal)
}

function aiReady() {
  if (!aiConfigured()) {
    toast('请先在设置中配置 AI 接口与 API Key，或在 ~/.lingxi/secrets.env 中设置 LINGXI_AI_API_KEY', 'error')
    openSettings('ai')
    return false
  }
  return true
}

function buildSystemMessage(includeDocument, knowledge = []) {
  let base =
    '你是灵犀文档的 AI 助手，擅长基于本地知识库回答问题和 Markdown 写作。回答简洁、准确，保持 Markdown 结构，不要使用“好的”“以下是”等多余开场白，不要复述用户问题。'
  if (knowledge.length) {
    const blocks = knowledge
      .map((chunk, index) => {
        const where = chunk.heading
          ? `《${chunk.title}》/ ${chunk.heading}`
          : `《${chunk.title}》`
        return `[片段 ${index + 1}] ${where}\n${chunk.text}`
      })
      .join('\n\n')
    base += `\n\n用户开启了知识库检索。请优先依据下面的本地知识库片段回答，并在引用内容后标注来源编号（如 [1]、[2]）。如果片段不足以回答问题，请明确说明“知识库中没有找到相关内容”，再基于通用知识补充，不要编造。\n\n<知识库片段>\n${blocks}\n</知识库片段>`
  }
  if (includeDocument && state.currentPath) {
    const document = editor.getContent().slice(0, 12000)
    if (document.trim()) {
      base += `\n\n当前文档《${state.currentTitle}》内容如下：\n<document>\n${document}\n</document>`
    }
  }
  return base
}

function finalizeAi(errorMessage = '', { skipSummary = false } = {}) {
  const message = state.aiMessages.find((item) => item.id === state.aiStreamingId)
  const suppressSummary = state.aiSuppressSummary || skipSummary
  state.aiSuppressSummary = false
  state.aiStreaming = false
  state.aiStreamingId = null
  state.aiRequestId = null
  if (message) {
    message.streaming = false
    if (errorMessage) message.error = errorMessage
    if (!message.content && !errorMessage) message.content = '（模型没有返回内容）'
  }
  updateAiSendButton()
  renderAiMessages()
  if (!errorMessage && message && message.content && state.aiAutoSummary && !suppressSummary) {
    const lastUser = [...state.aiMessages].reverse().find((item) => item.role === 'user' && item.content)
    summarizeAiConversation({
      exchange: {
        question: lastUser?.content || '',
        answer: message.content,
        sources: message.sources || []
      }
    })
  }
}

function handleAiEvent(data) {
  if (!data || !data.id || data.id !== state.aiRequestId) return
  const message = findAiMessage(state.aiStreamingId)
  if (!message) return
  if (data.type === 'delta') {
    const bubble = els.aiMessages.querySelector(
      `[data-msg-id="${message.id}"] .ai-bubble`
    )
    const stick =
      els.aiMessages.scrollHeight - els.aiMessages.scrollTop - els.aiMessages.clientHeight < 90
    message.content += data.text || ''
    if (bubble) bubble.textContent = message.content
    if (stick) els.aiMessages.scrollTop = els.aiMessages.scrollHeight
    return
  }
  if (data.type === 'done') {
    finalizeAi()
    return
  }
  if (data.type === 'error') {
    if (data.message === '已停止生成') {
      finalizeAi('', { skipSummary: true })
      toast('已停止生成')
    } else {
      finalizeAi(data.message || 'AI 请求失败')
    }
  }
}

async function sendAi(
  input,
  { includeDocument = true, useKnowledge = state.aiUseKb, autoSummary = true } = {}
) {
  if (state.aiStreaming) return
  const content = String(input ?? els.aiInput.value ?? '').trim()
  if (!content) return
  if (!aiReady()) return

  msgSeq += 1
  state.aiMessages.push({ id: `m${msgSeq}`, role: 'user', content })
  msgSeq += 1
  const assistant = {
    id: `m${msgSeq}`,
    role: 'assistant',
    content: '',
    streaming: true,
    sources: []
  }
  state.aiMessages.push(assistant)
  els.aiInput.value = ''
  renderAiMessages()

  const requestId = `ai-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
  state.aiRequestId = requestId
  state.aiStreamingId = assistant.id
  state.aiStreaming = true
  state.aiSuppressSummary = !autoSummary
  updateAiSendButton()

  let knowledge = []
  if (useKnowledge) {
    els.aiKbStatus.textContent = '正在检索知识库…'
    try {
      const result = await window.api.retrieve(content, { limit: 6 })
      knowledge = Array.isArray(result?.chunks) ? result.chunks : []
    } catch {
      knowledge = []
    }
    if (!state.aiStreaming || state.aiRequestId !== requestId) return
    els.aiKbStatus.textContent = knowledge.length
      ? `已检索 ${knowledge.length} 段相关片段`
      : '知识库中未找到相关片段'
    assistant.sources = knowledge.map(({ path, title, heading }) => ({ path, title, heading }))
    renderAiMessages()
  }

  const history = state.aiMessages
    .filter((message) => message.content && !message.error)
    .slice(-12)
    .map((message) => ({ role: message.role, content: message.content }))
  const messages = [
    { role: 'system', content: buildSystemMessage(includeDocument, knowledge) },
    ...history
  ]

  try {
    const result = await window.api.aiChat({ id: requestId, messages })
    if (result && result.ok === false && state.aiStreaming) {
      finalizeAi(result.error || 'AI 请求失败')
    } else if (state.aiStreaming) {
      finalizeAi()
    }
  } catch (error) {
    if (state.aiStreaming) finalizeAi(errText(error))
  }
}

function runQuickAction(id) {
  const action = AI_QUICK_ACTIONS.find((item) => item.id === id)
  if (!action) return
  if (!state.currentPath) {
    toast('请先打开一篇文档', 'error')
    return
  }
  const selection = editor.getSelection()
  const selected = Boolean(selection.text.trim())
  const content = selected ? selection.text : editor.getContent()
  if (!content.trim()) {
    toast('当前文档还没有内容', 'error')
    return
  }
  toggleAi(true)
  sendAi(action.build(content, selected), {
    includeDocument: false,
    useKnowledge: false,
    autoSummary: false
  })
}

function localTimeLabel(date = new Date()) {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

function redactSecrets(text) {
  return String(text || '')
    .replace(/\bsk-[A-Za-z0-9._-]{8,}/g, 'sk-***')
    .replace(/\b(Bearer\s+)[A-Za-z0-9._-]{10,}/gi, '$1***')
    .replace(/\b(api[_-]?key\s*[:=]\s*)[A-Za-z0-9._-]{8,}/gi, '$1***')
}

async function saveAiSummaryToKb(summary, { question = '', sources = [] } = {}) {
  const now = new Date()
  const date = todayString(now)
  const time = localTimeLabel(now)
  const dir = resolvePath(state.root, '06-AI')
  const noteTitle = `AI 对话总结-${date}`
  const filePath = resolvePath(dir, `${noteTitle}.md`)
  const q = redactSecrets(String(question || '').replace(/\s+/g, ' ').trim())
  const heading = q ? `${time} · ${q.slice(0, 28)}${q.length > 28 ? '…' : ''}` : `${time} · 对话总结`
  const sourceTitles = [...new Set(sources.map((source) => source.title).filter(Boolean))]
  const sourceLine = sourceTitles.length
    ? `\n\n参考来源：${sourceTitles.map((title) => `[[${title}]]`).join('、')}`
    : ''
  const cleanSummary = redactSecrets(String(summary || '').trim())
  const section = `## ${heading}\n\n${q ? `> 提问：${q}\n\n` : ''}${cleanSummary}${sourceLine}\n`
  let content = ''
  let path = filePath
  try {
    const existing = await window.api.readFile(filePath)
    content = `${existing.content.trimEnd()}\n\n---\n\n${section}`
    await window.api.writeFile(filePath, content)
  } catch {
    content = `---\ntitle: "${noteTitle}"\ncreated: "${date}"\nupdated: "${date}"\ntags: [AI对话, 总结]\n---\n\n# ${noteTitle}\n\n${section}`
    const result = await window.api.createDoc(dir, noteTitle, content)
    path = result.path
  }
  if (state.currentPath === path) {
    state.savedContent = content
    state.dirty = false
    editor.setContent(content)
    els.docTitle.value = stripMdExtension(basename(path))
    updateStats(content)
    updatePreview()
  }
  await refreshTree()
  if (state.indexOpen) renderIndex()
  return path
}

async function summarizeAiConversation({ manual = false, exchange = null } = {}) {
  if (state.aiSummaryBusy) {
    if (manual) toast('正在总结中，请稍候')
    return
  }
  let transcript = ''
  let question = ''
  let sources = []
  if (exchange) {
    question = exchange.question || ''
    sources = exchange.sources || []
    transcript = `用户：${question}\n\nAI：${exchange.answer || ''}`
  } else {
    const messages = state.aiMessages.filter((message) => message.content && !message.error)
    if (!messages.length) {
      if (manual) toast('还没有可总结的对话内容')
      return
    }
    const lastUser = [...messages].reverse().find((message) => message.role === 'user')
    const lastAssistant = [...messages].reverse().find((message) => message.role === 'assistant')
    question = lastUser?.content || ''
    sources = lastAssistant?.sources || []
    transcript = messages
      .slice(-12)
      .map((message) => `${message.role === 'user' ? '用户' : 'AI'}：${message.content.trim()}`)
      .join('\n\n')
  }
  if (!transcript.trim()) return
  if (manual) {
    if (!aiReady()) return
  } else if (!aiConfigured()) {
    return
  }

  state.aiSummaryBusy = true
  const button = els.btnAiSummary
  const prevLabel = button ? button.innerHTML : ''
  if (button) {
    button.disabled = true
    button.innerHTML = `${icon('sparkles')}<span>总结中…</span>`
  }
  try {
    const requestId = `ai-sum-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    const result = await window.api.aiChat({
      id: requestId,
      messages: [
        {
          role: 'system',
          content: '你是知识库整理助手，负责把对话总结成简洁、可复用的知识笔记。'
        },
        {
          role: 'user',
          content: `请总结下面这轮对话，输出 3-5 条 Markdown 要点列表，涵盖问题结论、关键信息与可执行建议；不要输出标题、代码围栏或多余解释，控制在 250 字以内。\n\n<对话>\n${transcript}\n</对话>`
        }
      ]
    })
    if (!result || result.ok === false) throw new Error(result.error || 'AI 总结失败')
    const summary = String(result.text || '').trim()
    if (!summary) throw new Error('AI 没有返回总结内容')
    const path = await saveAiSummaryToKb(summary, { question, sources })
    toast(manual ? '已总结并存入知识库' : '已自动总结并存入知识库', 'success', {
      label: '打开笔记',
      onClick: () => openDoc(path)
    })
  } catch (error) {
    toast(`${manual ? '总结失败' : '自动总结失败'}：${errText(error)}`, 'error')
  } finally {
    state.aiSummaryBusy = false
    if (button) {
      button.disabled = false
      button.innerHTML = prevLabel || `${icon('sparkles')}<span>总结存入</span>`
    }
  }
}

function renderAiQuick() {
  els.aiQuick.innerHTML = AI_QUICK_ACTIONS.map(
    (action) => `<button class="ai-chip" data-action="${action.id}">${escapeHtml(action.label)}</button>`
  ).join('')
}

/* --------------------------------- 设置 --------------------------------- */

function detectPreset(baseUrl) {
  const preset = AI_PRESETS.find((item) => item.baseUrl && item.baseUrl === baseUrl)
  return preset ? preset.id : 'custom'
}

function openSettings(focus = '') {
  const ai = state.config?.ai || {}
  let chosenTheme = state.theme
  const presetOptions = AI_PRESETS.map(
    (preset) =>
      `<option value="${preset.id}" ${preset.id === detectPreset(ai.baseUrl) ? 'selected' : ''}>${
        preset.name
      }</option>`
  ).join('')

  const body = `
    <div class="modal-section">
      <div class="modal-section-title">${icon('folder-open')} 知识库存储目录</div>
      <div class="path-box"><span>${escapeHtml(state.config?.root || '')}</span></div>
      <div style="display:flex;gap:8px">
        <button class="ghost-btn small" data-pick-root>更改目录</button>
        <button class="ghost-btn small" data-open-root>在文件管理器中打开</button>
      </div>
      <div class="hint">所有文档以 .md 文件保存在该目录，随时可以用其他编辑器打开，也可以整体迁移或备份。</div>
    </div>

    <div class="modal-section">
      <div class="modal-section-title">${icon('sparkles')} AI 大模型</div>
      <div class="field">
        <label>接口预设</label>
        <select id="setPreset">${presetOptions}</select>
      </div>
      <div class="field">
        <label>接口地址（Base URL）</label>
        <input id="setBaseUrl" type="text" value="${escapeHtml(ai.baseUrl || '')}" placeholder="https://api.deepseek.com/v1">
        <div class="hint">兼容 OpenAI Chat Completions 协议，支持 DeepSeek、OpenAI、Moonshot、智谱、通义千问与本地 Ollama。</div>
      </div>
      <div class="row-2">
        <div class="field">
          <label>API Key</label>
          <input id="setApiKey" type="password" value="${escapeHtml(ai.apiKey || '')}" placeholder="sk-..." autocomplete="off">
        </div>
        <div class="field">
          <label>模型名称</label>
          <input id="setModel" type="text" value="${escapeHtml(ai.model || '')}" placeholder="deepseek-chat">
        </div>
      </div>
      <div class="field">
        <label>温度（越高越有创意）<span id="tempValue">${ai.temperature ?? 0.7}</span></label>
        <input id="setTemp" type="range" min="0" max="1.5" step="0.1" value="${ai.temperature ?? 0.7}" style="width:100%">
      </div>
      <div style="display:flex;align-items:center;gap:10px">
        <button class="ghost-btn small" data-test>测试连接</button>
        <span class="test-status" id="testStatus">尚未测试</span>
      </div>
      <div class="hint">API Key 仅保存在本机（不在知识库内，不会上传到任何第三方服务）；此处留空时，会自动读取 <code>~/.lingxi/secrets.env</code> 中的 <code>LINGXI_AI_API_KEY</code>。</div>
    </div>

    <div class="modal-section">
      <div class="modal-section-title">${icon('moon')} 外观</div>
      <div class="row-2">
        <button class="ghost-btn theme-choice ${chosenTheme === 'light' ? 'active' : ''}" data-theme-choice="light">浅色主题</button>
        <button class="ghost-btn theme-choice ${chosenTheme === 'dark' ? 'active' : ''}" data-theme-choice="dark">深色主题</button>
      </div>
    </div>

    <div class="modal-section">
      <div class="modal-section-title">${icon('plug')} IDE / AI 工具接入</div>
      <div class="hint">内置 MCP Server、命令行工具与本地 HTTP API，让 Claude Code、Cursor、VS Code、Codex、Claude Desktop 等直接检索和整理你的知识库；也可以一键生成 AGENTS.md 协作规范。</div>
      <div style="display:flex;gap:8px;margin-top:10px">
        <button class="ghost-btn small" data-open-bridge>${icon('plug')}打开接入面板</button>
      </div>
    </div>
  `

  const modal = openModal({
    title: '设置',
    iconName: 'settings',
    width: 'wide',
    body,
    footer: `<span class="spacer"></span><button class="ghost-btn" data-cancel>取消</button><button class="primary-btn" data-save>保存设置</button>`
  })

  const baseUrlInput = modal.querySelector('#setBaseUrl')
  const modelInput = modal.querySelector('#setModel')
  const apiKeyInput = modal.querySelector('#setApiKey')
  const presetSelect = modal.querySelector('#setPreset')
  const tempInput = modal.querySelector('#setTemp')
  const tempValue = modal.querySelector('#tempValue')
  const testStatus = modal.querySelector('#testStatus')

  presetSelect.onchange = () => {
    const preset = AI_PRESETS.find((item) => item.id === presetSelect.value)
    if (!preset || preset.id === 'custom') return
    baseUrlInput.value = preset.baseUrl
    modelInput.value = preset.model
  }

  tempInput.oninput = () => {
    tempValue.textContent = tempInput.value
  }

  modal.querySelectorAll('[data-theme-choice]').forEach((button) => {
    button.onclick = () => {
      chosenTheme = button.dataset.themeChoice
      modal.querySelectorAll('[data-theme-choice]').forEach((item) => {
        item.classList.toggle('active', item === button)
      })
    }
  })

  modal.querySelector('[data-open-root]').onclick = () => window.api.openPath(state.root)

  modal.querySelector('[data-open-bridge]').onclick = () => {
    closeModal()
    openBridgeModal()
  }

  modal.querySelector('[data-pick-root]').onclick = async () => {
    const config = await window.api.chooseRoot()
    if (!config) return
    cancelSave()
    state.config = config
    state.root = config.root
    state.kbs = config.kbs || state.kbs
    state.tree = []
    state.expanded.clear()
    persistExpanded()
    state.selectedDir = config.root
    state.indexPath = config.root
    state.tagFilter = ''
    state.currentPath = null
    closeModal()
    resetIndex()
    closeDoc()
    await refreshTree()
    await refreshIndex()
    applyTheme(config.theme || state.theme)
    renderRecents()
    toast('已切换知识库')
  }

  modal.querySelector('[data-test]').onclick = async () => {
    testStatus.className = 'test-status'
    testStatus.textContent = '正在测试…'
    try {
      await window.api.setConfig({
        ai: {
          baseUrl: baseUrlInput.value.trim(),
          apiKey: apiKeyInput.value.trim(),
          model: modelInput.value.trim(),
          temperature: Number(tempInput.value)
        }
      })
      const result = await window.api.aiTest()
      testStatus.className = 'test-status ok'
      testStatus.textContent = `连接成功${result.text ? `：${result.text.slice(0, 24)}` : ''}`
    } catch (error) {
      testStatus.className = 'test-status err'
      testStatus.textContent = errText(error).slice(0, 120)
    }
  }

  modal.querySelector('[data-cancel]').onclick = () => closeModal()

  modal.querySelector('[data-save]').onclick = async () => {
    try {
      state.config = await window.api.setConfig({
        theme: chosenTheme,
        ai: {
          baseUrl: baseUrlInput.value.trim(),
          apiKey: apiKeyInput.value.trim(),
          model: modelInput.value.trim(),
          temperature: Number(tempInput.value)
        }
      })
      applyTheme(chosenTheme)
      closeModal()
      toast('设置已保存')
      updateAiContext()
    } catch (error) {
      toast(errText(error), 'error')
    }
  }

  if (focus === 'ai') {
    setTimeout(() => {
      baseUrlInput.focus()
      baseUrlInput.select()
    }, 60)
  }
}

/* --------------------------------- 导出 --------------------------------- */

function openExportModal() {
  const total = countDocs(state.tree)
  const body = `
    <div class="export-list">
      <button class="export-option" data-export="html">
        <span class="export-icon">${icon('code')}</span>
        <div>
          <h3>HTML 合集（推荐）</h3>
          <p>把全部文档合并为一个可直接分享的 HTML 文件，图片自动内嵌，带目录与打印样式。</p>
        </div>
      </button>
      <button class="export-option" data-export="markdown">
        <span class="export-icon">${icon('file-text')}</span>
        <div>
          <h3>Markdown 合集</h3>
          <p>合并为一个 Markdown 文件，保留原文格式，本地图片转为内嵌数据，便于二次编辑。</p>
        </div>
      </button>
      <button class="export-option" data-export="ai">
        <span class="export-icon">${icon('sparkles')}</span>
        <div>
          <h3>AI 阅读包（给其他 AI 使用）</h3>
          <p>包含目录索引、阅读说明与全部文档的单文件 Markdown，适合上传或粘贴给 ChatGPT、Claude 等其他 AI 阅读。</p>
        </div>
      </button>
      <button class="export-option" data-export="zip">
        <span class="export-icon">${icon('download')}</span>
        <div>
          <h3>完整知识库压缩包</h3>
          <p>将当前知识库目录（含图片与附件）原样打包为 ZIP，适合备份或迁移到其他设备。</p>
        </div>
      </button>
    </div>
    <div class="export-hint">当前知识库共 ${total} 篇文档 · ${escapeHtml(state.root)}</div>
    <div class="export-copy-row">
      <button class="ghost-btn small" data-copy-ai>${icon('copy')}复制 AI 阅读包到剪贴板</button>
      <span class="hint-inline">无需保存文件，直接粘贴给其他 AI</span>
    </div>
  `
  const modal = openModal({
    title: '导出知识库',
    iconName: 'download',
    width: 'wide',
    body,
    footer: `<span class="spacer"></span><button class="ghost-btn" data-cancel>关闭</button>`
  })
  modal.querySelector('[data-cancel]').onclick = () => closeModal()
  modal.querySelectorAll('[data-export]').forEach((button) => {
    button.onclick = () => exportAs(button.dataset.export)
  })
  const copyAiBtn = modal.querySelector('[data-copy-ai]')
  if (copyAiBtn) copyAiBtn.onclick = () => copyAiBundle(copyAiBtn)
}

async function copyAiBundle(button) {
  if (button) button.disabled = true
  try {
    if (state.currentPath && state.dirty) await saveDoc()
    await refreshTree()
    const name = basename(state.root) || '知识库'
    const markdown = await buildAiBundle(state.tree, name)
    await navigator.clipboard.writeText(markdown)
    toast(`已复制 AI 阅读包（共 ${countDocs(state.tree)} 篇文档），可直接粘贴给其他 AI`)
  } catch (error) {
    toast(`复制失败：${errText(error)}`, 'error')
  } finally {
    if (button) button.disabled = false
  }
}

async function exportAs(type) {
  closeModal()
  if (state.currentPath && state.dirty) await saveDoc()
  await refreshTree()
  const name = basename(state.root) || '知识库'
  try {
    if (type === 'zip') {
      toast('正在打包知识库…')
      const result = await window.api.exportZip()
      if (!result) return
      toast('ZIP 已导出', 'success', {
        label: '打开所在位置',
        onClick: () => window.api.showItem(result.path)
      })
      return
    }

    if (type === 'html') {
      const filePath = await window.api.saveDialog({
        defaultName: `${name}-合集.html`,
        type: 'html'
      })
      if (!filePath) return
      toast('正在生成 HTML 合集…')
      const html = await buildHtmlBundle(state.tree, name)
      await window.api.writePath(filePath, html)
      toast('HTML 合集已导出', 'success', {
        label: '打开文件',
        onClick: () => window.api.openPath(filePath)
      })
      return
    }

    if (type === 'markdown') {
      const filePath = await window.api.saveDialog({
        defaultName: `${name}-合集.md`,
        type: 'markdown'
      })
      if (!filePath) return
      toast('正在生成 Markdown 合集…')
      const markdown = await buildMarkdownBundle(state.tree, name)
      await window.api.writePath(filePath, markdown)
      toast('Markdown 合集已导出', 'success', {
        label: '打开文件',
        onClick: () => window.api.openPath(filePath)
      })
      return
    }

    if (type === 'ai') {
      const filePath = await window.api.saveDialog({
        defaultName: `${name}-AI阅读包.md`,
        type: 'markdown'
      })
      if (!filePath) return
      toast('正在生成 AI 阅读包…')
      const markdown = await buildAiBundle(state.tree, name)
      await window.api.writePath(filePath, markdown)
      toast('AI 阅读包已导出', 'success', {
        label: '打开文件',
        onClick: () => window.api.openPath(filePath)
      })
    }
  } catch (error) {
    toast(`导出失败：${errText(error)}`, 'error')
  }
}

/* --------------------------------- 图片 --------------------------------- */

async function handleImageFile(file, position) {
  if (!state.currentPath) {
    toast('请先打开一篇文档再插入图片', 'error')
    return
  }
  try {
    const dataUrl = await blobToDataUrl(file)
    const result = await window.api.saveAsset({
      docPath: state.currentPath,
      dataUrl,
      fileName: file.name || 'image'
    })
    editor.insertText(`${result.markdown}\n`, position)
    toast('图片已保存到 .assets 目录')
  } catch (error) {
    toast(`图片保存失败：${errText(error)}`, 'error')
  }
}

async function handlePastedImageSrc(src, position) {
  if (!state.currentPath) {
    toast('请先打开一篇文档再插入图片', 'error')
    return
  }
  if (/^https?:\/\//i.test(src)) {
    editor.insertText(`![](${src})\n`, position)
    return
  }
  try {
    const result = await window.api.saveAsset({
      docPath: state.currentPath,
      dataUrl: src,
      fileName: 'image'
    })
    editor.insertText(`${result.markdown}\n`, position)
    toast('图片已保存到 .assets 目录')
  } catch (error) {
    toast(`图片保存失败：${errText(error)}`, 'error')
  }
}

const HL_SWATCH = {
  yellow: '#f7d774',
  green: '#7fce9b',
  blue: '#7fb6ef',
  pink: '#f0a6c0',
  purple: '#b9a3ea',
  gray: '#b6bfcc',
  none: 'transparent'
}

const HIGHLIGHT_COLORS = [
  { color: 'yellow', label: '黄色高亮' },
  { color: 'green', label: '绿色高亮' },
  { color: 'blue', label: '蓝色高亮' },
  { color: 'pink', label: '粉色高亮' },
  { color: 'purple', label: '紫色高亮' },
  { color: 'gray', label: '灰色高亮' },
  { separator: true },
  { color: 'none', label: '移除高亮块' }
]

function applyHighlightBlock(color) {
  if (!state.currentPath) {
    toast('请先打开一篇文档', 'error')
    return
  }
  editor.toggleHighlightBlock(color)
}

/* ------------------------------- 最近编辑列表 ------------------------------- */

function renderRecents() {
  const items = (state.recentDocs || [])
    .filter((item) => item && item.path && isPathInside(item.path, state.root))
    .slice(0, 6)
  const isRoot = (state.indexPath || state.root) === state.root
  els.indexRecentSection.classList.toggle('hidden', !items.length || !isRoot)
  els.indexRecentList.innerHTML = items
    .map((item) =>
      indexRow({
        type: 'file',
        path: item.path,
        name: item.title || basename(item.path),
        meta: formatTime(item.at)
      })
    )
    .join('')
}

/* --------------------------------- 事件绑定 -------------------------------- */

function setupEvents() {
  $('#btnNewDoc').onclick = () => createDocIn(currentTargetDir())
  $('#btnEmptyNew').onclick = () => createDocIn(state.root)
  $('#btnNewFolder').onclick = () => createFolderIn(currentTargetDir())
  $('#btnRefresh').onclick = async () => {
    await refreshTree()
    toast('目录已刷新')
  }
  $('#btnHome').onclick = () => showKbList()
  $('#btnCollapseSidebar').onclick = () => applySidebarCollapsed(true)
  $('#btnExpandSidebar').onclick = () => applySidebarCollapsed(false)
  $('#indexNewDoc').onclick = () => createDocIn(state.indexPath || state.root)
  $('#indexNewFolder').onclick = () => createFolderIn(state.indexPath || state.root)
  $('#indexEmptyNew').onclick = () => createDocIn(state.indexPath || state.root)
  $('#indexOpenFolder').onclick = () => window.api.openPath(state.indexPath || state.root)
  $('#indexStructure').onclick = () => openStructureModal()
  $('#kbAdd').onclick = addKnowledgeBase
  $('#kbAi').onclick = () => toggleAi(true)
  els.kbListView.addEventListener('click', (event) => {
    const removeBtn = event.target.closest('[data-kb-remove]')
    if (removeBtn) {
      event.stopPropagation()
      removeKnowledgeBase(removeBtn.dataset.kbRemove)
      return
    }
    const row = event.target.closest('[data-kb-path]')
    if (row) enterKb(row.dataset.kbPath)
  })
  els.kbSideList.addEventListener('click', (event) => {
    const item = event.target.closest('[data-kb-side]')
    if (item) enterKb(item.dataset.kbSide)
  })
  els.indexView.addEventListener('click', (event) => {
    const dir = event.target.closest('[data-index-dir]')
    if (dir) {
      showIndex(dir.dataset.indexDir)
      return
    }
    const file = event.target.closest('[data-index-file]')
    if (file) openDoc(file.dataset.indexFile)
  })
  els.breadcrumb.addEventListener('click', (event) => {
    if (event.target.closest('[data-crumb-kb]')) {
      showKbList()
      return
    }
    const crumb = event.target.closest('[data-crumb-path]')
    if (crumb) showIndex(crumb.dataset.crumbPath)
  })
  $('#btnSwitchKb').onclick = showKbList
  $('#btnOpenRoot').onclick = () => window.api.openPath(state.root)
  $('#btnSettings').onclick = () => openSettings()
  $('#btnExport').onclick = () => openExportModal()
  $('#btnFormat').onclick = () => runFormat()
  $('#btnHighlight').onclick = (event) => {
    event.stopPropagation()
    const rect = event.currentTarget.getBoundingClientRect()
    const items = HIGHLIGHT_COLORS.map((item) =>
      item.separator
        ? item
        : { label: item.label, color: HL_SWATCH[item.color], onClick: () => applyHighlightBlock(item.color) }
    )
    showContextMenu(rect.right - 190, rect.bottom + 6, items)
  }
  $('#btnAi').onclick = () => toggleAi()
  $('#btnAiClose').onclick = () => toggleAi(false)
  $('#btnAiSettings').onclick = () => openSettings('ai')
  $('#btnTheme').onclick = () => toggleTheme()
  $('#btnInfo').onclick = () => toggleInfo()
  $('#btnInfoClose').onclick = () => toggleInfo(false)
  $('#btnGraph').onclick = () => openGraphModal()
  $('#btnBridge').onclick = () => openBridgeModal()

  if (els.sideTabs) {
    els.sideTabs.addEventListener('click', (event) => {
      const tab = event.target.closest('[data-side-tab]')
      if (tab) setSidebarView(tab.dataset.sideTab)
    })
  }

  if (els.tagsPanel) {
    els.tagsPanel.addEventListener('click', (event) => {
      const tagButton = event.target.closest('[data-tag]')
      if (tagButton) {
        const tag = tagButton.dataset.tag || ''
        state.tagFilter = state.tagFilter === tag ? '' : tag
        renderTagsPanel()
        return
      }
      const noteButton = event.target.closest('[data-tag-note]')
      if (noteButton) openDoc(noteButton.dataset.tagNote)
    })
  }

  if (els.infoTabs) {
    els.infoTabs.addEventListener('click', (event) => {
      const tab = event.target.closest('[data-info-tab]')
      if (tab) setInfoTab(tab.dataset.infoTab)
    })
  }

  if (els.infoBody) {
    els.infoBody.addEventListener('click', (event) => {
      const outlineButton = event.target.closest('[data-outline-line]')
      if (outlineButton) {
        const line = Number(outlineButton.dataset.outlineLine) || 0
        const text = outlineButton.dataset.outlineText || ''
        if (line) editor.setCursorLine(line)
        scrollPreviewToHeading(text)
        return
      }
      const wikiButton = event.target.closest('[data-open-wiki]')
      if (wikiButton) {
        openWikiTarget(wikiButton.dataset.openWiki || '', wikiButton.dataset.openHeading || '')
        return
      }
      const pathButton = event.target.closest('[data-open-path]')
      if (pathButton) {
        const line = Number(pathButton.dataset.openLine) || 0
        openDoc(pathButton.dataset.openPath, { line })
        return
      }
      const tagButton = event.target.closest('[data-filter-tag]')
      if (tagButton) applyTagFilter(tagButton.dataset.filterTag || '')
    })
  }

  if (els.quickSwitcher && els.quickInput && els.quickList) {
    els.quickInput.addEventListener('input', () => {
      state.quickActive = 0
      renderQuickList(els.quickInput.value)
    })
    els.quickInput.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        if (!state.quickResults.length) return
        state.quickActive = (state.quickActive + 1) % state.quickResults.length
        updateQuickActive()
      } else if (event.key === 'ArrowUp') {
        event.preventDefault()
        if (!state.quickResults.length) return
        state.quickActive =
          (state.quickActive - 1 + state.quickResults.length) % state.quickResults.length
        updateQuickActive()
      } else if (event.key === 'Enter') {
        event.preventDefault()
        openQuickResult(state.quickActive)
      } else if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        closeQuickSwitcher()
      }
    })
    els.quickSwitcher.addEventListener('mousedown', (event) => {
      if (event.target === els.quickSwitcher) closeQuickSwitcher()
    })
    els.quickList.addEventListener('click', (event) => {
      const item = event.target.closest('[data-quick-index]')
      if (item) openQuickResult(Number(item.dataset.quickIndex))
    })
    els.quickList.addEventListener('mousemove', (event) => {
      const item = event.target.closest('[data-quick-index]')
      if (!item) return
      const index = Number(item.dataset.quickIndex)
      if (index !== state.quickActive) {
        state.quickActive = index
        updateQuickActive()
      }
    })
  }

  $('#btnMore').onclick = (event) => {
    event.stopPropagation()
    const rect = event.currentTarget.getBoundingClientRect()
    const commonItems = [
      { label: '从模板新建', icon: 'layout-template', onClick: () => openTemplateModal() },
      { label: '打开今日日记', icon: 'calendar', shortcut: '⌘⇧D', onClick: () => openDaily() },
      { separator: true },
      { label: '关系图谱', icon: 'network', shortcut: '⌘G', onClick: () => openGraphModal() },
      { label: '大纲 / 双链', icon: 'panel-right', shortcut: '⌘⇧I', onClick: () => toggleInfo() },
      { label: '推荐目录结构', icon: 'folder', onClick: () => openStructureModal() },
      { label: 'IDE / AI 接入', icon: 'plug', onClick: () => openBridgeModal() },
      { separator: true }
    ]
    const items = state.currentPath
      ? [
          { label: '重命名文档', icon: 'edit', onClick: () => renameNode(state.currentPath, state.currentTitle, false) },
          { label: '在文件夹中显示', icon: 'folder-open', onClick: () => window.api.showItem(state.currentPath) },
          { separator: true },
          { label: '删除文档', icon: 'trash', danger: true, onClick: () => deleteNode(state.currentPath, state.currentTitle, false) },
          { separator: true },
          ...commonItems,
          { label: '设置', icon: 'settings', onClick: () => openSettings() }
        ]
      : [
          { label: '新建文档', icon: 'file-plus', onClick: () => createDocIn(currentTargetDir()) },
          { label: '新建文件夹', icon: 'folder-plus', onClick: () => createFolderIn(currentTargetDir()) },
          { separator: true },
          ...commonItems,
          { label: '设置', icon: 'settings', onClick: () => openSettings() }
        ]
    showContextMenu(rect.right - 190, rect.bottom + 6, items)
  }

  $('#btnAiSend').onclick = () => {
    if (state.aiStreaming) {
      window.api.aiAbort(state.aiRequestId)
    } else {
      sendAi()
    }
  }

  els.aiInput.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault()
      if (!state.aiStreaming) sendAi()
    }
  })

  if (els.aiUseKb) {
    els.aiUseKb.checked = state.aiUseKb
    els.aiUseKb.onchange = () => {
      state.aiUseKb = els.aiUseKb.checked
      localStorage.setItem('moji:useKb', state.aiUseKb ? '1' : '0')
      els.aiKbStatus.textContent = ''
      updateAiContext()
    }
  }

  if (els.aiAutoSummary) {
    els.aiAutoSummary.checked = state.aiAutoSummary
    els.aiAutoSummary.onchange = () => {
      state.aiAutoSummary = els.aiAutoSummary.checked
      localStorage.setItem('moji:aiAutoSummary', state.aiAutoSummary ? '1' : '0')
      toast(state.aiAutoSummary ? '已开启：每轮对话自动总结存入知识库 06-AI/' : '已关闭自动总结')
    }
  }

  if (els.btnAiSummary) {
    els.btnAiSummary.onclick = () => summarizeAiConversation({ manual: true })
  }

  els.aiQuick.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-action]')
    if (chip) runQuickAction(chip.dataset.action)
  })

  els.aiMessages.addEventListener('click', async (event) => {
    const sourceButton = event.target.closest('[data-source-path]')
    if (sourceButton) {
      try {
        await openDoc(sourceButton.dataset.sourcePath)
      } catch (error) {
        toast(errText(error), 'error')
      }
      return
    }
    const insertButton = event.target.closest('[data-insert]')
    if (insertButton) {
      const message = findAiMessage(insertButton.dataset.insert)
      if (!message) return
      if (!state.currentPath) {
        toast('请先打开一篇文档', 'error')
        return
      }
      editor.insertText(`${message.content.trim()}\n`)
      toast('已插入到光标位置')
      return
    }
    const copyButton = event.target.closest('[data-copy]')
    if (copyButton) {
      const message = findAiMessage(copyButton.dataset.copy)
      if (!message) return
      try {
        await navigator.clipboard.writeText(message.content)
        toast('已复制到剪贴板')
      } catch {
        toast('复制失败', 'error')
      }
    }
  })

  els.viewToggle.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-mode]')
    if (button) setViewMode(button.dataset.mode)
  })

  els.docTitle.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      els.docTitle.blur()
    }
  })
  els.docTitle.addEventListener('blur', () => commitTitle())

  els.fileTree.addEventListener('click', (event) => {
    const actionButton = event.target.closest('[data-action="new-doc"]')
    if (actionButton) {
      event.stopPropagation()
      createDocIn(actionButton.dataset.path)
      return
    }
    const row = event.target.closest('.tree-row')
    if (!row) return
    const path = row.dataset.path
    if (row.dataset.type === 'dir') {
      state.selectedDir = path
      if (event.target.closest('.tree-twisty')) {
        toggleExpand(path)
        return
      }
      showIndex(path)
      return
    }
    openDoc(path)
  })

  els.fileTree.addEventListener('contextmenu', (event) => {
    const row = event.target.closest('.tree-row')
    if (!row) return
    event.preventDefault()
    const path = row.dataset.path
    const type = row.dataset.type
    if (type === 'dir') {
      const name = basename(path)
      showContextMenu(event.clientX, event.clientY, [
        { label: '新建文档', icon: 'file-plus', onClick: () => createDocIn(path) },
        { label: '新建文件夹', icon: 'folder-plus', onClick: () => createFolderIn(path) },
        { separator: true },
        { label: '重命名', icon: 'edit', onClick: () => renameNode(path, name, true) },
        { label: '在文件管理器中显示', icon: 'folder-open', onClick: () => window.api.showItem(path) },
        { separator: true },
        { label: '删除文件夹', icon: 'trash', danger: true, onClick: () => deleteNode(path, name, true) }
      ])
    } else {
      const title = stripMdExtension(basename(path))
      showContextMenu(event.clientX, event.clientY, [
        { label: '打开', icon: 'file-text', onClick: () => openDoc(path) },
        { label: '重命名', icon: 'edit', onClick: () => renameNode(path, title, false) },
        { label: '在文件管理器中显示', icon: 'folder-open', onClick: () => window.api.showItem(path) },
        { separator: true },
        { label: '删除文档', icon: 'trash', danger: true, onClick: () => deleteNode(path, title, false) }
      ])
    }
  })

  els.searchInput.addEventListener('input', () => {
    state.searchQuery = els.searchInput.value.trim()
    els.searchClear.classList.toggle('hidden', !state.searchQuery)
    renderTree()
    clearTimeout(searchTimer)
    if (!state.searchQuery) {
      searchSeq += 1
      els.searchPanel.classList.add('hidden')
      return
    }
    searchTimer = setTimeout(() => runFullTextSearch(state.searchQuery), 300)
  })

  els.searchClear.onclick = () => {
    els.searchInput.value = ''
    els.searchInput.dispatchEvent(new Event('input'))
    els.searchInput.focus()
  }

  els.searchResults.addEventListener('click', (event) => {
    const item = event.target.closest('[data-path]')
    if (item) openDoc(item.dataset.path, { line: Number(item.dataset.line) || 0 })
  })

  els.preview.addEventListener('click', async (event) => {
    const copyButton = event.target.closest('[data-code-copy]')
    if (copyButton) {
      const code = copyButton.closest('.code-block')?.querySelector('code')?.textContent || ''
      try {
        await navigator.clipboard.writeText(code)
        copyButton.textContent = '已复制'
        setTimeout(() => {
          copyButton.textContent = '复制'
        }, 1500)
      } catch {
        toast('复制失败', 'error')
      }
      return
    }
    const tagButton = event.target.closest('[data-filter-tag]')
    if (tagButton) {
      event.preventDefault()
      applyTagFilter(tagButton.dataset.filterTag || '')
      return
    }
    const openPathButton = event.target.closest('[data-open-path]')
    if (openPathButton) {
      event.preventDefault()
      const openLine = Number(openPathButton.dataset.openLine) || 0
      openDoc(openPathButton.dataset.openPath, { line: openLine })
      return
    }
    const wikiLink = event.target.closest('[data-wiki-target]')
    if (wikiLink) {
      event.preventDefault()
      openWikiTarget(wikiLink.dataset.wikiTarget || '', wikiLink.dataset.wikiHeading || '')
      return
    }
    const embed = event.target.closest('[data-wiki-embed]')
    if (embed && !event.target.closest('a, button')) {
      const target = embed.dataset.wikiEmbed || ''
      if (target) {
        openWikiTarget(target, '')
        return
      }
    }
    const link = event.target.closest('a')
    if (!link) return
    if (link.classList.contains('wiki-link')) {
      event.preventDefault()
      return
    }
    const href = link.getAttribute('href') || ''
    if (/^https?:/i.test(href)) {
      event.preventDefault()
      window.api.openExternal(href)
      return
    }
    if (href.startsWith('#') || href.startsWith('mailto:')) return
    const clean = href.split('#')[0]
    if (!state.currentPath || !clean) return
    const abs = resolvePath(dirname(state.currentPath), clean)
    if (/\.(md|markdown)$/i.test(abs)) {
      event.preventDefault()
      openDoc(abs)
    }
  })

  document.addEventListener('click', (event) => {
    if (!els.contextMenu.classList.contains('hidden') && !els.contextMenu.contains(event.target)) {
      hideContextMenu()
    }
  })

  document.addEventListener('keydown', (event) => {
    const mod = event.metaKey || event.ctrlKey
    if (event.key === 'Escape') {
      if (state.quickOpen) {
        event.preventDefault()
        closeQuickSwitcher()
        return
      }
      if (!els.contextMenu.classList.contains('hidden')) {
        hideContextMenu()
        return
      }
      if (modalState) closeModal()
      return
    }
    if (!mod) return
    const key = event.key.toLowerCase()
    if (key === 's') {
      event.preventDefault()
      saveDoc()
    } else if (key === 'n') {
      event.preventDefault()
      createDocIn(currentTargetDir())
    } else if (key === 'k') {
      event.preventDefault()
      els.searchInput.focus()
      els.searchInput.select()
    } else if (key === ',') {
      event.preventDefault()
      openSettings()
    } else if (key === 'l' && event.shiftKey) {
      event.preventDefault()
      runFormat()
    } else if (key === 'd' && event.shiftKey) {
      event.preventDefault()
      openDaily()
    } else if (key === 'i' && event.shiftKey) {
      event.preventDefault()
      toggleInfo()
    } else if (key === 'p' && event.shiftKey) {
      event.preventDefault()
      togglePreview()
    } else if (key === 'p' && !event.shiftKey && !event.altKey) {
      event.preventDefault()
      openQuickSwitcher()
    } else if (key === 'o' && !event.shiftKey && !event.altKey) {
      if (state.currentPath || state.kbListOpen) {
        event.preventDefault()
        openQuickSwitcher()
      }
    } else if (key === 'g' && !event.shiftKey && !event.altKey) {
      event.preventDefault()
      openGraphModal()
    }
  })

  window.addEventListener('blur', () => {
    if (state.dirty) saveDoc()
  })

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && state.dirty) saveDoc()
  })

  window.addEventListener('resize', hideContextMenu)
  window.addEventListener('scroll', hideContextMenu, true)
}

function runFormat() {
  if (!state.currentPath) {
    toast('请先打开一篇文档', 'error')
    return
  }
  const before = editor.getContent()
  const after = formatMarkdown(before)
  if (after === before) {
    toast('当前排版已经很规范')
    return
  }
  editor.replaceContent(after)
  toast('已自动排版')
}

/* --------------------------------- 启动 --------------------------------- */

async function boot() {
  mountIcons()
  applySplit()
  applySidebarCollapsed(state.sidebarCollapsed)
  setupEvents()
  setupResizer()
  applyTheme(state.theme)
  setViewMode(state.viewMode, { persist: false })
  setSidebarView(state.sidebarView)
  renderAiQuick()
  renderAiMessages()
  renderRecents()

  editor = createEditor({
    parent: els.editor,
    onChange: handleContentChange,
    onPasteImage: handleImageFile,
    onPasteImageSrc: handlePastedImageSrc,
    onDropImage: handleImageFile,
    onSave: saveDoc,
    onFormat: runFormat,
    onTogglePreview: togglePreview,
    getWikiTargets: () => state.index.notes || []
  })
  toggleInfo(state.infoOpen)

  try {
    state.config = await window.api.getConfig()
    state.kbs = state.config.kbs || []
    state.root = state.config.root || state.root
    const info = await window.api.info()
    state.platform = info.platform
    document.body.classList.toggle('platform-darwin', info.platform === 'darwin')
    applyTheme(state.config.theme || state.theme)
    await refreshTree()
    await refreshIndex()
    renderRecents()
    window.api.onAiEvent(handleAiEvent)
    showKbList()
  } catch (error) {
    toast(errText(error), 'error')
    showKbList()
  }
}

boot()
