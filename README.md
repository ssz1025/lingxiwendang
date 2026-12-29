# 灵犀文档

本地优先的 Markdown 个人知识库与写作工具（Electron + Vite）。所有笔记都是你电脑里的普通 `.md` 文件，兼容 Obsidian 写法，并可通过 **MCP / CLI / HTTP API** 方便地接入 Claude Code、Cursor、VS Code、Codex 等 IDE 与 AI 客户端。

- 完整默认使用说明与推荐目录体系：[docs/使用说明.md](docs/使用说明.md)
- CLI / MCP / HTTP API 参考：[tools/lingxi/README.md](tools/lingxi/README.md)

## 核心能力

### 写作与文件管理

- 目录树管理多级文件夹与多个知识库，支持切换、记住最近打开的文档
- CodeMirror 6 编辑器 + 实时预览（分栏 / 编辑 / 预览模式），代码高亮、自动排版
- 粘贴或拖入图片自动保存到当前文档旁的 `.assets/` 目录
- 自动保存、字数 / 行数 / 阅读时间统计、深色主题
- 导出 HTML 合集、Markdown 合集、AI 阅读包（给其他 AI 使用）或整库 ZIP

### 个人知识库（Obsidian 兼容）

- **双链与反向链接**：`[[笔记标题]]`、`[[笔记#标题|别名]]`，右侧信息面板查看大纲、反向链接、出链与属性；输入 `[[` 自动补全全库笔记
- **嵌入**：`![[笔记标题]]` 嵌入笔记、`![[图片.png]]` 嵌入附件
- **重命名联动**：在应用内重命名笔记或文件夹时，自动更新全库指向它的 `[[双链]]`、嵌入与 Markdown 相对链接
- **标签**：YAML frontmatter 的 `tags` 与正文 `#标签`（支持 `#领域/知识管理` 嵌套标签），侧边栏「标签」视图可跨目录筛选
- **属性面板**：frontmatter 在预览中渲染为属性卡片，并在信息面板展示标签与字段
- **大纲与跳转**：信息面板列出标题大纲，点击定位；预览中点击双链可跳转到目标笔记与标题
- **关系图谱**：Canvas 力导向图展示全库双链网络，可悬停查看、点击打开笔记
- **模板与每日日记**：`99-Templates/` 下的模板支持 `{{title}}`、`{{date:YYYY-MM-DD}}`、`{{time:HH:mm}}` 等核心模板变量；一键打开 / 创建 `04-Daily/YYYY-MM-DD.md` 今日日记
- **增强全文搜索**：支持关键词、`"精确短语"`、`-排除`、`/正则/`，以及 `tag:`、`file:`、`path:`、`section:`、`task:` 操作符；结果按行展示并可直接跳转
- **快速切换**：`⌘/Ctrl + P` 或 `⌘/Ctrl + O` 按标题 / 路径 / 别名 / 标签快速定位笔记，支持键盘上下选择与回车打开
- **Callout**：`> [!note]`、`> [!tip]`、`> [!warning]`、`> [!danger]` 等 Obsidian 风格标注
- **AI 知识库问答**：AI 助手可检索本地知识库相关片段并附带来源回答
- **AI 对话自动沉淀**：与 AI 对话时默认自动总结每轮要点并写入 `06-AI/AI 对话总结-YYYY-MM-DD.md`，也可手动点击「总结存入」
- **给其他 AI 阅读**：导出「AI 阅读包」或一键复制到剪贴板；可生成根目录 `AI-INDEX.md` 全库索引，方便复制知识库后让其他 AI 先读索引再看内容
- **推荐目录结构与一键初始化**：新知识库首次初始化时自动创建标准目录（`00-Inbox` … `06-AI`、`99-Templates`）、示例笔记、模板、`Dashboard.md`、`AGENTS.md` 与 `AI-INDEX.md`；已有知识库可在「推荐目录」中补齐缺失目录

### 对接 IDE 与 AI 工具

应用底部的「IDE 接入」面板会生成 `~/.lingxi/bin/lingxi` 启动器（Windows 为 `lingxi.cmd`），并提供各客户端配置片段、连接测试与一键写入 `AGENTS.md`。

- **MCP Server（stdio）**：`search_notes`、`read_note`、`list_notes`、`retrieve_notes`、`write_note`、`create_note`、`get_links`、`list_tags`、`get_graph`、`get_daily_note`
- **CLI**：`search`、`read`、`write`、`new`、`list`、`links`、`tags`、`graph`、`stats`、`daily`、`agents`、`mcp`、`serve`、`setup` 等
- **本地 HTTP API**：默认只读并仅监听 `127.0.0.1:3789`，`--write` 开启写入、`--token` 设置令牌
- **客户端配置**：Claude Code、Cursor、VS Code、Codex、Claude Desktop、Trae / 通用 MCP、通用提示词、HTTP API
- **直接粘贴给任意 AI**：「IDE 接入」中的「通用提示词」可直接粘贴到 Trae、DeepSeek Harness、ChatGPT、Claude 等对话中，让 AI 检索知识库并把项目总结写回 `06-AI/` 或 `01-Projects/`
- **协作规范**：`AGENTS.md` 说明目录约定、笔记规范、可用工具与 AI 行为准则

