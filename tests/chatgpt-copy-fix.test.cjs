const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const script = fs.readFileSync(path.join(__dirname, '../scripts/chatgpt-copy-fix.user.js'), 'utf8');
const toolbar = '<div class="turn-action-controls"><button aria-label="复制"><span>Copy</span></button></div>';
const currentTurn = (body, extra = '') => `<div data-turn-key="one"><div data-markdown-text-style="user-message">USER ONLY</div><div data-content-search-turn-key="one"><div data-markdown-text-style="assistant-message">${body}</div>${extra}${toolbar}</div></div>`;

function page(html) {
    const dom = new JSDOM(html, { url: 'https://chatgpt.com/c/test', runScripts: 'outside-only', pretendToBeVisual: true });
    const { window } = dom;
    window.TextDecoder ||= TextDecoder;
    const writes = [];
    Object.defineProperty(window.navigator, 'clipboard', { value: { async writeText(text) { writes.push(text); } } });
    window.eval(script);
    return { window, document: window.document, writes, close: () => window.close() };
}

function click(p, selector = '.turn-action-controls button') {
    const button = p.document.querySelector(selector);
    const event = new p.window.MouseEvent('click', { bubbles: true, cancelable: true });
    button.dispatchEvent(event);
    return { text: p.writes[0], event };
}

function selectionCopy(p, select) {
    const range = p.document.createRange();
    select(range, p.document);
    const selection = p.window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    const data = new Map();
    const event = new p.window.Event('copy', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: { setData(type, value) { data.set(type, value); } } });
    p.document.dispatchEvent(event);
    return { text: data.get('text/plain'), data, event };
}

test('new renderer: reply toolbar copies assistant Markdown and compact LaTeX', () => {
    const p = page(currentTurn('<h2>Result</h2><p>Inline <span data-math-source="x+1" data-math-display="false"><span class="katex">glyph</span></span>.</p><span data-math-source="a =\n b" data-math-display="true"><span class="katex">glyph</span></span>'));
    try {
        const { text, event } = click(p);
        assert.equal(text, '## Result\n\nInline \\(x+1\\).\n\\[a = b\\]');
        assert.equal(event.defaultPrevented, true);
        assert.doesNotMatch(text, /USER ONLY|glyph|Copy/);
    } finally { p.close(); }
});

test('legacy renderer and test-ID button remain supported', () => {
    const p = page('<article data-testid="conversation-turn-1"><div data-message-author-role="assistant"><div class="markdown"><p>Old <strong>reply</strong>.</p></div></div><button data-testid="copy-turn-action-button"></button></article>');
    try { assert.equal(click(p, 'button').text, 'Old **reply**.'); } finally { p.close(); }
});

test('all assistant segments in one turn are included exactly once', () => {
    const p = page(currentTurn('<p>First.</p>', '<div data-markdown-text-style="assistant-message"><p>Last.</p></div>'));
    try { assert.equal(click(p).text, 'First.\nLast.'); } finally { p.close(); }
});

test('copy is confined to the clicked turn', () => {
    const p = page(currentTurn('<p>First turn.</p>') + currentTurn('<p>Second turn.</p>'));
    try { assert.equal(click(p).text, 'First turn.'); } finally { p.close(); }
});

test('English accessible copy label and clicks on descendants work', () => {
    const p = page(currentTurn('<p>English.</p>').replace('aria-label="复制"', 'aria-label="Copy response"'));
    try { assert.equal(click(p, '.turn-action-controls button span').text, 'English.'); } finally { p.close(); }
});

test('empty reply leaves the native handler available', () => {
    const p = page(currentTurn(''));
    try {
        assert.equal(click(p).event.defaultPrevented, false);
        assert.equal(p.writes.length, 0);
    } finally { p.close(); }
});

test('selection works without old message-role attributes and writes plain text only', () => {
    const p = page(currentTurn('<h3>Selected</h3><p>Value <span data-math-source="x">glyph</span>.</p>'));
    try {
        const { text, data, event } = selectionCopy(p, (range, doc) => range.selectNodeContents(doc.querySelector('[data-markdown-text-style="assistant-message"]')));
        assert.equal(text, '### Selected\n\nValue \\(x\\).');
        assert.equal(event.defaultPrevented, true);
        assert.deepEqual([...data.keys()], ['text/plain']);
    } finally { p.close(); }
});

