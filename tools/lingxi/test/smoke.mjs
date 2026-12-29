#!/usr/bin/env node
/**
 * 灵犀知识库 CLI / MCP / HTTP 冒烟测试（零外部依赖）
 * 运行：npm run test:cli
 */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const here = path.dirname(fileURLToPath(import.meta.url))
const cliPath = path.resolve(here, '..', 'bin', 'lingxi.mjs')
const libDir = path.resolve(here, '..', 'lib')
const kb = require(path.join(libDir, 'kb.cjs'))
const config = require(path.join(libDir, 'config.cjs'))
const retrieval = require(path.join(libDir, 'retrieval.cjs'))
const agents = require(path.join(libDir, 'agents.cjs'))
const { startHttpServer } = require(path.join(libDir, 'http.cjs'))

const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'lingxi-smoke-'))
const home = path.join(tmpRoot, 'home')
const vault = path.join(tmpRoot, 'vault')
process.env.LINGXI_HOME = home

let passed = 0
let failed = 0
const failures = []

async function test(name, fn) {
  try {
    await fn()
    passed += 1
    process.stdout.write(`  ✓ ${name}\n`)
  } catch (error) {
    failed += 1
    failures.push({ name, error })
    process.stdout.write(`  ✗ ${name}\n    ${error && error.stack ? error.stack.split('\n').slice(0, 4).join('\n    ') : error}\n`)
  }
}

function runCli(args, { input = null, env = {}, cwd = undefined } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cliPath, ...args], {
      cwd: cwd || tmpRoot,
      env: { ...process.env, LINGXI_HOME: home, ...env },
      stdio: ['pipe', 'pipe', 'pipe']
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => (stdout += chunk))
    child.stderr.on('data', (chunk) => (stderr += chunk))
    child.on('error', reject)
    child.on('close', (code) => resolve({ code, stdout, stderr }))
    if (input !== null) child.stdin.write(input)
    child.stdin.end()
  })
}

async function write(rel, content) {
  const abs = path.join(vault, rel)
  await fs.mkdir(path.dirname(abs), { recursive: true })
  await fs.writeFile(abs, content, 'utf8')
  return abs
}

async function read(rel) {
  return fs.readFile(path.join(vault, rel), 'utf8')
}

/* ----------------------------- 准备测试知识库 ----------------------------- */

await fs.mkdir(home, { recursive: true })
await fs.mkdir(vault, { recursive: true })

await write(
  '00-Inbox/卡片笔记法.md',
  `---
title: 卡片笔记法
aliases: [Zettelkasten, 卡片盒]
tags: [方法, 读书]
rating: 5
draft: false
---

# 卡片笔记法

把想法写成原子卡片，并通过 [[双向链接与知识网络]] 连接起来。#知识管理 #方法/卡片

## 原则

- [x] 每张卡片只写一个想法
- [ ] 用自己的话复述

> [!tip] 小提示
> 链接比分类更重要。

见 [[双向链接与知识网络#为什么需要双链|双链的意义]]，以及 [[不存在的笔记]]。

![[双向链接与知识网络#双链的写法]]

![[attachments/diagram.png]]

![[embedded.png]]
`
)

await write(
  '02-Knowledge/双向链接与知识网络.md',
  `---
title: 双向链接与知识网络
tags: [知识管理]
aliases: [双链]
---

# 双向链接与知识网络

反向链接让知识自然生长。这里引用 [[卡片笔记法]]，还有普通链接 [卡片笔记法](../00-Inbox/卡片笔记法.md)。

## 为什么需要双链

因为知识不是孤岛。

## 双链的写法

使用 [[目标笔记#标题|别名]] 或 ![[目标笔记]]。
备注：这里有草稿字样。
`
)

await write(
  '02-Knowledge/每日回顾.md',
  `# 每日回顾

今天复习了 [[卡片笔记法]] 与 #知识管理。
TODO: 整理 #方法 笔记。
`
)

await write(
  '99-Templates/会议记录.md',
  `---
title: "{{title}}"
created: "{{date:YYYY-MM-DD}}"
tags: [会议]
---

# {{title}} · {{date:YYYY-MM-DD}} {{time:HH:mm}}

## 参会人

## 议题
`
)

await fs.mkdir(path.join(vault, 'attachments'), { recursive: true })
await fs.mkdir(path.join(vault, '.assets'), { recursive: true })
const tinyPng = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
)
await fs.writeFile(path.join(vault, 'attachments', 'diagram.png'), tinyPng)
await fs.writeFile(path.join(vault, '.assets', 'embedded.png'), tinyPng)

const cardPath = path.join(vault, '00-Inbox', '卡片笔记法.md')
const networkPath = path.join(vault, '02-Knowledge', '双向链接与知识网络.md')
const reviewPath = path.join(vault, '02-Knowledge', '每日回顾.md')