详细命令、接口与配置说明见 [tools/lingxi/README.md](tools/lingxi/README.md)。

## 快捷键

| 操作 | 快捷键 |
| --- | --- |
| 保存 | `⌘ / Ctrl + S` |
| 新建文档 | `⌘ / Ctrl + N` |
| 搜索 | `⌘ / Ctrl + K` |
| 快速切换笔记 | `⌘ / Ctrl + P` 或 `⌘ / Ctrl + O` |
| 切换预览 | `⌘ / Ctrl + Shift + P` |
| 自动排版 | `⌘ / Ctrl + Shift + L` |
| 打开今日日记 | `⌘ / Ctrl + Shift + D` |
| 大纲 / 双链面板 | `⌘ / Ctrl + Shift + I` |
| 关系图谱 | `⌘ / Ctrl + G` |
| 设置 | `⌘ / Ctrl + ,` |

## 知识库目录约定

新知识库会自动生成如下结构（已有知识库不会被改动）：

```text
你的知识库/
├── 00-Inbox/          快速收集
├── 01-Projects/       项目资料
├── 02-Knowledge/      长期知识
├── 03-Resources/      附件与参考资料
├── 04-Daily/          每日日记 YYYY-MM-DD.md
├── 05-Archive/        归档
├── 06-AI/             AI 对话总结与问答沉淀
├── 99-Templates/      模板（每日笔记、会议记录、读书笔记）
├── Dashboard.md       知识库导航首页
├── AGENTS.md          AI 协作规范（可由「IDE 接入」重新生成）
└── AI-INDEX.md        给其他 AI 阅读的全库索引（可由「IDE 接入」或「推荐目录」生成）
```

所有索引（双链、反链、标签、图谱、全文搜索）均从本地 `.md` 文件实时构建，不依赖专有数据库；应用配置保存在系统用户数据目录的 `config.json`。默认知识库位于 `~/Documents/灵犀知识库`，可随时切换或添加其他目录。

### API Key 存储

API Key 等密钥统一放在本机 `~/.lingxi/secrets.env`（权限 `600`，不在知识库和 Git 仓库内），不要写进笔记。AI 助手在设置面板的 Key 留空时会自动读取其中的 `LINGXI_AI_API_KEY`；`lingxi serve --write` 未传 `--token` 时会读取 `LINGXI_HTTP_TOKEN`。详见 [docs/使用说明.md](docs/使用说明.md)。

## 开发

环境要求：Node.js 20+（当前开发环境为 Node 25）。

```bash
npm install

npm run dev        # 启动 Vite 开发服务器与 Electron
npm run build      # 构建前端到 dist/
npm start          # 构建后运行 Electron
npm run cli -- help            # 直接运行 CLI
npm run test:cli               # CLI / MCP / HTTP 冒烟测试（16 项）
npm run dist       # 打包当前平台（electron-builder）
npm run dist:mac / dist:win / dist:linux
```

### 目录结构

```text
electron/            主进程、预加载脚本与 IPC
src/                 渲染进程：编辑器、预览、搜索、图谱、样式与导出
tools/lingxi/        共享核心库 + CLI + MCP Server + HTTP API + 测试
  bin/lingxi.mjs     命令行入口
  lib/kb.cjs         解析 / 索引 / 搜索 / 重命名联动 / 模板 / 日记
  lib/retrieval.cjs  BM25 片段检索
  lib/mcp.cjs        MCP stdio Server
  lib/http.cjs       本地 HTTP API
  lib/config.cjs     ~/.lingxi 配置、知识库解析与启动器路径
  lib/agents.cjs     AGENTS.md 生成
  test/smoke.mjs     零依赖冒烟测试
```

### 打包说明

- `build.extraResources` 会把 `tools/lingxi/{bin,lib}` 复制到安装包的 `resources/lingxi/`；主进程在打包后从该目录加载共享库与 CLI 入口。
- 启动器 `~/.lingxi/bin/lingxi` 通过 `ELECTRON_RUN_AS_NODE=1` 使用应用自带的 Electron 运行 CLI，因此用户机器无需另外安装 Node.js。
- 启动过桌面端后，IDE / AI 客户端即可通过该启动器运行 `lingxi mcp` 等命令访问知识库；也可直接用 `node tools/lingxi/bin/lingxi.mjs` 在源码环境使用。

## 兼容性

- 笔记格式：UTF-8 Markdown，YAML frontmatter，`[[双链]]` / `![[嵌入]]` / `#标签` / Callout / 核心模板变量，可直接用 Obsidian 或任意文本编辑器打开同一知识库。
- **Git**：知识库可直接用 Git 管理（`.git`、`.obsidian`、`.trash` 等会被索引安全跳过）；应用当前不内置 Git 面板，配合命令行、图形客户端或 Obsidian Git 插件即可。推荐 `.gitignore`、注意事项与 Obsidian 兼容范围见 [docs/使用说明.md](docs/使用说明.md)。
- 平台：macOS、Windows、Linux。