test('selection inside a rendered glyph expands to the full display source wrapper', () => {
    const p = page(currentTurn('<span data-math-source="\\frac{x}{2}" data-math-display="true"><span class="katex"><span class="katex-html"><span id="glyph">xyz</span></span></span></span>'));
    try {
        const { text } = selectionCopy(p, (range, doc) => { const node = doc.getElementById('glyph').firstChild; range.setStart(node, 1); range.setEnd(node, 2); });
        assert.equal(text, '\\[\\frac{x}{2}\\]');
    } finally { p.close(); }
});

test('MathML annotation source is emitted once', () => {
    const p = page(currentTurn('<p><span class="katex"><span class="katex-mathml"><math><semantics><mi>x</mi><annotation encoding="application/x-tex">x^2</annotation></semantics></math></span><span class="katex-html">x2</span></span></p>'));
    try { assert.equal(click(p).text, '\\(x^2\\)'); } finally { p.close(); }
});

test('reply and range copy preserve text surrounding complete Markdown tables', () => {
    const table = '<table><thead><tr><th>Name</th><th>Value</th></tr></thead><tbody><tr><td>A\\|B</td><td><span data-math-source="x">glyph</span></td></tr></tbody></table>';
    const p = page(currentTurn('<p id="before">Intro</p>' + table + '<p id="after">Closing.</p>' +
        '<span data-math-source="y^2" data-math-display="true">glyph</span>'));
    try {
        const expectedTable = '| Name | Value |\n| --- | --- |\n| A\\|B | \\(x\\) |';
        assert.equal(click(p).text, 'Intro\n\n' + expectedTable + '\n\nClosing.\n\\[y^2\\]');
        assert.equal(selectionCopy(p, (range, doc) => {
            range.setStart(doc.querySelector('#before').firstChild, 2);
            range.setEnd(doc.querySelector('#after').firstChild, 4);
        }).text, 'tro\n\n' + expectedTable + '\n\nClos');
        assert.equal(selectionCopy(p, (range, doc) => {
            range.setStart(doc.querySelector('td').firstChild, 2);
            range.setEnd(doc.querySelector('#after').firstChild, 4);
        }).text, expectedTable + '\n\nClos');
    } finally { p.close(); }
});

test('enhanced renderer copies its complete source once instead of hidden originals or SVG subexpressions', () => {
    const tex = String.raw`\begin{aligned}\Delta G=t_-\big[&\mu_{\ce{H+},1}+\mu_{\ce{Cl-},1}\\&-\mu_{\ce{H+},2}-\mu_{\ce{Cl-},2}\big]\end{aligned}`;
    const p = page(currentTurn(`<span class="katex-display" data-alr-hidden><annotation encoding="application/x-tex">old</annotation></span><alr-math data-alr-display="block" data-alr-tex="${tex}"><mjx-container><span data-latex="partial">glyph</span><svg id="glyph"></svg></mjx-container><span class="alr-copy">DUPLICATE</span><button class="alr-copy-button">复制公式</button></alr-math>`));
    try {
        assert.equal(click(p).text, `\\[${tex}\\]`);
        const { text } = selectionCopy(p, (range, doc) => range.selectNode(doc.getElementById('glyph')));
        assert.equal(text, `\\[${tex}\\]`);
    } finally { p.close(); }
});

test('tables preserve rows, escapes and formulas through the table copy button', () => {
    const p = page(currentTurn('<div class="tableWrapper-new"><table><thead><tr><th>Key</th><th>Value</th></tr></thead><tbody><tr><td>A|B</td><td><span data-math-source="x">glyph</span><br>next</td></tr></tbody></table><button aria-label="复制表格">Copy table</button></div>'));
    try {
        assert.equal(click(p, '[aria-label="复制表格"]').text, '| Key | Value |\n| --- | --- |\n| A\\|B | \\(x\\)<br>next |');
    } finally { p.close(); }
});