process.stdout.write('\n灵犀知识库冒烟测试\n\n')

/* ------------------------------- 核心库测试 ------------------------------- */

await test('buildVault 解析 frontmatter / 标签 / 别名 / 双链 / 反向链接 / 图谱', async () => {
  const v = await kb.buildVault(vault)
  assert.equal(v.notes.length, 4)
  const card = v.notes.find((n) => n.relPath === '00-Inbox/卡片笔记法.md')
  assert.ok(card)
  assert.deepEqual(card.aliases, ['Zettelkasten', '卡片盒'])
  assert.ok(card.tags.includes('方法'))
  assert.ok(card.tags.includes('读书'))
  assert.ok(card.tags.includes('知识管理'))
  assert.ok(card.tags.includes('方法/卡片'))
  assert.equal(card.properties.rating, 5)
  assert.equal(card.properties.draft, false)
  assert.ok(card.headings.some((h) => h.text === '原则'))

  const network = v.notes.find((n) => n.relPath === '02-Knowledge/双向链接与知识网络.md')
  assert.ok(network)
  const linkToNetwork = card.links.find((l) => l.target === '双向链接与知识网络' && !l.heading)
  assert.ok(linkToNetwork && linkToNetwork.exist)
  assert.equal(linkToNetwork.resolvedRel, '02-Knowledge/双向链接与知识网络.md')
  const headingLink = card.links.find((l) => l.heading === '为什么需要双链')
  assert.ok(headingLink && headingLink.alias === '双链的意义')
  const embed = card.links.find((l) => l.embed && l.target === '双向链接与知识网络' && l.heading === '双链的写法')
  assert.ok(embed && embed.exist)
  const image = card.links.find((l) => l.embed && l.target === 'attachments/diagram.png')
  assert.ok(image && image.exist && image.resolvedImage === 'attachments/diagram.png')
  // 弹入 .assets 的图片也能被 ![[文件名]] 解析（.assets 不出现在笔记与搜索中）
  const hiddenAsset = card.links.find((l) => l.embed && l.target === 'embedded.png')
  assert.ok(hiddenAsset && hiddenAsset.exist && hiddenAsset.resolvedImage === '.assets/embedded.png')
  assert.ok(!v.notes.some((n) => n.relPath.startsWith('.assets/')))
  assert.ok(v.assets.some((a) => a.relPath === '.assets/embedded.png'))

  assert.ok(v.unresolved.some((u) => u.target === '不存在的笔记' && u.from === card.path))
  const backlinks = v.backlinks[network.path] || []
  assert.ok(backlinks.some((b) => b.from === card.path))
  const cardBacklinks = v.backlinks[card.path] || []
  assert.ok(cardBacklinks.some((b) => b.from === reviewPath))

  assert.ok(v.tags.some((t) => t.name === '知识管理' && t.count >= 2))
  assert.equal(v.graph.nodes.length, 4)
  assert.ok(v.graph.edges.some((e) => e.source === card.path && e.target === network.path))
  assert.ok(v.assets.some((a) => a.relPath === 'attachments/diagram.png'))
  assert.ok(v.totalWords > 0)
  // 内部查找表不可枚举，保证 IPC / JSON 序列化安全
  assert.equal(Object.keys(v).includes('byRel'), false)
  assert.doesNotThrow(() => JSON.stringify(v))
})

await test('resolveNoteByKey 支持路径 / 标题 / 别名 / 绝对路径', async () => {
  const v = await kb.buildVault(vault)
  assert.equal(kb.resolveNoteByKey(v, '00-Inbox/卡片笔记法.md').path, cardPath)
  assert.equal(kb.resolveNoteByKey(v, '00-Inbox/卡片笔记法').path, cardPath)
  assert.equal(kb.resolveNoteByKey(v, '卡片笔记法').path, cardPath)
  assert.equal(kb.resolveNoteByKey(v, 'Zettelkasten').path, cardPath)
  assert.equal(kb.resolveNoteByKey(v, '双链').path, networkPath)
  assert.equal(kb.resolveNoteByKey(v, cardPath).path, cardPath)
  assert.equal(kb.resolveNoteByKey(v, '完全不存在'), null)
})

