// ==UserScript==
// @name         ChatGPT Copy Fix
// @namespace    local.cgpt.mdlatex.copy
// @version      3.5.6-local
// @description  Copy ChatGPT replies/tables as Markdown with compact \[...\] / \(...\) LaTeX, and complete interactive diagrams as offline HTML.
// @author       local
// @homepageURL  https://github.com/AlexbeatsZ/tampermonkey-scripts
// @downloadURL  https://raw.githubusercontent.com/AlexbeatsZ/tampermonkey-scripts/main/scripts/chatgpt-copy-fix.user.js
// @updateURL    https://raw.githubusercontent.com/AlexbeatsZ/tampermonkey-scripts/main/scripts/chatgpt-copy-fix.user.js
// @match        *://chatgpt.com/*
// @match        *://*.chatgpt.com/*
// @match        *://chat.openai.com/*
// @grant        none
// @license      MIT
// ==/UserScript==

(function () {
    'use strict';

    const pageWindow = typeof unsafeWindow === 'undefined' ? window : unsafeWindow;
    const root = document.documentElement;
    if (root.hasAttribute('data-cgpt-markdown-copy') || pageWindow.__CGPTMdLatexCopyV3411) return;
    root.setAttribute('data-cgpt-markdown-copy', '');
    pageWindow.__CGPTMdLatexCopyV3411 = true;

    const INLINE_MATH_LEFT = '\\(';
    const INLINE_MATH_RIGHT = '\\)';
    const DISPLAY_MATH_LEFT = '\\[';
    const DISPLAY_MATH_RIGHT = '\\]';

    /**
     * Obsidian 换行策略：
     * - 展示公式统一压成单行：\[...\]。
     * - 标题、分割线、引用块、代码块、表格：前后保留一个空行。
     * - 列表、展示公式：只保留必要断行，不额外空行。
     * - 普通正文：连续换行最多压成一个换行；单个软换行删除。
     */
    const OBSIDIAN_SHRINK_NEWLINES = true;
    const OBSIDIAN_PRESERVE_MARKDOWN_STRUCTURE = true;

    /**
     * 选区复制时只写入 text/plain。
     * 原先同时写入 text/html，Obsidian 会优先读取 HTML，并把 <br> 转成 Markdown 硬换行，
     * 表现为每一行末尾多出两个空格，进而破坏表格。
     */
    const SELECTION_COPY_WRITE_HTML = false;

    const STRUCTURE_BLANK_AROUND_KINDS = new Set(['heading', 'hr', 'quote', 'code', 'table']);
    const STRUCTURE_LINE_AROUND_KINDS = new Set(['math', 'list', 'indent']);

    const COPY_BUTTON_SELECTOR = '[data-testid="copy-turn-action-button"]';
    // ChatGPT's September 2026 renderer no longer has message roles, .markdown,
    // or copy-button test IDs. Use its semantic Markdown and turn attributes.
    const ASSISTANT_MARKDOWN_SELECTOR = '[data-markdown-text-style="assistant-message"]';
    const MESSAGE_SELECTOR = '[data-message-author-role], [data-markdown-text-style="assistant-message"], [data-markdown-text-style="user-message"]';
    const TURN_SELECTOR = '[data-testid^="conversation-turn-"], [data-turn], [data-turn-key], [data-content-search-turn-key]';
    const MATH_SELECTOR = [
        'alr-math[data-alr-tex]',
        '.katex-display',
        '.katex',
        'mjx-container',
        'math',
        '[role="math"]',
        '[data-latex]',
        '[data-tex]',
        '[data-math]',
        '[data-math-source]',
        '[data-latex-source]',
        '[data-testid="math-inline"]',
        '[data-testid="math-block"]',
        '[data-testid="math-display"]',
        '.math-inline',
        '.math-block',
        '.math-display',
        '[class*="math-inline"]',
        '[class*="math-block"]',
        '[class*="math-display"]',
    ].join(', ');

    const RAW_DISPLAY_RE = /\\\[([\s\S]*?)\\\]/g;
    const RAW_DOLLAR_DISPLAY_RE = /\$\$([\s\S]*?)\$\$/g;
    const RAW_INLINE_RE = /\\\(([\s\S]*?)\\\)/g;

    function isEditable(node) {
        if (!node) return false;
        for (let n = node; n; n = n.parentNode) {
            if (
                n.nodeType === Node.ELEMENT_NODE &&
                n.matches('input, textarea, [contenteditable="true"], [contenteditable]')
            ) {
                return true;
            }
        }
        return false;
    }

    function asElement(node) {
        if (!node) return null;
        return node instanceof Element ? node : node.parentElement;
    }

    function decodeHTMLEntities(text) {
        const parser = new DOMParser();
        return parser.parseFromString(String(text), 'text/html').documentElement.textContent || '';
    }

    function escapeMarkdownText(text) {
        // 保持 ChatGPT 文本尽量原样，只做极少量处理。
        return String(text).replace(/\u00A0/g, ' ');
    }

    function escapeInlineCode(text) {
        const s = String(text);
        const maxRun = Math.max(0, ...Array.from(s.matchAll(/`+/g), m => m[0].length));
        const fence = '`'.repeat(maxRun + 1 || 1);
        return `${fence}${s}${fence}`;
    }

    function normalizeUrl(url) {
        if (!url) return '';
        try {
            return new URL(url, location.href).href;
        } catch (_) {
            return url;
        }
    }

    function wrapInlineMath(tex) {
        return `${INLINE_MATH_LEFT}${String(tex).trim()}${INLINE_MATH_RIGHT}`;
    }

    function compactDisplayTex(tex) {
        // Obsidian 在引用块等嵌套结构中，对单行 $$...$$ 的兼容性更好。
        // TeX 中普通换行通常等价于空格；矩阵/换行请保留源码里的 \\。
        return String(tex)
            .replace(/\r\n?/g, '\n')
            .split('\n')
            .map(line => line.trim())
            .filter(Boolean)
            .join(' ')
            .trim();
    }

    function wrapDisplayMath(tex) {
        const body = compactDisplayTex(tex);
        return body ? `\n${DISPLAY_MATH_LEFT}${body}${DISPLAY_MATH_RIGHT}\n` : '';
    }

    function convertRawTexDelimiters(text) {
        return String(text)
            .replace(RAW_DISPLAY_RE, (_, body) => wrapDisplayMath(body))
            .replace(RAW_DOLLAR_DISPLAY_RE, (_, body) => wrapDisplayMath(body))
            .replace(RAW_INLINE_RE, (_, body) => wrapInlineMath(body));
    }

    function getAttributeFromSelfOrDescendant(root, names) {
        if (!root || !(root instanceof Element)) return '';

        const candidates = [root];
        for (const name of names) {
            const descendant = root.querySelector?.(`[${name}]`);
            if (descendant) candidates.push(descendant);
        }

        for (const candidate of candidates) {
            for (const name of names) {
                const value = candidate.getAttribute?.(name)?.trim();
                if (value) return value;
            }
        }

        return '';
    }

    function looksLikeTex(text) {
        const value = String(text || '').trim();
        if (!value) return false;

        // 新版 ChatGPT 会把原始 TeX 放进公式容器的 aria-label，而不再保证
        // 渲染树内存在 <annotation>。排除纯 UI 标签，避免复制出“math/公式”。
        if (/^(math|formula|equation|latex|公式|数学公式)$/i.test(value)) return false;

        return true;
    }

    function unwrapTexDelimiters(text) {
        const value = String(text || '').trim();
        const rawDisplay = value.match(/^\\\[([\s\S]*)\\\]$/);
        if (rawDisplay) return rawDisplay[1].trim();

        const rawInline = value.match(/^\\\(([\s\S]*)\\\)$/);
        if (rawInline) return rawInline[1].trim();

        const dollarDisplay = value.match(/^\$\$([\s\S]*)\$\$$/);
        if (dollarDisplay) return dollarDisplay[1].trim();

        const dollarInline = value.match(/^\$([^$][\s\S]*?)\$$/);
        if (dollarInline) return dollarInline[1].trim();

        return value;
    }

    function getTexSource(root) {
        if (!root || !root.querySelector) return '';

        // The enhanced renderer owns the complete source. Its SVG may contain
        // data-latex on individual subexpressions, which cannot reconstruct it.
        if (root.matches('alr-math[data-alr-tex]')) return root.getAttribute('data-alr-tex') || '';

        const ann = root.querySelector(
            'annotation[encoding="application/x-tex"], annotation[encoding="LaTeX"], annotation'
        );
        const annotationTex = ann?.textContent?.trim() || '';
        if (annotationTex) return annotationTex;

        // 2026-09 ChatGPT 公式 DOM：原始源码可能只保存在可访问性/数据属性中。
        const attributeTex = getAttributeFromSelfOrDescendant(root, [
            'data-math-source',
            'data-latex-source',
            'data-latex',
            'data-tex',
            'data-math',
            'alttext',
            'aria-label',
        ]);

        if (looksLikeTex(attributeTex)) return unwrapTexDelimiters(attributeTex);

        // 另一种新版结构把原始 TeX 放在仅供屏幕阅读器读取的节点中，
        // 可见层则只有渲染后的 HTML/SVG。旧脚本会把两层都当作噪声删掉。
        const accessibleSource = root.querySelector(
            '[data-math-source], [data-latex-source], .sr-only, [class*="sr-only"]'
        )?.textContent?.trim() || '';

        return looksLikeTex(accessibleSource) ? unwrapTexDelimiters(accessibleSource) : '';
    }

    function isDisplayMathElement(el) {
        if (!el || !(el instanceof Element)) return false;
        return Boolean(
            el.getAttribute('data-alr-display') === 'block' ||
            el.getAttribute('data-math-display') === 'true' ||
            el.classList.contains('katex-display') ||
            el.style.display === 'block' ||
            el.querySelector?.('.katex-display, [data-math-display="true"], math[display="block"], [data-testid="math-block"], [data-testid="math-display"]') ||
            el.closest([
                '.katex-display',
                '[data-math-display="true"]',
                '[data-testid="math-block"]',
                '[data-testid="math-display"]',
                '.math-block',
                '.math-display',
                '[class*="math-block"]',
                '[class*="math-display"]',
            ].join(', ')) ||
            el.getAttribute('display') === 'block' ||
            el.getAttribute('display') === 'true'
        );
    }

    function mathToMarkdown(el) {
        const tex = getTexSource(el);
        if (!tex) return '';

        return isDisplayMathElement(el)
            ? wrapDisplayMath(tex)
            : wrapInlineMath(tex);
    }

    function closestMathElement(node) {
        const el = asElement(node);
        if (!el) return null;

        let math = el.closest(MATH_SELECTOR);
        // A selection can start in a KaTeX glyph. Expand through the outer
        // source/display wrapper, which survives even without MathML annotation.
        for (let parent = math?.parentElement; parent; parent = parent.parentElement) {
            if (parent.matches(MESSAGE_SELECTOR)) break;
            if (parent.matches(MATH_SELECTOR)) math = parent;
        }
        return math;
    }

    function isHiddenOrNoise(el) {
        if (!(el instanceof Element)) return false;

        if (el.matches('[data-alr-hidden], .alr-copy, .alr-copy-button')) return true;

        if (el.matches('script, style, noscript, svg, button, textarea, input')) return true;

        // ChatGPT UI 噪声
        if (el.matches(
            [
                '.sr-only',
                '[role="tooltip"]',
                '[data-testid="copy-turn-action-button"]',
                '[data-testid="good-response-turn-action-button"]',
                '[data-testid="bad-response-turn-action-button"]',
                '[aria-label="复制"]',
                '[aria-label="复制回复"]',
                '[aria-label="喜欢"]',
                '[aria-label="不喜欢"]',
                '[aria-label="分享"]',
                '[aria-label="更多操作"]',
                '[aria-label="切换模型"]',
                '[data-state="closed"] [data-testid="webpage-citation-pill"]',
            ].join(',')
        )) return true;

        // KaTeX/MathJax 的可见/隐藏层由 mathToMarkdown 单独处理；
        // 如果递归走到内部层，直接跳过，避免 L + L -> LL。
        if (el.matches('.katex-mathml, .katex-html, mjx-assistive-mathml, .MathJax_MathML')) return true;

        return false;
    }

    function getCodeText(codeEl) {
        // innerText 在 Chrome 上能保留 <br> 换行；没有时用手写递归兜底。
        if (typeof codeEl.innerText === 'string' && codeEl.innerText.length > 0) {
            return codeEl.innerText.replace(/\u00A0/g, ' ').replace(/\n+$/g, '');
        }

        function walk(node) {
            if (node.nodeType === Node.TEXT_NODE) return node.nodeValue || '';
            if (node.nodeType !== Node.ELEMENT_NODE && node.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return '';

            if (node.nodeType === Node.ELEMENT_NODE) {
                if (node.tagName === 'BR') return '\n';
                if (node.matches('script, style, button, svg')) return '';
            }

            return Array.from(node.childNodes).map(walk).join('');
        }

        return walk(codeEl).replace(/\u00A0/g, ' ').replace(/\n+$/g, '');
    }

    function getLanguageFromPre(pre) {
        const lang =
            pre.getAttribute('data-language') ||
            pre.querySelector('[class*="language-"]')?.className?.match(/language-([a-zA-Z0-9_-]+)/)?.[1] ||
            pre.querySelector('[class*="cm-"]')?.getAttribute('data-language') ||
            '';

        if (!lang) return '';

        const normalized = String(lang).trim().toLowerCase();
        if (['plaintext', 'text', 'txt'].includes(normalized)) return '';
        return normalized;
    }

    function cleanInline(text) {
        return String(text)
            .replace(/[ \t]+\n/g, '\n')
            .replace(/\n[ \t]+/g, '\n')
            .replace(/[ \t]{2,}/g, ' ');
    }

    function cleanBlock(text) {
        return protectCodeBlocksOnly(String(text), value => value
            .replace(/\u00A0/g, ' ')
            .replace(/[ \t]+\n/g, '\n')
            .replace(/\n{4,}/g, '\n\n\n')
            .trim());
    }

    function makeProtectedToken(index, type = 'BLOCK') {
        return `\uE000CGPT_COPY_PROTECT_${type}_${index}\uE000`;
    }

    function getProtectedTokenType(line) {
        const m = String(line).trim().match(/^\uE000CGPT_COPY_PROTECT_([A-Z]+)_\d+\uE000$/);
        return m ? m[1].toLowerCase() : '';
    }

    function protectMarkdownBlocks(text, transform) {
        const blocks = [];
        const protectedText = String(text).replace(/(```[\s\S]*?```|\\\[[\s\S]*?\\\]|\$\$[\s\S]*?\$\$)/g, block => {
            const type = block.startsWith('```') ? 'CODE' : 'MATH';
            const token = makeProtectedToken(blocks.length, type);
            blocks.push({ token, block, type });
            return token;
        });

        let out = transform(protectedText);

        blocks.forEach(({ token, block }) => {
            // 不能用 replaceAll(token, block)：replacement 里的 $$ 会被当成替换语法压成 $。
            out = out.split(token).join(block);
        });

        return out;
    }

    function protectCodeBlocksOnly(text, transform) {
        const blocks = [];
        const protectedText = String(text).replace(/```[\s\S]*?```/g, block => {
            const token = makeProtectedToken(blocks.length, 'CODEONLY');
            blocks.push({ token, block });
            return token;
        });

        let out = transform(protectedText);

        blocks.forEach(({ token, block }) => {
            out = out.split(token).join(block);
        });

        return out;
    }

    function compactDisplayMathBlocks(text) {
        return protectCodeBlocksOnly(String(text), value => {
            return value.replace(/\\\[([\s\S]*?)\\\]/g, (_, body) => {
                const compact = compactDisplayTex(body);
                return compact ? `${DISPLAY_MATH_LEFT}${compact}${DISPLAY_MATH_RIGHT}` : '';
            });
        });
    }

    function isProtectedTokenLine(line) {
        return Boolean(getProtectedTokenType(line));
    }

    function markdownLineKind(line) {
        const s = String(line || '');
        const t = s.trim();

        if (!t) return 'blank';

        const tokenType = getProtectedTokenType(t);
        if (tokenType === 'code' || tokenType === 'codeonly') return 'code';
        if (tokenType === 'math') return 'math';

        if (/^#{1,6}\s+/.test(t)) return 'heading';
        if (/^>\s?/.test(t)) return 'quote';
        if (/^([-*+]\s+|\d+[.)]\s+)/.test(t)) return 'list';
        if (/^\s{2,}\S/.test(s)) return 'indent';
        if (/^\|.*\|$/.test(t)) return 'table';
        if (/^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?$/.test(t)) return 'table';
        if (/^-{3,}$/.test(t)) return 'hr';

        return 'plain';
    }

    function isMarkdownStructuralLine(line) {
        return markdownLineKind(line) !== 'blank' && markdownLineKind(line) !== 'plain';
    }

    function newlineCountBetween(prevLine, nextLine, originalCount) {
        const prevKind = markdownLineKind(prevLine);
        const nextKind = markdownLineKind(nextLine);

        if (prevKind === 'blank' || nextKind === 'blank') return 0;

        // 引用块内部必须保持逐行引用，不能在每一行 quote 之间塞空行。
        if (prevKind === 'quote' && nextKind === 'quote') return 1;

        // 表格内部必须逐行相邻，不能在每一行之间塞空行；只在表格整体前后加空行。
        if (prevKind === 'table' && nextKind === 'table') return originalCount > 1 ? 2 : 1;

        // 标题、分割线、引用块、代码块、表格：前后一个空行，即两个 \n。
        if (
            STRUCTURE_BLANK_AROUND_KINDS.has(prevKind) ||
            STRUCTURE_BLANK_AROUND_KINDS.has(nextKind)
        ) {
            return 2;
        }

        // 列表、表格、展示公式等：只保留必要断行，不额外空行。
        if (
            STRUCTURE_LINE_AROUND_KINDS.has(prevKind) ||
            STRUCTURE_LINE_AROUND_KINDS.has(nextKind)
        ) {
            return 1;
        }

        // 普通正文：删除单个软换行；多个换行最多压成一个换行。
        // 这样不会自动制造段落空行，也不会把两个 DOM 段落完全粘死。
        return Math.min(1, Math.max(0, originalCount - 1));
    }

    function shrinkPlainTextNewlineRuns(segment) {
        if (!OBSIDIAN_SHRINK_NEWLINES) return String(segment);

        const parts = String(segment).split(/(\n+)/g);

        for (let i = 1; i < parts.length; i += 2) {
            const run = parts[i];
            const prevLine = parts[i - 1].split('\n').pop() || '';
            const nextLine = (parts[i + 1] || '').split('\n')[0] || '';

            const nextCount = OBSIDIAN_PRESERVE_MARKDOWN_STRUCTURE
                ? newlineCountBetween(prevLine, nextLine, run.length)
                : Math.min(1, Math.max(0, run.length - 1));

            parts[i] = '\n'.repeat(nextCount);
        }

        return parts.join('');
    }

    function collapseExtraBlankLinesFinal(text) {
        const out = protectMarkdownBlocks(
            String(text),
            value => shrinkPlainTextNewlineRuns(value
                .replace(/[ \t]+\n/g, '\n')
                .replace(/[ \t]+$/gm, ''))
        );

        return compactDisplayMathBlocks(out).trim();
    }

    function serializeChildren(el, ctx) {
        return Array.from(el.childNodes)
            .map(child => serializeNode(child, ctx))
            .join('');
    }

    function normalizeTableCell(text) {
        return cleanInline(text)
            .trim()
            .replace(/\n+/g, '<br>')
            .replace(/(^|[^\\])((?:\\\\)*)\|/g, '$1$2\\|');
    }

    function serializeTable(table, ctx) {
        const rows = Array.from(table.rows);
        if (!rows.length) return '';

        const matrix = rows.map(row =>
            Array.from(row.children)
                .filter(cell => ['TH', 'TD'].includes(cell.tagName))
                .map(cell => normalizeTableCell(serializeChildren(cell, { ...ctx, inTable: true })))
        ).filter(row => row.length);

        if (!matrix.length) return '';

        const colCount = Math.max(...matrix.map(r => r.length));
        const normalized = matrix.map(row => {
            const r = row.slice();
            while (r.length < colCount) r.push('');
            return r;
        });

        const hasHeader = rows[0].querySelector('th') || table.querySelector('thead');
        const header = hasHeader ? normalized[0] : normalized[0].map((_, i) => `Column ${i + 1}`);
        const body = hasHeader ? normalized.slice(1) : normalized;

        const lines = [];
        lines.push(`| ${header.join(' | ')} |`);
        lines.push(`| ${header.map(() => '---').join(' | ')} |`);
        for (const row of body) {
            lines.push(`| ${row.join(' | ')} |`);
        }

        return `\n\n${lines.join('\n')}\n\n`;
    }

    function serializeList(listEl, ctx, ordered) {
        const items = Array.from(listEl.children).filter(ch => ch.tagName === 'LI');
        const start = ordered ? Number(listEl.getAttribute('start') || '1') : 0;

        const lines = [];

        items.forEach((li, index) => {
            const marker = ordered ? `${start + index}. ` : '- ';
            let body = serializeChildren(li, { ...ctx, listDepth: (ctx.listDepth || 0) + 1 }).trim();

            // 清理 li 内部段落带来的过多空行
            body = body.replace(/\n{3,}/g, '\n\n');

            const bodyLines = body.split('\n');
            const first = bodyLines.shift() || '';
            const indent = ' '.repeat(marker.length);

            lines.push(`${marker}${first}`);
            for (const line of bodyLines) {
                if (line.trim() === '') {
                    lines.push('');
                } else {
                    lines.push(`${indent}${line}`);
                }
            }
        });

        return `\n${lines.join('\n')}\n`;
    }

    function serializeNode(node, ctx = {}) {
        if (!node) return '';

        if (node.nodeType === Node.TEXT_NODE) {
            const text = escapeMarkdownText(node.nodeValue || '');
            return ctx.inCode ? text : convertRawTexDelimiters(text);
        }

        if (node.nodeType === Node.DOCUMENT_FRAGMENT_NODE) {
            return Array.from(node.childNodes).map(child => serializeNode(child, ctx)).join('');
        }

        if (node.nodeType !== Node.ELEMENT_NODE) return '';

        const el = node;

        if (isHiddenOrNoise(el)) return '';

        // 整个公式节点直接转 TeX，不递归进入 MathML/HTML 双层结构。
        if (el.matches(MATH_SELECTOR)) {
            const md = mathToMarkdown(el);
            if (md) return md;
        }

        const tag = el.tagName;

        if (tag === 'BR') return '\n';

        if (/^H[1-6]$/.test(tag)) {
            const level = Number(tag.slice(1));
            const body = cleanInline(serializeChildren(el, ctx)).trim();
            if (!body) return '';
            return `\n${'#'.repeat(level)} ${body}\n`;
        }

        if (tag === 'P') {
            const body = cleanInline(serializeChildren(el, ctx)).trim();
            return body ? `\n${body}\n` : '';
        }

        if (tag === 'STRONG' || tag === 'B') {
            const body = serializeChildren(el, ctx).trim();
            return body ? `**${body}**` : '';
        }

        if (tag === 'EM' || tag === 'I') {
            const body = serializeChildren(el, ctx).trim();
            return body ? `*${body}*` : '';
        }

        if (tag === 'S' || tag === 'DEL') {
            const body = serializeChildren(el, ctx).trim();
            return body ? `~~${body}~~` : '';
        }

        if (tag === 'CODE') {
            // pre code 由 PRE 处理。
            if (el.closest('pre')) {
                return getCodeText(el);
            }

            return escapeInlineCode(getCodeText(el));
        }

        if (tag === 'PRE') {
            const codeEl = el.querySelector('code') || el;
            const code = getCodeText(codeEl);
            const lang = getLanguageFromPre(el);
            return `\n\`\`\`${lang}\n${code}\n\`\`\`\n`;
        }

        if (tag === 'A') {
            const text = cleanInline(serializeChildren(el, ctx)).trim();
            const href = normalizeUrl(el.getAttribute('href') || '');
            if (!text) return '';
            if (!href || href.startsWith('javascript:')) return text;
            return `[${text}](${href})`;
        }

        if (tag === 'UL') return serializeList(el, ctx, false);
        if (tag === 'OL') return serializeList(el, ctx, true);

        if (tag === 'BLOCKQUOTE') {
            const body = cleanBlock(serializeChildren(el, ctx));
            if (!body) return '';
            return `\n${body.split('\n').map(line => line ? `> ${line}` : '>').join('\n')}\n`;
        }

        if (tag === 'TABLE') return serializeTable(el, ctx);

        if (tag === 'THEAD' || tag === 'TBODY' || tag === 'TFOOT' || tag === 'TR' || tag === 'TD' || tag === 'TH') {
            return serializeChildren(el, ctx);
        }

        if (tag === 'HR') return '\n---\n';

        if (tag === 'IMG') {
            const alt = el.getAttribute('alt') || '';
            const src = normalizeUrl(el.getAttribute('src') || '');
            return src ? `![${alt}](${src})` : alt;
        }

        // ChatGPT 常见容器：div/section/main/span 等。
        const body = serializeChildren(el, ctx);

        if (['DIV', 'SECTION', 'ARTICLE', 'MAIN', 'HEADER', 'FOOTER'].includes(tag)) {
            return `\n${body.trim()}\n`;
        }

        return body;
    }

    function markdownFromRoot(root) {
        const raw = serializeNode(root, {});
        // DOM textContent has already decoded entities. Parsing Markdown as HTML
        // erases literal tags/comparisons in code and can decode entities twice.
        return collapseExtraBlankLinesFinal(cleanBlock(raw));
    }

    function htmlFromPlainText(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML.replace(/\n/g, '<br>');
    }

    function isInsideChatMessage(node) {
        return Boolean(asElement(node)?.closest(MESSAGE_SELECTOR));
    }

    function cloneExpandedSelection(selection) {
        const container = document.createElement('div');

        for (let i = 0; i < selection.rangeCount; i++) {
            const range = selection.getRangeAt(i).cloneRange();
            const firstCell = asElement(range.startContainer)?.closest('td, th');
            const lastCell = asElement(range.endContainer)?.closest('td, th');
            const firstTable = firstCell?.closest('table');
            const lastTable = lastCell?.closest('table');
            // Preserve the header and delimiters when selection crosses cells.
            // Selection entirely inside one cell stays local.
            if (firstCell !== lastCell) {
                if (firstTable) range.setStartBefore(firstTable);
                if (lastTable) range.setEndAfter(lastTable);
            }

            // 如果只选中公式的一部分，扩展到整个公式节点，避免只拿到可见 HTML 层。
            const startMath = closestMathElement(range.startContainer);
            if (startMath && (!firstTable || firstCell === lastCell)) {
                try { range.setStartBefore(startMath); } catch (_) {}
            }

            const endMath = closestMathElement(range.endContainer);
            if (endMath && (!lastTable || firstCell === lastCell)) {
                try { range.setEndAfter(endMath); } catch (_) {}
            }

            container.appendChild(range.cloneContents());
        }

        return container;
    }

    function selectionLooksRelevant(selection) {
        if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return false;
        if (isEditable(selection.anchorNode) || isEditable(selection.focusNode)) return false;

        const a = asElement(selection.anchorNode);
        const f = asElement(selection.focusNode);

        return Boolean(
            a?.closest(MESSAGE_SELECTOR) ||
            f?.closest(MESSAGE_SELECTOR) ||
            asElement(selection.getRangeAt(0).commonAncestorContainer)?.closest(MESSAGE_SELECTOR)
        );
    }

    function onCopy(event) {
        const selection = window.getSelection();
        if (!selectionLooksRelevant(selection)) return;
        if (!event.clipboardData) return;

        const fragmentRoot = cloneExpandedSelection(selection);
        const text = markdownFromRoot(fragmentRoot);

        if (!text) return;

        event.clipboardData.setData('text/plain', text);
        if (SELECTION_COPY_WRITE_HTML) {
            event.clipboardData.setData('text/html', htmlFromPlainText(text));
        }

        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
    }

    async function writeTextToClipboard(text) {
        try {
            await navigator.clipboard.writeText(text);
            return true;
        } catch (_) {
            const focused = document.activeElement;
            const selection = window.getSelection();
            const ranges = selection ? Array.from({ length: selection.rangeCount },
                (_, i) => selection.getRangeAt(i).cloneRange()) : [];
            const textarea = document.createElement('textarea');
            textarea.value = text;
            textarea.setAttribute('readonly', '');
            textarea.style.position = 'fixed';
            textarea.style.left = '-999999px';
            textarea.style.top = '-999999px';

            document.body.appendChild(textarea);
            selection?.removeAllRanges();
            textarea.focus();
            textarea.select();

            let ok = false;
            try {
                ok = document.execCommand('copy');
            } catch (_) {
                ok = false;
            }

            textarea.remove();
            if (focused?.isConnected) focused.focus({ preventScroll: true });
            if (selection) {
                selection.removeAllRanges();
                for (const range of ranges) selection.addRange(range);
            }
            return ok;
        }
    }

    function findTurnRootFromCopyButton(button) {
        return button.closest(TURN_SELECTOR);
    }

    function getMarkdownRootsFromTurn(turn) {
        if (!turn) return [];

        const currentRoots = Array.from(turn.querySelectorAll(ASSISTANT_MARKDOWN_SELECTOR));
        if (currentRoots.length) return currentRoots.filter(root => !root.closest('pre'));

        /**
         * v3 + one v3.4 fix:
         * 同一个 assistant turn 里可能出现“先回复—思考—再回复”的多个
         * data-message-author-role="assistant" 消息块。这里收集同一 turn 里的所有
         * assistant markdown 块，避免只复制第一段回复。
         */
        const assistantMessages = Array.from(
            turn.querySelectorAll(`${MESSAGE_SELECTOR}[data-message-author-role="assistant"]`)
        );

        let roots = [];
        for (const msg of assistantMessages) {
            const markdowns = Array.from(msg.querySelectorAll('.markdown'));
            if (markdowns.length) {
                roots.push(...markdowns);
            } else {
                roots.push(msg);
            }
        }

        // 用户消息或 DOM 结构变化时的兜底。
        if (!roots.length) {
            roots = Array.from(turn.querySelectorAll(MESSAGE_SELECTOR)).map(msg => {
                return msg.querySelector('.markdown') || msg;
            });
        }

        return Array.from(new Set(roots)).filter(root => {
            if (!root || !root.isConnected) return false;
            if (root.closest('pre')) return false;
            return true;
        });
    }

    function getNativeCopyTextFromButton(button) {
        const turn = findTurnRootFromCopyButton(button);
        const markdownRoots = getMarkdownRootsFromTurn(turn);
        if (!markdownRoots.length) return '';

        const parts = markdownRoots
            .map(root => markdownFromRoot(root))
            .map(s => s.trim())
            .filter(Boolean);

        return collapseExtraBlankLinesFinal(cleanBlock(parts.join('\n\n')));
    }

    function findTableFromTableCopyButton(button) {
        if (!button) return null;

        // 当前 ChatGPT 表格结构通常是：
        // .TyagGW_tableWrapper > table + sticky copy-button container。
        // 不依赖哈希类名前缀，优先找最近的 table wrapper/container，再取其中的 table。
        const wrapper = button.closest(
            '.TyagGW_tableWrapper, .TyagGW_tableContainer, [class*="tableWrapper"], [class*="tableContainer"]'
        );
        if (wrapper) {
            const table = wrapper.querySelector('table');
            if (table) return table;
        }

        // 兜底：向上找若干层父节点，寻找同一容器里的 table。
        for (let n = button.parentElement, depth = 0; n && depth < 8; n = n.parentElement, depth++) {
            const table = n.querySelector?.('table');
            if (table) return table;
        }

        return null;
    }

    function isTableCopyButtonEvent(event) {
        const target = asElement(event.target);
        if (!target) return null;

        const button = target.closest('button');
        if (!button) return null;
        if (button.closest('pre')) return null;

        const label = `${button.getAttribute('aria-label') || ''} ${button.getAttribute('title') || ''}`
            .trim()
            .toLowerCase();

        const looksLikeTableCopyButton =
            (label.includes('复制') && label.includes('表格')) ||
            (label.includes('copy') && label.includes('table'));

        if (!looksLikeTableCopyButton) return null;

        const table = findTableFromTableCopyButton(button);
        if (!table) return null;

        return { button, table };
    }

    function getTableCopyTextFromButton(button) {
        const table = findTableFromTableCopyButton(button);
        if (!table) return '';

        const text = serializeTable(table, {});
        return collapseExtraBlankLinesFinal(cleanBlock(text));
    }

    function copyFromTableButtonEvent(event) {
        const info = isTableCopyButtonEvent(event);
        if (!info) return;

        const text = getTableCopyTextFromButton(info.button);
        if (!text) return;

        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();

        void writeTextToClipboard(text);
    }

    function isTurnCopyButtonEvent(event) {
        const target = asElement(event.target);
        if (!target) return null;

        const button = target.closest('button');
        if (!button) return null;

        // 避免误伤代码块自己的复制按钮。
        if (button.closest('pre')) return null;

        if (!button.matches(COPY_BUTTON_SELECTOR)) {
            // A generic Copy label is only a reply action in the turn toolbar.
            // This keeps code/table copies and unrelated page controls native.
            const label = (button.getAttribute('aria-label') || button.getAttribute('title') || '').trim();
            if (!/^(copy(?: response| reply)?|复制(?:回复|回答)?)$/i.test(label)) return null;
            if (!button.closest('.turn-action-controls')) return null;
            const turn = findTurnRootFromCopyButton(button);
            if (!turn?.querySelector(ASSISTANT_MARKDOWN_SELECTOR) &&
                !turn?.querySelector('[data-message-author-role="assistant"]')) return null;
        }

        return button;
    }

    function copyFromNativeButtonEvent(event) {
        const button = isTurnCopyButtonEvent(event);
        if (!button) return;

        const text = getNativeCopyTextFromButton(button);
        if (!text) return;

        // Capture stops the event before React's turn handler. Write only once:
        // delayed retries can overwrite a later selection/table copy.
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();

        void writeTextToClipboard(text);
    }

    function installListeners(root) {
        // Ctrl/Cmd+C 或右键复制。
        root.addEventListener('copy', onCopy, true);

        // ChatGPT 表格自己的“复制表格”按钮。
        // 它不是 turn copy button，需要单独接管，否则公式会走原生表格复制路径。
        root.addEventListener('click', copyFromTableButtonEvent, true);

        // ChatGPT 原生“复制回复”按钮。
        // click supports pointer and keyboard activation without disrupting focus.
        root.addEventListener('click', copyFromNativeButtonEvent, true);
    }

    /* BEGIN PORTABLE HTML BUILDER */
var portableDocument=(()=>{var o=Object.defineProperty;var r=Object.getOwnPropertyDescriptor;var c=Object.getOwnPropertyNames;var l=Object.prototype.hasOwnProperty;var s=(t,e)=>{for(var i in e)o(t,i,{get:e[i],enumerable:!0})},d=(t,e,i,a)=>{if(e&&typeof e=="object"||typeof e=="function")for(let n of c(e))!l.call(t,n)&&n!==i&&o(t,n,{get:()=>e[n],enumerable:!(a=r(e,n))||a.enumerable});return t};var p=t=>d(o({},"__esModule",{value:!0}),t);var u={};s(u,{createInteractiveHtml:()=>m});function m(t){let e={...t,inline:!1},i=JSON.stringify(e).replace(/</g,"\\u003c");return`<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; style-src 'unsafe-inline'; img-src data: blob:; worker-src blob:; connect-src 'none'; base-uri 'none'; form-action 'none'"><title>`+String(t.title||"\u4EA4\u4E92\u56FE").replace(/[<>&"]/g,n=>({"<":"&lt;",">":"&gt;","&":"&amp;",'"':"&quot;"})[n])+"</title><style>"+t.css+`
html,body{height:auto;min-height:0;background:transparent}body{display:flow-root;margin:0;padding:0;color:CanvasText;color-scheme:light dark}#interactive-root{max-width:1000px;margin:auto}#interactive-status{font:14px system-ui;color:#b45309}</style></head><body><p id="interactive-status">\u6B63\u5728\u542F\u52A8\u4EA4\u4E92\u7EC4\u4EF6\u2026</p><main id="interactive-root" class="dil-root"></main><script type="application/json" id="cgpt-interactive-payload">`+i+`<\/script><script>new Function(JSON.parse(document.querySelector("#cgpt-interactive-payload").textContent).player)();<\/script><!-- Portable renderer: Disdjj/intelligent-ui-demo (MIT).
`+t.license.replace(/--/g,"\u2014")+"--></body></html>"}return p(u);})();
    /* END PORTABLE HTML BUILDER */

    /* BEGIN PORTABLE DIL ASSETS */
    const portableDIL = {"player":"(()=>{function it(e){let t={...e,inline:!1},n=JSON.stringify(t).replace(/</g,\"\\\\u003c\");return`<!doctype html>\n<html lang=\"zh-CN\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; style-src 'unsafe-inline'; img-src data: blob:; worker-src blob:; connect-src 'none'; base-uri 'none'; form-action 'none'\"><title>`+String(e.title||\"\\u4EA4\\u4E92\\u56FE\").replace(/[<>&\"]/g,i=>({\"<\":\"&lt;\",\">\":\"&gt;\",\"&\":\"&amp;\",'\"':\"&quot;\"})[i])+\"</title><style>\"+e.css+`\nhtml,body{height:auto;min-height:0;background:transparent}body{display:flow-root;margin:0;padding:0;color:CanvasText;color-scheme:light dark}#interactive-root{max-width:1000px;margin:auto}#interactive-status{font:14px system-ui;color:#b45309}</style></head><body><p id=\"interactive-status\">\\u6B63\\u5728\\u542F\\u52A8\\u4EA4\\u4E92\\u7EC4\\u4EF6\\u2026</p><main id=\"interactive-root\" class=\"dil-root\"></main><script type=\"application/json\" id=\"cgpt-interactive-payload\">`+n+`<\\/script><script>new Function(JSON.parse(document.querySelector(\"#cgpt-interactive-payload\").textContent).player)();<\\/script><!-- Portable renderer: Disdjj/intelligent-ui-demo (MIT).\n`+e.license.replace(/--/g,\"\\u2014\")+\"--></body></html>\"}function c(e,t){let n=document.createElement(e);return t&&(n.className=t),n}function $(e){return String(e??\"\").replace(/[&<>\"]/g,t=>({\"&\":\"&amp;\",\"<\":\"&lt;\",\">\":\"&gt;\",'\"':\"&quot;\"})[t])}var rt={0:0,1:4,2:8,3:12,4:16,5:20,6:24,8:32},ot={none:0,xs:4,sm:8,md:12,lg:16,xl:24,\"2xl\":32};function H(e){return e==null||e===!1?\"\":typeof e==\"number\"?(rt[e]??e*4)+\"px\":/^\\d+$/.test(e)?(rt[e]??Number(e)*4)+\"px\":e in ot?ot[e]+\"px\":String(e)}function A(e){return e==null||e===\"\"?\"\":typeof e==\"number\"?e+\"px\":String(e)}function lt(e){return String(e).replace(/^space-/,\"\").replace(/^flex-/,\"\")}function M(e,...t){let n=e;for(let[a,i]of t)a&&(n+=\" \"+i);return n}function m(e,t){e.setAttribute(\"data-d-component\",t.__tag),e.style.width=A(t.width??t.size),e.style.height=A(t.height??t.size),e.style.minWidth=A(t.minWidth),e.style.maxWidth=A(t.maxWidth),e.style.flexShrink=t.shrink===!1||t.size?\"0\":\"\",e.style.background=t.background&&CSS.supports(\"color\",String(t.background))?String(t.background):\"\",e.style.display=t.hidden?\"none\":\"\"}function G(){try{return document.activeElement||null}catch{return null}}function I(e){return Array.isArray(e)?e.map(t=>t!=null&&typeof t==\"object\"?{label:String(t.label??t.value??\"\"),value:t.value??t.label}:{label:String(t),value:t}):[]}function J(e){return t=>{let n=c(\"div\");function a(i){m(n,i),n.className=M(`dil-box dil-${e}`,[i.border,\"dil-border\"],[i.radius,`dil-radius-${i.radius}`],[i.background,`dil-bg-${i.background}`],[i.align,`dil-align-${i.align}`],[i.justify,`dil-justify-${lt(i.justify)}`],[i.wrap,\"dil-wrap\"],[i.flex,\"dil-flex\"],[i.clip,\"dil-clip\"]),n.style.gap=H(i.gap),n.style.padding=H(i.padding),n.style.flex=i.flex&&i.flex!==!0?String(i.flex):\"\",n.style.height=A(i.height??i.size)}return a(t),{node:n,update:a}}}var st={box:J(\"column\"),column:J(\"column\"),row:J(\"row\"),grid(e){let t=c(\"div\",\"dil-grid\");function n(a){m(t,a);let i=Number(a.columns)||2;t.style.gridTemplateColumns=`repeat(auto-fit, minmax(min(100%, max(160px, calc((100% - ${i-1} * var(--gap, 12px)) / ${i}))), 1fr))`,t.style.setProperty(\"--gap\",H(a.gap)||\"12px\"),t.style.gap=H(a.gap)||\"12px\"}return n(e),{node:t,update:n}},\"grid-item\"(e){let t=c(\"div\",\"dil-grid-item\");function n(a){m(t,a),t.style.gridColumn=a.span?`span ${a.span}`:\"\"}return n(e),{node:t,update:n}},card(e){let t=c(\"div\");function n(a){m(t,a),t.className=M(\"dil-card\",[a.background,`dil-bg-${a.background}`]),t.style.gap=H(a.gap),t.style.padding=H(a.padding)}return n(e),{node:t,update:n}},divider(e){let t=c(\"hr\");function n(a){m(t,a),t.className=M(\"dil-divider\",[a.color===\"subtle\",\"dil-divider-subtle\"])}return n(e),{node:t,update:n}},spacer(e){let t=c(\"div\",\"dil-spacer\");return{node:t,update:n=>m(t,n)}}};var ct={activity:'<path d=\"M22 12h-4l-3 9L9 3l-3 9H2\"/>',\"alert-triangle\":'<path d=\"M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z\"/><path d=\"M12 9v4M12 17h.01\"/>',\"arrow-down\":'<path d=\"M12 5v14M6 13l6 6 6-6\"/>',\"arrow-right\":'<path d=\"M5 12h14M13 6l6 6-6 6\"/>',\"arrow-up\":'<path d=\"M12 19V5M6 11l6-6 6 6\"/>',beaker:'<path d=\"M9 3h6M10 3v6.5L5.2 17A2 2 0 0 0 7 20h10a2 2 0 0 0 1.8-3L14 9.5V3\"/>',bell:'<path d=\"M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9\"/><path d=\"M10.3 21a1.9 1.9 0 0 0 3.4 0\"/>',calendar:'<rect x=\"3\" y=\"4\" width=\"18\" height=\"18\" rx=\"2\"/><path d=\"M16 2v4M8 2v4M3 10h18\"/>',\"chart-line\":'<path d=\"M3 3v18h18\"/><path d=\"m19 9-5 5-4-4-3 3\"/>',\"chart-no-axes-combined\":'<path d=\"M12 16v5M16 14v7M20 10v11M22 3l-8.6 8.6a2 2 0 0 1-2.8 0L9.4 10.4a2 2 0 0 0-2.8 0L2 15M4 18v3M8 14v7\"/>',check:'<path d=\"M20 6 9 17l-5-5\"/>',\"check-circle\":'<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"m9 12 2 2 4-4\"/>',\"chevron-down\":'<path d=\"m6 9 6 6 6-6\"/>',\"chevron-right\":'<path d=\"m9 6 6 6-6 6\"/>',clock:'<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M12 7v5l3 2\"/>',copy:'<rect x=\"9\" y=\"9\" width=\"12\" height=\"12\" rx=\"2\"/><path d=\"M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1\"/>',cpu:'<rect x=\"4\" y=\"4\" width=\"16\" height=\"16\" rx=\"2\"/><rect x=\"9\" y=\"9\" width=\"6\" height=\"6\"/><path d=\"M9 2v2M15 2v2M9 20v2M15 20v2M2 9h2M2 15h2M20 9h2M20 15h2\"/>',database:'<ellipse cx=\"12\" cy=\"5\" rx=\"9\" ry=\"3\"/><path d=\"M3 5v14c0 1.7 4 3 9 3s9-1.3 9-3V5\"/><path d=\"M3 12c0 1.7 4 3 9 3s9-1.3 9-3\"/>',dollar:'<path d=\"M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6\"/>',\"external-link\":'<path d=\"M15 3h6v6\"/><path d=\"M10 14 21 3\"/><path d=\"M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5\"/>',\"file-search\":'<path d=\"M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h5\"/><path d=\"M14 2v6h6\"/><circle cx=\"16.5\" cy=\"16.5\" r=\"2.5\"/><path d=\"m21 21-2.7-2.7\"/>',heart:'<path d=\"M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7Z\"/>',home:'<path d=\"m3 10 9-7 9 7v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z\"/><path d=\"M9 22V12h6v10\"/>',info:'<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M12 16v-4M12 8h.01\"/>',layers:'<path d=\"m12 2 9 5-9 5-9-5 9-5Z\"/><path d=\"m3 12 9 5 9-5\"/><path d=\"m3 17 9 5 9-5\"/>',\"layers-3\":'<path d=\"m12 2 9 5-9 5-9-5 9-5Z\"/><path d=\"m3 12 9 5 9-5\"/><path d=\"m3 17 9 5 9-5\"/>',loader:'<path d=\"M12 2v4M12 18v4M4.9 4.9l2.9 2.9M16.2 16.2l2.9 2.9M2 12h4M18 12h4M4.9 19.1l2.9-2.9M16.2 7.8l2.9-2.9\"/>',minus:'<path d=\"M5 12h14\"/>',\"minus-circle\":'<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M8 12h8\"/>',pause:'<rect x=\"6\" y=\"4\" width=\"4\" height=\"16\" rx=\"1\"/><rect x=\"14\" y=\"4\" width=\"4\" height=\"16\" rx=\"1\"/>',play:'<path d=\"m6 3 14 9-14 9V3Z\"/>',plus:'<path d=\"M12 5v14M5 12h14\"/>',\"plus-circle\":'<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M8 12h8M12 8v8\"/>',\"receipt-text\":'<path d=\"M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z\"/><path d=\"M14 8H8M16 12H8M13 16H8\"/>',\"refresh-cw\":'<path d=\"M21 12a9 9 0 0 1-15 6.7L3 16\"/><path d=\"M3 12a9 9 0 0 1 15-6.7L21 8\"/><path d=\"M21 3v5h-5M3 21v-5h5\"/>',\"rotate-ccw\":'<path d=\"M3 12a9 9 0 1 0 3-6.7L3 8\"/><path d=\"M3 3v5h5\"/>',search:'<circle cx=\"11\" cy=\"11\" r=\"7\"/><path d=\"m20 20-3.5-3.5\"/>',\"search-x\":'<circle cx=\"11\" cy=\"11\" r=\"7\"/><path d=\"m20 20-3.5-3.5M13.5 8.5l-5 5M8.5 8.5l5 5\"/>',settings:'<path d=\"M12.2 2h-.4a2 2 0 0 0-2 2v.2a2 2 0 0 1-1 1.7l-.4.3a2 2 0 0 1-2 0l-.2-.1a2 2 0 0 0-2.7.7l-.2.4a2 2 0 0 0 .7 2.7l.2.1a2 2 0 0 1 1 1.7v.5a2 2 0 0 1-1 1.7l-.2.1a2 2 0 0 0-.7 2.7l.2.4a2 2 0 0 0 2.7.7l.2-.1a2 2 0 0 1 2 0l.4.3a2 2 0 0 1 1 1.7v.2a2 2 0 0 0 2 2h.4a2 2 0 0 0 2-2v-.2a2 2 0 0 1 1-1.7l.4-.3a2 2 0 0 1 2 0l.2.1a2 2 0 0 0 2.7-.7l.2-.4a2 2 0 0 0-.7-2.7l-.2-.1a2 2 0 0 1-1-1.7v-.5a2 2 0 0 1 1-1.7l.2-.1a2 2 0 0 0 .7-2.7l-.2-.4a2 2 0 0 0-2.7-.7l-.2.1a2 2 0 0 1-2 0l-.4-.3a2 2 0 0 1-1-1.7V4a2 2 0 0 0-2-2Z\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/>',shield:'<path d=\"M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z\"/>',sparkles:'<path d=\"M12 3 9.9 8.6 4 9.5l4.5 4-1.3 6L12 16.6 16.8 19.5l-1.3-6 4.5-4-5.9-.9Z\"/>',star:'<path d=\"m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1Z\"/>',timer:'<circle cx=\"12\" cy=\"14\" r=\"8\"/><path d=\"M12 10v4l2 2M10 2h4\"/>',trash:'<path d=\"M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6\"/>',\"trending-down\":'<path d=\"m22 17-8.5-8.5-5 5L2 7\"/><path d=\"M16 17h6v-6\"/>',\"trending-up\":'<path d=\"m22 7-8.5 8.5-5-5L2 17\"/><path d=\"M16 7h6v6\"/>',user:'<circle cx=\"12\" cy=\"8\" r=\"4\"/><path d=\"M4 21a8 8 0 0 1 16 0\"/>',wallet:'<path d=\"M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5\"/><path d=\"M16 12h.01\"/>',workflow:'<rect x=\"3\" y=\"3\" width=\"8\" height=\"8\" rx=\"2\"/><path d=\"M7 11v4a2 2 0 0 0 2 2h4\"/><rect x=\"13\" y=\"13\" width=\"8\" height=\"8\" rx=\"2\"/>',x:'<path d=\"M18 6 6 18M6 6l12 12\"/>',\"x-circle\":'<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"m15 9-6 6M9 9l6 6\"/>',zap:'<path d=\"M4 14h7l-1 8 9-12h-7l1-8-9 12Z\"/>'},Vt='<circle cx=\"12\" cy=\"12\" r=\"3\"/>',Ht={xs:12,sm:14,md:16,lg:20,xl:24};function N(e,t){let n=typeof t==\"number\"?t:Ht[t]||16;return`<svg viewBox=\"0 0 24 24\" width=\"${n}\" height=\"${n}\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\">${ct[e]||Vt}</svg>`}var Ft=Object.keys(ct);function _(e,t){return n=>{let a=c(e);function i(r){m(a,r),a.className=M(t,[r.size,`dil-size-${r.size}`],[r.color,`dil-color-${r.color}`],[r.weight,`dil-weight-${r.weight}`],[r.tabularNums,\"dil-tabular\"],[r.lineThrough,\"dil-line-through\"],[r.block,\"dil-block\"],[r.truncate,\"dil-truncate\"]),a.style.textAlign=r.textAlign||\"\"}return i(n),{node:a,update:i}}}var dt={text:_(\"span\",\"dil-text\"),caption:_(\"span\",\"dil-text dil-caption\"),label:_(\"span\",\"dil-text dil-label\"),bold:_(\"strong\",\"dil-bold\"),code:_(\"code\",\"dil-code\"),title(e){let t=c(\"div\");function n(a){m(t,a),t.className=M(\"dil-title\",[!0,`dil-title-${a.size||\"md\"}`],[a.color,`dil-color-${a.color}`],[a.tabularNums,\"dil-tabular\"]),t.style.textAlign=a.textAlign||\"\"}return n(e),{node:t,update:n}},icon(e){let t=c(\"span\"),n=null;function a(i){m(t,i),t.className=M(\"dil-icon\",[i.inline,\"dil-inline\"],[i.color,`dil-color-${i.color}`]);let r=`${i.name}|${i.size}`;r!==n&&(n=r,t.innerHTML=N(i.name,i.size))}return a(e),{node:t,update:a}},badge(e){let t=c(\"span\");function n(a){m(t,a),t.className=M(\"dil-badge\",[a.color,`dil-badge-${a.color}`],[a.size,`dil-size-${a.size}`])}return n(e),{node:t,update:n}},link(e){let t=c(\"a\",\"dil-link\");t.target=\"_blank\",t.rel=\"noreferrer noopener\";function n(a){m(t,a),a.href&&/^https?:\\/\\//i.test(a.href)?t.setAttribute(\"href\",a.href):t.removeAttribute(\"href\")}return n(e),{node:t,update:n}},image(e){let t=c(\"img\",\"dil-image\");t.loading=\"lazy\";function n(a){m(t,a),a.src&&/^(https?:|data:image\\/)/i.test(a.src)&&(t.src=a.src),t.alt=a.alt||\"\",t.style.height=A(a.height)||\"auto\",t.style.borderRadius=a.radius===\"full\"?\"999px\":\"\"}return n(e),{node:t,update:n}},spinner(e){let t=c(\"span\",\"dil-spinner\");return t.innerHTML=N(\"loader\"),{node:t,update:n=>m(t,n)}}};function ut(e,t){let n=c(\"label\",\"dil-radio\"),a=c(\"input\");a.type=\"radio\",a.name=e;let i=c(\"span\",\"dil-radio-dot\"),r=c(\"span\",\"dil-radio-body\");return n.append(a,i,r),n.dilValue=t,{node:n,input:a,body:r}}function ht(e,t){let n=String(e.dilValue)===t.dataset.value,a=e.querySelector(\"input\");a.checked!==n&&(a.checked=n),e.classList.toggle(\"dil-checked\",n)}function pt(e,t){G()!==e&&e.value!==t&&(e.value=t)}var mt={button(e){let t=c(\"button\");t.type=\"button\";function n(a){m(t,a),t.className=M(\"dil-button\",[!0,`dil-variant-${a.variant||\"solid\"}`],[a.color,`dil-tone-${a.color}`],[a.size,`dil-size-${a.size}`],[a.block,\"dil-block\"]),t.disabled=!!a.disabled}return n(e),{node:t,update:n}},input(e){let t=c(\"input\",\"dil-input\");function n(a){m(t,a),t.type=[\"number\",\"email\",\"search\",\"date\",\"time\"].includes(a.type)?a.type:\"text\",t.placeholder=a.placeholder||\"\",t.disabled=!!a.disabled,pt(t,a.value==null?\"\":String(a.value))}return n(e),{node:t,update:n,readValue:()=>t.type===\"number\"?Number(t.value):t.value}},textarea(e){let t=c(\"textarea\",\"dil-input dil-textarea\");function n(a){m(t,a),t.placeholder=a.placeholder||\"\",t.rows=Number(a.rows)||3,t.disabled=!!a.disabled,pt(t,a.value==null?\"\":String(a.value))}return n(e),{node:t,update:n}},checkbox(e){let t=c(\"label\",\"dil-checkbox\"),n=c(\"input\");n.type=\"checkbox\";let a=c(\"span\",\"dil-checkbox-box\");a.innerHTML=N(\"check\",12);let i=c(\"span\",\"dil-checkbox-body\"),r=c(\"span\");t.append(n,a,i);function s(o){m(t,o);let l=!!(o.checked!==void 0?o.checked:o.value);n.checked=l,n.disabled=!!o.disabled,t.className=M(\"dil-checkbox\",[l,\"dil-checked\"],[o.disabled,\"dil-disabled\"],[o.lineThrough&&l,\"dil-done\"]),o.label!=null?(r.textContent=String(o.label),r.parentNode||i.append(r)):r.remove()}return s(e),{node:t,childHost:i,update:s,events:{change:\"onChange\"},readValue:()=>n.checked}},switch(e){let t=mt.checkbox(e),n=t.update;return t.update=a=>{n(a),t.node.classList.add(\"dil-switch\")},t.update(e),t},select(e){let t=c(\"div\",\"dil-select\"),n=c(\"select\"),a=c(\"span\",\"dil-select-chevron\");a.innerHTML=N(\"chevron-down\",14),t.append(n,a);let i=null,r=[];function s(l){m(t,l),r=I(l.options);let u=JSON.stringify(r);if(u!==i){i=u,n.textContent=\"\";for(let d of r){let p=c(\"option\");p.value=String(d.value),p.textContent=d.label,n.append(p)}}n.disabled=!!l.disabled;let h=String(l.value??\"\");for(let d of n.options)d.selected!==(d.value===h)&&(d.selected=d.value===h)}return s(e),{node:t,update:s,events:{change:\"onChange\"},readValue:()=>(r.find(l=>String(l.value)===n.value)||{value:n.value}).value}},\"segmented-control\"(e){let t=c(\"div\"),n=null,a=[];function i(s){m(t,s),t.className=M(\"dil-segmented\",[s.block,\"dil-block\"],[s.size,`dil-size-${s.size}`]),a=I(s.options);let o=JSON.stringify(a);o!==n&&(n=o,t.textContent=\"\",a.forEach((u,h)=>{let d=c(\"button\",\"dil-segmented-item\");d.type=\"button\",d.textContent=u.label,d.dataset.index=String(h),t.append(d)}));let l=String(s.value??\"\");t.querySelectorAll(\".dil-segmented-item\").forEach((u,h)=>{let d=a[h]&&String(a[h].value)===l;u.classList.toggle(\"dil-active\",!!d),u.setAttribute(\"aria-pressed\",d?\"true\":\"false\"),u.disabled=!!s.disabled})}return i(e),{node:t,update:i,events:{click:\"onChange\"},readValue:s=>{let o=s.target.closest&&s.target.closest(\".dil-segmented-item\");return o?a[Number(o.dataset.index)]?.value:void 0}}},\"radio-group\"(e){let t=c(\"div\",\"dil-radio-group\");t.dataset.name=\"dil-radio-\"+Math.random().toString(36).slice(2,8);let n=c(\"div\",\"dil-radio-items\"),a=c(\"div\",\"dil-radio-items\");t.append(n,a);let i=null;function r(o){m(t,o),t.classList.toggle(\"dil-row\",o.direction===\"row\"),t.dataset.value=String(o.value??\"\"),t.dilValue=o.value;let l=I(o.options),u=JSON.stringify(l);if(u!==i){i=u,n.textContent=\"\";for(let h of l){let d=ut(t.dataset.name,h.value);d.body.textContent=h.label,n.append(d.node)}}for(let h of n.children)ht(h,t)}return r(e),{node:t,childHost:a,update:r,events:{change:\"onChange\"},readValue:o=>o.target.closest?.(\".dil-radio\")?.dilValue}},radio(e){let t=ut(\"\",e.value);function n(a){m(t.node,a),t.node.dilValue=a.value;let i=t.node.closest?.(\".dil-radio-group\");i?(t.input.name=i.dataset.name,ht(t.node,i)):(t.input.checked=!!a.checked,t.node.classList.toggle(\"dil-checked\",!!a.checked)),t.input.disabled=!!a.disabled}return n(e),{node:t.node,childHost:t.body,update:n}},slider(e){let t=c(\"div\",\"dil-slider\"),n=c(\"div\",\"dil-slider-head\"),a=c(\"span\",\"dil-slider-label\"),i=c(\"span\",\"dil-slider-value\");n.append(a,i);let r=c(\"input\");r.type=\"range\",t.append(n,r);function s(o){m(t,o);let l=Number(o.min??0),u=Number(o.max??100),h=Number(o.value??l);r.min=String(l),r.max=String(u),r.step=String(o.step??1),r.disabled=!!o.disabled,G()!==r&&Number(r.value)!==h&&(r.value=String(h)),t.style.setProperty(\"--fill\",`${u>l?(h-l)/(u-l)*100:0}%`),a.textContent=o.label!=null?String(o.label):\"\",i.textContent=o.showValue===!1?\"\":String(h),n.style.display=o.label!=null?\"\":\"none\"}return s(e),{node:t,update:s,events:{input:\"onChange\"},readValue:()=>Number(r.value)}}},ft=mt;var gt={table(e){let t=c(\"div\",\"dil-table\");return t.setAttribute(\"role\",\"table\"),{node:t,update:n=>m(t,n)}},\"table-row\"(e){let t=c(\"div\");t.setAttribute(\"role\",\"row\");function n(a){m(t,a),t.className=M(\"dil-table-row\",[a.header,\"dil-table-header\"],[a.onClick,\"dil-clickable\"],[a.selected,\"dil-selected\"])}return n(e),{node:t,update:n}},\"table-cell\"(e){let t=c(\"div\",\"dil-table-cell\");t.setAttribute(\"role\",\"cell\");function n(a){m(t,a),t.style.textAlign=a.align===\"end\"||a.align===\"right\"?\"right\":a.align===\"center\"?\"center\":\"\",t.style.alignItems=a.align===\"end\"||a.align===\"right\"?\"flex-end\":a.align===\"center\"?\"center\":\"\",t.style.flex=a.width?`0 0 ${A(a.width)}`:\"\"}return n(e),{node:t,update:n}},list(e){let t=c(e.marker===\"number\"?\"ol\":\"ul\");function n(a){m(t,a),t.className=M(\"dil-list\",[a.marker===\"number\",\"dil-list-number\"],[a.marker===\"none\",\"dil-list-none\"])}return n(e),{node:t,update:n}},\"list-item\"(e){let t=c(\"li\",\"dil-list-item\");return{node:t,update:n=>m(t,n)}},progress(e){let t=c(\"div\",\"dil-progress\"),n=c(\"div\",\"dil-progress-head\"),a=c(\"span\"),i=c(\"span\",\"dil-progress-pct\");n.append(a,i);let r=c(\"div\",\"dil-progress-track\"),s=c(\"div\",\"dil-progress-bar\");r.append(s),t.append(n,r);function o(l){m(t,l);let u=Number(l.max??100)||100,h=Number(l.value??0),d=Math.max(0,Math.min(1,h/u));s.style.width=`${d*100}%`;let p=l.color||(d>.9?\"danger\":d>.7?\"warning\":\"accent\");s.className=`dil-progress-bar dil-tone-${p}`,a.textContent=l.label!=null?String(l.label):\"\",i.textContent=l.showValue?`${Math.round(d*100)}%`:\"\",n.style.display=l.label!=null||l.showValue?\"\":\"none\"}return o(e),{node:t,update:o}}};var V=[\"var(--dil-chart-1)\",\"var(--dil-chart-2)\",\"var(--dil-chart-3)\",\"var(--dil-chart-4)\",\"var(--dil-chart-5)\"];function R(e){let t=Number(e);if(!Number.isFinite(t))return String(e??\"\");let n=Math.abs(t);return n>=1e8?(t/1e8).toFixed(1).replace(/\\.0$/,\"\")+\"\\u4EBF\":n>=1e4?(t/1e4).toFixed(1).replace(/\\.0$/,\"\")+\"\\u4E07\":t.toLocaleString(\"en-US\",{maximumFractionDigits:2})}function Tt(e,t){return(t?.valuePrefix||\"\")+R(e)+(t?.valueSuffix||\"\")}function jt(e,t){e===t&&(t=e+1);let n=(t-e)/4,a=10**Math.floor(Math.log10(n)),i=[1,2,2.5,5,10].map(o=>o*a).find(o=>o>=n)||n,r=Math.floor(e/i)*i,s=[];for(let o=r;o<=t+i*1e-9;o+=i)s.push(+o.toFixed(10));return s[s.length-1]<t&&s.push(s[s.length-1]+i),s}function _t(e){let t=Array.isArray(e.data)?e.data:[],n=Array.isArray(e.series)&&e.series.length?e.series:[{dataKey:\"value\",type:e.type||\"bar\"}],a=e.xAxis&&typeof e.xAxis==\"object\"?e.xAxis.dataKey:typeof e.xAxis==\"string\"?e.xAxis:null;return a||(a=t[0]&&t[0].label!=null?\"label\":\"name\"),{rows:t,series:n,xKey:a}}function zt(e){return e.length<2&&!e[0]?.label?\"\":`<div class=\"dil-chart-legend\">${e.map((t,n)=>`<span><i style=\"background:${V[n%V.length]}\"></i>${$(t.label||t.dataKey)}</span>`).join(\"\")}</div>`}function Ot(e,t){let{rows:n,series:a,xKey:i}=_t(e),r=typeof e.height==\"number\"?e.height:220,s=Math.max(240,t),o={l:48,r:12,t:12,b:28},l=s-o.l-o.r,u=r-o.t-o.b,h=n.flatMap(f=>a.map(k=>Number(f[k.dataKey]))).filter(Number.isFinite),d=jt(Math.min(0,...h),Math.max(0,...h,1)),p=d[0],w=d[d.length-1],x=f=>o.t+u-(f-p)/(w-p||1)*u,b=l/Math.max(1,n.length),v=f=>o.l+b*f+b/2,y=[];for(let f of d){let k=x(f).toFixed(1);y.push(`<line x1=\"${o.l}\" x2=\"${s-o.r}\" y1=\"${k}\" y2=\"${k}\" class=\"dil-chart-grid${f===0?\" dil-chart-zero\":\"\"}\"/>`),y.push(`<text x=\"${o.l-8}\" y=\"${k}\" class=\"dil-chart-axis\" text-anchor=\"end\" dominant-baseline=\"middle\">${$(R(f))}</text>`)}let F=Math.max(1,Math.ceil(n.length*64/l));n.forEach((f,k)=>{k%F||y.push(`<text x=\"${v(k).toFixed(1)}\" y=\"${r-8}\" class=\"dil-chart-axis\" text-anchor=\"middle\">${$(f[i])}</text>`)});let T=a.filter(f=>(f.type||\"bar\")===\"bar\"),j=Math.max(4,Math.min(40,b*.64/Math.max(1,T.length)));return a.forEach((f,k)=>{let U=V[k%V.length],at=(E,S)=>`<title>${$(E[i])} \\xB7 ${$(f.label||f.dataKey)}\\uFF1A${$(Tt(S,f))}</title>`;if((f.type||\"bar\")===\"line\"||f.type===\"scatter\"){let E=n.map((S,C)=>[v(C),x(Number(S[f.dataKey])||0)]);if(f.type!==\"scatter\"){let S=E.map(([C,B],O)=>`${O?\"L\":\"M\"}${C.toFixed(1)} ${B.toFixed(1)}`).join(\"\");y.push(`<path d=\"${S}\" fill=\"none\" stroke=\"${U}\" class=\"dil-chart-line\"/>`)}(e.showDots!==!1||f.type===\"scatter\")&&n.forEach((S,C)=>y.push(`<circle cx=\"${E[C][0].toFixed(1)}\" cy=\"${E[C][1].toFixed(1)}\" r=\"3.5\" fill=\"${U}\" class=\"dil-chart-dot\">${at(S,S[f.dataKey])}</circle>`));return}let Lt=T.indexOf(f);n.forEach((E,S)=>{let C=Number(E[f.dataKey])||0,B=v(S)-j*T.length/2+Lt*j+1,O=x(Math.max(C,0)),Et=Math.max(1,x(Math.min(C,0))-O);y.push(`<rect x=\"${B.toFixed(1)}\" y=\"${O.toFixed(1)}\" width=\"${(j-2).toFixed(1)}\" height=\"${Et.toFixed(1)}\" rx=\"4\" fill=\"${U}\" class=\"dil-chart-bar\">${at(E,C)}</rect>`)})}),zt(a)+`<svg class=\"dil-chart-svg\" width=\"${s}\" height=\"${r}\" viewBox=\"0 0 ${s} ${r}\" role=\"img\">${y.join(\"\")}</svg>`}function It(e){let t=Array.isArray(e.data)?e.data:[],n=Array.isArray(e.series)&&e.series[0]?.dataKey||\"value\",a=typeof e.xAxis==\"string\"?e.xAxis:t[0]&&t[0].label!=null?\"label\":\"name\",i=t.map(d=>({label:d[a]??d.label,value:Math.max(0,Number(d[n])||0)})),r=i.reduce((d,p)=>d+p.value,0)||1,s=70,o=44,l=-Math.PI/2,u=i.map((d,p)=>{let w=d.value/r*Math.PI*2,x=l,b=l+Math.max(w-.012,.001);l+=w;let v=(T,j)=>`${(80+T*Math.cos(j)).toFixed(2)} ${(80+T*Math.sin(j)).toFixed(2)}`,y=b-x>Math.PI?1:0;return`<path d=\"${w>=Math.PI*2-1e-6?`M${v(s,0)}A${s} ${s} 0 1 1 ${v(s,Math.PI)}A${s} ${s} 0 1 1 ${v(s,0)}M${v(o,0)}A${o} ${o} 0 1 0 ${v(o,Math.PI)}A${o} ${o} 0 1 0 ${v(o,0)}Z`:`M${v(s,x)}A${s} ${s} 0 ${y} 1 ${v(s,b)}L${v(o,b)}A${o} ${o} 0 ${y} 0 ${v(o,x)}Z`}\" fill=\"${V[p%V.length]}\" fill-rule=\"evenodd\" class=\"dil-chart-slice\"><title>${$(d.label)}\\uFF1A${$(R(d.value))}</title></path>`}),h=i.map((d,p)=>`<div class=\"dil-pie-item\"><i style=\"background:${V[p%V.length]}\"></i><span>${$(d.label)}</span><b>${$(R(d.value))}</b><em>${Math.round(d.value/r*100)}%</em></div>`).join(\"\");return`<div class=\"dil-pie\"><svg viewBox=\"0 0 160 160\" width=\"160\" height=\"160\" role=\"img\">${u.join(\"\")}</svg><div class=\"dil-pie-legend\">${h}</div></div>`}function xt(e){return t=>{let n=c(\"div\",\"dil-chart\"),a=null,i=t,r=0,s=()=>{let l=JSON.stringify([i.data,i.series,i.xAxis,i.height,i.type,r]);l!==a&&(a=l,n.innerHTML=e(i,r))};function o(l){m(n,l),i=l,r=n.clientWidth||r||560,s()}return typeof ResizeObserver<\"u\"&&new ResizeObserver(([l])=>{let u=Math.round(l.contentRect.width);u&&Math.abs(u-r)>2&&(r=u,s())}).observe(n),o(t),{node:n,update:o}}}var bt={chart:xt(Ot),\"pie-chart\":xt(It)};var Rt={MemoryCite(){let e=c(\"span\",\"dil-memory-cite\");return e.innerHTML=N(\"sparkles\",12)+\"<span>\\u8BB0\\u5FC6</span>\",e.title=\"\\u8FD9\\u6BB5\\u56DE\\u7B54\\u5F15\\u7528\\u4E86\\u5DF2\\u4FDD\\u5B58\\u7684\\u8BB0\\u5FC6\",e.setAttribute(\"role\",\"note\"),{node:e,update(){}}}};function vt(e,t,n){let a=t&&t.__resolutionId,i=a&&n.componentResults?n.componentResults[a]:null,r=Rt[e];if(r&&i&&i.status===\"resolved\"&&i.componentName===e){let o=r(t,i);return o.node.setAttribute(\"data-d-resolution\",a),o}n.onMissingComponent?.(e,i);let s=c(\"div\",\"dil-widget dil-widget-unresolved\");return s.innerHTML=`<span class=\"dil-widget-icon\">${N(\"layers\",16)}</span><span class=\"dil-widget-body\"><b>${$(e)}</b><small>${i?\"\\u7EC4\\u4EF6\\u72B6\\u6001\\uFF1A\"+$(i.status):\"\\u5BBF\\u4E3B\\u672A\\u63D0\\u4F9B\\u8BE5\\u7EC4\\u4EF6\"}</small></span>`,{node:s,update(){}}}var yt={onClick:\"click\",onChange:\"input\",onInput:\"input\",onBlur:\"blur\",onFocus:\"focus\",onKeyDown:\"keydown\",onKeyUp:\"keyup\",onSubmit:\"submit\"},X=e=>e&&e.t===\"#text\",Pt=e=>e&&e.t===\"#frag\";function P(e,t=[]){for(let n of e||[])n&&(Pt(n)?P(n.c,t):t.push(n));return t}function Mt(e,t){function n(l,u){let h={...u,__tag:l},d=e[l]?e[l](h,t):vt(l,h,t);return d.node.setAttribute(\"data-d-component\",l),d.tag=l,d}function a(l,u){let h=l.bound||(l.bound={}),d={};for(let[p,w]of Object.entries(l.events||{}))d[w]=p;for(let p of Object.keys(yt)){let w=u[p]&&u[p].__dilFn,x=d[p]||yt[p],b=h[p];if(b&&b.fnId===w||(b&&l.node.removeEventListener(b.type,b.listener),delete h[p],!w))continue;let v=y=>{let F=l.readValue?l.readValue(y):y.target&&\"value\"in y.target?y.target.value:void 0;l.readValue&&F===void 0&&x===\"click\"&&p===\"onChange\"||t.onEvent(w,[F],{type:y.type,value:F})};l.node.addEventListener(x,v),h[p]={fnId:w,type:x,listener:v}}}function i(l){if(X(l))return{text:!0,node:document.createTextNode(l.v),children:[]};let u=n(l.t,l.p||{});return{text:!1,handle:u,node:u.node,children:[]}}function r(l,u){if(X(u)){l.node.nodeValue!==u.v&&(l.node.nodeValue=u.v);return}let h=u.p||{};l.handle.update({...h,__tag:l.handle.tag}),a(l.handle,h),o(l.handle.childHost||l.node,l.children,P(u.c))}function s(l,u){return X(u)?l.text:!l.text&&l.handle.tag===u.t}function o(l,u,h){let d=[];h.forEach((p,w)=>{let x=u[w];if(x&&s(x,p)){r(x,p),d.push(x);return}let b=i(p);x?l.replaceChild(b.node,x.node):l.appendChild(b.node),r(b,p),d.push(b)});for(let p=h.length;p<u.length;p++)l.removeChild(u[p].node);u.length=0,u.push(...d)}return{patchChildren:o}}var D={...st,...dt,...ft,...gt,...bt};function wt(e){return e&&e.opGenui&&e.opGenui.componentResults||{}}function $t(e,t,n={}){let a={onEvent:n.onEvent||(()=>{}),onMissingComponent:n.onMissingComponent,componentResults:wt(n.appData)},{patchChildren:i}=Mt(D,a),r=[],s=null,o={update(l){s=l,i(e,r,P(l?[l]:[])),e.setAttribute(\"data-dil-ready\",\"true\")},setAppData(l){a.componentResults=wt(l)},get tree(){return s},destroy(){e.textContent=\"\",r.length=0}};return t&&o.update(t),o}D.svg=e=>{let t=document.createElement(\"span\");t.style.cssText=\"display:block;max-width:100%;width:100%\";let n;function a(i){let r=i.content??i.svg??i.markup??i.src??i.code??i.value??\"\";if(!r)throw new Error(\"SVG \\u7F3A\\u5C11\\u53EF\\u8FD0\\u884C\\u7684\\u56FE\\u5F62\\u5185\\u5BB9\");if(r===n)return;if(n=r,typeof r!=\"string\")throw new Error(\"\\u4E0D\\u652F\\u6301\\u7684 SVG \\u6570\\u636E\\u683C\\u5F0F\");let s=r;if(r.startsWith(\"data:image/svg+xml\")){let l=r.indexOf(\",\");s=r.slice(0,l).includes(\";base64\")?atob(r.slice(l+1)):decodeURIComponent(r.slice(l+1))}let o=new DOMParser().parseFromString(s,\"image/svg+xml\").documentElement;if(o.localName!==\"svg\")throw new Error(\"SVG \\u5185\\u5BB9\\u65E0\\u6548\");o.style.cssText+=\";display:block;width:100%;height:auto;max-width:100%;font-family:inherit;color:inherit\",t.style.width=String(i.width??o.getAttribute(\"width\")??\"100%\").replace(/^(\\d+(?:\\.\\d+)?)$/,\"$1px\"),t.replaceChildren(document.importNode(o,!0)),i.alt?t.setAttribute(\"aria-label\",i.alt):t.removeAttribute(\"aria-label\")}return a(e),{node:t,update:a}};function Q(e){if(!e||typeof e!=\"object\")return e;if(e.t===\"svg\"&&e.c?.length){let t=function(n){if(n.t===\"#text\")return document.createTextNode(n.v);if(n.t===\"#frag\"){let i=document.createDocumentFragment();for(let r of n.c||[])i.append(t(r));return i}let a=document.createElementNS(\"http://www.w3.org/2000/svg\",n.t);for(let[i,r]of Object.entries(n.p||{})){if(/^(on|__)/.test(i)||[\"children\",\"key\",\"ref\",\"style\"].includes(i)||r==null||typeof r==\"object\"||i===\"href\"&&!String(r).startsWith(\"#\"))continue;let s=/^(viewBox|preserveAspectRatio|gradientUnits|gradientTransform|patternUnits|markerWidth|markerHeight|refX|refY|textLength|lengthAdjust|clipPathUnits)$/.test(i)?i:i.replace(/[A-Z]/g,o=>\"-\"+o.toLowerCase());a.setAttribute(s,String(r))}for(let i of n.c||[])a.append(t(i));return a};return e.c.length===1&&e.c[0].t===\"#text\"&&/^\\s*<svg[\\s>]/i.test(e.c[0].v)?{...e,p:{content:e.c[0].v},c:[]}:{...e,p:{...e.p,content:new XMLSerializer().serializeToString(t(e))},c:[]}}if(e.t===\"math\"){let t=e.p?.tex??e.p?.content??e.p?.value??(e.c||[]).map(n=>n.v||\"\").join(\"\");return{...e,p:{...e.p,tex:t},c:[]}}return{...e,c:e.c?.map(Q)}}D.math=e=>{let t=document.createElement(\"span\");function n(a){let i=a.tex??\"\";t.setAttribute(\"data-shale-math\",i),t.setAttribute(\"display\",a.block?\"block\":\"inline\");let r=g.math?.find(s=>s.tex===i);if(t.replaceChildren(),r){let s=new DOMParser().parseFromString(r.mathml,\"application/xml\").documentElement;s.localName===\"math\"?t.append(document.importNode(s,!0)):t.textContent=i}else t.textContent=i}return n(e),{node:t,update:n}};var g=JSON.parse(document.querySelector(\"#cgpt-interactive-payload\").textContent),tt=document.querySelector(\"#interactive-root\"),et=document.querySelector(\"#interactive-status\");g.appData||={};g.appData.__portableHosts=Object.fromEntries((g.requiredComponents||[]).filter(e=>typeof e==\"string\"&&/^[A-Za-z_$][\\w$]*$/.test(e)&&![\"DIL\",\"__dil\"].includes(e)).map(e=>[e,!0]));var L;if(g.inline){let e=!1,t={postMessage(n){queueMicrotask(()=>{e||L.onmessage?.({data:n})})}};L={postMessage(n,a=[]){queueMicrotask(()=>{e||t.onmessage?.({data:n,ports:a})})},terminate(){e=!0}},new Function(\"self\",g.worker)(t)}else{let e=URL.createObjectURL(new Blob([g.worker],{type:\"text/javascript\"}));L=new Worker(e),URL.revokeObjectURL(e)}var q=new MessageChannel,At,Nt=g.initialState||{},Y,Z=!1,K=0,kt=!1,nt=!1,St=[...g.controls||[]];function W(e){nt=!0,et.textContent=\"\\u4EA4\\u4E92\\u7EC4\\u4EF6\\u65E0\\u6CD5\\u8FD0\\u884C\\uFF1A\"+e,et.hidden=!1,tt.dataset.exportState=\"error\"}function z(e,t,n=[]){if(e){t(e,n);for(let a of e.c||[])z(a,t,[...n,e])}}function Dt(e){if(g.component){let a=0,i;if(z(e,(r,s)=>{r.t===g.component.tag&&a++===g.component.index&&(i=g.component.parent?[...s].reverse().find(o=>[\"box\",\"card\"].includes(o.t)):r)}),!i)throw new Error(\"\\u6CA1\\u6709\\u627E\\u5230\\u539F\\u63A7\\u4EF6\\u5BF9\\u5E94\\u7684\\u7EC4\\u4EF6\");return Q(i)}let t=0,n;if(z(e,(a,i)=>{[\"svg\",\"chart\",\"pie-chart\"].includes(a.t)&&t++===g.graphIndex&&(n=[...i].reverse().find(r=>[\"box\",\"card\"].includes(r.t))||a,g.cardDepth&&(n=[...i].reverse().filter(s=>[\"box\",\"card\"].includes(s.t))[g.cardDepth-1]||n))}),!n)throw new Error(\"\\u6CA1\\u6709\\u627E\\u5230\\u539F\\u56FE\\u5BF9\\u5E94\\u7684\\u7EC4\\u4EF6\");return Q(n)}function Ct(e,t){L.postMessage({__dilWorker:!0,kind:\"trigger\",fnId:e,args:[t]})}q.port1.onmessage=({data:e})=>{if(e.kind===\"stateChanged\"){Nt=e.state;return}if(e.kind===\"failure\"||e.error){W(e.error?.message||String(e.error));return}if(e.kind===\"snapshot\"&&!(!Z&&K>0&&e.reason!==\"event\"))try{let t=Dt(e.tree);if(At=t,!Z&&K<St.length){let n=[];z(t,s=>{s.p?.onChange?.__dilFn&&n.push(s)});let a=n[K],i=St[K++];if(!a)throw new Error(\"\\u539F\\u7EC4\\u4EF6\\u7684\\u63A7\\u4EF6\\u7ED3\\u6784\\u53D1\\u751F\\u53D8\\u5316\");let r=i.value;if(i.label!==void 0){let s=(a.p.options||[]).find(o=>String(typeof o==\"object\"?o.label??o.value:o).trim()===i.label);if(s===void 0)throw new Error(\"\\u65E0\\u6CD5\\u5339\\u914D\\u5F53\\u524D\\u9009\\u9879 \"+i.label);r=typeof s==\"object\"?s.value??s.label:s}Ct(a.p.onChange.__dilFn,r);return}Z=!0,Y?Y.update(t):Y=$t(tt,t,{appData:g.appData,onEvent:(n,a)=>Ct(n,a[0]),onMissingComponent:n=>W(\"\\u6682\\u4E0D\\u652F\\u6301\\u7EC4\\u4EF6 \"+n)}),nt||(et.hidden=!0,tt.dataset.exportState=\"ready\")}catch(t){W(t.message)}};L.onmessage=({data:e})=>{e.kind!==\"ready\"||kt||(kt=!0,L.postMessage({__dilWorker:!0,kind:\"createRunner\",protocolVersion:1,runnerId:\"offline\",initialState:g.initialState,compiledDil:g.code,constants:g.constants,appData:g.appData},[q.port2]))};L.onerror=e=>W(e.message||\"\\u6267\\u884C\\u5668\\u542F\\u52A8\\u5931\\u8D25\");window.addEventListener(\"pagehide\",()=>L.terminate(),{once:!0});typeof onCleanup==\"function\"&&onCleanup(()=>{L.terminate(),q.port1.close(),q.port2.close()});typeof setHtmlExport==\"function\"&&setHtmlExport(()=>{if(!Z||nt)throw new Error(\"\\u56FE\\u8868\\u5C1A\\u672A\\u51C6\\u5907\\u597D\");let e=[];return z(At,t=>{t.p?.onChange?.__dilFn&&e.push({value:t.p.value??t.p.checked})}),{html:it({...g,controls:e,initialState:Nt}),filename:(g.title||\"interactive-diagram\")+\".html\"}});})();\n","worker":"/* eslint-disable */\n/**\n * DIL sandbox worker.\n *\n * This file is NOT imported as a module. The server inlines its text into\n * /sandbox/runner.html, which turns it into a `blob:` URL and spawns it as a Worker\n * (with a `data:` URL fallback). That is why it is written as a plain, dependency-free\n * script that talks over `self.onmessage` — and it is also why the runner's CSP needs\n * `worker-src blob: data:` and `script-src 'unsafe-eval'`.\n *\n * What lives here:\n *   • a tiny React-like runtime (useState / useRef / useMemo / useEffect)\n *   • `DIL.*` — the API surface the compiled code is allowed to call\n *   • `eval` of the compiled program, and serialization of the resulting element tree\n *\n * What deliberately does NOT live here: any DOM. The worker's output is a plain\n * JSON-serializable tree; the host turns it into DOM. Model code can therefore never\n * touch the page, only describe it.\n */\n(function () {\n  'use strict';\n\n  var PROTOCOL_VERSION = 1;\n\n  // ---------------------------------------------------------------------------\n  // runtime\n  // ---------------------------------------------------------------------------\n\n  function createRuntime(emitDiagnostic, initialState, onStateChange) {\n    var stateSlots = new Map(); // semantic key -> current value\n    // A saved view state (from a previous session's `/dil/view_state`) seeds keyed\n    // slots before the first render, so a reload lands where the user left off.\n    // Only keyed state can be restored — positional slots have no stable address.\n    var seeded = initialState && typeof initialState === 'object' ? initialState : {};\n    var stateOrder = []; // for reporting / debugging\n    var fnTable = new Map();\n    var fnSeq = 0;\n    var version = 0;\n    var program = null; // compiled JS\n    var constants = {};\n    var appData = {};\n    var hooks = null;\n    var root = null;\n    var lastGoodTree = null;\n    var scheduled = false;\n    var renderCount = 0;\n\n    var FRAGMENT = { __dilFragment: true };\n    var stateDirty = false;\n\n    /** After a render, report keyed state once if anything keyed changed. */\n    var stateReported = false;\n    function flushStateChange() {\n      if (!stateDirty || !onStateChange) return;\n      stateDirty = false;\n      onStateChange(api.stateSnapshot(), stateReported ? 'event' : 'initial');\n      stateReported = true;\n    }\n\n    function scheduleRender(reason) {\n      if (scheduled) return;\n      scheduled = true;\n      Promise.resolve().then(function () {\n        scheduled = false;\n        try {\n          var tree = renderPass();\n          lastGoodTree = tree;\n          version += 1;\n          emitSnapshot({ tree: tree, version: version, reason: reason || 'state' });\n          flushStateChange();\n        } catch (err) {\n          emitSnapshot({ tree: lastGoodTree, version: version, error: describeError(err), reason: 'error' });\n        }\n      });\n    }\n\n    // -- hooks -----------------------------------------------------------------\n\n    function currentKey(opts, index) {\n      return opts && typeof opts.key === 'string' ? 'k:' + opts.key : 'i:' + index;\n    }\n\n    function useState(initial, opts) {\n      var index = hooks.index++;\n      var key = currentKey(opts, index);\n      if (!stateSlots.has(key)) {\n        var plain = key.slice(0, 2) === 'k:' ? key.slice(2) : null;\n        var v = plain !== null && Object.prototype.hasOwnProperty.call(seeded, plain)\n          ? seeded[plain]\n          : typeof initial === 'function' ? initial() : initial;\n        stateSlots.set(key, v);\n        stateOrder.push(key);\n        // A key that appears mid-stream extends the reported state shape.\n        if (plain !== null) stateDirty = true;\n      }\n      var setter = function (next) {\n        var prev = stateSlots.get(key);\n        var value = typeof next === 'function' ? next(prev) : next;\n        if (Object.is(value, prev)) return;\n        stateSlots.set(key, value);\n        emitDiagnostic && emitDiagnostic('state', 'changed', { key: key });\n        if (key.slice(0, 2) === 'k:') stateDirty = true;\n        scheduleRender('setState');\n      };\n      return [stateSlots.get(key), setter];\n    }\n\n    function useRef(initial) {\n      var index = hooks.index++;\n      var key = 'r:' + index;\n      if (!stateSlots.has(key)) stateSlots.set(key, { current: initial });\n      return stateSlots.get(key);\n    }\n\n    function useMemo(factory, deps) {\n      var index = hooks.index++;\n      var key = 'm:' + index;\n      var prev = stateSlots.get(key);\n      var same = prev && Array.isArray(deps) && Array.isArray(prev.deps) && deps.length === prev.deps.length && deps.every(function (d, i) { return Object.is(d, prev.deps[i]); });\n      if (same) return prev.value;\n      var value = factory();\n      stateSlots.set(key, { deps: deps, value: value });\n      return value;\n    }\n\n    function useCallback(fn, deps) {\n      return useMemo(function () { return fn; }, deps || []);\n    }\n\n    var pendingEffects = [];\n    function useEffect(effect, deps) {\n      var index = hooks.index++;\n      var key = 'e:' + index;\n      var prev = stateSlots.get(key);\n      var same = prev && Array.isArray(deps) && Array.isArray(prev.deps) && deps.length === prev.deps.length && deps.every(function (d, i) { return Object.is(d, prev.deps[i]); });\n      if (same) return;\n      stateSlots.set(key, { deps: deps });\n      pendingEffects.push(effect);\n    }\n\n    function useConstants() {\n      return hooks.constants;\n    }\n\n    function useAppData(selector) {\n      var data = hooks.appData;\n      return typeof selector === 'function' ? selector(data) : data;\n    }\n\n    function useNow(intervalMs) {\n      // Deliberately inert in the replica: a real clock would make renders\n      // non-deterministic during streaming. Exposed so the dialect is complete.\n      return hooks.fixedNow;\n    }\n\n    var DIL = {\n      Fragment: FRAGMENT,\n      jsx: function (type, props) {\n        var children = [];\n        for (var i = 2; i < arguments.length; i++) children.push(arguments[i]);\n        return { __dilEl: true, type: type, props: props || {}, children: children };\n      },\n      render: function (el) {\n        root = el;\n      },\n      useState: useState,\n      useRef: useRef,\n      useMemo: useMemo,\n      useCallback: useCallback,\n      useEffect: useEffect,\n      useConstants: useConstants,\n      useAppData: useAppData,\n      useNow: useNow,\n    };\n\n    // Compiled programs reference two separate namespaces, mirroring the real\n    // artifact: `__dil` is the JSX runtime, `DIL` is the hook/API surface. Keeping\n    // them apart means the codegen can emit `__dil.jsx(...)` without granting the\n    // generated tree access to `useState`.\n    var __dil = {\n      Fragment: FRAGMENT,\n      jsx: DIL.jsx,\n    };\n\n    // -- serialization ---------------------------------------------------------\n\n    function serialize(node, depth) {\n      if (depth > 64) return null;\n      if (node == null || node === false || node === true) return null;\n      var t = typeof node;\n      if (t === 'string' || t === 'number') {\n        var s = String(node);\n        return s === '' ? null : { t: '#text', v: s };\n      }\n      if (Array.isArray(node)) {\n        var arr = [];\n        for (var i = 0; i < node.length; i++) {\n          var c = serialize(node[i], depth + 1);\n          if (c) arr.push(c);\n        }\n        return arr.length ? { t: '#frag', c: arr } : null;\n      }\n      if (t !== 'object' || !node.__dilEl) return null;\n\n      var type = node.type;\n      if (type === FRAGMENT) {\n        var kids = [];\n        for (var j = 0; j < node.children.length; j++) {\n          var k = serialize(node.children[j], depth + 1);\n          if (k) kids.push(k);\n        }\n        return kids.length ? { t: '#frag', c: kids } : null;\n      }\n      if (typeof type === 'function') {\n        // Locally-defined function components are inlined: the sandbox evaluates them,\n        // the host never sees a function.\n        return serialize(type(node.props), depth + 1);\n      }\n\n      var props = {};\n      var src = node.props || {};\n      for (var key in src) {\n        if (!Object.prototype.hasOwnProperty.call(src, key)) continue;\n        var v = src[key];\n        if (typeof v === 'function') {\n          var id = 'fn' + ++fnSeq;\n          fnTable.set(id, v);\n          props[key] = { __dilFn: id };\n        } else if (typeof v === 'symbol' || typeof v === 'undefined') {\n          continue;\n        } else {\n          props[key] = v;\n        }\n      }\n\n      var out = [];\n      for (var m = 0; m < node.children.length; m++) {\n        var child = serialize(node.children[m], depth + 1);\n        if (child) out.push(child);\n      }\n      return { t: String(type), p: props, c: out };\n    }\n\n    // -- render pass -----------------------------------------------------------\n\n    function renderPass() {\n      if (!program) return null;\n      hooks = { index: 0, constants: constants, appData: appData, fixedNow: 0 };\n      root = null;\n      pendingEffects = [];\n      fnTable = new Map();\n      fnSeq = 0;\n      renderCount += 1;\n\n      // The whole program is a single expression + a `render()` call. Evaluating it\n      // is the one place untrusted code runs; everything it can reach is the two\n      // objects we hand it and nothing else.\n      var componentNames = Object.keys(appData.__portableHosts || {});\n      var componentValues = componentNames.map(function(name) { return function(props) { return DIL.jsx(name, props); }; });\n      var factory = new Function('DIL', '__dil', ...componentNames, '\"use strict\";\\n' + program);\n      factory(DIL, __dil, ...componentValues);\n\n      var tree = serialize(root, 0);\n\n      if (pendingEffects.length) {\n        var effects = pendingEffects;\n        pendingEffects = [];\n        Promise.resolve().then(function () {\n          for (var i = 0; i < effects.length; i++) {\n            try { effects[i](); } catch (err) { emitDiagnostic && emitDiagnostic('effect', 'threw', { message: String(err && err.message) }); }\n          }\n        });\n      }\n      return tree;\n    }\n\n    // -- public API ------------------------------------------------------------\n\n    var api = {\n      setProgram: function (nextProgram, nextConstants, nextAppData, keepState) {\n        program = nextProgram;\n        constants = nextConstants || {};\n        appData = nextAppData || {};\n        if (!keepState) {\n          // A new artifact may have a different state shape; the real system keeps\n          // state and lets the program read whatever it needs. We keep it too, so\n          // streaming recompiles don't reset the UI on every chunk.\n        }\n        var tree = renderPass();\n        lastGoodTree = tree;\n        version += 1;\n        // the caller emits the tree snapshot; schedule the state report after it\n        if (stateDirty) Promise.resolve().then(flushStateChange);\n        return { tree: tree, version: version, renderCount: renderCount };\n      },\n      invoke: function (fnId, args) {\n        var fn = fnTable.get(fnId);\n        if (!fn) return { ok: false, error: 'unknown handler ' + fnId };\n        try {\n          fn.apply(null, args || []);\n          var tree = renderPass();\n          lastGoodTree = tree;\n          version += 1;\n          emitSnapshot({ tree: tree, version: version, reason: 'event' });\n          flushStateChange();\n          return { ok: true };\n        } catch (err) {\n          return { ok: false, error: describeError(err) };\n        }\n      },\n      snapshot: function () {\n        return { tree: lastGoodTree, version: version };\n      },\n      stateSnapshot: function () {\n        var out = {};\n        stateSlots.forEach(function (v, key) {\n          if (key.slice(0, 2) === 'k:') out[key.slice(2)] = safe(v);\n        });\n        return out;\n      },\n      stats: function () {\n        return { version: version, renderCount: renderCount, handlers: fnTable.size, states: stateOrder.length };\n      },\n    };\n    return api;\n\n    function safe(v) {\n      try {\n        return JSON.parse(JSON.stringify(v));\n      } catch {\n        return null;\n      }\n    }\n  }\n\n  function describeError(err) {\n    if (!err) return { name: 'Error', message: 'unknown' };\n    return {\n      name: String((err && err.name) || 'Error'),\n      message: String((err && err.message) || err),\n      stack: typeof err.stack === 'string' ? err.stack.split('\\n').slice(0, 4).join('\\n') : undefined,\n    };\n  }\n\n  // ---------------------------------------------------------------------------\n  // worker protocol\n  // ---------------------------------------------------------------------------\n\n  var runtime = null;\n  var dataPort = null;\n  var controlPort = null;\n  var currentRunnerId = null;\n\n  function emitSnapshot(payload) {\n    if (!dataPort) return;\n    dataPort.postMessage({\n      __dilWorker: true,\n      kind: 'snapshot',\n      runnerId: currentRunnerId,\n      tree: payload.tree,\n      version: payload.version,\n      error: payload.error || null,\n      reason: payload.reason || null,\n      stats: runtime ? runtime.stats() : null,\n    });\n  }\n\n  function emitStateChanged(state, reason) {\n    if (!dataPort) return;\n    dataPort.postMessage({ __dilWorker: true, kind: 'stateChanged', runnerId: currentRunnerId, scope: 'root', state: state, reason: reason || 'event' });\n  }\n\n  function emitDiagnostic(stage, phase, detail) {\n    if (!controlPort) return;\n    try {\n      controlPort.postMessage({ __dilWorker: true, kind: 'diagnostic', stage: stage, phase: phase, detail: detail || null });\n    } catch {}\n  }\n\n  self.onmessage = function (event) {\n    var msg = event.data;\n    if (!msg || msg.__dilWorker !== true) return;\n\n    switch (msg.kind) {\n      case 'initializeControl': {\n        controlPort = event.ports && event.ports[0];\n        if (controlPort) {\n          controlPort.onmessage = function (e) {\n            var m = e.data;\n            if (m && m.__dilWorker === true && m.kind === 'healthCheck') {\n              controlPort.postMessage({ __dilWorker: true, kind: 'healthy', requestId: m.requestId, stats: runtime ? runtime.stats() : null });\n            }\n          };\n          controlPort.start && controlPort.start();\n        }\n        emitDiagnostic('worker_module', 'returned', { protocolVersion: PROTOCOL_VERSION });\n        break;\n      }\n\n      case 'createRunner': {\n        if (msg.protocolVersion !== PROTOCOL_VERSION) {\n          emitDiagnostic('runner_create', 'rejected', { reason: 'protocol_mismatch', got: msg.protocolVersion });\n          return;\n        }\n        dataPort = event.ports && event.ports[0];\n        if (dataPort) {\n          dataPort.onmessage = function (e) {\n            var m = e.data;\n            if (m && m.__dilWorker === true) handleCommand(m);\n          };\n          dataPort.start && dataPort.start();\n        }\n        currentRunnerId = msg.runnerId;\n        runtime = createRuntime(emitDiagnostic, msg.initialState, emitStateChanged);\n        emitDiagnostic('runner_create', 'begin', { runnerId: msg.runnerId });\n        try {\n          var r = runtime.setProgram(msg.compiledDil, msg.constants, msg.appData);\n          dataPort.postMessage({ __dilWorker: true, kind: 'ready', protocolVersion: PROTOCOL_VERSION, runnerId: currentRunnerId, version: r.version, stats: runtime.stats() });\n          emitSnapshot({ tree: r.tree, version: r.version, reason: 'initial' });\n          // The real client POSTs the full initial state right after the first render\n          // (captured record 421: all 15 keys at their initial values). setProgram has\n          // already queued that report; it fires once the snapshot above is out.\n          emitDiagnostic('worker_ready', 'sent', { runnerId: msg.runnerId });\n        } catch (err) {\n          dataPort.postMessage({ __dilWorker: true, kind: 'failure', runnerId: currentRunnerId, error: describeError(err), stage: 'evaluate' });\n        }\n        break;\n      }\n\n      case 'trigger': {\n        if (!runtime) return;\n        var res = runtime.invoke(msg.fnId, msg.args);\n        if (!res.ok) {\n          dataPort && dataPort.postMessage({ __dilWorker: true, kind: 'failure', runnerId: currentRunnerId, error: { name: 'HandlerError', message: res.error }, stage: 'event' });\n        }\n        break;\n      }\n\n      case 'stateSnapshotRequest': {\n        dataPort && dataPort.postMessage({ __dilWorker: true, kind: 'stateSnapshot', runnerId: currentRunnerId, state: runtime ? runtime.stateSnapshot() : {} });\n        break;\n      }\n\n      case 'dispose': {\n        if (dataPort) { dataPort.close && dataPort.close(); dataPort = null; }\n        if (controlPort) { controlPort.close && controlPort.close(); controlPort = null; }\n        runtime = null;\n        currentRunnerId = null;\n        self.close && self.close();\n        break;\n      }\n    }\n  };\n\n  function handleCommand(msg) {\n    if (!runtime) return;\n    switch (msg.command) {\n      case 'setCompiledDil': {\n        var changed = msg.data.compiledDil !== undefined;\n        try {\n          var r = runtime.setProgram(msg.data.compiledDil, msg.data.constants, msg.data.appData);\n          dataPort.postMessage({ __dilWorker: true, kind: 'response', id: msg.id, ok: true, version: r.version, stats: runtime.stats() });\n          if (changed) emitSnapshot({ tree: r.tree, version: r.version, reason: 'source' });\n        } catch (err) {\n          dataPort.postMessage({ __dilWorker: true, kind: 'response', id: msg.id, ok: false, error: describeError(err) });\n          dataPort.postMessage({ __dilWorker: true, kind: 'failure', runnerId: currentRunnerId, error: describeError(err), stage: 'evaluate' });\n        }\n        break;\n      }\n      case 'setData': {\n        try {\n          var r2 = runtime.setProgram(msg.data.compiledDil, msg.data.constants, msg.data.appData);\n          dataPort.postMessage({ __dilWorker: true, kind: 'response', id: msg.id, ok: true, version: r2.version });\n          emitSnapshot({ tree: r2.tree, version: r2.version, reason: 'data' });\n        } catch (err) {\n          dataPort.postMessage({ __dilWorker: true, kind: 'response', id: msg.id, ok: false, error: describeError(err) });\n        }\n        break;\n      }\n      case 'snapshot': {\n        dataPort.postMessage({ __dilWorker: true, kind: 'response', id: msg.id, ok: true, snapshot: runtime.snapshot() });\n        break;\n      }\n      default:\n        dataPort.postMessage({ __dilWorker: true, kind: 'response', id: msg.id, ok: false, error: 'unknown command ' + msg.command });\n    }\n  }\n\n  // tell whoever spawned us that the module evaluated\n  try {\n    self.postMessage({ __dilWorker: true, kind: 'ready', protocolVersion: PROTOCOL_VERSION });\n  } catch {}\n})();\n","css":"/* =============================================================================\n   DIL component library — the host's rendering vocabulary.\n\n   The sandbox cannot style anything: it emits tags and props, and every visual\n   decision is made here. That keeps generated interfaces consistent with the product\n   they live in. Visual language follows ChatGPT: neutral greys, soft 1px borders,\n   generous radius, one accent. Light and dark follow the system.\n   ============================================================================= */\n\n.dil-root {\n  --dil-bg: #ffffff;\n  --dil-surface: #ffffff;\n  --dil-surface-2: #f9f9f9;\n  --dil-sunken: #f4f4f4;\n  --dil-hover: #ececec;\n  --dil-border: #e5e5e5;\n  --dil-border-strong: #d0d0d0;\n  --dil-text: #0d0d0d;\n  --dil-text-secondary: #5d5d5d;\n  --dil-text-tertiary: #8f8f8f;\n  --dil-accent: #0d0d0d;\n  --dil-accent-fg: #ffffff;\n  --dil-link: #2964aa;\n  --dil-success: #0f9d58;\n  --dil-warning: #b26a00;\n  --dil-danger: #d93025;\n  --dil-info: #2964aa;\n  --dil-chart-1: #3b82f6;\n  --dil-chart-2: #10a37f;\n  --dil-chart-3: #f59e0b;\n  --dil-chart-4: #ef4444;\n  --dil-chart-5: #8b5cf6;\n  --dil-shadow: 0 1px 2px rgba(0, 0, 0, 0.04), 0 2px 8px rgba(0, 0, 0, 0.04);\n  --dil-focus: 0 0 0 3px rgba(13, 13, 13, 0.08);\n\n  color: var(--dil-text);\n  font: 400 15px/1.65 ui-sans-serif, -apple-system, system-ui, \"Segoe UI\", \"PingFang SC\",\n    \"Hiragino Sans GB\", \"Microsoft YaHei\", sans-serif;\n  -webkit-font-smoothing: antialiased;\n}\n\n@media (prefers-color-scheme: dark) {\n  .dil-root {\n    --dil-bg: #212121;\n    --dil-surface: #2a2a2a;\n    --dil-surface-2: #262626;\n    --dil-sunken: #1b1b1b;\n    --dil-hover: #353535;\n    --dil-border: #383838;\n    --dil-border-strong: #4a4a4a;\n    --dil-text: #ececec;\n    --dil-text-secondary: #b4b4b4;\n    --dil-text-tertiary: #8a8a8a;\n    --dil-accent: #ececec;\n    --dil-accent-fg: #0d0d0d;\n    --dil-link: #7ab7ff;\n    --dil-success: #3ecf8e;\n    --dil-warning: #f2b04c;\n    --dil-danger: #ff6b6b;\n    --dil-info: #7ab7ff;\n    --dil-chart-1: #60a5fa;\n    --dil-chart-2: #34d399;\n    --dil-chart-3: #fbbf24;\n    --dil-chart-4: #f87171;\n    --dil-chart-5: #a78bfa;\n    --dil-shadow: 0 1px 2px rgba(0, 0, 0, 0.3);\n    --dil-focus: 0 0 0 3px rgba(255, 255, 255, 0.1);\n  }\n}\n\n.dil-root *,\n.dil-root *::before,\n.dil-root *::after { box-sizing: border-box; }\n.dil-root > * + * { margin-top: 12px; }\n\n/* -- typography ------------------------------------------------------------ */\n\n.dil-text { display: block; overflow-wrap: anywhere; }\n.dil-text .dil-text,\n.dil-title .dil-text,\n.dil-button .dil-text,\n.dil-badge .dil-text,\n.dil-checkbox .dil-text,\n.dil-row > .dil-text { display: inline; }\n.dil-caption { display: block; font-size: 13px; color: var(--dil-text-secondary); }\n.dil-label { font-size: 13px; font-weight: 500; color: var(--dil-text-secondary); }\n.dil-bold { font-weight: 600; }\n.dil-code {\n  font: 500 0.88em/1.4 ui-monospace, SFMono-Regular, \"SF Mono\", Menlo, monospace;\n  background: var(--dil-sunken);\n  border-radius: 6px;\n  padding: 0.12em 0.4em;\n}\n\n.dil-title { font-weight: 600; letter-spacing: -0.012em; line-height: 1.3; overflow-wrap: anywhere; }\n.dil-title-xs { font-size: 14px; }\n.dil-title-sm { font-size: 15px; }\n.dil-title-md { font-size: 17px; }\n.dil-title-lg { font-size: 20px; }\n.dil-title-xl { font-size: 28px; letter-spacing: -0.02em; }\n.dil-title-2xl { font-size: 34px; letter-spacing: -0.025em; }\n\n.dil-size-xs { font-size: 12px; }\n.dil-size-sm { font-size: 13.5px; }\n.dil-size-md { font-size: 15px; }\n.dil-size-lg { font-size: 17px; }\n.dil-size-xl { font-size: 22px; }\n\n.dil-weight-regular { font-weight: 400; }\n.dil-weight-medium { font-weight: 500; }\n.dil-weight-semibold { font-weight: 600; }\n.dil-weight-bold { font-weight: 700; }\n\n.dil-color-default { color: var(--dil-text); }\n.dil-color-secondary { color: var(--dil-text-secondary); }\n.dil-color-tertiary { color: var(--dil-text-tertiary); }\n.dil-color-accent, .dil-color-info { color: var(--dil-info); }\n.dil-color-success { color: var(--dil-success); }\n.dil-color-warning { color: var(--dil-warning); }\n.dil-color-danger { color: var(--dil-danger); }\n\n.dil-tabular { font-variant-numeric: tabular-nums; }\n.dil-block { display: block; width: 100%; }\n.dil-line-through { text-decoration: line-through; color: var(--dil-text-tertiary); }\n.dil-truncate { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }\n\n/* -- layout ---------------------------------------------------------------- */\n\n.dil-box { display: flex; flex-direction: column; min-width: 0; }\n.dil-row { flex-direction: row; align-items: center; }\n.dil-column { flex-direction: column; }\n.dil-box > * + *, .dil-card > * + * { margin-top: 0; }\n.dil-box:not([style*=\"gap\"]):not(.dil-row) { gap: 8px; }\n.dil-row:not([style*=\"gap\"]) { gap: 8px; }\n.dil-wrap { flex-wrap: wrap; }\n.dil-flex { flex: 1 1 0%; min-width: 0; }\n.dil-clip { overflow: hidden; }\n\n.dil-border { border: 1px solid var(--dil-border); }\n.dil-radius-sm { border-radius: 8px; }\n.dil-radius-md { border-radius: 12px; }\n.dil-radius-lg { border-radius: 16px; }\n.dil-radius-xl { border-radius: 20px; }\n.dil-radius-2xl { border-radius: 24px; }\n.dil-radius-full { border-radius: 999px; }\n\n.dil-bg-surface { background: var(--dil-surface-2); }\n.dil-bg-raised { background: var(--dil-surface); box-shadow: var(--dil-shadow); }\n.dil-bg-sunken, .dil-bg-surface-secondary { background: var(--dil-sunken); }\n\n.dil-align-center { align-items: center; }\n.dil-align-start { align-items: flex-start; }\n.dil-align-end { align-items: flex-end; }\n.dil-align-stretch { align-items: stretch; }\n.dil-align-baseline { align-items: baseline; }\n.dil-justify-between { justify-content: space-between; }\n.dil-justify-around { justify-content: space-around; }\n.dil-justify-center { justify-content: center; }\n.dil-justify-end { justify-content: flex-end; }\n.dil-justify-start { justify-content: flex-start; }\n\n.dil-grid { display: grid; align-items: stretch; }\n.dil-grid-item { min-width: 0; display: flex; flex-direction: column; }\n.dil-grid-item > * { flex: 1 1 auto; }\n\n.dil-card {\n  display: flex;\n  flex-direction: column;\n  gap: 10px;\n  min-width: 0;\n  padding: 16px;\n  background: var(--dil-surface);\n  border: 1px solid var(--dil-border);\n  border-radius: 16px;\n}\n.dil-card.dil-bg-surface { background: var(--dil-surface-2); }\n.dil-card.dil-bg-sunken { background: var(--dil-sunken); border-color: transparent; }\n\n.dil-divider { border: 0; height: 1px; width: 100%; margin: 4px 0; background: var(--dil-border); flex: 0 0 auto; }\n.dil-divider-subtle { opacity: 0.6; }\n.dil-spacer { flex: 1 1 auto; }\n\n/* -- chrome ---------------------------------------------------------------- */\n\n.dil-icon { display: inline-flex; align-items: center; justify-content: center; color: var(--dil-text-secondary); flex: 0 0 auto; }\n.dil-icon.dil-inline { vertical-align: -0.15em; margin-right: 4px; }\n\n.dil-badge {\n  display: inline-flex;\n  align-items: center;\n  gap: 4px;\n  width: fit-content;\n  border-radius: 999px;\n  padding: 2px 9px;\n  font-size: 12px;\n  font-weight: 500;\n  line-height: 1.6;\n  white-space: nowrap;\n  background: var(--dil-sunken);\n  color: var(--dil-text-secondary);\n}\n.dil-badge-success { background: color-mix(in srgb, var(--dil-success) 14%, transparent); color: var(--dil-success); }\n.dil-badge-warning { background: color-mix(in srgb, var(--dil-warning) 16%, transparent); color: var(--dil-warning); }\n.dil-badge-danger { background: color-mix(in srgb, var(--dil-danger) 13%, transparent); color: var(--dil-danger); }\n.dil-badge-accent, .dil-badge-info { background: color-mix(in srgb, var(--dil-info) 13%, transparent); color: var(--dil-info); }\n\n.dil-button {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  gap: 6px;\n  width: fit-content;\n  min-height: 36px;\n  padding: 0 14px;\n  border: 1px solid transparent;\n  border-radius: 999px;\n  font: inherit;\n  font-size: 14px;\n  font-weight: 500;\n  white-space: nowrap;\n  cursor: pointer;\n  transition: background 120ms ease, border-color 120ms ease, opacity 120ms ease;\n}\n.dil-button .dil-icon { color: inherit; }\n.dil-button:focus-visible { outline: none; box-shadow: var(--dil-focus); }\n.dil-button:disabled { opacity: 0.4; cursor: not-allowed; }\n.dil-variant-solid { background: var(--dil-accent); color: var(--dil-accent-fg); }\n.dil-variant-solid:hover:not(:disabled) { opacity: 0.85; }\n.dil-variant-outline, .dil-variant-secondary, .dil-variant-soft { background: var(--dil-surface); color: var(--dil-text); border-color: var(--dil-border-strong); }\n.dil-variant-outline:hover:not(:disabled), .dil-variant-secondary:hover:not(:disabled), .dil-variant-soft:hover:not(:disabled) { background: var(--dil-sunken); }\n.dil-variant-ghost { background: transparent; color: var(--dil-text-secondary); }\n.dil-variant-ghost:hover:not(:disabled) { background: var(--dil-hover); color: var(--dil-text); }\n.dil-variant-solid.dil-tone-danger { background: var(--dil-danger); color: #fff; }\n.dil-variant-solid.dil-tone-success { background: var(--dil-success); color: #fff; }\n.dil-variant-outline.dil-tone-danger, .dil-variant-ghost.dil-tone-danger { color: var(--dil-danger); }\n.dil-button.dil-size-xs { min-height: 26px; padding: 0 10px; font-size: 12px; }\n.dil-button.dil-size-sm { min-height: 30px; padding: 0 12px; font-size: 13px; }\n.dil-button.dil-size-lg { min-height: 44px; padding: 0 20px; font-size: 15px; }\n.dil-button.dil-block { width: 100%; }\n\n/* -- form controls --------------------------------------------------------- */\n\n.dil-input {\n  width: 100%;\n  min-height: 40px;\n  padding: 8px 12px;\n  background: var(--dil-surface);\n  border: 1px solid var(--dil-border-strong);\n  border-radius: 12px;\n  color: var(--dil-text);\n  font: inherit;\n  font-size: 14px;\n  outline: none;\n  transition: border-color 120ms ease, box-shadow 120ms ease;\n}\n.dil-input:focus { border-color: var(--dil-text-tertiary); box-shadow: var(--dil-focus); }\n.dil-input::placeholder { color: var(--dil-text-tertiary); }\n.dil-textarea { resize: vertical; line-height: 1.55; }\n\n.dil-checkbox {\n  position: relative;\n  display: inline-flex;\n  align-items: flex-start;\n  gap: 10px;\n  font-size: 14px;\n  cursor: pointer;\n  user-select: none;\n}\n.dil-checkbox input { position: absolute; opacity: 0; width: 1px; height: 1px; pointer-events: none; }\n.dil-checkbox-box {\n  flex: 0 0 auto;\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  width: 18px;\n  height: 18px;\n  margin-top: 2.5px;\n  border-radius: 6px;\n  border: 1.5px solid var(--dil-border-strong);\n  background: var(--dil-surface);\n  color: transparent;\n  transition: background 120ms ease, border-color 120ms ease;\n}\n.dil-checkbox:hover .dil-checkbox-box { border-color: var(--dil-text-tertiary); }\n.dil-checkbox input:focus-visible + .dil-checkbox-box { box-shadow: var(--dil-focus); }\n.dil-checked .dil-checkbox-box { background: var(--dil-accent); border-color: var(--dil-accent); color: var(--dil-accent-fg); }\n.dil-checkbox-body { min-width: 0; }\n.dil-checkbox.dil-done .dil-checkbox-body { text-decoration: line-through; color: var(--dil-text-tertiary); }\n.dil-disabled { opacity: 0.5; cursor: not-allowed; }\n\n/* switch: same element, pill styling */\n.dil-switch .dil-checkbox-box { width: 34px; height: 20px; border-radius: 999px; margin-top: 1px; justify-content: flex-start; padding: 2px; border: 0; background: var(--dil-border-strong); }\n.dil-switch .dil-checkbox-box svg { display: none; }\n.dil-switch .dil-checkbox-box::after { content: ''; width: 16px; height: 16px; border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgba(0,0,0,.2); transition: transform 160ms ease; }\n.dil-switch.dil-checked .dil-checkbox-box { background: var(--dil-success); }\n.dil-switch.dil-checked .dil-checkbox-box::after { transform: translateX(14px); }\n\n.dil-radio-group, .dil-radio-items { display: flex; flex-direction: column; gap: 10px; }\n.dil-radio-items:empty { display: none; }\n.dil-radio-group.dil-row, .dil-radio-group.dil-row .dil-radio-items { flex-direction: row; flex-wrap: wrap; gap: 16px; }\n.dil-radio { position: relative; display: flex; align-items: center; gap: 10px; font-size: 14px; cursor: pointer; }\n.dil-radio-body { flex: 1 1 auto; min-width: 0; }\n.dil-radio-dot { flex: 0 0 auto; }\n.dil-radio input { position: absolute; opacity: 0; pointer-events: none; }\n.dil-radio-dot { width: 18px; height: 18px; border-radius: 50%; border: 1.5px solid var(--dil-border-strong); display: inline-flex; align-items: center; justify-content: center; }\n.dil-radio.dil-checked .dil-radio-dot { border-color: var(--dil-accent); }\n.dil-radio.dil-checked .dil-radio-dot::after { content: ''; width: 9px; height: 9px; border-radius: 50%; background: var(--dil-accent); }\n\n.dil-select { position: relative; display: inline-flex; align-items: center; min-width: 140px; }\n.dil-select select {\n  appearance: none;\n  width: 100%;\n  min-height: 38px;\n  padding: 0 34px 0 12px;\n  background: var(--dil-surface);\n  border: 1px solid var(--dil-border-strong);\n  border-radius: 12px;\n  color: var(--dil-text);\n  font: inherit;\n  font-size: 14px;\n  cursor: pointer;\n  outline: none;\n}\n.dil-select select:focus { box-shadow: var(--dil-focus); }\n.dil-select-chevron { position: absolute; right: 12px; pointer-events: none; display: inline-flex; color: var(--dil-text-tertiary); }\n\n.dil-segmented {\n  display: inline-flex;\n  width: fit-content;\n  max-width: 100%;\n  gap: 2px;\n  padding: 3px;\n  overflow-x: auto;\n  background: var(--dil-sunken);\n  border-radius: 999px;\n  scrollbar-width: none;\n}\n.dil-segmented-item {\n  flex: 0 0 auto;\n  border: 0;\n  background: transparent;\n  color: var(--dil-text-secondary);\n  font: inherit;\n  font-size: 13.5px;\n  font-weight: 500;\n  padding: 6px 14px;\n  border-radius: 999px;\n  cursor: pointer;\n  white-space: nowrap;\n  transition: background 140ms ease, color 140ms ease, box-shadow 140ms ease;\n}\n.dil-segmented-item:hover { color: var(--dil-text); }\n.dil-segmented-item.dil-active { background: var(--dil-surface); color: var(--dil-text); box-shadow: 0 1px 3px rgba(0, 0, 0, 0.12); }\n.dil-segmented.dil-block { display: flex; width: 100%; }\n.dil-segmented.dil-block .dil-segmented-item { flex: 1 1 0; }\n.dil-segmented.dil-size-lg .dil-segmented-item { padding: 8px 18px; font-size: 14.5px; }\n.dil-segmented.dil-size-sm .dil-segmented-item { padding: 4px 10px; font-size: 12.5px; }\n\n.dil-slider { display: flex; flex-direction: column; gap: 6px; width: 100%; --fill: 0%; }\n.dil-slider-head { display: flex; justify-content: space-between; font-size: 13px; }\n.dil-slider-label { color: var(--dil-text-secondary); }\n.dil-slider-value { font-variant-numeric: tabular-nums; font-weight: 500; }\n.dil-slider input {\n  appearance: none;\n  width: 100%;\n  height: 20px;\n  margin: 0;\n  background: transparent;\n  cursor: pointer;\n}\n.dil-slider input::-webkit-slider-runnable-track {\n  height: 4px;\n  border-radius: 999px;\n  background: linear-gradient(to right, var(--dil-accent) var(--fill), var(--dil-border) var(--fill));\n}\n.dil-slider input::-moz-range-track { height: 4px; border-radius: 999px; background: var(--dil-border); }\n.dil-slider input::-moz-range-progress { height: 4px; border-radius: 999px; background: var(--dil-accent); }\n.dil-slider input::-webkit-slider-thumb {\n  appearance: none;\n  width: 18px;\n  height: 18px;\n  margin-top: -7px;\n  border-radius: 50%;\n  background: var(--dil-surface);\n  border: 1px solid var(--dil-border-strong);\n  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.18);\n  transition: transform 120ms ease;\n}\n.dil-slider input::-moz-range-thumb { width: 18px; height: 18px; border-radius: 50%; background: var(--dil-surface); border: 1px solid var(--dil-border-strong); }\n.dil-slider input:active::-webkit-slider-thumb { transform: scale(1.12); }\n.dil-slider input:focus-visible::-webkit-slider-thumb { box-shadow: var(--dil-focus); }\n\n.dil-progress { display: flex; flex-direction: column; gap: 6px; width: 100%; }\n.dil-progress-head { display: flex; justify-content: space-between; font-size: 13px; color: var(--dil-text-secondary); }\n.dil-progress-pct { font-variant-numeric: tabular-nums; }\n.dil-progress-track { height: 6px; border-radius: 999px; background: var(--dil-sunken); overflow: hidden; }\n.dil-progress-bar { height: 100%; border-radius: inherit; width: 0; transition: width 360ms cubic-bezier(0.22, 1, 0.36, 1); background: var(--dil-text); }\n.dil-progress-bar.dil-tone-success { background: var(--dil-success); }\n.dil-progress-bar.dil-tone-warning { background: var(--dil-warning); }\n.dil-progress-bar.dil-tone-danger { background: var(--dil-danger); }\n.dil-progress-bar.dil-tone-info, .dil-progress-bar.dil-tone-accent { background: var(--dil-chart-1); }\n\n/* -- data ------------------------------------------------------------------ */\n\n.dil-table { display: flex; flex-direction: column; width: 100%; font-size: 14px; }\n.dil-table-row {\n  display: flex;\n  gap: 12px;\n  padding: 10px 4px;\n  border-bottom: 1px solid var(--dil-border);\n  align-items: center;\n}\n.dil-table-row:last-child { border-bottom: 0; }\n.dil-table-header { font-size: 12.5px; font-weight: 500; color: var(--dil-text-tertiary); padding-top: 4px; }\n.dil-table-row.dil-clickable { cursor: pointer; border-radius: 10px; }\n.dil-table-row.dil-clickable:hover, .dil-table-row.dil-selected { background: var(--dil-sunken); }\n.dil-table-cell { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; gap: 2px; }\n\n.dil-list { margin: 0; padding-left: 1.4em; display: flex; flex-direction: column; gap: 6px; }\n.dil-list-none { list-style: none; padding-left: 0; }\n.dil-list-item { padding-left: 2px; }\n.dil-list-item::marker { color: var(--dil-text-tertiary); }\n\n/* -- charts ---------------------------------------------------------------- */\n\n.dil-chart { width: 100%; min-width: 0; display: flex; flex-direction: column; gap: 10px; }\n.dil-chart-svg { display: block; max-width: 100%; overflow: visible; }\n.dil-chart-grid { stroke: var(--dil-border); stroke-width: 1; stroke-dasharray: 3 3; }\n.dil-chart-zero { stroke-dasharray: none; stroke: var(--dil-border-strong); }\n.dil-chart-axis { font-size: 11.5px; fill: var(--dil-text-tertiary); font-variant-numeric: tabular-nums; }\n.dil-chart-line { stroke-width: 2.25; stroke-linejoin: round; stroke-linecap: round; }\n.dil-chart-dot { stroke: var(--dil-bg); stroke-width: 1.5; }\n.dil-chart-bar { transform-box: fill-box; transform-origin: bottom; animation: dil-grow 480ms cubic-bezier(0.22, 1, 0.36, 1) both; }\n.dil-chart-bar:hover, .dil-chart-slice:hover { opacity: 0.8; }\n@keyframes dil-grow { from { transform: scaleY(0); } to { transform: scaleY(1); } }\n.dil-chart-legend { display: flex; flex-wrap: wrap; gap: 14px; font-size: 12.5px; color: var(--dil-text-secondary); }\n.dil-chart-legend span { display: inline-flex; align-items: center; gap: 6px; }\n.dil-chart-legend i, .dil-pie-item i { width: 10px; height: 10px; border-radius: 3px; display: inline-block; flex: 0 0 auto; }\n\n.dil-pie { display: flex; align-items: center; gap: 28px; flex-wrap: wrap; justify-content: center; }\n.dil-pie svg { flex: 0 0 auto; }\n.dil-pie-legend { display: flex; flex-direction: column; gap: 8px; min-width: 160px; flex: 1 1 160px; max-width: 320px; }\n.dil-pie-item { display: flex; align-items: center; gap: 8px; font-size: 13.5px; }\n.dil-pie-item span { color: var(--dil-text-secondary); flex: 1 1 auto; }\n.dil-pie-item b { font-weight: 600; font-variant-numeric: tabular-nums; }\n.dil-pie-item em { font-style: normal; color: var(--dil-text-tertiary); font-variant-numeric: tabular-nums; width: 3.2em; text-align: right; }\n\n/* -- misc ------------------------------------------------------------------ */\n\n.dil-image { max-width: 100%; border-radius: 12px; display: block; object-fit: cover; }\n.dil-link { color: var(--dil-link); text-decoration: underline; text-underline-offset: 2px; text-decoration-color: color-mix(in srgb, currentColor 35%, transparent); }\n.dil-link:hover { text-decoration-color: currentColor; }\n.dil-spinner { display: inline-flex; animation: dil-spin 900ms linear infinite; color: var(--dil-text-tertiary); }\n@keyframes dil-spin { to { transform: rotate(360deg); } }\n\n/* -- host components ------------------------------------------------------- */\n\n.dil-widget {\n  display: flex;\n  align-items: center;\n  gap: 10px;\n  padding: 10px 14px;\n  border: 1px dashed var(--dil-border-strong);\n  border-radius: 12px;\n  color: var(--dil-text-secondary);\n}\n.dil-widget-icon { display: inline-flex; color: var(--dil-text-tertiary); }\n.dil-widget-body { display: flex; flex-direction: column; line-height: 1.4; }\n.dil-widget-body b { font-weight: 600; font-size: 13.5px; color: var(--dil-text); }\n.dil-widget-body small { font-size: 12px; color: var(--dil-text-tertiary); }\n\n.dil-memory-cite {\n  display: inline-flex;\n  align-items: center;\n  gap: 3px;\n  margin-left: 6px;\n  padding: 1px 8px;\n  border-radius: 999px;\n  font-size: 12px;\n  line-height: 1.6;\n  vertical-align: 0.1em;\n  color: var(--dil-text-secondary);\n  background: var(--dil-sunken);\n  cursor: help;\n}\n\n@media (prefers-reduced-motion: reduce) {\n  .dil-root * { animation: none !important; transition: none !important; }\n}\n","license":"MIT License\n\nCopyright (c) 2026 DJJ\n\nPermission is hereby granted, free of charge, to any person obtaining a copy\nof this software and associated documentation files (the \"Software\"), to deal\nin the Software without restriction, including without limitation the rights\nto use, copy, modify, merge, publish, distribute, sublicense, and/or sell\ncopies of the Software, and to permit persons to whom the Software is\nfurnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all\ncopies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED \"AS IS\", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR\nIMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,\nFITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE\nAUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER\nLIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,\nOUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE\nSOFTWARE.\n"};
    /* END PORTABLE DIL ASSETS */

    // ChatGPT's embedded diagrams expose their current SVG as an img data URI
    // or a native SVG node. This is real drawing source, not the component's JS.
    const graphSelector = '[data-d-component="svg"], [data-d-component="chart"] svg';
    const layoutSelector = '[data-d-component="box"], [data-d-component="card"]';
    const controlSelector = ['slider', 'select', 'segmented-control', 'switch', 'checkbox', 'radio-group', 'input'].map(tag => `[data-d-component="${tag}"]`).join(',');
    const graphButtons = new WeakMap();
    const graphCopyLabel = '复制 SVG 源码';
    const anchorProperty = 'attr(data-cgpt-svg-anchor type(<custom-ident>))';
    const useGraphAnchors = window.CSS?.supports('anchor-name', anchorProperty) && window.CSS.supports('top', 'anchor(top)');
    let graphAnchorId = 0;
    const graphStyles = `
        [data-cgpt-svg-anchor] { anchor-name: ${anchorProperty}; }
        .cgpt-copy-svg-source {
            position: absolute; z-index: 1; box-sizing: border-box; width: 20px; height: 20px;
            top: calc(anchor(top) + 3px); left: calc(anchor(right) - 23px);
            color: inherit; background: transparent;
            border: 0; border-radius: 4px; padding: 0; opacity: 0; pointer-events: none; cursor: pointer;
        }
        .cgpt-copy-svg-source::before, .cgpt-copy-svg-source::after {
            content: ''; position: absolute; top: 4px; left: 4px; box-sizing: border-box;
            width: 9px; height: 9px; border: 1px solid currentColor; border-radius: 2px;
        }
        .cgpt-copy-svg-source::after { top: 7px; left: 7px; background: inherit; }
        :is([data-cgpt-control-export], [data-cgpt-layout-export]) { position: relative; }
        :is([data-cgpt-control-export], [data-cgpt-layout-export]) > .cgpt-copy-control-source { top: 3px; right: 3px; left: auto; }
        :is([data-cgpt-control-export], [data-cgpt-layout-export]):hover > .cgpt-copy-control-source { opacity: 1; pointer-events: auto; }
        :is(img, svg):hover + .cgpt-copy-svg-source, .cgpt-copy-svg-source:is(:hover, :focus-visible) {
            opacity: 1; pointer-events: auto;
        }
        .cgpt-copy-svg-source[data-copy-state="copied"] { color: #12805c; }
        .cgpt-copy-svg-source[data-copy-state="error"] { color: #dc2626; }
        .cgpt-copy-svg-source[data-copy-state="copied"]::before { border: 0; border-bottom: 2px solid currentColor; border-right: 2px solid currentColor; width: 6px; height: 11px; left: 7px; top: 3px; transform: rotate(45deg); }
        .cgpt-copy-svg-source[data-copy-state="copied"]::after { display: none; }
    `;
    if (typeof CSSStyleSheet.prototype.replaceSync === 'function' && document.adoptedStyleSheets) {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(graphStyles);
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    } else {
        const style = document.createElement('style');
        style.textContent = graphStyles;
        document.head.append(style);
    }

    function graphSource(graph) {
        if (graph.localName === 'img') {
            const uri = graph.getAttribute('src') || '';
            const match = /^data:image\/svg\+xml((?:;[^,]*)?),(.*)$/is.exec(uri);
            if (!match) return null;
            if (/;base64(?:;|$)/i.test(match[1])) {
                const bytes = Uint8Array.from(atob(match[2]), c => c.charCodeAt(0));
                return new TextDecoder().decode(bytes);
            }
            return decodeURIComponent(match[2]);
        }
        if (graph.localName !== 'svg') return null;
        const clone = graph.cloneNode(true);
        clone.removeAttribute('data-cgpt-svg-anchor');
        if (!clone.hasAttribute('xmlns')) clone.setAttributeNS('http://www.w3.org/2000/xmlns/', 'xmlns', 'http://www.w3.org/2000/svg');
        return new XMLSerializer().serializeToString(clone);
    }
    function interactiveRoot(graph) { return graph.closest('[data-dil-response]'); }

    // Read only the owning component's props. No token lookup, network request,
    // conversation-wide cache, hook replacement or function-toString export.
    function componentProgram(root) {
        if (pageWindow !== window) {
            // React's DOM expando belongs to the page, not the userscript realm.
            const marker = crypto.randomUUID();
            const selector = '[data-cgpt-dil-export="' + marker + '"]';
            root.setAttribute('data-cgpt-dil-export', marker);
            try { root = pageWindow.document.querySelector(selector) || root; }
            finally { document.querySelector(selector)?.removeAttribute('data-cgpt-dil-export'); }
        }
        const key = Object.getOwnPropertyNames(root).find(k => /^__reactFiber\$/.test(k));
        let fiber = key && root[key];
        for (let hop = 0; fiber && hop < 22; hop++, fiber = fiber.return) {
            const queue = [{ value: fiber.memoizedProps, depth: 0 }], seen = new Set();
            for (let i = 0; i < queue.length && i < 700; i++) {
                const { value, depth } = queue[i];
                if (!value || typeof value !== 'object' || seen.has(value) || value instanceof pageWindow.Node) continue;
                seen.add(value);
                const code = typeof value.code === 'string' ? value.code : value.compiledDil;
                if (typeof code === 'string' && /DIL\.render\s*\(/.test(code)) {
                    return { code, constants: value.constants || {}, appData: value.appData || {}, requiredComponents: value.requiredComponents || [] };
                }
                if (depth >= 6) continue;
                for (const name of Object.keys(value)) {
                    if (/^(children|_owner|return|child|sibling|alternate|stateNode|ref)$/.test(name)) continue;
                    const child = value[name];
                    if (child && typeof child === 'object') queue.push({ value: child, depth: depth + 1 });
                }
            }
            // Do not climb out of this assistant turn into the conversation shell.
            const element = fiber.stateNode;
            if (element instanceof pageWindow.Element && element !== root && element.matches(TURN_SELECTOR)) break;
        }
        throw new Error('尚未读取到这个组件的完整交互源码，请刷新页面后重试');
    }
    function captureControls(card) {
        const controls = [];
        const selector = '[data-d-component="slider"], [data-d-component="select"], [data-d-component="segmented-control"], [data-d-component="switch"], [data-d-component="checkbox"], [data-d-component="radio-group"], [data-d-component="input"]';
        for (const wrapper of card.querySelectorAll(selector)) {
            if (wrapper.parentElement?.closest(selector)) continue;
            const input = wrapper.matches('input, select') ? wrapper : wrapper.querySelector('input, select, [role="slider"], [role="combobox"], [role="switch"], [role="checkbox"], [aria-checked="true"], [data-state="on"]');
            if (!input) throw new Error('无法读取当前控件值');
            let value;
            if (input.matches('[role="slider"]')) value = Number(input.getAttribute('aria-valuenow'));
            else if (input.matches('[role="switch"], [role="checkbox"], input[type="checkbox"]')) value = input.checked ?? input.getAttribute('aria-checked') === 'true';
            else if ('value' in input) value = input.type === 'range' || input.type === 'number' ? Number(input.value) : input.value;
            else {
                value = input.getAttribute('data-value') ?? input.getAttribute('value');
                if (value === null) { controls.push({ label: input.textContent.trim() }); continue; }
            }
            controls.push({ value });
        }
        return controls;
    }
    function interactiveSource(graph, mode = 'widget') {
        const root = interactiveRoot(graph);
        const program = componentProgram(root);
        const layoutOnly = graph.hasAttribute('data-cgpt-layout-export');
        const controlOnly = layoutOnly || graph.hasAttribute('data-cgpt-control-export');
        let card = controlOnly ? graph : graph.parentElement, cardDepth = 0;
        if (!controlOnly) {
        while (card && card !== root) {
            if (card.matches('[data-d-component="box"], [data-d-component="card"]')) {
                cardDepth++;
                if (card.querySelector('[data-d-component="slider"], [data-d-component="select"], [data-d-component="segmented-control"], button:not(.cgpt-copy-svg-source)')) break;
            }
            card = card.parentElement;
        }
        if (!card || card === root) { card = graph.parentElement; cardDepth = 1; }
        }
        const graphs = Array.from(root.querySelectorAll('[data-d-component="svg"], [data-d-component="chart"], [data-d-component="pie-chart"]')).filter(e => !e.closest(MATH_SELECTOR) && !e.parentElement?.closest('[data-d-component="chart"], [data-d-component="svg"]'));
        const target = graph.closest('[data-d-component="chart"], [data-d-component="pie-chart"]') || graph;
        const payload = { ...program, worker: portableDIL.worker, graphIndex: graphs.indexOf(target), cardDepth, controls: captureControls(card), math: Array.from(card.querySelectorAll('math')).map(m => { const clone = m.cloneNode(true); clone.querySelectorAll('annotation, annotation-xml').forEach(e => e.remove()); return { tex: m.querySelector('annotation[encoding="application/x-tex"]')?.textContent || '', mathml: clone.outerHTML }; }) };
        if (controlOnly) {
            const component = layoutOnly ? card : card.querySelector(controlSelector), tag = component.getAttribute('data-d-component');
            payload.component = { tag, index: Array.from(root.querySelectorAll(`[data-d-component="${tag}"]`)).indexOf(component), parent: !layoutOnly };
            delete payload.graphIndex;
        } else if (payload.graphIndex < 0) throw new Error('无法定位这个交互组件');
        payload.title = card.querySelector('[data-d-component="title"], [data-d-component="text"]')?.textContent || '交互图';
        payload.css = portableDIL.css; payload.player = portableDIL.player; payload.license = portableDIL.license;
        if (mode === 'widget') {
            payload.inline = true;
            const widget = 'const payload = ' + JSON.stringify(payload) + ';\n' +
                'const style=document.createElement("style");style.textContent=payload.css;document.head.append(style);onCleanup(()=>style.remove());\n' +
                'const status=document.createElement("p");status.id="interactive-status";status.textContent="正在启动交互组件…";\n' +
                'const root=document.createElement("main");root.id="interactive-root";root.className="dil-root";\n' +
                'const data=document.createElement("script");data.type="application/json";data.id="cgpt-interactive-payload";data.textContent=JSON.stringify(payload);\n' +
                'container.append(status,root,data);\nnew Function("onCleanup","setHtmlExport",payload.player)(onCleanup,typeof setHtmlExport==="function"?setHtmlExport:undefined);';
            const fence = '`'.repeat(Math.max(3, ...Array.from(widget.matchAll(/`+/g), m => m[0].length + 1)));
            return fence + 'js-widget\n' + widget + '\n' + fence;
        }
        return portableDocument.createInteractiveHtml(payload);
    }

    function positionGraphButton(graph, button) {
        const { top, right } = graph.getBoundingClientRect();
        button.style.top = `${top + 3}px`;
        button.style.left = `${right - 23}px`;
    }
    function addGraphButton(graph, controlOnly = false, layoutOnly = false) {
        if (graph.closest(MATH_SELECTOR) || graph.closest('pre, code, [contenteditable="true"]') || graph.parentElement?.closest('svg')) return;
        const existing = graphButtons.get(graph);
        let source;
        try { source = controlOnly ? true : graphSource(graph); } catch { /* Invalid data URI. */ }
        if (!source) {
            existing?.remove();
            graph.removeAttribute('data-cgpt-svg-anchor');
            return;
        }
        const sameKind = graph.hasAttribute('data-cgpt-layout-export') === layoutOnly
            && graph.hasAttribute('data-cgpt-control-export') === (controlOnly && !layoutOnly);
        if (sameKind && existing?.isConnected && (controlOnly ? existing.parentElement === graph : graph.nextElementSibling === existing)) return;
        existing?.remove();
        graph.removeAttribute('data-cgpt-control-export');
        graph.removeAttribute('data-cgpt-layout-export');
        const button = document.createElement('button');
        button.type = 'button'; button.className = 'cgpt-copy-svg-source' + (controlOnly ? ' cgpt-copy-control-source' : '');
        const label = layoutOnly ? '复制完整层次图到 Shale；Alt+点击复制 HTML'
            : controlOnly ? '复制完整交互控件到 Shale；Alt+点击复制 HTML'
            : interactiveRoot(graph) ? '复制完整交互图到 Shale；Alt+点击复制 HTML；Shift+点击复制 SVG' : graphCopyLabel;
        button.setAttribute('aria-label', label);
        button.title = label;
        if (controlOnly) {
            graph.setAttribute(layoutOnly ? 'data-cgpt-layout-export' : 'data-cgpt-control-export', '');
        } else if (useGraphAnchors) {
            const anchor = graph.getAttribute('data-cgpt-svg-anchor') || `--cgpt-svg-${++graphAnchorId}`;
            graph.setAttribute('data-cgpt-svg-anchor', anchor);
            button.style.setProperty('position-anchor', anchor);
        } else {
            button.style.position = 'fixed';
            if (!existing) graph.addEventListener('pointerenter', () => {
                const current = graphButtons.get(graph);
                if (current?.isConnected) positionGraphButton(graph, current);
            });
            button.addEventListener('focus', () => positionGraphButton(graph, button));
        }
        let copying = false, reset;
        button.addEventListener('mousedown', event => event.preventDefault());
        button.addEventListener('click', async event => {
            event.preventDefault(); event.stopPropagation();
            if (copying) return;
            copying = true;
            let ok = false, errorMessage = '', interactive = interactiveRoot(graph) && (controlOnly || !event.shiftKey);
            try {
                const current = interactive ? interactiveSource(graph, event.altKey ? 'html' : 'widget') : graphSource(graph);
                ok = current && await writeTextToClipboard(current);
            } catch (error) { errorMessage = error.message; }
            copying = false;
            const resultLabel = ok ? (interactive ? (event.altKey ? '已复制完整交互图（HTML）' : '已复制完整交互图（Shale）') : '已复制 SVG 源码') : (errorMessage || '复制失败，请重试');
            button.dataset.copyState = ok ? 'copied' : 'error';
            button.setAttribute('aria-label', resultLabel);
            button.title = resultLabel;
            clearTimeout(reset);
            reset = setTimeout(() => {
                delete button.dataset.copyState;
                button.setAttribute('aria-label', label);
                button.title = label;
            }, 1800);
        });
        if (controlOnly) graph.append(button); else graph.after(button);
        graphButtons.set(graph, button);
    }
    function scanGraphs(root) {
        // Reconcile the owning DIL response even if streaming changed only an
        // inner node. A newly completed outer card replaces inner candidates.
        const response = root.nodeType === Node.ELEMENT_NODE && interactiveRoot(root);
        const scope = response || root;
        const trackedLayouts = layoutSelector + ',[data-cgpt-layout-export],[data-cgpt-control-export]';
        const layouts = [...(scope.nodeType === Node.ELEMENT_NODE && scope.matches(trackedLayouts) ? [scope] : []), ...scope.querySelectorAll?.(trackedLayouts) || []];
        const candidates = layouts.filter(card => card.matches(layoutSelector) && interactiveRoot(card) && card !== interactiveRoot(card)
            && !card.querySelector(graphSelector + ',' + controlSelector)
            && (card.hasAttribute('data-d-has-border') || card.matches('[data-d-component="card"]'))
            && card.querySelectorAll(layoutSelector).length >= 2
            && card.querySelector('[data-d-component="icon"]'));
        const topLayouts = new Set(candidates.filter(card => !candidates.some(parent => parent !== card && parent.contains(card))));
        for (const card of layouts) {
            const obsoleteLayout = card.hasAttribute('data-cgpt-layout-export') && !topLayouts.has(card);
            const obsoleteControls = card.hasAttribute('data-cgpt-control-export') && (!card.querySelector(controlSelector) || card.querySelector(graphSelector));
            if (obsoleteLayout || obsoleteControls) {
                graphButtons.get(card)?.remove();
                graphButtons.delete(card);
                card.removeAttribute('data-cgpt-layout-export');
                card.removeAttribute('data-cgpt-control-export');
            }
        }
        if (root.nodeType === Node.ELEMENT_NODE && root.matches(graphSelector)) addGraphButton(root);
        root.querySelectorAll?.(graphSelector).forEach(graph => addGraphButton(graph));
        const controls = [...(root.nodeType === Node.ELEMENT_NODE && root.matches(controlSelector) ? [root] : []), ...root.querySelectorAll?.(controlSelector) || []];
        for (const control of controls) {
            const card = control.parentElement?.closest(layoutSelector);
            if (card && interactiveRoot(card) && !card.querySelector(graphSelector)) addGraphButton(card, true);
        }
        // Pure box/text/icon diagrams use the same complete-program exporter;
        // no entry is attached to prose or the response container itself.
        for (const card of topLayouts) addGraphButton(card, true, true);
    }
    scanGraphs(document);
    const graphQueue = new Set();
    let graphFrame = 0;
    new MutationObserver(records => {
        for (const record of records) {
            if (record.target.parentElement?.closest('.cgpt-copy-svg-source')) continue;
            if (record.type === 'attributes') graphQueue.add(record.target);
            else {
                for (const node of record.addedNodes) {
                    if (node.nodeType === Node.ELEMENT_NODE && !node.matches('.cgpt-copy-svg-source')) graphQueue.add(node);
                }
                for (const node of record.removedNodes) {
                    if (!node.isConnected) graphButtons.get(node)?.remove();
                }
                // Removing the last icon/control can invalidate an existing layout card.
                if (record.target.nodeType === Node.ELEMENT_NODE && interactiveRoot(record.target)) graphQueue.add(record.target);
                // React may remove an injected sibling while retaining its SVG.
                if (Array.from(record.removedNodes).some(node => node.nodeType === Node.ELEMENT_NODE && node.matches('.cgpt-copy-svg-source'))) graphQueue.add(record.target);
            }
        }
        if (!graphQueue.size || graphFrame) return;
        graphFrame = requestAnimationFrame(() => {
            graphFrame = 0;
            for (const root of graphQueue) if (root.isConnected) scanGraphs(root);
            graphQueue.clear();
        });
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['src', 'data-d-component', 'data-d-has-border'] });

    // 清理旧脚本残留的浮动按钮。
    document.querySelectorAll('.latex-copy-btn, #__latexCopyStyle').forEach(el => el.remove());

    installListeners(window);

    // 兼容可能存在的 open Shadow DOM。
    const originalAttachShadow = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (init = {}) {
        const shadowRoot = originalAttachShadow.call(this, init);
        if (init.mode === 'open') installListeners(shadowRoot);
        return shadowRoot;
    };

    document.querySelectorAll('*').forEach(el => {
        if (el.shadowRoot) installListeners(el.shadowRoot);
    });
})();