test('raw LaTeX and dollar display delimiters normalize to compact \\[...\\] and \\(...\\) outside code', () => {
    const p = page(currentTurn('<p>Inline \\( y + 1 \\) and $$a =\n b$$.</p><pre><code>$$keep$$\n\\(raw\\)</code></pre>'));
    try {
        assert.equal(click(p).text, 'Inline \\(y + 1\\) and\n\\[a = b\\]\n.\n\n```\n$$keep$$\n\\(raw\\)\n```');
    } finally { p.close(); }
});

test('code copies and generic buttons outside reply toolbars remain native', () => {
    const p = page(currentTurn('<pre><code>hello</code><button aria-label="复制">Code</button></pre><button aria-label="复制">Other</button>') + '<button id="outside" aria-label="Copy">Outside</button>');
    try {
        for (const selector of ['pre button', '[data-markdown-text-style] > button', '#outside']) {
            assert.equal(click(p, selector).event.defaultPrevented, false);
        }
        assert.equal(p.writes.length, 0);
    } finally { p.close(); }
});

test('editable and unrelated selections are not changed', () => {
    const p = page(currentTurn('<div contenteditable="true">draft</div>') + '<p id="outside">other</p>');
    try {
        for (const selector of ['[contenteditable]', '#outside']) {
            const { text, event } = selectionCopy(p, (r, d) => r.selectNodeContents(d.querySelector(selector)));
            assert.equal(text, undefined);
            assert.equal(event.defaultPrevented, false);
        }
    } finally { p.close(); }
});

test('literal HTML, entity text, indentation and blank lines inside code survive', () => {
    const p = page(currentTurn('<pre><code class="language-html">&lt;div&gt;\n    &amp;amp;\n\n\n    &lt;span&gt;x&lt;/span&gt;\n&lt;/div&gt;</code></pre>'));
    try { assert.equal(click(p).text, '```html\n<div>\n    &amp;\n\n\n    <span>x</span>\n</div>\n```'); } finally { p.close(); }
});

test('nested lists retain their indentation', () => {
    const p = page(currentTurn('<ul><li>Parent<ul><li>Child</li></ul></li><li>Next</li></ul>'));
    try { assert.equal(click(p).text, '- Parent\n  - Child\n- Next'); } finally { p.close(); }
});

test('fallback clipboard copy restores focus and selection', async () => {
    const p = page(currentTurn('<p>Copied.</p>') + '<input id="focus" value="draft">');
    try {
        p.window.navigator.clipboard.writeText = async () => { throw new Error('denied'); };
        const input = p.document.getElementById('focus');
        input.focus();
        p.document.execCommand = () => true;
        click(p);
        await new Promise(resolve => setTimeout(resolve, 10));
        assert.equal(p.document.activeElement, input);
        assert.equal(p.document.querySelector('textarea'), null);
    } finally { p.close(); }
});

test('one button click writes once and cannot overwrite a subsequent copy', async () => {
    const p = page(currentTurn('<p>First copy.</p>'));
    try {
        let nativeCalls = 0;
        p.document.querySelector('.turn-action-controls button').addEventListener('click', () => nativeCalls++);
        click(p);
        await p.window.navigator.clipboard.writeText('Later copy.');
        await new Promise(resolve => setTimeout(resolve, 220));
        assert.deepEqual(p.writes, ['First copy.', 'Later copy.']);
        assert.equal(nativeCalls, 0);
    } finally { p.close(); }
});