await test('searchNotes 支持关键词 / 短语 / 排除 / 正则 / 操作符', async () => {
  const byKeyword = await kb.searchNotes(vault, '双向链接')
  assert.ok(byKeyword.length >= 1)
  assert.ok(byKeyword.every((r) => r.path))

  const phrase = await kb.searchNotes(vault, '"知识不是孤岛"')
  assert.equal(phrase.length, 1)
  assert.equal(phrase[0].path, networkPath)

  const excluded = await kb.searchNotes(vault, '草稿 -孤岛')
  assert.ok(!excluded.some((r) => r.path === networkPath))
  const kept = await kb.searchNotes(vault, '草稿 -不存在的排除词')
  assert.ok(kept.some((r) => r.path === networkPath))

  const regex = await kb.searchNotes(vault, '/TODO:\\s*整理/')
  assert.ok(regex.some((r) => r.path === reviewPath))

  const byTag = await kb.searchNotes(vault, 'tag:方法')
  assert.ok(byTag.some((r) => r.path === cardPath))
  assert.ok(byTag.some((r) => r.path === reviewPath))
  assert.ok(!byTag.some((r) => r.path === networkPath))

  const byNestedTag = await kb.searchNotes(vault, 'tag:方法/卡片')
  assert.deepEqual(byNestedTag.map((r) => r.path), [cardPath])

  const byFile = await kb.searchNotes(vault, 'file:卡片 原子')
  assert.equal(byFile[0].path, cardPath)

  const byPath = await kb.searchNotes(vault, 'path:02-Knowledge 双链')
  assert.ok(byPath.some((r) => r.path === networkPath))

  const bySection = await kb.searchNotes(vault, 'section:为什么需要双链')
  assert.ok(bySection.some((r) => r.path === networkPath))

  const openTask = await kb.searchNotes(vault, 'task:todo')
  assert.ok(openTask.some((r) => r.path === cardPath))
  assert.ok(!openTask.some((r) => r.path === networkPath))

  const doneTask = await kb.searchNotes(vault, 'task:done')
  assert.ok(doneTask.some((r) => r.path === cardPath))

  const limited = await kb.searchNotes(vault, '知识', { limit: 1 })
  assert.ok(limited.length <= 1)

  const empty = await kb.searchNotes(vault, '完全不存在的词汇组合')
  assert.equal(empty.length, 0)
})

await test('retrieve BM25 能按中文问题返回相关片段', async () => {
  const result = await retrieval.retrieve(vault, '为什么需要双向链接？')
  assert.ok(Array.isArray(result.chunks))
  assert.ok(result.chunks.length >= 1)
  assert.ok(result.chunks.some((c) => c.relPath === '02-Knowledge/双向链接与知识网络.md'))
  assert.ok(result.chunks[0].text.length > 0)
})

await test('applyTemplate 替换 title/date/time 及自定义格式', async () => {
  const date = new Date(2026, 11, 29, 8, 5, 9)
  const out = kb.applyTemplate(
    '{{title}} | {{date}} | {{date:YYYY/MM/DD}} | {{time}} | {{time:HH:mm:ss}} | {{unknown}}',
    { title: '测试', date, time: date }
  )
  assert.equal(out, '测试 | 2026-12-29 | 2026/12/29 | 08:05 | 08:05:09 | {{unknown}}')
})

await test('renameLinks 更新 [[双链]]、嵌入与 Markdown 相对链接', async () => {
  const draftVault = path.join(tmpRoot, 'rename-vault')
  const oldCard = path.join(draftVault, '00-Inbox', '旧卡片.md')
  const other = path.join(draftVault, '02-Knowledge', '引用者.md')
  const newCard = path.join(draftVault, '00-Inbox', '新卡片.md')
  await fs.mkdir(path.dirname(oldCard), { recursive: true })
  await fs.mkdir(path.dirname(other), { recursive: true })
  await fs.writeFile(oldCard, '# 旧卡片\n\n[[旧卡片]] 与 [[引用者]]\n', 'utf8')
  await fs.writeFile(
    other,
    '# 引用者\n\n[[旧卡片]] [[旧卡片|别名]] [[旧卡片#小节]] ![[旧卡片]]\n\n[链接](../00-Inbox/旧卡片.md)\n',
    'utf8'
  )
  await fs.rename(oldCard, newCard)
  const result = await kb.renameLinks(draftVault, [{ oldPath: oldCard, newPath: newCard }])
  assert.ok(result.updatedFiles.length >= 1)
  assert.ok(result.updatedLinks >= 5)
  const updatedOther = await fs.readFile(other, 'utf8')
  assert.ok(updatedOther.includes('[[新卡片]]'))
  assert.ok(updatedOther.includes('[[新卡片|别名]]'))
  assert.ok(updatedOther.includes('[[新卡片#小节]]'))
  assert.ok(updatedOther.includes('![[新卡片]]'))
  assert.ok(updatedOther.includes('[链接](../00-Inbox/新卡片.md)'))
  const updatedCard = await fs.readFile(newCard, 'utf8')
  assert.ok(updatedCard.includes('[[新卡片]]'))
  assert.ok(updatedCard.includes('[[引用者]]'))
})

