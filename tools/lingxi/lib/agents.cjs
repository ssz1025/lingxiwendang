'use strict'

const fsp = require('node:fs/promises')
const path = require('node:path')
const config = require('./config.cjs')
const kbLib = require('./kb.cjs')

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

function buildAgentsDoc(options = {}) {
  const root = options.root || config.resolveKb()
  const kbName = options.kbName || path.basename(root) || '灵犀知识库'
  const launcher = options.launcher || config.launcherPath()
  const mcpCmd = `${launcher} mcp --kb "${root}"`
  const cliCmd = `${launcher}`
  const httpCmd = `${launcher} serve --kb "${root}" --port 3789`
  const structureRows = RECOMMENDED_STRUCTURE.map((item) => `| \`${item.name}/\` | ${item.desc} |`).join('\n')

  return `# AGENTS.md · ${kbName}

> 本文件由 **灵犀文档** 生成，用于约束和引导所有 AI 编程助手 / Agent 正确读写这个本地个人知识库。
> 任何支持 \`AGENTS.md\` 的工具（Claude Code、Codex、Cursor、OpenCode、Windsurf 等）都可以直接读取本文件。

## 1. 知识库概览

- 知识库名称：${kbName}
- 本地根目录：\`${root}\`
- 数据格式：纯 Markdown 文件（\`.md\`），无专有数据库。所有内容都可以被任意文本编辑器读写。
- 附件位置：笔记同级的 \`.assets/\` 目录，或 \`03-Resources/\`。
- 直接读写文件是**最可靠**的方式；需要检索、反向链接、图谱或写入时，优先使用下方工具。

## 2. 目录约定

| 目录 | 用途 |
| --- | --- |
${structureRows}
| \`Dashboard.md\` | 知识库导航入口 |
| \`AGENTS.md\` | 本协作规范（由灵犀文档生成） |
| \`AI-INDEX.md\` | 全库文档索引（由灵犀文档生成，供其他 AI 快速浏览内容） |

新建笔记默认放到 \`00-Inbox/\`，除非用户明确指定其他目录。不要随意移动、重命名或删除用户已有文件。
AI 对话总结默认保存在 \`06-AI/AI 对话总结-YYYY-MM-DD.md\`。

## 3. 笔记规范

### Frontmatter（属性）

推荐在笔记顶部使用 YAML frontmatter：

\`\`\`yaml
---
title: "笔记标题"
created: "2026-01-01"
updated: "2026-01-01"
tags: [领域/知识管理, 类型/笔记]
status: active
aliases: [别名1, 别名2]
---
\`\`\`

- \`tags\` 支持 \`/\` 嵌套（如 \`领域/知识管理\`），也可以使用正文内联标签 \`#标签\`。
- 保持已有字段名不变，避免破坏检索和其他工具。
- 日期统一使用 \`YYYY-MM-DD\`；带冒号的时间值请加引号。

### 双链与嵌入（Obsidian 兼容）

- 内部链接：\`[[笔记标题]]\`、\`[[笔记标题|显示文字]]\`、\`[[笔记标题#标题]]\`
- 嵌入笔记：\`![[笔记标题]]\`；嵌入图片：\`![[图片.png]]\`
- 反向链接由系统自动计算，无需手动维护列表。
- 新增笔记时，尽量在相关旧笔记中添加 \`[[新笔记]]\` 链接，保持知识网络连通。

### 模板变量（仅核心模板语法）

- \`{{title}}\`、\`{{date}}\`、\`{{time}}\`、\`{{date:YYYY-MM-DD}}\`、\`{{time:HH:mm}}\`
- 不要混用 Templater 的 \`<% ... %>\` 语法。
- 日记目录为 \`04-Daily/\`，文件名格式 \`YYYY-MM-DD.md\`，模板为 \`99-Templates/每日笔记.md\`。

### Callout 标注

\`\`\`markdown
> [!note] 标题
> 正文内容
\`\`\`

常用类型：\`note\`、\`tip\`、\`info\`、\`warning\`、\`danger\`、\`question\`、\`example\`、\`success\`、\`todo\`、\`quote\`。

## 4. 推荐接入方式（MCP）

本知识库提供本地 MCP Server（stdio），可直接在 IDE / AI 客户端中注册：

\`\`\`json
{
  "mcpServers": {
    "lingxi": {
      "command": "${launcher}",
      "args": ["mcp", "--kb", "${root}"]
    }
  }
}
\`\`\`

VS Code（\`.vscode/mcp.json\`）：

\`\`\`json
{
  "servers": {
    "lingxi": {
      "type": "stdio",
      "command": "${launcher}",
      "args": ["mcp", "--kb", "${root}"]
    }
  }
}
\`\`\`

Codex（\`~/.codex/config.toml\`）：

\`\`\`toml
[mcp_servers.lingxi]
command = "${launcher}"
args = ["mcp", "--kb", "${root}"]
\`\`\`

MCP 可用工具：

- \`search_notes\`：全文搜索（支持 \`tag:\`、\`file:\`、\`path:\`、\`"短语"\`、\`-排除\`、\`/正则/\`）
- \`read_note\`：按路径 / 标题 / 别名读取笔记全文与元数据
- \`list_notes\`：列出笔记（可按目录、标签筛选）
- \`retrieve_notes\`：按问题检索最相关的知识片段（RAG）
- \`write_note\`：写入 / 追加 / 覆盖笔记（限制在知识库目录内）
- \`create_note\`：从模板或空白新建笔记
- \`get_links\`：查看出链、反向链接与未解析链接
- \`list_tags\`：列出全部标签与数量
- \`get_graph\`：获取双链图谱
- \`get_daily_note\`：打开或创建某天日记

## 5. 推荐接入方式（CLI / HTTP）

\`\`\`bash
${cliCmd} search "关键词" --json
${cliCmd} read "笔记标题" --json
${cliCmd} links "笔记标题" --json
${cliCmd} new "新笔记标题" --folder 00-Inbox
${cliCmd} daily
${cliCmd} serve --port 3789   # 本地 HTTP API
\`\`\`

HTTP API（只读，\`--write\` 可开启写入）：\`${httpCmd}\`

- \`GET /api/notes\`、\`GET /api/note?path=\`、\`GET /api/search?q=\`、\`GET /api/retrieve?q=\`
- \`GET /api/links?path=\`、\`GET /api/tags\`、\`GET /api/graph\`、\`GET /health\`

## 6. AI 助手行为规范

1. **先看索引，再检索**：首次打开知识库时优先阅读根目录 \`AI-INDEX.md\` 与 \`Dashboard.md\`；回答具体问题前调用 \`search_notes\` 或 \`retrieve_notes\`，不要凭空编造笔记内容。
2. **标注出处**：引用笔记时使用 \`[[笔记标题]]\` 或注明相对路径，必要时附上标题层级。
3. **没有就说没有**：如果知识库中没有相关内容，明确说明，再基于通用知识补充（需区分两者）。
4. **尊重原文**：修改已有笔记时尽量做最小必要改动，保留用户的格式、frontmatter 与其他内容。
5. **写入边界**：只能在知识库根目录内创建或修改 Markdown 文件，禁止写入 \`..\` 或绝对路径。
6. **不泄露密钥**：不要把 API Key、密码、Token 写入笔记或提交到 Git。
7. **善用双链**：新建笔记后，在相关笔记中添加 \`[[链接]]\`，并检查 \`get_links\` 确认反向链接生效。
8. **语言一致**：默认使用用户的语言（通常是中文）回复。

## 7. 快速自检

- 笔记文件是否都是 UTF-8 编码的 \`.md\`？
- frontmatter 是否是合法 YAML（时间等带冒号的值是否加了引号）？
- 双链标题是否与目标文件名（不含 \`.md\`）一致？
- 重命名文件时是否同步更新了指向它的 \`[[双链]]\`？（在灵犀文档内重命名会自动更新）
`
}

