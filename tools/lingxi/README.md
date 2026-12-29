# 灵犀知识库工具链（CLI / MCP / HTTP）

`tools/lingxi/` 是灵犀文档的共享核心与开放接入层，**零额外 npm 依赖**，只使用 Node.js 内置模块。桌面端主进程也通过它构建索引、搜索、重命名联动与写入 `AGENTS.md`，保证应用内与外部工具看到同一套知识库行为。

它提供三种访问方式：

- **CLI**：`lingxi <命令>`，适合终端、脚本、自动化与任意语言调用
- **MCP Server（stdio）**：给 Claude Code、Cursor、VS Code、Codex、Claude Desktop 等 AI 客户端提供工具与资源
- **本地 HTTP API**：REST 风格接口，默认只读、仅监听 `127.0.0.1`

## 启动方式

桌面端运行后会自动生成启动器（推荐）：

- macOS / Linux：`~/.lingxi/bin/lingxi`
- Windows：`~/.lingxi\bin\lingxi.cmd`

启动器通过 `ELECTRON_RUN_AS_NODE=1` 使用灵犀文档自带的 Electron 运行 `tools/lingxi/bin/lingxi.mjs`，**用户机器无需单独安装 Node.js**。打包后该目录来自安装包的 `resources/lingxi/`。

源码环境可直接运行：

```bash
node tools/lingxi/bin/lingxi.mjs --help
npm run cli -- search "双向链接" --json
```

`~/.lingxi/config.json` 由桌面端维护，记录默认知识库 `root`、知识库列表 `kbs`、CLI 入口 `entry` 与启动器路径 `launcher`：

```json
{
  "root": "/Users/you/Documents/灵犀知识库",
  "kbs": [{ "name": "灵犀知识库", "path": "/Users/you/Documents/灵犀知识库" }],
  "entry": ".../lingxi/bin/lingxi.mjs",
  "launcher": "/Users/you/.lingxi/bin/lingxi"
}
```

知识库解析优先级：`--kb <路径>` > 环境变量 `LINGXI_KB` > `~/.lingxi/config.json` 的 `root` > `~/Documents/灵犀知识库`。

其他环境变量与密钥文件：

- `LINGXI_HOME`：覆盖 `~/.lingxi` 所在目录（测试或便携场景）
- `LINGXI_DEBUG`：把 MCP / HTTP 调试日志输出到 stderr（MCP 的 stdout 只用于 JSON-RPC）
- `~/.lingxi/secrets.env`：存放 `LINGXI_AI_API_KEY`、`LINGXI_HTTP_TOKEN` 等本机密钥（权限 `600`，**不要放进知识库**）。`lingxi serve` 的令牌优先级为 `--token` > 环境变量 `LINGXI_HTTP_TOKEN` > `secrets.env` 中的 `LINGXI_HTTP_TOKEN`；桌面端 AI 助手在设置里未填 Key 时自动读取 `LINGXI_AI_API_KEY`

## 数据格式

知识库就是普通文件夹，所有内容为 UTF-8 Markdown：

- **Frontmatter**：`title`、`tags`、`aliases`、`created` 及任意自定义字段
- **标签**：frontmatter `tags` 与正文 `#标签`（支持 `a/b` 嵌套；代码块内不计）
- **双链**：`[[标题]]`、`[[标题|别名]]`、`[[标题#标题]]`、`![[标题]]`、`![[图片.png]]`
- **模板变量**：`{{title}}`、`{{date}}`、`{{time}}`、`{{date:YYYY-MM-DD}}`、`{{time:HH:mm}}` 等核心模板语法
- **每日日记**：默认 `04-Daily/YYYY-MM-DD.md`，模板为 `99-Templates/每日笔记.md`（不存在时自动生成）
- **写入边界**：所有写入、新建都限制在知识库根目录内，拒绝 `..` 与绝对路径逃逸

## CLI 命令

```text
lingxi <命令> [参数] [--kb 路径] [--json]
```

