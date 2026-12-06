# Goal

将 Chrome 中由篡改猴管理的用户脚本（排除 LinkSwift）及超星下载助手发布到可供篡改猴自动更新的 GitHub 仓库，并为 Translator 与 Dark Model 提供加密的多设备设置同步。

# Current State

- 2026-12-06 Copy Fix 3.5.4-local：无SVG的slider/select等控件卡片新增同一复制入口；box size与字面背景色及SVG原宽度保留。29复制回归及离线控件/再导出联动通过；实际晶格HTML副本五个10px图例圆点恢复。真实对话旧SVG可复制、两类纯控件无入口已复现；合并脚本安装实页复验待完成。

- 2026-12-06: AI Conversation Navigator `103.0.0-local` adds the MD3 ChatGPT-only runtime; Gemini/Claude and other sites retain legacy adapters per user scope. Edit `lib/conversation-navigator.js`, then `npm run build:navigator`; do not edit its generated region in the standalone script. Modern `data-accepted-prompt-id` and legacy user-role markup are supported; `role="img"` failure placeholders count as pictures. Whole virtual windows may disappear, so retain an ordered ID cache and use the explicit history sweep to complete it. `/dot` and `/dots` are excluded both at install and SPA runtime. 19 DOM / 16 Chromium interaction checks pass; actual Tampermonkey installation is not yet verified. Design: `docs/design/ai-conversation-navigator.md`.

- 2026-12-05: README 顶部提供当前四脚本与 Android 模块的统一目录和稳定安装链接。Mac Chrome/OMEN/ROG 四脚本已迁移；Windows 旧 Copy Fix 停用。平板模块 0.2.0 已验收，Mac/OMEN Shale 已迁移整合版0.4.0，平板ChromeXt四项新版本已回读且私有同步保留；用户随后授权手机与平板删除旧身份后重装；当前四 JS 版本为 Site1.0.1、AI0.4.1、Dark2.1.5-dr4.9.128、Chaoxing1.1.3，两端原生模块0.2.0。正式基础 @name、namespace 与源头一致；Dark 移动私有下载入口亦为 dark-mode.user.js。

- 2026-12-05: Dark Mode / Chaoxing Plus 独立发布至 `AlexbeatsZ/dark-mode` / `AlexbeatsZ/chaoxing-plus`；本仓库旧入口仅桥接新更新地址，其他脚本保留。

- 2026-12-04 Copy Fix 3.5.3-local已发布（单资产Release469998422）：透明前景线条按钮、原生SVG继承字体/颜色、数学TeX元数据和透明HTML外层；29复制/4同步、离线交互及Shale0.2.6最终包转换/撤销通过。已整合Renderer0.3.10并经Mac Shale原更新器安装；Chrome/Tampermonkey现有安装未代验。

- 2026-12-03 Copy Fix 3.5.2-local 修复正文、表格、正文混选；脚本可作为 Advanced LaTeX Renderer 的构建输入，共用页面复制实例。29 个复制回归通过，保留旧 Raw 更新入口供过渡。

- 2026-12-03 Copy Fix 3.5.1-local 已将所有公式复制输出统一为标准 LaTeX 定界符：行内 `\(...\)`、展示单行 `\[...\]`（涵盖回复按钮、表格按钮、选区复制、alr-math 宿主及原文 `$$...$$`/`\[...\]` 规范化）；`protectMarkdownBlocks` 与 `compactDisplayMathBlocks` 同步适配 `\[...\]`。28 单元、4 同步单测、语法/URL/秘密扫描及与 Renderer 0.3.7 联合的 11 项 arm64 Chrome 端到端测试通过。原 name/namespace/matches/grants 及 Raw 更新地址不变。

- 2026-12-01 Copy Fix 3.5.0-local 已发布并由 Mac Shale 原更新器安装（ID/开关/权限/存储保持），实现完整 DIL 组件复制和独立离线 HTML；与 Shale 0.1.125 的附件转换配合。27 单元及独立 Chromium 交互通过，Shale 隔离库验证原位显式引用和撤销。真实登录 ChatGPT 程序读取与 Chrome 已安装脚本待验收；不能用合成 fiber 代替实页证据。构建 `npm run build:copy`，原 name/namespace/matches/grants 不变。

