# ChatGPT 导航整合迁移（2026-12-06）

用户在103.0.0-local后明确要求中性灰、细长、可收起到侧边、不注册快捷键，并整合到AI Chat Enhancer方便更新。独立导航器103.1.0-local在ChatGPT立即退出，不创建面板/监听器；其他网站旧运行体不变。原name、namespace、matches/grants与Raw更新入口保留。

后续ChatGPT导航的唯一维护入口是 `AlexbeatsZ/ai-chat-enhancer/vendor/conversation-navigator.js`，设计位于该仓库 `docs/design/conversation-navigation.md`。本仓库原ChatGPT模块、构建和对应回归已迁走，避免重复维护。复用前重新审查目标项目docs/design及当前DOM，不能把已归档选择器当作现行事实。

增强脚本发布0.5.0：灰度MD3、264px面板、30px右侧折叠栏，21导航DOM及22整合交互回归。图片/附件、搜索/书签、虚拟历史补全仍保留，dot跳过。旧独立条目的GM存储无法由另一脚本自动读取；不宣称书签已跨条目迁移。

更新身份同时修复：0.4.0增强脚本的显示名已AI Chat Enhancer，但基础name/namespace仍旧Renderer；0.4.1更换了身份。新Release的旧文件名资产保留旧身份，canonical文件保持新身份，运行代码相同；已有安装优先从原条目更新，不要求删旧重装。

103.0.0-local的历史实现和验证可通过Git记录查看。