| 命令 | 说明 |
| --- | --- |
| `help` / `version` | 帮助与版本号（当前 `1.1.0`） |
| `kb [路径]` | 查看或设置默认知识库 |
| `doctor [--json]` | 环境自检：知识库是否存在、笔记 / 标签 / 链接 / 未解析数量、启动器状态 |
| `list [--folder 目录] [--tag 标签] [--json]` | 列出笔记 |
| `search <查询> [--limit N] [--json]` | 全文搜索，返回匹配行、上下文与相对路径 |
| `read <笔记> [--heading 标题] [--json]` | 按路径 / 标题 / 别名读取笔记，可按标题只取某个章节 |
| `write <路径或标题> --content 文本 \| --stdin [--append \| --prepend] [--json]` | 写入、创建、追加或前置内容 |
| `new <标题> [--folder 00-Inbox] [--template 模板] [--json]` | 从模板或空白新建笔记（重名自动加序号） |
| `links <笔记> [--json]` | 出链、反向链接与未解析链接 |
| `tags [--json]` | 标签列表及计数 |
| `graph [--format mermaid\|json]` | 双链图谱（Mermaid 或 JSON） |
| `stats [--json]` | 知识库统计：笔记数、字数、链接数、Top 标签等 |
| `daily [YYYY-MM-DD] [--json]` | 打开或创建每日日记 |
| `agents [--write]` | 输出或写入 `AGENTS.md` 协作规范 |
| `index [--write]` | 输出或写入 `AI-INDEX.md` 全库索引（供其他 AI 快速浏览知识库内容） |
| `mcp [--kb 路径]` | 启动 MCP Server（stdio，换行分隔 JSON-RPC 2.0） |
| `serve [--port 3789] [--host 127.0.0.1] [--write] [--token 令牌]` | 启动本地 HTTP API |
| `setup <客户端> [--write] [--kb 路径]` | 生成或写入客户端配置片段 |

### 搜索语法

`search` 与 MCP 的 `search_notes`、HTTP 的 `/api/search` 使用同一套查询解析：

| 写法 | 含义 |
| --- | --- |
| `关键词` | 多个词按 AND 匹配 |
| `"精确短语"` | 连续短语匹配 |
| `-排除词` | 排除包含该词的笔记 |
| `/正则/` | 正则表达式（如 `/TODO:\s*整理/`） |
| `tag:读书`、`tag:领域/知识管理` | 按标签筛选（`tag:a/b` 精确匹配嵌套标签） |
| `file:卡片` | 筛选文件名 / 标题 |
| `path:02-Knowledge` | 筛选相对路径 |
| `section:标题` | 只在指定标题章节内匹配 |
| `task:todo` / `task:done` | 匹配未完成 / 已完成的任务行 |

示例：

```bash
lingxi search "tag:方法 卡片 -草稿" --kb ~/Documents/灵犀知识库
lingxi read "卡片笔记法" --heading "原则" --json
lingxi links "卡片笔记法" --json
lingxi new "周会纪要" --template 会议记录 --folder 00-Inbox
printf '# 灵感\n\n来自命令行\n' | lingxi write 00-Inbox/灵感.md --stdin
lingxi daily 2026-12-29 --json
lingxi agents --write
```

## MCP Server

```bash
~/.lingxi/bin/lingxi mcp --kb "/Users/you/Documents/灵犀知识库"
```

- 传输：stdio，**换行分隔的 JSON-RPC 2.0**（每行一条消息，无 `Content-Length` 头）
- 协议版本：`2025-06-18`
- 日志：不输出任何非协议内容到 stdout；调试日志仅在设置 `LINGXI_DEBUG` 时写 stderr
- 写入限制：只允许知识库内的相对路径

### 工具（`tools/list`）

| 工具 | 作用 | 主要参数 |
| --- | --- | --- |
| `search_notes` | 全文搜索（支持全部操作符） | `query`、`limit` |
| `read_note` | 读取全文、元数据、标题与链接 | `note`、可选 `heading` |
| `list_notes` | 列出笔记 | 可选 `folder`、`tag`、`limit` |
| `retrieve_notes` | BM25 片段检索（中英文混合，适合 RAG） | `query`、`limit` |
| `write_note` | 写入 / 追加 / 前置笔记 | `path`、`content`、可选 `mode` |
| `create_note` | 从模板或空白新建笔记 | `title`、可选 `folder`、`template`、`content` |
| `get_links` | 出链、反向链接、未解析链接 | `note` |
| `list_tags` | 标签列表及计数 | 无 |
| `get_graph` | 双链图谱（节点与边） | 可选 `limit` |
| `get_daily_note` | 打开或创建每日日记 | 可选 `date`（`YYYY-MM-DD`） |

`note` / `path` 参数支持相对路径（可省略 `.md`）、标题或别名。工具结果为 JSON 文本，错误时返回 `isError: true`。