const svgSource = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 340 280"><text x="10" y="20">轨道 &amp; x</text><ellipse cx="170" cy="140" rx="70" ry="30"/></svg>';
const svgImage = source => `<img data-d-component="svg" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(source)}">`;
const copied = () => new Promise(resolve => setTimeout(resolve, 0));
async function waitFor(check) {
    for (let i = 0; i < 30; i++) {
        if (check()) return;
        await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.ok(check(), 'Expected streamed diagram to be discovered');
}

test('diagram button copies exact UTF-8 SVG and reads the current interactive option', async () => {
    const p = page(currentTurn(`<div data-d-component="card"><button id="option">d xy</button>${svgImage(svgSource)}</div>`));
    try {
        let options = 0;
        const next = svgSource.replace('轨道', '下一个轨道');
        p.document.getElementById('option').onclick = () => {
            options++;
            p.document.querySelector('img').src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(next);
        };
        click(p, '.cgpt-copy-svg-source'); await copied();
        assert.equal(p.writes[0], svgSource);
        click(p, '#option');
        click(p, '.cgpt-copy-svg-source'); await copied();
        assert.equal(p.writes[1], next);
        assert.equal(options, 1, 'Existing diagram controls must remain native');
        assert.equal(p.document.querySelectorAll('.cgpt-copy-svg-source').length, 1);
        const button = p.document.querySelector('.cgpt-copy-svg-source');
        assert.equal(button.textContent, '');
        assert.equal(button.dataset.copyState, 'copied');
        assert.match(button.getAttribute('aria-label'), /已复制 SVG/);
        assert.doesNotMatch(click(p).text, /复制 SVG|复制失败/);
    } finally { p.close(); }
});

test('base64 and native SVG drawings produce valid standalone SVG source', async () => {
    const p = page(currentTurn(`<img data-d-component="svg" src="data:image/svg+xml;base64,${Buffer.from(svgSource).toString('base64')}"><div data-d-component="chart"><svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="5"/></svg></div>`));
    try {
        const buttons = p.document.querySelectorAll('.cgpt-copy-svg-source');
        assert.equal(buttons.length, 2);
        buttons[0].click(); await copied();
        assert.equal(p.writes[0], svgSource);
        buttons[1].click(); await copied();
        const parsed = new p.window.DOMParser().parseFromString(p.writes[1], 'image/svg+xml');
        assert.equal(parsed.querySelector('parsererror'), null);
        assert.equal(parsed.documentElement.namespaceURI, 'http://www.w3.org/2000/svg');
        assert.equal(parsed.querySelector('circle').getAttribute('r'), '5');
    } finally { p.close(); }
});

test('streamed diagrams and React sibling replacement keep one working source button', async () => {
    const p = page(currentTurn('<div id="stream"></div>'));
    try {
        const container = p.document.getElementById('stream');
        container.innerHTML = svgImage(svgSource);
        await waitFor(() => container.querySelector('.cgpt-copy-svg-source'));
        container.querySelector('.cgpt-copy-svg-source').remove();
        await waitFor(() => container.querySelector('.cgpt-copy-svg-source'));
        assert.equal(container.querySelectorAll('.cgpt-copy-svg-source').length, 1);
        click(p, '.cgpt-copy-svg-source'); await copied();
        assert.equal(p.writes[0], svgSource);
        container.innerHTML = svgImage(svgSource.replace('ellipse', 'path'));
        await waitFor(() => container.querySelector('.cgpt-copy-svg-source'));
        assert.equal(container.querySelectorAll('.cgpt-copy-svg-source').length, 1);
    } finally { p.close(); }
});

test('formula glyphs, code, editors and raster or canvas diagrams do not gain source buttons', () => {
    const p = page(currentTurn(`<span data-math-source="x">${svgImage(svgSource)}</span><pre>${svgImage(svgSource)}</pre><div contenteditable="true">${svgImage(svgSource)}</div><img data-d-component="svg" src="data:image/png;base64,AAAA"><div data-d-component="chart"><canvas></canvas></div><svg><path/></svg>`));
    try { assert.equal(p.document.querySelector('.cgpt-copy-svg-source'), null); } finally { p.close(); }
});

test('denied diagram clipboard writes report failure and allow retry', async () => {
    const p = page(currentTurn(svgImage(svgSource)));
    try {
        p.window.navigator.clipboard.writeText = async () => { throw new Error('denied'); };
        p.document.execCommand = () => false;
        click(p, '.cgpt-copy-svg-source'); await copied();
        const button = p.document.querySelector('.cgpt-copy-svg-source');
        assert.match(button.getAttribute('aria-label'), /复制失败/);
        assert.equal(button.disabled, false);
        p.window.navigator.clipboard.writeText = async text => p.writes.push(text);
        button.click(); await copied();
        assert.equal(p.writes[0], svgSource);
        assert.match(button.getAttribute('aria-label'), /已复制/);
    } finally { p.close(); }
});

test('diagram clipboard fallback copies source instead of the previous reply selection and restores it', async () => {
    const p = page(currentTurn('<p id="selected">old reply selection</p>' + svgImage(svgSource)) + '<input id="draft" value="draft">');
    try {
        const input = p.document.getElementById('draft'); input.focus();
        const selection = p.window.getSelection(), range = p.document.createRange();
        range.selectNodeContents(p.document.getElementById('selected'));
        selection.removeAllRanges();
        selection.addRange(range);
        p.window.navigator.clipboard.writeText = async () => { throw new Error('denied'); };
        let value;
        p.document.execCommand = () => {
            assert.equal(selection.toString(), '');
            value = p.document.activeElement.value;
            return true;
        };
        click(p, '.cgpt-copy-svg-source'); await copied();
        assert.equal(value, svgSource);
        assert.equal(p.document.activeElement, input);
        assert.equal(selection.toString(), 'old reply selection');
        assert.equal(input.value, 'draft');
    } finally { p.close(); }
});

const interactiveFixture = require('./interactive-fixture.cjs');
test('interactive export includes program, constants, current slider and offline player, with icon-only states', async () => {
    const p = page(interactiveFixture.html);
    try {
        interactiveFixture.installProgram(p.window);
        p.document.querySelector('.cgpt-copy-svg-source').dispatchEvent(new p.window.MouseEvent('click', { bubbles: true, altKey: true })); await copied();
        const html = p.writes[0];
        assert.ok(html.startsWith('<!doctype html>'));
        const exported = new JSDOM(html);
        try {
            const payload = JSON.parse(exported.window.document.querySelector('#cgpt-interactive-payload').textContent);
            assert.equal(payload.code, interactiveFixture.program.code);
            assert.deepEqual(payload.controls, [{ value: 0.52 }]);
            assert.equal(payload.constants.title, interactiveFixture.program.constants.title);
            assert.equal(payload.graphIndex, 0);
            assert.ok(payload.worker.length > 1000);
            assert.equal(exported.window.document.querySelector('script[src]'), null);
            assert.match(exported.window.document.querySelector('meta[http-equiv]').content, /connect-src 'none'/);
        } finally { exported.window.close(); }
        const button = p.document.querySelector('.cgpt-copy-svg-source');
        assert.equal(button.textContent, '');
        assert.match(button.getAttribute('aria-label'), /已复制完整交互/);
        button.dispatchEvent(new p.window.MouseEvent('click', { bubbles: true, shiftKey: true })); await copied();
        assert.match(p.writes[1], /^<svg/);
        assert.equal(button.textContent, '');
    } finally { p.close(); }
});

test('missing complete source reports an icon error without silently copying a static diagram', async () => {
    const p = page(interactiveFixture.html);
    try {
        click(p, '.cgpt-copy-svg-source'); await copied();
        assert.equal(p.writes.length, 0);
        const button = p.document.querySelector('.cgpt-copy-svg-source');
        assert.equal(button.dataset.copyState, 'error');
        assert.equal(button.textContent, '');
        assert.match(button.title, /完整交互源码/);
    } finally { p.close(); }
});

test('program strings cannot break out of export JSON script tags', async () => {
    const p = page(interactiveFixture.html);
    try {
        interactiveFixture.installProgram(p.window, { ...interactiveFixture.program, constants: { title: '</script><script>alert(1)</script>', caption: '<!--' } });
        p.document.querySelector('.cgpt-copy-svg-source').dispatchEvent(new p.window.MouseEvent('click', { bubbles: true, altKey: true })); await copied();
        const exported = new JSDOM(p.writes[0]);
        try {
            assert.equal(exported.window.document.scripts.length, 2);
            assert.equal(JSON.parse(exported.window.document.querySelector('#cgpt-interactive-payload').textContent).constants.title, '</script><script>alert(1)</script>');
        } finally { exported.window.close(); }
    } finally { p.close(); }
});

test('default interactive copy is a self-contained Shale widget, with a fence longer than embedded backticks', async () => {
    const p = page(interactiveFixture.html);
    try {
        interactiveFixture.installProgram(p.window, { ...interactiveFixture.program, constants: { title: '````', caption: 'caption' } });
        click(p, '.cgpt-copy-svg-source'); await copied();
        assert.match(p.writes[0], /^`{5,}js-widget\n/);
        const lines = p.writes[0].split('\n');
        assert.equal(lines.at(-1), lines[0].replace('js-widget', ''));
        assert.match(p.writes[0], /"inline":true/);
        assert.match(p.writes[0], /container.append/);
        assert.equal(p.document.querySelector('.cgpt-copy-svg-source').textContent, '');
    } finally { p.close(); }
});


test('pure layout hierarchy gets one complete export entry and selects the outer component', async () => {
    const p = page(interactiveFixture.layoutHtml);
    try {
        interactiveFixture.installProgram(p.window, interactiveFixture.layoutProgram);
        const buttons = p.document.querySelectorAll('.cgpt-copy-svg-source');
        assert.equal(buttons.length, 1);
        const button = buttons[0];
        assert.equal(button.parentElement.querySelectorAll('[data-d-component="box"]').length, 3);
        button.dispatchEvent(new p.window.MouseEvent('click', { bubbles: true, altKey: true })); await copied();
        const exported = new JSDOM(p.writes[0]);
        try {
            const payload = JSON.parse(exported.window.document.querySelector('#cgpt-interactive-payload').textContent);
            assert.deepEqual(payload.component, { tag: 'box', index: 0, parent: false });
            assert.equal(payload.graphIndex, undefined);
            assert.equal(payload.code, interactiveFixture.layoutProgram.code);
        } finally { exported.window.close(); }
        assert.equal(button.textContent, '');
    } finally { p.close(); }
});

test('streamed layout candidates reconcile outer cards, border changes, and graph/control replacement', async () => {
    const p = page(interactiveFixture.layoutHtml.replace('data-d-component="box" data-d-has-border>', 'data-d-component="box" id="inner" data-d-has-border>'));
    try {
        const inner = p.document.getElementById('inner'), response = inner.closest('[data-dil-response]');
        const outer = p.document.createElement('div'); outer.dataset.dComponent = 'box';
        inner.before(outer); outer.append(inner);
        outer.setAttribute('data-d-has-border', '');
        await waitFor(() => outer.hasAttribute('data-cgpt-layout-export') && !inner.hasAttribute('data-cgpt-layout-export'));
        assert.equal(response.querySelectorAll('.cgpt-copy-svg-source').length, 1);
        outer.dataset.dComponent = 'text';
        await waitFor(() => inner.hasAttribute('data-cgpt-layout-export') && !outer.hasAttribute('data-cgpt-layout-export'));
        assert.equal(response.querySelectorAll('.cgpt-copy-svg-source').length, 1);
        const control = p.document.createElement('div'); control.dataset.dComponent = 'slider';
        control.innerHTML = '<input type="range" value="0.5">'; inner.append(control);
        await waitFor(() => inner.hasAttribute('data-cgpt-control-export') && !inner.hasAttribute('data-cgpt-layout-export'));
        assert.equal(response.querySelectorAll('.cgpt-copy-svg-source').length, 1);
        control.remove();
        await waitFor(() => inner.hasAttribute('data-cgpt-layout-export') && !inner.hasAttribute('data-cgpt-control-export'));
        inner.querySelectorAll('[data-d-component="icon"]').forEach(icon => icon.remove());
        await waitFor(() => !inner.hasAttribute('data-cgpt-layout-export'));
        assert.equal(response.querySelectorAll('.cgpt-copy-svg-source').length, 0);
    } finally { p.close(); }
});

test('ordinary prose, unbordered wrappers and independent diagram roots never gain a reply-wide layout entry', () => {
    const card = interactiveFixture.layoutHtml.match(/<div data-d-component="box" data-d-has-border>[\s\S]*<\/div><p>After/)[0].replace(/<p>After$/, '');
    const p = page(currentTurn('<div data-dil-response data-d-component="box" data-d-has-border><p>Answer</p>' + card + card + '</div>')
        + currentTurn('<div data-d-component="box" data-d-has-border><div data-d-component="box"></div><div data-d-component="box"></div><svg data-d-component="icon"></svg></div>'));
    try {
        assert.equal(p.document.querySelectorAll('[data-cgpt-layout-export]').length, 2);
        assert.equal(p.document.querySelector('[data-dil-response] > .cgpt-copy-svg-source'), null);
        assert.equal(p.document.querySelectorAll('.cgpt-copy-svg-source').length, 2);
    } finally { p.close(); }
});
