# ChatGPT Copy Fix

## Output contract

2026-12-03 / 3.5.2-local：复制横跨正文与表格时按 Markdown 块序列化，表格前后留空行；选区端点跨过单元格边界时带上完整表头和分隔行，单格内继续复制实际选区。旧脚本和合并版共用同一个页面实例标记，升级重叠期间不会重复注册复制。Renderer 构建时内嵌同一份发布源码。用于合并版时，通过用户脚本管理器提供的页面窗口定位 DIL 组件的 React 源数据。

2026-12-01 / 3.5.0-local：DIL 交互图默认复制完整可执行 `js-widget`，包含原编译程序、常量、控件当前值、便携运行时及 MIT 声明。复制图标仍为图形右上角 20px 小图标，仅悬停或聚焦显示，成功/错误也不变成文字按钮。Alt+点击复制独立离线 HTML；Shift+点击才复制当前 SVG。普通非 DIL 的 SVG 保持原复制行为。

从当前组件根节点的 React fiber 只读查找所属回复程序，不请求会话 API、不读令牌、不替换网站钩子；查找有层数及节点数上限。没有完整程序时显示明确错误，不把静态 SVG 冒充交互导出。依赖 ChatGPT 私有 props 结构，网站升级可能需要调整。实际登录回复的程序提取尚未验收；合成组件验证不能替代该验收。

运行时复用 MIT 项目 `Disdjj/intelligent-ui-demo`（固定 SHA 见 vendor README），保留来源与许可。原程序负责滑块和图形联动，离线 Worker 执行；Shale 则在既有不允许 Worker 的隔离图表 frame 内使用相同协议。未知组件明确报错。当前已覆盖滑块、常见选择控件与 SVG 的联动，不能承诺任何网站任意组件均可搬运。公式使用当前 MathML 快照，变化后找不到相同 TeX 的公式显示源码。

Shale 粘贴即渲染，图表通过 `setHtmlExport` 提供当前状态的 HTML。用户点宿主文件图标后由 Shale 写入配置的附件目录，代码块原位变成 `![[附件路径.html]]`，支持撤销；脚本本身不写 Vault。HTML 无 CDN/网络依赖，控件与原程序一起保存。整段所属 DIL 程序可能包含同一回复其他组件的依赖，仅展示被复制图对应子树。请勿公开导出包含私人信息的程序。

修改便携运行时时先改 `lib/interactive-export/`、`vendor/`，然后 `npm run build:copy` 更新发布的单文件。复用其他项目代码前，重新审查其 docs/design，不直接复制能力和安全假设。

- Copy replies, tables and non-editable message selections as Markdown in `text/plain`.
- 2026-12-03 / 3.5.1-local：Inline math uses `\(...\)`; display math uses compact single-line `\[...\]`. Preserve TeX `\\` row separators. Raw `$$...$$` display blocks outside code are normalized to compact `\[...\]`, and `protectMarkdownBlocks` protects both `\[...\]` and `$$...$$`.
- Keep one blank line around headings, horizontal rules, blockquotes, code and tables. Keep only necessary line breaks around lists and display math. Collapse prose soft breaks using the user's existing Obsidian policy.
- Code content and nested-list indentation survive whitespace normalization. DOM text is already entity-decoded; do not parse serialized Markdown as HTML.
- Leave code-copy buttons, editable selections and unrelated copy controls to their native handlers.

## Renderer compatibility

2026-11-29：识别增强渲染器的完整 `alr-math[data-alr-tex]` 宿主，优先读取该属性，
展示属性读取 `data-alr-display`。SVG 内 `data-latex` 可能只是子表达式，不能代替宿主源码。
排除 `data-alr-hidden` 原渲染层、`.alr-copy` 辅助文本及复制按钮。选择端点沿既有
外层公式扩展路径到 `alr-math`，避免局部 glyph 选区丢失下标或复制重复层。
本批不改变既有紧凑展示公式输出规则，不补写缺失的数学符号。

Verified against the user's Chrome ChatGPT page on 2026-09-27:

- The current renderer has no `.markdown`, `[data-message-author-role]` or `copy-turn-action-button` test ID.
- Assistant prose is `[data-markdown-text-style="assistant-message"]`.
- Turn boundaries are `[data-content-search-turn-key]` and `[data-turn-key]`.
- The reply copy button has an accessible `复制` label inside `.turn-action-controls`. Require both the toolbar and assistant content before intercepting a generic copy label.
- Formula wrappers supply `data-math-source` and `data-math-display`. KaTeX annotations remain another supported source. Selection endpoints inside glyphs expand to the outer source wrapper.
- Retain the older message-role, `.markdown` and test-ID routes for other rollout variants.