await test('ensureDailyNote 创建并复用每日日记', async () => {
  const dailyVault = path.join(tmpRoot, 'daily-vault')
  await fs.mkdir(path.join(dailyVault, '99-Templates'), { recursive: true })
  await fs.writeFile(
    path.join(dailyVault, '99-Templates', '每日笔记.md'),
    '---\ntags: [日记]\n---\n# {{title}} {{date:YYYY-MM-DD}}\n\n## 今日要事\n',
    'utf8'
  )
  const first = await kb.ensureDailyNote(dailyVault, '2026-12-29')
  assert.equal(first.created, true)
  assert.equal(first.relPath, '04-Daily/2026-12-29.md')
  assert.ok(first.content.includes('# 2026-12-29 2026-12-29'))
  assert.ok(first.content.includes('## 今日要事'))
  const second = await kb.ensureDailyNote(dailyVault, '2026-12-29')
  assert.equal(second.created, false)
  assert.equal(second.content, first.content)
})

await test('config 环境变量 / 启动器 / mcpCommand 解析', async () => {
  assert.equal(config.lingxiHome(), home)
  assert.equal(config.resolveKb('/some/where'), path.resolve('/some/where'))
  process.env.LINGXI_KB = path.join(tmpRoot, 'env-vault')
  assert.equal(config.resolveKb(), path.resolve(tmpRoot, 'env-vault'))
  delete process.env.LINGXI_KB
  const saved = config.writeBridgeConfig({ root: vault, kbs: [{ name: 'vault', path: vault }] })
  assert.equal(saved.root, vault)
  assert.equal(config.resolveKb(), vault)
  const cmd = config.mcpCommand(vault)
  assert.ok(cmd.args.includes('mcp') && cmd.args.includes('--kb') && cmd.args.includes(vault))
  assert.ok(cmd.command === 'node' || cmd.command === config.launcherPath())
  // secrets.env：支持注释、export、引号与第一个等号
  const parsedEnv = config.parseEnvFile(
    '# comment\nLINGXI_AI_API_KEY="sk-demo"\nexport LINGXI_HTTP_TOKEN=token=123\nEMPTY=\nBADLINE\n'
  )
  assert.equal(parsedEnv.LINGXI_AI_API_KEY, 'sk-demo')
  assert.equal(parsedEnv.LINGXI_HTTP_TOKEN, 'token=123')
  assert.equal(parsedEnv.EMPTY, '')
  await fs.mkdir(home, { recursive: true })
  await fs.writeFile(
    config.secretsFile(),
    'LINGXI_AI_API_KEY=sk-from-file\nLINGXI_HTTP_TOKEN = "http-token"\n',
    'utf8'
  )
  assert.equal(config.secretsFile(), path.join(home, 'secrets.env'))
  const secrets = config.readSecrets()
  assert.equal(secrets.LINGXI_AI_API_KEY, 'sk-from-file')
  assert.equal(secrets.LINGXI_HTTP_TOKEN, 'http-token')
  const doc = agents.buildAgentsDoc({ root: vault, kbName: 'vault' })
  assert.ok(doc.includes('AGENTS.md') || doc.includes('灵犀'))
  assert.ok(doc.includes('search_notes'))
  assert.ok(doc.includes(vault))
})

/* -------------------------------- CLI 测试 -------------------------------- */

const kbArgs = ['--kb', vault]

await test('CLI version / help / doctor / stats', async () => {
  const version = await runCli(['version'])
  assert.equal(version.code, 0)
  assert.match(version.stdout.trim(), /^\d+\.\d+\.\d+$/)
  const help = await runCli(['help'])
  assert.equal(help.code, 0)
  assert.ok(help.stdout.includes('lingxi search'))
  const doctor = await runCli(['doctor', '--json', ...kbArgs])
  assert.equal(doctor.code, 0)
  const doc = JSON.parse(doctor.stdout)
  assert.equal(doc.notes, 4)
  assert.equal(doc.rootExists, true)
  const stats = await runCli(['stats', '--json', ...kbArgs])
  assert.equal(stats.code, 0)
  const payload = JSON.parse(stats.stdout)
  assert.equal(payload.notes, 4)
  assert.ok(payload.links >= 5)
  assert.ok(payload.topTags.length >= 3)
})

await test('CLI list / tags / links / graph', async () => {
  const list = await runCli(['list', '--json', ...kbArgs])
  assert.equal(list.code, 0)
  const notes = JSON.parse(list.stdout)
  assert.equal(notes.length, 4)
  const tagged = await runCli(['list', '--tag', '知识管理', '--json', ...kbArgs])
  assert.ok(JSON.parse(tagged.stdout).some((n) => n.relPath === '00-Inbox/卡片笔记法.md'))
  const folder = await runCli(['list', '--folder', '02-Knowledge', '--json', ...kbArgs])
  assert.equal(JSON.parse(folder.stdout).length, 2)

  const tags = await runCli(['tags', '--json', ...kbArgs])
  assert.ok(JSON.parse(tags.stdout).some((t) => t.name === '知识管理'))

  const links = await runCli(['links', '卡片笔记法', '--json', ...kbArgs])
  assert.equal(links.code, 0)
  const linkData = JSON.parse(links.stdout)
  assert.ok(linkData.outgoing.length >= 4)
  assert.ok(linkData.backlinks.length >= 1)
  assert.ok(linkData.unresolved.some((u) => u.target === '不存在的笔记'))

  const graph = await runCli(['graph', '--format', 'mermaid', ...kbArgs])
  assert.equal(graph.code, 0)
  assert.ok(graph.stdout.startsWith('graph LR'))
  assert.ok(graph.stdout.includes('-->'))
  const graphJson = await runCli(['graph', '--json', ...kbArgs])
  assert.ok(JSON.parse(graphJson.stdout).nodes.length === 4)
})