- 2026-11-30 ChatGPT Copy Fix 3.4.14-local 已发布并经日用 Mac Shale 0.1.118 原更新器安装。原生或 data URI SVG 图的右上角仅在悬停或键盘聚焦时显示 20px 复制图标。23 单元、Chrome（含定位回退）和 Shale 正式包实测图标和剪贴板，原 Raw 更新地址已回读新版。

- 2026-11-30 ChatGPT Copy Fix 3.4.13-local新增内嵌图形“复制 SVG 源码”：读取当前img SVG data URI或组件原生SVG；切换选项后复制最新源，不伪造完整交互JS。23单元、独立Chrome与Shale117正式dir包真实剪贴板通过（包括权限拒绝回退、原选择/草稿恢复、流式组件）。源码已提交推送、独立Release已公开（ID463559263），原Raw元数据返回3.4.13-local；安装态仍3.4.12-local，Tampermonkey真实安装未回读。权限、身份、更新地址保持；不内置MD。

- 2026-11-29 ChatGPT Copy Fix 完整公式宿主兼容源码已验证，17 单元及渲染器的双方集成浏览器路径通过；3.4.12-local已发布且Mac Shale日用经原管理器更新，Renderer0.3.4实际搭配；17单元及双方集成通过，未新增本仓库功能或更改脚本权限。设计和本月日志记录完整来源与边界。

- 2026-11-23: Dark Model 2.1.3 makes the sync address configurable. Default is `127.0.0.1:17892` on ROG. On other devices, enter the ROG MagicDNS FQDN on port 17892 in the settings. The server repository was renamed `dark-model-sync-server`, now syncs Dark Model only, and is exposed through tailscale serve. KISS/Translator sync is retired.

- 2026-11-11: 超星下载助手 `1.1.1` 位于 `scripts/chaoxing-download-helper.user.js`，从用户提供的 `1.1.0` 导入。名称 `超星下载助手`、命名空间 `local.chaoxing.courseware` 和运行逻辑保留。安装与更新均使用公开仓库 `main` 分支的固定 Raw 地址，未来发布需递增 `@version`。

- 2026-10-04: AI Conversation Navigator `102.0.2-local` identifies AlexbeatsZ as the independent maintainer; homepage/source/support/update/download metadata targets this repository. Runtime matches the user's supplied `102.0.1` script. Release metadata checks and full validation (20 existing tests) pass. Keep the legacy name/namespace and GM keys for installation/bookmark continuity. Design: `docs/design/ai-conversation-navigator.md`; read it before changing identity, release metadata or bookmark storage.

- 2026-09-27: ChatGPT Copy Fix v3.4.11-local adapts to the new semantic Markdown/turn attributes and accessible reply-copy labels. All 16 copy regressions pass; Chrome clipboard tests pass on synthetic and current-page DOM fixtures (35 formulas, 20 display blocks). Tampermonkey installation remains user-owned because browser tools block extension URLs.
- Copy formatting/renderer design: `docs/design/chatgpt-copy-fix.md`; verification: `docs/testing/chatgpt-copy-fix.md`. Read the design before changing copy serialization or event interception.

- 2026-09-11: Dark Model v2.1.2-dr4.9.128 migrates runtime sync from GitHub Gist to the private ROG loopback service at 127.0.0.1:17892. OMEN/Mac reuse SSH-over-Tailscale forwards; automatic pull interval is 1 hour; legacy Gist credentials are scrubbed on state write.