### 资源（`resources/list`、`resources/templates/list`、`resources/read`）

- 资源列表提供知识库中的 Markdown 笔记
- 资源模板：`lingxi://note/{path}`（`path` 为 URL 编码后的相对路径），返回 `text/markdown` 内容

## 客户端配置

在应用内「IDE 接入」面板（或命令行 `lingxi setup`）可以预览、复制或写入以下客户端配置。命令会自动优先使用 `~/.lingxi/bin/lingxi` 启动器（Windows 为 `lingxi.cmd`）；未生成启动器时回退为 `node <entry>`。

| 客户端 | 配置位置（`--write`） | 格式 |
| --- | --- | --- |
| Claude Code | 当前目录 `.mcp.json` | `{"mcpServers": {"lingxi": {...}}}` |
| Cursor | `~/.cursor/mcp.json` | `{"mcpServers": {"lingxi": {...}}}` |
| VS Code | 当前目录 `.vscode/mcp.json` | `{"servers": {"lingxi": {"type": "stdio", ...}}}` |
| Codex | `~/.codex/config.toml` | `[mcp_servers.lingxi]` TOML 段（追加，已存在则跳过） |
| Claude Desktop | macOS `~/Library/Application Support/Claude/claude_desktop_config.json`；Windows `%APPDATA%\Claude\claude_desktop_config.json`；Linux `~/.config/Claude/claude_desktop_config.json` | `{"mcpServers": {"lingxi": {...}}}` |
| HTTP API | 不写配置，输出启动命令 | `lingxi serve --kb ... --port 3789` |

```bash
lingxi setup cursor                 # 只打印片段
lingxi setup cursor --write         # 备份并合并写入 ~/.cursor/mcp.json
lingxi setup vscode --write         # 在当前项目生成 .vscode/mcp.json
lingxi setup claude-code --write    # 在当前项目生成 .mcp.json
lingxi setup codex --write          # 追加到 ~/.codex/config.toml
lingxi setup claude-desktop --write
lingxi setup http
```

Claude Code 也可以直接执行输出中的 `claude mcp add lingxi -- ...` 命令。JSON 配置写入前若原文件存在会先备份为 `*.bak-<时间戳>`；已有 `lingxi` 条目会被覆盖更新。

### 客户端配置片段示例

Claude Code / Cursor / Claude Desktop：

```json
{
  "mcpServers": {
    "lingxi": {
      "command": "/Users/you/.lingxi/bin/lingxi",
      "args": ["mcp", "--kb", "/Users/you/Documents/灵犀知识库"]
    }
  }
}
```

VS Code（`.vscode/mcp.json`）：

```json
{
  "servers": {
    "lingxi": {
      "type": "stdio",
      "command": "/Users/you/.lingxi/bin/lingxi",
      "args": ["mcp", "--kb", "/Users/you/Documents/灵犀知识库"]
    }
  }
}
```

Codex（`~/.codex/config.toml`）：

```toml
[mcp_servers.lingxi]
command = "/Users/you/.lingxi/bin/lingxi"
args = ["mcp", "--kb", "/Users/you/Documents/灵犀知识库"]
```

### AGENTS.md

```bash
lingxi agents            # 打印到 stdout
lingxi agents --write    # 写入 <知识库>/AGENTS.md
```

生成的 `AGENTS.md` 包含：知识库位置与数据格式、目录约定、笔记规范（frontmatter / 双链 / 模板 / Callout）、MCP 与 CLI / HTTP 接入方式、AI 行为规范（先检索再回答、标注出处、最小必要修改、写入边界等）。桌面端首次初始化知识库时会自动生成，也可在「IDE 接入」面板一键写入或重新生成。

## HTTP API

```bash
lingxi serve --kb ~/Documents/灵犀知识库 --port 3789
# 可选：--write 开启写入，--token 令牌 要求写入时携带令牌
lingxi serve --write --token "my-secret-token" --port 3789

# 也可以把令牌放在 ~/.lingxi/secrets.env 的 LINGXI_HTTP_TOKEN 中，然后省略 --token
lingxi serve --write --port 3789
```

默认只监听 `127.0.0.1`，响应为 JSON（CORS 允许任意来源，方便本地脚本 / 浏览器扩展调用）。