await test('CLI search / read --heading', async () => {
  const search = await runCli(['search', 'tag:方法', '--json', ...kbArgs])
  assert.equal(search.code, 0)
  const results = JSON.parse(search.stdout)
  assert.ok(results.some((r) => r.relPath === '00-Inbox/卡片笔记法.md'))

  const read = await runCli(['read', '卡片笔记法', '--heading', '原则', '--json', ...kbArgs])
  assert.equal(read.code, 0)
  const data = JSON.parse(read.stdout)
  assert.ok(data.content.startsWith('## 原则'))
  assert.ok(!data.content.includes('卡片盒'))

  const missing = await runCli(['read', '不存在的笔记', ...kbArgs])
  assert.notEqual(missing.code, 0)
  assert.ok(missing.stderr.includes('未找到笔记'))
})

await test('CLI write / new / daily / agents', async () => {
  const cliVault = path.join(tmpRoot, 'cli-vault')
  await fs.mkdir(cliVault, { recursive: true })
  await fs.mkdir(path.join(cliVault, '99-Templates'), { recursive: true })
  await fs.writeFile(
    path.join(cliVault, '99-Templates', '会议记录.md'),
    '# {{title}}\n\n日期：{{date:YYYY-MM-DD}}\n',
    'utf8'
  )
  const cliKb = ['--kb', cliVault]

  const created = await runCli(
    ['write', '00-Inbox/第一篇.md', '--stdin', '--json', ...cliKb],
    { input: '# 第一篇\n\n初始内容 #测试\n' }
  )
  assert.equal(created.code, 0)
  const createdData = JSON.parse(created.stdout)
  assert.equal(createdData.created, true)
  assert.equal(createdData.relPath, '00-Inbox/第一篇.md')

  const appended = await runCli(
    ['write', '00-Inbox/第一篇.md', '--append', '--content', '追加一行 [[第二篇]]', '--json', ...cliKb]
  )
  assert.equal(appended.code, 0)
  const content = await fs.readFile(path.join(cliVault, '00-Inbox/第一篇.md'), 'utf8')
  assert.ok(content.includes('初始内容'))
  assert.ok(content.includes('追加一行 [[第二篇]]'))

  const prepended = await runCli(
    ['write', '00-Inbox/第一篇.md', '--prepend', '--content', '> 摘要', '--json', ...cliKb]
  )
  assert.equal(prepended.code, 0)
  const content2 = await fs.readFile(path.join(cliVault, '00-Inbox/第一篇.md'), 'utf8')
  assert.ok(content2.startsWith('> 摘要'))

  const note = await runCli(['new', '周会纪要', '--template', '会议记录', '--json', ...cliKb])
  assert.equal(note.code, 0)
  const noteData = JSON.parse(note.stdout)
  assert.equal(noteData.relPath, '00-Inbox/周会纪要.md')
  assert.ok(noteData.content.includes('# 周会纪要'))
  assert.ok(noteData.content.includes('日期：'))

  const daily = await runCli(['daily', '2026-12-29', '--json', ...cliKb])
  assert.equal(daily.code, 0)
  const dailyData = JSON.parse(daily.stdout)
  assert.equal(dailyData.relPath, '04-Daily/2026-12-29.md')
  assert.equal(dailyData.created, true)

  const agentsOut = await runCli(['agents', '--write', ...cliKb])
  assert.equal(agentsOut.code, 0)
  const agentsFile = await fs.readFile(path.join(cliVault, 'AGENTS.md'), 'utf8')
  assert.ok(agentsFile.includes('search_notes'))

  const forbidden = await runCli(['write', '../escape.md', '--content', 'x', ...cliKb])
  assert.notEqual(forbidden.code, 0)
  const unknown = await runCli(['no-such-command', ...cliKb])
  assert.notEqual(unknown.code, 0)
})

