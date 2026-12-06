# 手机和平板脚本命名重装验收 — 2026-12-05

用户明确允许手机、平板删除旧脚本后重装，配置可重置；此次从基础 @name、namespace 到仓库/实际下载文件均使用正式名称。此前仅本地化显示名的安装已删除。

| 模块 | 仓库 | 实际分发文件 | Redmi K70 | Xiaomi Pad 6 Pro |
| --- | --- | --- | --- | --- |
| Site Timezone | AlexbeatsZ/site-timezone | site-timezone.user.js | 1.0.1 | 1.0.1 |
| AI Chat Enhancer | AlexbeatsZ/ai-chat-enhancer | ai-chat-enhancer.user.js | 0.4.1 | 0.4.1 |
| Dark Mode | AlexbeatsZ/dark-mode | dark-mode.user.js | 2.1.5-dr4.9.128 | 2.1.5-dr4.9.128 |
| Chaoxing Plus | AlexbeatsZ/chaoxing-plus | chaoxing-plus.user.js | 1.1.3 | 1.1.3 |
| AI Chat Enhancer 原生模块 | AlexbeatsZ/ai-chat-enhancer-xposed（私有） | ai-chat-enhancer-xposed-release.apk | 0.2.0/code2 | 0.2.0/code2 |

## 真机确认

- 四 JS 通过 ChromeXt 官方管理页删除旧身份，再经官方安装确认/Install UserScript 菜单安装。无浏览器配置数据库或原始 CDP 读写。
- 两端恢复 chrome1dm 下载模块、重启 Chrome 后，从官方详情页逐项回读上表版本；列表只含四个正式名称和既有 LinkSwift，没有旧 Renderer、Dark Model、旧中文时区或超星身份。LinkSwift 未修改。
- 各脚本 namespace 为对应的 canonical GitHub 仓库 URL。公开 updateURL/downloadURL 对应正式文件；AI 使用已发布的 Release latest 资产，安装包与 CI 正式资产逐字一致。
- Dark Mode 移动分发保留既有私有 transport/token，内联同版 sync core。文件及两个私有更新 URL 均改为 dark-mode.user.js；新认证下载 HTTP200，旧 dark-model.user.js 入口 HTTP404。ROG 后端0.2.1原位部署，端口、认证、密钥、加密数据、代理配置未更改。私有用户脚本始终 git ignored，不放入 Release。
- 两端 Android 原生模块均为非调试0.2.0/code2，包名和签名保留、原 firstInstallTime 保留，Vector 作用域仍为 com.openai.chatgpt/user0。手机本轮原位升级并确认新进程公式/整段复制适配器加载。平板沿用前轮完整混排和独立代码复制验收；手机没有重复完整 UI/复制验收。

## 发布与检查

- AI0.4.1：双范围 metadata/权限/运行时一致性构建通过；GitHub Release 流水线成功，11个正式资产公开。完整 CI 运行单元、扩展与用户脚本浏览器检查。
- Dark2.1.5：语法与4项同步核心回归通过；Chaoxing1.1.3语法通过；两者 Release 已公开。
- 私有后端0.2.1：canonical 名称和更新路径、凭据保留及重复刷新幂等的合成回归通过，服务健康 HTTP200；公开的是无私有部署脚本的源码 ZIP。
- 桌面浏览器与 Shale 本轮未重复安装。此前验收版本仍分别记录于 userscript-naming-20261205.md；新公开更新会使用 canonical 元数据。

## 清理

安装时临时停用的 chrome1dm 两端均恢复 enabled；ChromeXt 与原生 AI 模块保持 enabled。任务临时目录为 /tmp/.agents/mobile-script-naming/ 及 ROG同名 Temp/.agents 目录，包含私有安装载荷，结束时清理；ADB reverse 和本地安装服务器一并移除。只关闭本任务创建的 ChromeXt/安装源码标签，原网页保留。