| 方法与路径 | 说明 |
| --- | --- |
| `GET /`、`GET /health` | 健康检查，返回版本、知识库路径、是否开启写入与端点列表 |
| `GET /api/notes?folder=&tag=` | 列出笔记（可按目录或标签筛选，不返回链接明细） |
| `GET /api/note?path=`（或 `title=` / `note=`） | 读取笔记元数据与正文 |
| `GET /api/search?q=&limit=` | 全文搜索，返回 `{ query, count, results }` |
| `GET /api/retrieve?q=&limit=` | BM25 片段检索，适合 RAG |
| `GET /api/links?path=` | 出链 `outgoing`、反向链接 `backlinks`、未解析 `unresolved` |
| `GET /api/tags` | 标签列表及计数 |
| `GET /api/graph` | 双链图谱 `nodes` / `edges` |
| `POST /api/notes`（也支持 `PUT`） | 写入或新建笔记，**需启动时加 `--write`** |

写入示例：

```bash
# 按路径创建或覆盖（默认 mode=overwrite，可选 append / prepend）
curl -X POST http://127.0.0.1:3789/api/notes \
  -H 'Content-Type: application/json' \
  -H 'X-Lingxi-Token: my-secret-token' \
  -d '{"path":"00-Inbox/新笔记.md","content":"# 新笔记\n\n来自 HTTP API"}'

# 按标题自动命名并放到指定目录（重名自动加序号）
curl -X POST http://127.0.0.1:3789/api/notes \
  -H 'Content-Type: application/json' \
  -H 'X-Lingxi-Token: my-secret-token' \
  -d '{"title":"标题新建","folder":"00-Inbox"}'
```

写入保护与错误码：

- 未开启 `--write` 时写请求返回 `403`
- 设置 `--token` 后，写入请求需携带 `X-Lingxi-Token` 头（或 `?token=` 查询参数），缺失 / 错误返回 `401`
- 路径逃逸、非法 JSON、缺少字段返回 `400`；笔记不存在返回 `404`；请求体上限 2MB
- 若在非本机地址（`--host 0.0.0.0` 等）开启写入且未设置令牌，CLI 会打印警告

## 库接口（Node.js）

`tools/lingxi/lib/` 供 CLI、MCP、HTTP 与 Electron 主进程共用：

| 模块 | 主要导出 |
| --- | --- |
| `kb.cjs` | `buildVault`、`searchNotes`、`resolveNoteByKey`、`applyTemplate`、`renameLinks`、`ensureDailyNote`、`safeRel`、`parseFrontmatter`、`extractWikiLinks` 等 |
| `retrieval.cjs` | `retrieve(root, query, options)`、`invalidate()`（BM25 + 中文分词，带缓存） |
| `config.cjs` | `VERSION`、`resolveKb`、`lingxiHome`、`secretsFile`、`parseEnvFile`、`readSecrets`、`readBridgeConfig`、`writeBridgeConfig`、`mcpCommand` |
| `agents.cjs` | `buildAgentsDoc(options)` |
| `mcp.cjs` | `startMcpServer({ kb })` |
| `http.cjs` | `startHttpServer({ kb, port, host, write, token })` |

`buildVault(root)` 返回 `{ root, notes, assets, tags, backlinks, unresolved, graph, totalWords }` 等可 JSON 序列化的数据（内部查找表不可枚举）。

## 测试

```bash
npm run test:cli
```

`test/smoke.mjs` 为零依赖冒烟测试（当前 16 项），在临时目录中隔离运行，覆盖：

- `buildVault` 解析 frontmatter、标签、别名、双链、嵌入、反链与图谱
- `searchNotes` 的全部操作符、BM25 检索、模板变量替换、重命名联动、每日日记
- 配置解析与 `AGENTS.md` 生成
- 全部 CLI 子命令、`setup` 各客户端配置与 `--write`
- MCP stdio 全流程：`initialize`、`tools/list`、全部工具调用、resources、错误与写保护
- HTTP API 只读端点、写入保护、令牌校验、路径逃逸防护、`CLI serve` 子进程

## 打包说明

`package.json` 的 `build.extraResources` 会把 `tools/lingxi/bin` 与 `tools/lingxi/lib` 复制到安装包的 `resources/lingxi/`。Electron 主进程在打包后从 `process.resourcesPath/lingxi` 加载 `kb.cjs` 与 `agents.cjs`，并由用户首次启动应用时生成 `~/.lingxi/bin/lingxi` 启动器。因此安装包分发后，IDE / AI 客户端仍可通过同一启动器使用 CLI 与 MCP Server。