await test('CLI setup 输出各客户端配置片段', async () => {
  const cursor = await runCli(['setup', 'cursor', '--kb', vault])
  assert.equal(cursor.code, 0)
  const parsed = JSON.parse(cursor.stdout.slice(0, cursor.stdout.lastIndexOf('}') + 1))
  assert.ok(parsed.mcpServers.lingxi)
  assert.ok(parsed.mcpServers.lingxi.args.includes('mcp'))
  assert.ok(parsed.mcpServers.lingxi.args.includes(vault))

  const vscode = await runCli(['setup', 'vscode', ...kbArgs])
  assert.equal(vscode.code, 0)
  const vs = JSON.parse(vscode.stdout.slice(0, vscode.stdout.lastIndexOf('}') + 1))
  assert.equal(vs.servers.lingxi.type, 'stdio')

  const codex = await runCli(['setup', 'codex', ...kbArgs])
  assert.equal(codex.code, 0)
  assert.ok(codex.stdout.includes('[mcp_servers.lingxi]'))
  assert.ok(codex.stdout.includes('command ='))

  const http = await runCli(['setup', 'http', ...kbArgs])
  assert.equal(http.code, 0)
  assert.ok(http.stdout.includes('serve'))
  assert.ok(http.stdout.includes('3789'))

  // 写入项目级配置（--write 在临时 cwd 中）
  const project = path.join(tmpRoot, 'project')
  await fs.mkdir(project, { recursive: true })
  const written = await runCli(['setup', 'claude-code', '--write', ...kbArgs], { cwd: project })
  assert.equal(written.code, 0)
  const mcpJson = JSON.parse(await fs.readFile(path.join(project, '.mcp.json'), 'utf8'))
  assert.ok(mcpJson.mcpServers.lingxi)
})

/* ------------------------------- MCP 测试 -------------------------------- */