Capture the click before React's native turn handler, stop propagation only when a nonempty Markdown result exists, and write once. Pointerdown/mousedown plus delayed retries can overwrite another copy initiated shortly afterwards. Restore focus and selection if a hidden textarea is needed as clipboard fallback.

## Verification boundary

`npm run test:copy` covers both renderers, selection events, math, table escaping, code, nested lists, native-handler exclusions, fallback focus and consecutive-copy races.

`node tools/copy-fix-browser-fixture.cjs` serves a synthetic fixture at `http://127.0.0.1:18367`. The optional `--live <temporary DOM file>` replays a captured turn locally. Read the actual Chrome clipboard after reply/table button clicks and real Ctrl+C; a programmatic `execCommand('copy')` can return without changing the clipboard when the page is not focused.

Do not publish a captured conversation or clipboard contents. A DOM replay proves conversion and browser clipboard behavior, but installation and the userscript manager's execution context still require refreshing ChatGPT after updating the installed script.

## 2026-12-04 透明工具按钮和便携SVG

复制/导出角落按钮只显示随页面前景色的线条，不使用底板或外框。便携播放器的SVG工厂使用稳定容器内的原生SVG，让currentColor和字体从所在HTML继承；状态更新只替换该容器内容。数学容器保留原始TeX属性供Shale的既有原生渲染器排版，离线独立HTML继续保留MathML。导出文档外层透明、无固定最小高度。复用到其他项目时重新审查docs/design，不直接复制宿主能力或配色规则。

## 2026-12-06 控件入口与字面样式

真实无机化学对话中的“结合选择性的数量级”和“氧缺陷与平均Cu氧化态”有slider但无SVG，不能只扫描绘图节点。无绘图的控件最近box/card提供同一复制入口，保存所属组件tag/序号，在原程序树定位子树，完整程序/常量及当前值仍沿原协议；不把DOM快照当作联动程序。SVG入口仍沿原graphIndex/cardDepth，避免改变既有图的选择。

实际晶格样本使用box size=10px/background=#478CCB等字面属性画图例。便携渲染器必须处理size双向尺寸及字面颜色，状态更新清除旧值。SVG外层遵守原width，不能把原44%同行图全部拉为100%。样本原文留在临时夹具，不进入公开仓库。

## 2026-12-09 原生 SVG 子元素

SVG 子树按原标签名用浏览器的 SVG 命名空间创建，不维护元素白名单。旧适配层在转原生 SVG 前人工筛选标签，遗漏 marker，导致箭头图整体报错；symbol、pattern 等同样受阻。它们属于浏览器原生 SVG，不经过 DIL 组件工厂，也不应被当成未知 DIL 组件。保留原有事件/内部属性过滤、属性名转换、片段链接规则及离线/宿主隔离。

回归需通过实际复制入口覆盖 js-widget、独立离线 HTML、滑块更新及带当前状态的再次导出；检查 marker 定义与引用和 symbol/pattern 的原生命名空间。用户提供的完整程序仅用于私有临时验证，不入公开仓库。复用其他项目实现前重新审查其 docs/design，不直接复制能力和安全假设。


## 2026-12-10 纯布局层次图入口

部分 ChatGPT 层次图仅用 `box`/`text`/`icon` 排版，没有 graph SVG 或控件。
复制入口只附着到 DIL response 内有边框（或 card）、至少两个内层 box/card 且含 icon
的最外层候选卡片；不附着到整个 response、普通正文、公式、代码或编辑区域。
嵌套卡片只保留外层一个入口，同一 response 内并列独立卡片各自保留入口。

沿既有完整程序协议保存卡片自身的 component tag/index，`parent:false`，而非取第一个
控件的父节点。普通点击仍复制 js-widget，Alt+点击复制独立 HTML，离线/再导出保持
当前子树；不把静态 DOM 片段或小箭头图标冒充完整交互程序。未读取到完整源码时沿用
明确错误，不从整条回复扩大导出。

流式插入/移除、组件类型与边框属性改变时重算所属 response 的候选；内层先完成后外层
补齐时撤去内层入口，控件/graph 出现或图标移除时撤去失效布局入口。按钮的布局/控件
模式变化时重建监听，避免旧闭包继续使用过期导出方式。复用其他项目代码前重新审查
双方 `docs/design`，不能直接复制 DOM、React props 与宿主隔离假设。