- 已从下载目录导入 AI Conversation Navigator、ChatGPT Copy Fix、Dark Model；LinkSwift 未导入。来源 SHA-256 记录在 `imports.json`。
- Translator 已由 `AlexbeatsZ/kiss-translator` 和 GitHub Pages 发布，不在本仓库重复维护。
- 四个本地脚本已写入公开 `@updateURL` 和 `@downloadURL`，公开仓库为 `AlexbeatsZ/tampermonkey-scripts`，默认分支 `main`。
- Dark Model 2.1.1 直接接受 GitHub Gist 专用令牌与加密口令，按规则合并并端到端加密；个人网站列表已从公开源码默认值移除。
- Translator v2.0.29 在网页翻译页提供可见同步卡片，只同步 `transOpen: "false"` 的“不自动翻译的网站”域名列表；语言、引擎、API、快捷键、调优、字幕和其他规则字段一律不同步。
- `tampermonkey-scripts` 的 `main` 与 `codex/userscript-sync` 已发布提交 `8cb1a39`；Dark Model Raw 返回 v2.1.1，使用直接 Gist 凭据入口，远端树无 LinkSwift。
- Translator 源码提交 `77806d8` 与 GitHub Pages 提交 `d63193f` 已发布；公开 userscript、`version.txt` 和 Options UI 均验证为 v2.0.29，且同步卡片存在。
- 同步设计：`docs/design/sync-architecture.md`。修改更新地址、凭据处理、合并或同步 UI 前必须阅读。

# Active Work

- [x] Publish AI Conversation Navigator as an explicitly independent maintenance version with repository metadata and installation compatibility documentation.

- [x] Repair ChatGPT Copy Fix for the September 2026 renderer; preserve code/list indentation and avoid delayed clipboard overwrites.

- [x] Migrate Dark Model sync from GitHub Gist to the private ROG backend with a separate /v1/dark-model-config document.
- [x] Deploy the updated ROG server, publish Dark Model, and verify OMEN/Mac/ROG runtime sync. Verified 2026-09-11: Dark Model central state has 34 effective rules, KISS remains at 49 site exclusions, and ROG storage is AES-256-GCM ciphertext.

- [x] 导入脚本并排除 LinkSwift。
- [x] 添加自动更新地址、来源清单、秘密扫描和同步核心测试。
- [x] 为 Dark Model 添加加密 Gist 同步、逐规则冲突合并、删除墓碑、每日拉取和修改后上传。
- [x] 运行完整验证，创建公开 GitHub 仓库，提交并推送。
- [x] 验证远端树、Raw 安装地址和 LinkSwift 不存在。
- [x] 完成两仓库构建、测试、秘密扫描和发布。
- [ ] 用户在各设备填写相同的最小 `gist` 权限令牌与加密口令，并进行首次实机同步。

# Build / Run / Test

- Navigator: `npm run build:navigator`, `npm run test:navigator`, `npm run test:navigator:browser`. Browser tests use isolated headless Chromium, falling back to installed Chrome. Set `ACN_OUTPUT_DIR` for synthetic preview HTML/PNGs; private conversation captures must never be committed.

- Portable diagram checks: `node tools/copy-fix-interactive-browser.mjs`; final Shale package: `COPY_FIX_CONVERT=1 node tools/copy-fix-shale-widget.mjs <exe>`. These use synthetic programs and isolated profiles/Vaults.
- Install isolated test dependencies with `npm ci`; copy regressions: `npm run test:copy`.
- Chrome acceptance fixture: `node tools/copy-fix-browser-fixture.cjs` (loopback port 18367). Optional `--live <temporary DOM capture>`; never commit conversation captures.

- 完整本地验证：`.\tools\validate.ps1`。
- 单测：`node --test .\tests\dark-model-sync-core.test.cjs`。
- 验证会检查脚本语法、更新地址、LinkSwift 排除、常见凭据和私网/Tailscale 地址。
- 实机验收需要用户覆盖安装新版脚本，并在第二台设备验证 Translator 与 Dark Model 规则拉取；不要清空现有 GM 存储。

# Durable Lessons

- `chrome://extensions/` 与 `chrome-extension://` 页面受浏览器控制安全策略保护。不要通过 Chrome Profile、Local Storage、IndexedDB、原始 CDP 或其他浏览器表面绕过；使用篡改猴官方导出作为数据边界。
- 篡改猴无需凭据自动更新要求公开脚本 URL；代码公开与配置数据私密必须分层。Secret Gist 本身不是访问控制，配置正文必须加密。
- Dark Model 的个人规则曾嵌在公开默认值中并含私网地址；发布前应清空源码默认规则，依靠现有 GM 存储首次上传到加密 Gist。