await test('MCP stdio JSON-RPC：initialize / tools / resources / tools/call', async () => {
  const mcpHome = path.join(tmpRoot, 'mcp-home')
  const child = spawn(process.execPath, [cliPath, 'mcp', '--kb', vault], {
    cwd: tmpRoot,
    env: { ...process.env, LINGXI_HOME: mcpHome },
    stdio: ['pipe', 'pipe', 'pipe']
  })
  let stdout = ''
  let stderr = ''
  child.stdout.on('data', (chunk) => (stdout += chunk))
  child.stderr.on('data', (chunk) => (stderr += chunk))

  const requests = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'smoke', version: '1.0' } } },
    { jsonrpc: '2.0', method: 'notifications/initialized', params: {} },
    { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'search_notes', arguments: { query: 'tag:方法', limit: 5 } } },
    { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'read_note', arguments: { note: '卡片笔记法', heading: '原则' } } },
    { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'list_notes', arguments: { tag: '知识管理' } } },
    { jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'retrieve_notes', arguments: { query: '双向链接为什么重要' } } },
    { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'get_links', arguments: { note: '卡片笔记法' } } },
    { jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'list_tags', arguments: {} } },
    { jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'get_graph', arguments: { limit: 10 } } },
    { jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: 'create_note', arguments: { title: 'MCP 新建', folder: '00-Inbox', content: '# MCP 新建\n\n来自测试 #测试\n' } } },
    { jsonrpc: '2.0', id: 11, method: 'tools/call', params: { name: 'write_note', arguments: { path: '00-Inbox/MCP 写入.md', content: '# 写入\n\n第一版\n' } } },
    { jsonrpc: '2.0', id: 12, method: 'tools/call', params: { name: 'get_daily_note', arguments: { date: '2026-12-30' } } },
    { jsonrpc: '2.0', id: 13, method: 'resources/list' },
    { jsonrpc: '2.0', id: 14, method: 'resources/templates/list' },
    { jsonrpc: '2.0', id: 15, method: 'ping' },
    { jsonrpc: '2.0', id: 16, method: 'no/such/method' },
    { jsonrpc: '2.0', id: 17, method: 'tools/call', params: { name: 'write_note', arguments: { path: '../outside.md', content: 'x' } } }
  ]

  const exitPromise = new Promise((resolve, reject) => {
    child.on('error', reject)
    child.on('close', (code) => resolve(code))
  })
  for (const req of requests) child.stdin.write(`${JSON.stringify(req)}\n`)
  child.stdin.end()
  const code = await exitPromise
  assert.equal(code, 0, `MCP 退出码异常：${stderr}`)

  const lines = stdout.trim().split('\n').filter(Boolean).map((line) => JSON.parse(line))
  const byId = new Map(lines.map((msg) => [msg.id, msg]))
  assert.equal(lines.length, requests.length - 1, '通知消息不应有响应')

  assert.equal(byId.get(1).result.protocolVersion, '2025-06-18')
  assert.ok(byId.get(1).result.capabilities.tools)
  assert.ok(byId.get(1).result.serverInfo.name)

  const tools = byId.get(2).result.tools.map((t) => t.name)
  for (const name of [
    'search_notes', 'read_note', 'list_notes', 'retrieve_notes', 'write_note',
    'create_note', 'get_links', 'list_tags', 'get_graph', 'get_daily_note'
  ]) {
    assert.ok(tools.includes(name), `缺少工具 ${name}`)
  }

  const searchPayload = JSON.parse(byId.get(3).result.content[0].text)
  assert.ok(searchPayload.results.some((r) => r.relPath === '00-Inbox/卡片笔记法.md'))
  assert.ok(byId.get(3).result.content[0].text.includes('原子卡片'))

  const readPayload = JSON.parse(byId.get(4).result.content[0].text)
  assert.equal(readPayload.title, '卡片笔记法')
  assert.ok(readPayload.content.startsWith('## 原则'))

  const listPayload = JSON.parse(byId.get(5).result.content[0].text)
  assert.ok(listPayload.notes.length >= 2)

  const retrievePayload = JSON.parse(byId.get(6).result.content[0].text)
  assert.ok(retrievePayload.chunks.length >= 1)

  const linksPayload = JSON.parse(byId.get(7).result.content[0].text)
  assert.ok(linksPayload.backlinks.length >= 1)
  assert.ok(linksPayload.outgoing.length >= 2)

  const tagsPayload = JSON.parse(byId.get(8).result.content[0].text)
  assert.ok(tagsPayload.tags.some((t) => t.name === '知识管理'))

  const graphPayload = JSON.parse(byId.get(9).result.content[0].text)
  assert.ok(graphPayload.nodes.length >= 4)
  assert.ok(graphPayload.edges.length >= 1)

  const createdPayload = JSON.parse(byId.get(10).result.content[0].text)
  assert.equal(createdPayload.relPath, '00-Inbox/MCP 新建.md')

  const written = await fs.readFile(path.join(vault, '00-Inbox', 'MCP 写入.md'), 'utf8')
  assert.ok(written.includes('第一版'))
  const daily = JSON.parse(byId.get(12).result.content[0].text)
  assert.equal(daily.relPath, '04-Daily/2026-12-30.md')
  assert.equal(daily.created, true)

  const resources = byId.get(13).result.resources
  assert.ok(resources.some((r) => r.mimeType === 'text/markdown'))
  const templates = byId.get(14).result.resourceTemplates
  assert.equal(templates[0].uriTemplate, 'lingxi://note/{path}')
  assert.deepEqual(byId.get(15).result, {})
  assert.equal(byId.get(16).error.code, -32601)
  assert.equal(byId.get(17).result.isError, true)

  // resources/read
  const child2 = spawn(process.execPath, [cliPath, 'mcp', '--kb', vault], {
    cwd: tmpRoot,
    env: { ...process.env, LINGXI_HOME: mcpHome },
    stdio: ['pipe', 'pipe', 'pipe']
  })
  let out2 = ''
  child2.stdout.on('data', (chunk) => (out2 += chunk))
  const uri = `lingxi://note/${encodeURIComponent('00-Inbox/卡片笔记法.md')}`
  child2.stdin.write(
    `${JSON.stringify({ jsonrpc: '2.0', id: 99, method: 'resources/read', params: { uri } })}\n`
  )
  child2.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 100, method: 'resources/read', params: { uri: 'http://x' } })}\n`)
  child2.stdin.end()
  await new Promise((resolve, reject) => {
    child2.on('error', reject)
    child2.on('close', resolve)
  })
  const replies = out2.trim().split('\n').filter(Boolean).map((line) => JSON.parse(line))
  const okRead = replies.find((r) => r.id === 99)
  assert.ok(okRead.result.contents[0].text.includes('# 卡片笔记法'))
  const badRead = replies.find((r) => r.id === 100)
  assert.ok(badRead.error)
})

/* ------------------------------- HTTP 测试 ------------------------------- */

await test('HTTP API 只读端点与写入保护 / 令牌', async () => {
  const readOnly = await startHttpServer({ kb: vault, port: 0, host: '127.0.0.1', write: false })
  try {
    const health = await fetch(`${readOnly.url}/health`).then((r) => r.json())
    assert.equal(health.ok, true)
    assert.equal(health.write, false)
    assert.ok(health.endpoints.length >= 5)

    const notes = await fetch(`${readOnly.url}/api/notes?tag=${encodeURIComponent('知识管理')}`).then((r) => r.json())
    assert.ok(notes.notes.length >= 2)
    assert.ok(notes.notes.every((n) => !('links' in n)))

    const note = await fetch(`${readOnly.url}/api/note?path=${encodeURIComponent('卡片笔记法')}`).then((r) => r.json())
    assert.equal(note.title, '卡片笔记法')
    assert.ok(note.content.includes('原子卡片'))

    const missing = await fetch(`${readOnly.url}/api/note?path=不存在`)
    assert.equal(missing.status, 404)

    const search = await fetch(`${readOnly.url}/api/search?q=${encodeURIComponent('tag:方法')}`).then((r) => r.json())
    assert.ok(search.results.length >= 1)

    const retrieve = await fetch(`${readOnly.url}/api/retrieve?q=${encodeURIComponent('为什么需要双向链接')}`).then((r) => r.json())
    assert.ok(retrieve.chunks.length >= 1)

    const links = await fetch(`${readOnly.url}/api/links?path=${encodeURIComponent('卡片笔记法')}`).then((r) => r.json())
    assert.ok(links.backlinks.length >= 1)

    const tags = await fetch(`${readOnly.url}/api/tags`).then((r) => r.json())
    assert.ok(tags.tags.some((t) => t.name === '知识管理'))

    const graph = await fetch(`${readOnly.url}/api/graph`).then((r) => r.json())
    assert.ok(graph.nodes.length >= 4)

    const denied = await fetch(`${readOnly.url}/api/notes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: '00-Inbox/禁止.md', content: '# x' })
    })
    assert.equal(denied.status, 403)
    const notFound = await fetch(`${readOnly.url}/api/nope`)
    assert.equal(notFound.status, 404)
  } finally {
    await new Promise((resolve) => readOnly.server.close(resolve))
  }

  const writable = await startHttpServer({
    kb: vault,
    port: 0,
    host: '127.0.0.1',
    write: true,
    token: 'secret-token'
  })
  try {
    const unauthorized = await fetch(`${writable.url}/api/notes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: '00-Inbox/HTTP 笔记.md', content: '# HTTP\n' })
    })
    assert.equal(unauthorized.status, 401)

    const created = await fetch(`${writable.url}/api/notes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Lingxi-Token': 'secret-token' },
      body: JSON.stringify({ path: '00-Inbox/HTTP 笔记.md', content: '# HTTP 笔记\n\n来自 HTTP API\n' })
    })
    assert.equal(created.status, 201)
    const createdData = await created.json()
    assert.equal(createdData.relPath, '00-Inbox/HTTP 笔记.md')

    const appended = await fetch(`${writable.url}/api/notes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Lingxi-Token': 'secret-token' },
      body: JSON.stringify({ path: '00-Inbox/HTTP 笔记.md', content: '追加内容', mode: 'append' })
    })
    assert.equal(appended.status, 200)
    const content = await fs.readFile(path.join(vault, '00-Inbox', 'HTTP 笔记.md'), 'utf8')
    assert.ok(content.includes('来自 HTTP API'))
    assert.ok(content.includes('追加内容'))

    const byTitle = await fetch(`${writable.url}/api/notes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Lingxi-Token': 'secret-token' },
      body: JSON.stringify({ title: 'HTTP 标题新建', folder: '00-Inbox' })
    })
    assert.equal(byTitle.status, 201)
    const byTitleData = await byTitle.json()
    assert.equal(byTitleData.relPath, '00-Inbox/HTTP 标题新建.md')

    const escape = await fetch(`${writable.url}/api/notes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Lingxi-Token': 'secret-token' },
      body: JSON.stringify({ path: '../escape.md', content: 'x' })
    })
    assert.equal(escape.status, 400)

    const badJson = await fetch(`${writable.url}/api/notes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Lingxi-Token': 'secret-token' },
      body: '{bad'
    })
    assert.equal(badJson.status, 400)
  } finally {
    await new Promise((resolve) => writable.server.close(resolve))
  }
})

