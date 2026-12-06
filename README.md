# Tampermonkey Scripts

这个仓库保存需要跨设备更新的用户脚本；LinkSwift 明确排除。脚本源码公开，便于篡改猴直接检查 `@updateURL`。个人网站规则、GitHub 令牌、加密口令、API Key 和 Cookie 不进入仓库。

## 目前使用的四个脚本

产品名称保留正式英文拼写，仓库和发布文件统一用小写 `kebab-case`，用户脚本扩展名为 `.user.js`。

| 名称 | 仓库 | 版本 | 安装入口 |
| --- | --- | --- | --- |
| Site Timezone | [site-timezone](https://github.com/AlexbeatsZ/site-timezone) | 1.0.1 | [安装](https://raw.githubusercontent.com/AlexbeatsZ/site-timezone/main/site-timezone.user.js) |
| AI Chat Enhancer | [ai-chat-enhancer](https://github.com/AlexbeatsZ/ai-chat-enhancer) | 0.5.0 | [安装整合版](https://github.com/AlexbeatsZ/ai-chat-enhancer/releases/latest/download/ai-chat-enhancer.user.js) |
| Dark Mode | [dark-mode](https://github.com/AlexbeatsZ/dark-mode) | 2.1.5-dr4.9.128 | [安装](https://raw.githubusercontent.com/AlexbeatsZ/dark-mode/main/dark-mode.user.js) |
| Chaoxing Plus | [chaoxing-plus](https://github.com/AlexbeatsZ/chaoxing-plus) | 1.1.3 | [安装](https://raw.githubusercontent.com/AlexbeatsZ/chaoxing-plus/main/chaoxing-plus.user.js) |

AI Chat Enhancer 已整合公式增强与 Copy Fix，展示公式有带定界符和纯 TeX 两个复制按钮。
使用整合版的设备停用独立 ChatGPT Copy Fix，Shale 只使用整合版。

已有安装优先从原条目检查更新，保留脚本 UUID、开关和 GM 数据；显示名称和仓库名称可以变化，安装身份按迁移桥接保留。
本仓库的旧 Dark Model 和超星下载助手文件只提供迁移入口，新安装使用上表。
OMEN 原超星条目可从 [旧名称迁移入口](https://raw.githubusercontent.com/AlexbeatsZ/tampermonkey-scripts/main/scripts/chaoxing-download-helper.user.js) 覆盖，之后更新地址指向独立仓库。

Android ChatGPT 模块同名 **AI Chat Enhancer**，位于私有 [ai-chat-enhancer-xposed](https://github.com/AlexbeatsZ/ai-chat-enhancer-xposed)；
[0.2.0 签名 APK](https://github.com/AlexbeatsZ/ai-chat-enhancer-xposed/releases/latest/download/ai-chat-enhancer-xposed-release.apk) 沿用原包名和签名。
浏览器脚本与原生 App 模块分别安装。用户随后授权手机与平板删旧重装。两端采用正式基础名称和 canonical namespace；浏览器四脚本版本如上，原生模块均为签名正式 0.2.0。Dark Mode 移动端私有分发文件同样为 `dark-mode.user.js`，保留既有私有认证和同步后端。

提问导航脚本：[AI Conversation Navigator](https://raw.githubusercontent.com/AlexbeatsZ/tampermonkey-scripts/main/scripts/ai-conversation-navigator.user.js)。
LinkSwift 不属于本仓库和本轮四脚本迁移范围。Translator 的历史实现保留供查阅，当前同步服务仅服务 Dark Mode。

## ChatGPT 交互图

Copy Fix 3.5.0-local 的图形右上角为悬停显示的复制图标。点击复制可粘贴到 Shale 的交互图，Alt+点击复制独立 HTML，Shift+点击复制当前 SVG。Shale 0.1.125 提供文件图标，保存到配置的附件目录并原位留下 `![[…html]]`。需要可读取的完整 DIL 程序；读取失败会提示错误。真实登录页面的私有程序结构仍需验收，详见 `docs/design/chatgpt-copy-fix.md`。

## Chaoxing Plus

当前版本 `1.1.3`，独立维护于 `AlexbeatsZ/chaoxing-plus`。保留原章节课件识别、PDF 下载/打开和章节切换清理逻辑，只迁移发布元数据与名称。
已有条目覆盖更新后保存新的主页、源码、问题反馈、更新检查和下载地址，后续从独立仓库更新。

## AI Conversation Navigator：ChatGPT 已归入整合版

从 `103.1.0-local` 开始，独立导航器在ChatGPT不再运行，避免与AI Chat Enhancer的灰色提问侧栏重复；其他网站沿用原适配。导航源码和回归已迁至 `AlexbeatsZ/ai-chat-enhancer`，以后只更新增强脚本即可取得ChatGPT导航、公式和复制功能。

AI Chat Enhancer 0.5.0采用灰色MD3细长面板和右侧折叠窄栏，不注册导航快捷键。已有增强脚本优先在原条目检查更新；0.4.0或更早身份直接安装时用Release的 `chatgpt-advanced-latex-renderer.user.js`，canonical 0.4.1或新安装用 `ai-chat-enhancer.user.js`。这些资产运行功能相同，保留不同安装身份，避免被误认为新脚本。不要同时安装两条增强脚本。

独立导航器本身保留原name、namespace和Raw更新地址；无需新装导航器。独立导航器的GM书签不会自动跨条目读取。旧实现背景与迁移见 [导航器设计](docs/design/ai-conversation-navigator.md)。

## Translator / Dark Model multi-device sync

Both userscripts now use the private ROG loopback sync service instead of GitHub Gist. ROG hosts `127.0.0.1:17892`; OMEN and Mac reuse their SSH-over-Tailscale local forwards, so the userscripts always talk to the same loopback URL.

Dark Model synchronizes only its default mode and per-site `darkreader/filter/off` rules. Local edits upload after a short debounce, clean devices pull once per hour, and `????` forces a pull/merge immediately. Server data is AES-256-GCM encrypted at rest. No GitHub token, Gist ID, or sync passphrase is required in the userscript.

## 验证

在 PowerShell 中运行：

```powershell
npm ci
.\tools\validate.ps1
```

验证包含 JavaScript 语法、同步合并/加密测试、更新地址、LinkSwift 排除以及常见秘密和私网地址扫描。

ChatGPT Copy Fix 在可取得 SVG 源码的内嵌图旁显示“复制 SVG 源码”，复制当前选项的原始图形代码。它不会把静态 SVG 冒充完整交互组件，也不为没有可访问源码的位图/canvas 提供虚假代码。

DOM/复制回归测试运行 `npm run test:copy`。浏览器验收页运行 `node tools/copy-fix-browser-fixture.cjs`，然后访问 `http://127.0.0.1:18367`；选区测试需按实际 Ctrl+C/Cmd+C。参见 [复制设计](docs/design/chatgpt-copy-fix.md) 与 [验证记录](docs/testing/chatgpt-copy-fix.md)。

## 来源

早期导入脚本的原始下载文件及 SHA-256 记录在 [imports.json](./imports.json)。超星下载助手来自用户提供的 `1.1.0` 脚本，沿用其 MIT 许可证。Dark Model 内嵌 Dark Reader 4.9.128，保留其 MIT 许可证文本；Translator 仍遵循其原仓库的 GPL-3.0 许可证。
