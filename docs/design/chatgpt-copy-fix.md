# ChatGPT Copy Fix

## Output contract

2026-11-30: 用户希望复制 ChatGPT 内嵌图形的源码, 格式不限于 JS. 对真实页面 `img[data-d-component="svg"]` 的 data:image/svg+xml 和组件内原生 SVG, 提供明确的“复制 SVG 源码”按钮. 从当前 DOM 原始属性读取并复制纯文本, 不执行、不重建图形, 不把 SVG 伪称为完整组件的交互逻辑. 选项切换后读取最新 src; MathJax/KaTeX 公式与图标排除. 没有可访问源码的 canvas/远程位图不提供虚假代码. 不克隆/替换 React 控件, 不增加 grants/matches/connect 或内置到 Markdown.

3.4.14-local：按钮为图形内右上角的 20px 复制图标，悬停或键盘聚焦时可见。原图与控件仍是兄弟节点，CSS 锚在实际图形边框，旧内核以边框坐标定位。锚标记从复制的原生 SVG 移除，图形与页面原有控件保持原位。

- Copy replies, tables and non-editable message selections as Markdown in `text/plain`.
- Inline math uses `$...$`; display math uses compact single-line `$$...$$`. Preserve TeX `\\` row separators.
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