await test('CLI serve 启动 HTTP API 可被访问', async () => {
  const port = 38000 + Math.floor(Math.random() * 1000)
  const child = spawn(process.execPath, [cliPath, 'serve', '--kb', vault, '--port', String(port)], {
    cwd: tmpRoot,
    env: { ...process.env, LINGXI_HOME: home },
    stdio: ['ignore', 'pipe', 'pipe']
  })
  let out = ''
  child.stdout.on('data', (chunk) => (out += chunk))
  try {
    const deadline = Date.now() + 8000
    let ok = false
    while (Date.now() < deadline) {
      if (out.includes('HTTP API 已启动')) {
        try {
          const res = await fetch(`http://127.0.0.1:${port}/health`)
          if (res.ok) {
            const data = await res.json()
            ok = data.ok === true && data.write === false
            break
          }
        } catch {
          /* 等待启动 */
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    assert.ok(ok, `HTTP 服务未就绪：${out}`)
  } finally {
    child.kill('SIGTERM')
    await new Promise((resolve) => {
      const timer = setTimeout(() => {
        child.kill('SIGKILL')
        resolve()
      }, 2000)
      child.on('close', () => {
        clearTimeout(timer)
        resolve()
      })
    })
  }
})

/* --------------------------------- 汇总 --------------------------------- */

await fs.rm(tmpRoot, { recursive: true, force: true })

process.stdout.write(`\n通过 ${passed} 项，失败 ${failed} 项\n`)
if (failed) {
  for (const item of failures) {
    process.stdout.write(`\n[${item.name}]\n${item.error && item.error.stack ? item.error.stack : item.error}\n`)
  }
  process.exit(1)
}