/**
 * 生成供其他 AI 快速浏览知识库内容的 AI-INDEX.md。
 */
async function buildIndexDoc(options = {}) {
  const root = path.resolve(options.root || config.resolveKb())
  const kbName = options.kbName || path.basename(root) || '灵犀知识库'
  let vault = { notes: [], tags: [] }
  try {
    vault = await kbLib.buildVault(root)
  } catch {
    vault = { notes: [], tags: [] }
  }
  const notes = (vault.notes || []).filter(
    (note) => !['AI-INDEX.md', 'AGENTS.md'].includes(note.relPath)
  )
  const groups = new Map()
  for (const note of notes) {
    const folder = note.folder || '根目录'
    if (!groups.has(folder)) groups.set(folder, [])
    groups.get(folder).push(note)
  }
  const folderOrder = RECOMMENDED_STRUCTURE.map((item) => item.name)
  const sortedFolders = [...groups.keys()].sort((a, b) => {
    const ai = folderOrder.indexOf(a)
    const bi = folderOrder.indexOf(b)
    if (ai !== -1 || bi !== -1) {
      return (ai === -1 ? Number.MAX_SAFE_INTEGER : ai) - (bi === -1 ? Number.MAX_SAFE_INTEGER : bi)
    }
    return a.localeCompare(b, 'zh-CN', { numeric: true })
  })

  const lines = []
  lines.push(`# AI-INDEX.md · ${kbName}`, '')
  lines.push('> 本文件由 **灵犀文档** 自动生成，用于让其他 AI 工具快速了解这个本地知识库的结构与全部笔记内容。')
  lines.push('> 复制或共享知识库时请一并保留本文件；AI 可先阅读本索引，再按路径打开需要的文档。', '')
  lines.push('## 概览', '')
  lines.push(`- 知识库名称：${kbName}`)
  lines.push(`- 生成时间：${new Date().toLocaleString('zh-CN')}`)
  lines.push(`- 文档总数：${notes.length} 篇`)
  lines.push(`- 标签总数：${(vault.tags || []).length} 个`)
  lines.push('- 数据格式：UTF-8 Markdown（.md），附件位于笔记同级 .assets/ 或 03-Resources/', '')
  lines.push('## 推荐目录结构', '', '| 目录 | 用途 |', '| --- | --- |')
  for (const item of RECOMMENDED_STRUCTURE) {
    lines.push(`| \`${item.name}/\` | ${item.desc} |`)
  }
  lines.push('', '## 文档索引', '')
  if (!notes.length) lines.push('（知识库暂无文档）')
  for (const folder of sortedFolders) {
    lines.push(`### ${folder === '根目录' ? '根目录' : `${folder}/`}`, '')
    for (const note of groups.get(folder)) {
      const tags = (note.tags || []).length
        ? ` · 标签：${note.tags.map((tag) => `#${tag}`).join(' ')}`
        : ''
      lines.push(`- **${note.title}**（\`${note.relPath}\`）${tags}`)
      if (note.excerpt) lines.push(`  - 摘要：${note.excerpt}`)
    }
    lines.push('')
  }
  if ((vault.tags || []).length) {
    lines.push('## 标签', '')
    lines.push(vault.tags.map((tag) => `- #${tag.name}（${tag.count}）`).join('\n'), '')
  }
  lines.push('## 使用建议', '')
  lines.push('- 需要了解整体内容时先读本索引与 `Dashboard.md`；')
  lines.push('- 需要查找具体信息时优先按标题 / 路径打开对应文档；')
  lines.push('- 引用时请标注文档标题或相对路径；')
  lines.push('- 详细协作规范见同目录 `AGENTS.md`。')
  return `${lines.join('\n')}\n`
}

async function writeIndexDoc(options = {}) {
  const root = path.resolve(options.root || config.resolveKb())
  const content = await buildIndexDoc({ ...options, root })
  const target = path.join(root, 'AI-INDEX.md')
  await fsp.mkdir(root, { recursive: true })
  await fsp.writeFile(target, content, 'utf8')
  return { path: target, content }
}

module.exports = { buildAgentsDoc, buildIndexDoc, writeIndexDoc, RECOMMENDED_STRUCTURE }
