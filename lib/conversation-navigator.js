/* ChatGPT MD3 navigator. Built into the standalone userscript; no remote runtime. */
function startMd3Navigator() {
    'use strict';
    if (location.hostname !== 'chatgpt.com') return false; // Other sites keep their existing adapters.
    if (window.top !== window.self || document.getElementById('acn-md3')) return true;

    const userSelectors = '[data-accepted-prompt-id],[data-message-author-role="user"],[data-turn="user"],[data-conversation-role="user"],[data-user-message-bubble]';
    const editor = 'textarea,input,[contenteditable="true"],[contenteditable="plaintext-only"],[role="textbox"],#prompt-textarea,rich-textarea';
    const ignoreText = 'script,style,button,[role="button"],[role="img"],svg,mat-icon,.sr-only,[data-find-omitted],[data-markdown-copy="exclude"]';
    const ttl = 5 * 86400000;
    const gmGet = (key, fallback) => { try { return GM_getValue(key, fallback); } catch { return fallback; } };
    const gmSet = (key, value) => { try { GM_setValue(key, value); } catch { /* Storage denied: navigation still works. */ } };
    let route = '', records = [], byId = new Map(), bookmarks = new Set(), legacy = [];
    let opened = false, onlyStars = false, activeId = '', query = '', signature = '';
    let complete = false, swept = false, busy = false, navigation = 0, scanTimer = 0, scrollFrame = 0;
    let lastScheme = '', visibleRecords = [], lastViewportTop = 0;
    const ephemeral = new WeakMap();
    const ephemeralIds = new Map();
    const routeKey = () => location.hostname + location.pathname;
    const isDot = () => /^\/dots?(?:\/|$)/.test(location.pathname);
    const normalize = s => (s || '').replace(/\s+/g, ' ').trim();
    const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
    function fingerprint(value) {
        // Only opaque IDs are persisted as bookmarks, never question text or attachment URLs.
        let a = 2166136261, b = 5381;
        for (let i = 0; i < value.length; i++) { a = Math.imul(a ^ value.charCodeAt(i), 16777619); b = Math.imul(b, 33) ^ value.charCodeAt(i); }
        return (a >>> 0).toString(36) + (b >>> 0).toString(36) + '-' + value.length;
    }

    const host = document.createElement('div');
    host.id = 'acn-md3';
    // Isolate host styles, including the host itself, from site CSS and forced dark-mode filters.
    host.setAttribute('data-darkreader-ignore', '');
    host.style.cssText = 'all:initial!important;position:fixed!important;inset:0!important;pointer-events:none!important;z-index:2147483000!important;color-scheme:normal!important;';
    const shadow = host.attachShadow({ mode: 'open' });
    const icons = {
        list: '<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>',
        close: '<path d="m6 6 12 12M6 18 18 6"/>',
        search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',
        up: '<path d="m6 15 6-6 6 6"/>',
        down: '<path d="m6 9 6 6 6-6"/>',
        star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9Z"/>',
        image: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1"/><path d="m21 15-5-5L5 21"/>',
        file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>',
        scan: '<path d="M8 3H5a2 2 0 0 0-2 2v3m13-5h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m8 0h3a2 2 0 0 0 2-2v-3M7 9h10M7 15h10"/>'
    };
    function icon(name) {
        const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        el.setAttribute('viewBox', '0 0 24 24'); el.setAttribute('aria-hidden', 'true');
        el.innerHTML = icons[name]; // Only constant, bundled SVG paths enter innerHTML.
        return el;
    }
    function element(tag, cls, text) {
        const el = document.createElement(tag);
        if (cls) el.className = cls;
        if (text != null) el.textContent = text;
        return el;
    }
    function button(label, glyph, action, cls = 'icon-button') {
        const el = element('button', cls); el.type = 'button';
        el.title = label; el.setAttribute('aria-label', label);
        if (glyph) el.append(icon(glyph));
        el.addEventListener('click', action);
        return el;
    }

    const style = element('style');
    style.textContent = `
      :host { --primary:#3867aa; --container:#d7e3ff; --on-container:#17355f; --surface:#f4f7fd; --surface-high:#e9eef7; --ink:#1b1c20; --muted:#5b606b; --line:#c7cbd4; --state:rgba(29,41,60,.07); }
      * { box-sizing:border-box; } [hidden] { display:none!important; }
      .shell { font:400 14px/1.5 'Google Sans',Roboto,'Segoe UI','PingFang SC',sans-serif; color:var(--ink); letter-spacing:.1px; }
      svg { width:20px; height:20px; fill:none; stroke:currentColor; stroke-width:1.7; stroke-linecap:round; stroke-linejoin:round; flex-shrink:0; }
      button,input { font:inherit; color:inherit; } button { cursor:pointer; -webkit-tap-highlight-color:transparent; }
      button { border:0; } button:focus-visible,input:focus-visible { outline:2px solid var(--primary); outline-offset:3px; }
      button:disabled { opacity:.32; cursor:default; } button:not(:disabled):hover { background:var(--state); }
      .launcher { pointer-events:auto; position:fixed; right:max(16px,env(safe-area-inset-right)); top:46%; display:flex; align-items:center; gap:10px; min-width:54px; min-height:56px; padding:0 16px; border-radius:20px; color:var(--on-container); background:var(--container); box-shadow:0 2px 8px #0002; transition:background .18s,transform .18s; }
      .launcher:hover { background:var(--container)!important; transform:translateX(-3px); }
      .launcher b { font-size:13px; font-weight:600; font-variant-numeric:tabular-nums; }
      .panel { pointer-events:auto; position:fixed; top:clamp(72px,16vh,170px); right:max(16px,env(safe-area-inset-right)); width:324px; max-width:calc(100vw - 24px); max-height:calc(100dvh - 160px); display:flex; flex-direction:column; padding:20px 12px 10px; border:1px solid color-mix(in srgb,var(--line) 45%,transparent); border-radius:28px; background:var(--surface); box-shadow:0 8px 28px #0002,0 2px 5px #0001; animation:arrive .18s ease-out; }
      .heading { display:flex; align-items:center; padding:0 4px 14px 8px; gap:8px; }
      .title { flex:1; } h2 { margin:0; font-size:20px; font-weight:500; line-height:1.35; letter-spacing:0; }
      .eyebrow { color:var(--muted); font-size:11px; margin-top:3px; }
      .icon-button { width:36px; height:36px; display:inline-flex; align-items:center; justify-content:center; flex-shrink:0; border-radius:50%; background:transparent; color:var(--muted); }
      .icon-button[aria-pressed=true] { color:var(--on-container); background:var(--container); }
      .search { display:flex; align-items:center; gap:10px; padding:0 14px; margin:0 4px 12px; min-height:44px; background:var(--surface-high); border-radius:24px; color:var(--muted); }
      .search svg { width:18px; height:18px; } .search input { min-width:0; width:100%; height:40px; border:0; background:transparent; outline:none; font-size:13px; color:var(--ink); }
      .search:focus-within { outline:2px solid var(--primary); outline-offset:1px; } .search input:focus-visible { outline:0; } input::placeholder { color:var(--muted); opacity:1; }
      .toolbar { display:flex; align-items:center; justify-content:space-between; padding:0 6px 8px; gap:4px; }
      .count { color:var(--muted); font-size:12px; padding-left:6px; } .steps { display:flex; gap:2px; }
      .list { margin:0; padding:0 4px; list-style:none; overflow-y:auto; overscroll-behavior:contain; scrollbar-width:thin; scrollbar-color:var(--line) transparent; min-height:0; }
      .row { position:relative; display:flex; align-items:center; border-radius:18px; margin:3px 0; min-height:62px; }
      .row.active { color:var(--on-container); background:var(--container); }
      .jump { display:flex; align-items:flex-start; text-align:start; gap:11px; width:100%; min-width:0; padding:13px 36px 13px 12px; background:transparent; border-radius:18px; }
      .number { font-size:12px; line-height:22px; font-weight:500; font-variant-numeric:tabular-nums; color:var(--muted); min-width:20px; }
      .active .number { color:var(--on-container); } .copy { min-width:0; flex:1; }
      .excerpt { display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; overflow-wrap:anywhere; font-size:13px; line-height:1.65; }
      .attachments { display:flex; flex-wrap:wrap; gap:5px; margin-top:5px; }
      .chip { display:inline-flex; align-items:center; gap:4px; max-width:100%; padding:2px 7px; border-radius:7px; background:var(--state); color:var(--muted); font-size:10px; line-height:16px; }
      .chip svg { width:12px; height:12px; } .chip span { overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
      .star { position:absolute; right:3px; top:13px; width:30px; height:32px; opacity:0; }
      .star svg { width:16px; height:16px; } .star[aria-pressed=true] { opacity:1; background:transparent; color:var(--primary); } .star[aria-pressed=true] svg { fill:currentColor; }
      .row:hover .star,.row:focus-within .star { opacity:1; }
      .empty { padding:32px 14px; text-align:center; color:var(--muted); font-size:13px; }
      .footer { display:flex; align-items:center; gap:6px; padding:10px 8px 0; margin-top:8px; border-top:1px solid color-mix(in srgb,var(--line) 50%,transparent); }
      .status { flex:1; color:var(--muted); font-size:10px; line-height:1.5; } .scan { display:flex; align-items:center; gap:5px; padding:6px 9px; border-radius:12px; background:transparent; color:var(--primary); font-size:11px; flex-shrink:0; } .scan svg { width:15px; height:15px; }
      @keyframes arrive { from { opacity:0; transform:translateX(8px); } to { opacity:1; transform:translateX(0); } }
      @media (hover:none) { .star { opacity:1; } }
      @media (max-width:640px) { .panel { top:auto; bottom:max(100px,env(safe-area-inset-bottom)); max-height:65dvh; right:12px; } .launcher { right:12px; top:42%; min-width:44px; min-height:48px; padding:0 12px; border-radius:16px; gap:7px; } }
      @media (prefers-reduced-motion:reduce) { *,*::before,*::after { animation:none!important; transition:none!important; scroll-behavior:auto!important; } }
    `;
    const shell = element('div', 'shell');
    const launcher = button('打开提问目录（Alt+Shift+N）', 'list', () => setOpen(true), 'launcher');
    launcher.setAttribute('aria-expanded', 'false'); launcher.setAttribute('aria-controls', 'acn-panel');
    const badge = element('b'); launcher.append(badge);
    const panel = element('nav', 'panel'); panel.id = 'acn-panel'; panel.setAttribute('aria-label', '我的提问目录'); panel.hidden = true;
    const heading = element('div', 'heading'), title = element('div', 'title');
    title.append(element('h2', '', '我的提问'), element('div', 'eyebrow', 'ChatGPT · 对话导航'));
    const starFilter = button('只看书签', 'star', () => { onlyStars = !onlyStars; render(true); }); starFilter.setAttribute('aria-pressed', 'false');
    heading.append(title, starFilter, button('收起目录', 'close', () => setOpen(false)));
    const searchBox = element('label', 'search'), input = element('input');
    input.type = 'search'; input.placeholder = '搜索提问或附件'; input.setAttribute('aria-label', '搜索提问或附件');
    input.addEventListener('input', () => { query = normalize(input.value).toLocaleLowerCase(); render(true); });
    searchBox.append(icon('search'), input);
    const toolbar = element('div', 'toolbar'), count = element('div', 'count'), steps = element('div', 'steps');
    const previous = button('上一条提问', 'up', () => step(-1)), next = button('下一条提问', 'down', () => step(1));
    steps.append(previous, next); toolbar.append(count, steps);
    const list = element('ol', 'list'), empty = element('div', 'empty');
    const footer = element('div', 'footer'), status = element('span', 'status'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
    const scanButton = button('补全目录', 'scan', () => busy ? cancelWork() : collectAll(), 'scan');
    const scanLabel = element('span', '', '补全目录'); scanButton.append(scanLabel); footer.append(status, scanButton);
    panel.append(heading, searchBox, toolbar, list, empty, footer); shell.append(launcher, panel); shadow.append(style, shell);

    function hidden(el) {
        for (let n = el; n && n !== document.body; n = n.parentElement) {
            // Gemini's visible query lines deliberately use aria-hidden=true; do not filter by it.
            if (n.hidden || n.hasAttribute('inert')) return true;
            const s = getComputedStyle(n);
            if (s.display === 'none' || s.visibility === 'hidden') return true;
        }
        return false;
    }
    function plainText(el) {
        if (!el) return '';
        const copy = el.cloneNode(true);
        copy.querySelectorAll(ignoreText).forEach(n => n.remove());
        copy.querySelectorAll('br').forEach(n => n.replaceWith('\n'));
        copy.querySelectorAll('p,li,pre').forEach(n => n.append('\n'));
        return normalize(copy.textContent);
    }
    function roots() {
        const candidates = [...document.querySelectorAll(userSelectors)].map(el => {
            if (el.matches('[data-conversation-role]')) el = el.parentElement;
            return el.closest('[data-accepted-prompt-id],[data-message-author-role="user"],[data-turn="user"]') || el;
        }).filter(el => !el.closest(editor) && !el.closest('#acn-md3') && !hidden(el));
        return [...new Set(candidates)].filter(el => !candidates.some(other => other !== el && other.contains(el)));
    }
    function describe(root) {
        let text = plainText(root.querySelector('[data-markdown-text-tone="user-message"],.whitespace-pre-wrap,.markdown,[data-user-message-bubble]'));
        if (!text) {
            const copy = root.cloneNode(true);
            copy.querySelectorAll('h4,[data-conversation-role],.attachments,[data-testid*="attachment"],user-query-file-preview,[data-file-name],.file-name,.filename').forEach(n => n.remove());
            text = plainText(copy);
        }
        const images = [...new Set([...root.querySelectorAll('img,[role="img"]:not(svg)')].map(el => el.closest('[role="img"]') || el))].filter(img =>
            !hidden(img) && !img.closest('button[aria-label*="复制"],button[aria-label*="Copy"]') && !/avatar|profile|logo/i.test(String(img.className) + ' ' + (img.alt || '')));
        const fileNodes = [...root.querySelectorAll('user-query-file-preview,[data-testid="file-attachment"],[data-testid="attachment"],[data-testid="attachment-preview"],[data-file-name],[data-cds="FileCard"],.file-name,.filename,a[download]')];
        const files = [...new Set(fileNodes.filter(el => !el.querySelector('img') && !el.matches('img') && !hidden(el)).map(el =>
            normalize(el.getAttribute('data-file-name') || el.getAttribute('download') || el.querySelector('.file-name,.filename')?.textContent || el.getAttribute('aria-label') || plainText(el))
        ).filter(Boolean))];
        return { text: normalize(text), images: images.length, files };
    }
    function identity(root, data, index) {
        const nativeRoot = root.closest('[data-turn-key],[data-turn-id],[data-message-id]');
        const nativeId = root.getAttribute('data-accepted-prompt-id') || root.querySelector('[data-accepted-prompt-id]')?.getAttribute('data-accepted-prompt-id') || root.getAttribute('data-message-id') ||
            nativeRoot?.getAttribute('data-turn-key') || nativeRoot?.getAttribute('data-turn-id') || nativeRoot?.getAttribute('data-message-id') || nativeRoot?.getAttribute('data-of') ||
            root.id;
        if (nativeId) return 'native:' + nativeId;
        const row = root.closest('[data-index],[aria-posinset]');
        const order = row?.getAttribute('data-index') ?? row?.getAttribute('aria-posinset');
        if (order != null) return 'row:' + order;
        // Fingerprint + occurrence survives a DOM replacement, including repeated identical prompts.
        const key = fingerprint(JSON.stringify([data.text, data.images, data.files]));
        const occurrence = ephemeralIds.get(key) || 0; ephemeralIds.set(key, occurrence + 1);
        if (!ephemeral.has(root)) ephemeral.set(root, 'content:' + key + ':' + occurrence);
        return ephemeral.get(root);
    }
    function scrollerFor(el) {
        for (let n = el?.parentElement; n && n !== document.body; n = n.parentElement) {
            if (/(auto|scroll|overlay)/.test(getComputedStyle(n).overflowY) && n.scrollHeight > n.clientHeight + 4) return n;
        }
        return document.scrollingElement;
    }
    function rectTop(scroller) { return scroller === document.scrollingElement ? 0 : scroller.getBoundingClientRect().top; }
    function setScroll(scroller, top) { scroller.scrollTo({ top, behavior: 'instant' }); }
    function migrateLegacy() {
        if (!complete || !legacy.length) return;
        legacy.forEach(n => { if (records[n - 1]) bookmarks.add(records[n - 1].id); });
        legacy = []; saveBookmarks();
    }
    function loadBookmarks() {
        bookmarks = new Set(); legacy = [];
        const key = routeKey();
        try {
            const saved = JSON.parse(gmGet('acn_md3_bookmarks_' + key, 'null'));
            if (saved && Date.now() - saved.savedAt < ttl) bookmarks = new Set(saved.ids.filter(x => typeof x === 'string'));
            const old = String(gmGet('acn_' + key, ''));
            const [time, indices] = old.split('|');
            if (!saved && Date.now() - Number(time) < ttl) legacy = (indices || '').split(',').map(Number).filter(n => n > 0);
        } catch { /* Invalid data must not prevent mounting. */ }
    }
    function saveBookmarks() {
        gmSet('acn_md3_bookmarks_' + routeKey(), JSON.stringify({ savedAt: Date.now(), ids: [...bookmarks] }));
        // Preserve the old reader's numeric format when the full ordering is known.
        if (complete) gmSet('acn_' + routeKey(), Date.now() + '|' + records.flatMap((r, i) => bookmarks.has(r.id) ? [i + 1] : []).join(','));
    }
    function reset() {
        navigation++; busy = false; scanLabel.textContent = '补全目录';
        route = routeKey(); records = []; byId.clear(); complete = false; swept = false; signature = ''; activeId = ''; lastViewportTop = 0;
        query = ''; input.value = ''; onlyStars = false; setOpen(false, false); loadBookmarks();
    }
    function scan() {
        scanTimer = 0;
        if (route !== routeKey()) reset();
        if (isDot()) { host.remove(); return; }
        const nodes = roots();
        ephemeralIds.clear();
        const current = nodes.map((root, index) => {
            const data = describe(root), id = identity(root, data, index), scroller = scrollerFor(root);
            const row = root.closest('[data-index],[aria-posinset]');
            const rowOrder = row?.getAttribute('data-index') ?? row?.getAttribute('aria-posinset');
            const y = root.getBoundingClientRect().top - rectTop(scroller) + scroller.scrollTop;
            return { id, root, ...data, order: rowOrder == null ? y : Number(rowOrder), y, scroller, rowOrder };
        }).filter(r => r.text || r.images || r.files.length);
        // Fully mounted lists are authoritative: edits/deletions/branches replace old entries.
        // Current ChatGPT drops entire windows of turns, sometimes with no empty placeholders.
        const virtual = !!document.querySelector('[data-virtualized-turn]');
        if (!virtual && !busy) { byId.clear(); complete = current.length > 0; }
        else if (virtual && !busy) complete = swept;
        // A mounted root whose accepted ID changed is an edit/branch replacement, not eviction.
        for (const [id, old] of byId) {
            if (old.root.isConnected && current.some(r => r.root === old.root && r.id !== id)) byId.delete(id);
        }
        // Merge chronological IDs using overlapping mounted windows, independent of changing
        // pixel heights when earlier history loads or images expand.
        const orderedIds = records.map(r => r.id).filter(id => byId.has(id));
        const currentIds = current.map(r => r.id);
        for (let i = 0; i < currentIds.length; i++) {
            const id = currentIds[i];
            if (orderedIds.includes(id)) continue;
            const nextKnown = currentIds.slice(i + 1).find(next => orderedIds.includes(next));
            const previousKnown = currentIds.slice(0, i).reverse().find(previous => orderedIds.includes(previous));
            if (nextKnown) orderedIds.splice(orderedIds.indexOf(nextKnown), 0, id);
            else if (previousKnown) orderedIds.splice(orderedIds.indexOf(previousKnown) + 1, 0, id);
            else if (current[i].scroller.scrollTop < lastViewportTop || current[i].y < 150) orderedIds.unshift(id);
            else orderedIds.push(id);
        }
        // Always refresh element references even when every preview string is unchanged.
        current.forEach(r => byId.set(r.id, r));
        records = orderedIds.map(id => byId.get(id)).filter(Boolean);
        records.forEach((r, i) => { r.order = i; });
        if (current.length) lastViewportTop = current[0].scroller.scrollTop;
        visibleRecords = current;
        if (records.length && !host.isConnected) document.body.append(host);
        if (!records.length) host.remove();
        migrateLegacy(); updateTheme(); render(); updateActive();
        if (!busy) status.textContent = complete ? '当前对话 · 目录已就绪' : '已读取 ' + records.length + ' 条 · 可补全历史';
    }
    function scheduleScan() {
        // Fixed deadline, not an ever-reset debounce: streaming cannot starve the refresh.
        if (!scanTimer) scanTimer = setTimeout(scan, 180);
    }
    function setOpen(value, focus = true) {
        opened = value; panel.hidden = !value; launcher.hidden = value;
        launcher.setAttribute('aria-expanded', String(value));
        if (focus) { if (value) input.focus({ preventScroll: true }); else launcher.focus({ preventScroll: true }); }
    }
    function render(force = false) {
        const currentSignature = JSON.stringify([records.map(r => [r.id, r.text, r.images, r.files]), [...bookmarks], query, onlyStars]);
        badge.textContent = records.length;
        if (!force && currentSignature === signature) return;
        signature = currentSignature;
        const oldScroll = list.scrollTop, focused = shadow.activeElement;
        const focusId = focused?.closest('[data-id]')?.dataset.id;
        const focusStar = focused?.classList.contains('star');
        list.replaceChildren();
        const filtered = records.filter(r => (!onlyStars || bookmarks.has(r.id)) && normalize(r.text + ' ' + r.files.join(' ') + (r.images ? ' 图片 image' : '')).toLocaleLowerCase().includes(query));
        filtered.forEach(r => {
            const index = records.indexOf(r), row = element('li', 'row'); row.dataset.id = r.id;
            const jump = button('定位第 ' + (index + 1) + ' 条提问：' + (r.text || '附件提问'), null, () => navigate(r.id), 'jump');
            const copy = element('span', 'copy');
            copy.append(element('span', 'excerpt', r.text || (r.images ? '图片提问' : '附件提问')));
            if (r.images || r.files.length) {
                const chips = element('span', 'attachments');
                const chip = (glyph, label) => { const el = element('span', 'chip'); el.append(icon(glyph), element('span', '', label)); chips.append(el); };
                if (r.images) chip('image', r.images + ' 张图片');
                r.files.forEach(file => chip('file', file)); copy.append(chips);
            }
            jump.append(element('span', 'number', String(index + 1).padStart(2, '0')), copy);
            const star = button(bookmarks.has(r.id) ? '取消书签' : '添加书签', 'star', () => {
                if (bookmarks.has(r.id)) bookmarks.delete(r.id); else bookmarks.add(r.id);
                saveBookmarks(); render(true);
            }, 'icon-button star');
            star.setAttribute('aria-pressed', String(bookmarks.has(r.id))); row.append(jump, star); list.append(row);
        });
        list.scrollTop = oldScroll;
        if (focusId) [...list.children].find(row => row.dataset.id === focusId)?.querySelector(focusStar ? '.star' : '.jump')?.focus({ preventScroll: true });
        empty.hidden = filtered.length > 0;
        empty.textContent = query ? '没有找到匹配的提问' : onlyStars ? '点击提问右侧的星标，保存书签' : '发送第一条消息后，这里会显示你的提问';
        count.textContent = query || onlyStars ? filtered.length + ' / ' + records.length + ' 条提问' : '共 ' + records.length + ' 条提问';
        starFilter.setAttribute('aria-pressed', String(onlyStars)); paintActive();
    }
    function paintActive() {
        [...list.children].forEach(row => {
            const active = row.dataset.id === activeId; row.classList.toggle('active', active);
            if (active) row.querySelector('.jump').setAttribute('aria-current', 'true'); else row.querySelector('.jump').removeAttribute('aria-current');
        });
        const i = records.findIndex(r => r.id === activeId); previous.disabled = i <= 0; next.disabled = !records.length || i >= records.length - 1;
    }
    function updateActive() {
        scrollFrame = 0;
        if (busy) return;
        const connected = visibleRecords.filter(r => r.root.isConnected);
        let picked = connected[0];
        for (const r of connected) {
            if (r.root.getBoundingClientRect().top <= rectTop(r.scroller) + 130) picked = r;
        }
        if (picked && activeId !== picked.id) { activeId = picked.id; paintActive(); }
    }
    function step(delta) {
        const i = records.findIndex(r => r.id === activeId);
        const r = records[Math.max(0, Math.min(records.length - 1, i < 0 ? 0 : i + delta))];
        if (r) navigate(r.id);
    }
    function cancelWork() { navigation++; busy = false; scanLabel.textContent = '补全目录'; status.textContent = '已停止 · 已读取的提问保留'; }
    async function navigate(id) {
        const epoch = ++navigation, wantedRoute = route; busy = false; scanLabel.textContent = '补全目录';
        // Resolve the current node by identity; never fall back to another prompt with the same index.
        scan(); let target = byId.get(id);
        if (!target) { status.textContent = '这条提问已被编辑或移除'; return; }
        activeId = id; paintActive();
        let scroller = target.scroller;
        if (!scroller?.isConnected) scroller = visibleRecords[0]?.scroller || document.scrollingElement;
        if (!target.root.isConnected) {
            status.textContent = '正在加载这条提问…';
            setScroll(scroller, target.y - 96);
            for (let attempt = 0; attempt < 36 && epoch === navigation && route === wantedRoute; attempt++) {
                await pause(120); scan(); target = byId.get(id);
                if (!target || target.root.isConnected) break;
                const mounted = visibleRecords;
                const first = mounted[0], last = mounted[mounted.length - 1];
                const direction = first && target.order < first.order ? -1 : last && target.order > last.order ? 1 : 0;
                if (direction) setScroll(scroller, scroller.scrollTop + direction * scroller.clientHeight * .8);
            }
        }
        if (epoch !== navigation || route !== wantedRoute || isDot()) return;
        if (!target?.root.isConnected) { status.textContent = '暂未加载到目标，可先补全目录再试'; return; }
        const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
        const y = target.root.getBoundingClientRect().top - rectTop(scroller) + scroller.scrollTop - 96;
        scroller.scrollTo({ top: y, behavior: reduce ? 'instant' : 'smooth' });
        if (!reduce && typeof target.root.animate === 'function') target.root.animate([
            { outline: '2px solid transparent', outlineOffset: '8px' },
            { outline: '2px solid ' + getComputedStyle(host).getPropertyValue('--primary'), outlineOffset: '8px' },
            { outline: '2px solid transparent', outlineOffset: '8px' }
        ], { duration: 1100 });
        status.textContent = '已定位第 ' + (records.findIndex(r => r.id === id) + 1) + ' 条提问';
    }
    async function collectAll() {
        if (busy || !visibleRecords.length) return;
        const epoch = ++navigation, wantedRoute = route, scroller = visibleRecords[0].scroller;
        const savedTop = scroller.scrollTop;
        const anchor = visibleRecords.filter(r => r.root.getBoundingClientRect().bottom > rectTop(scroller))[0];
        const anchorOffset = anchor?.root.getBoundingClientRect().top - rectTop(scroller);
        busy = true; complete = false; scanLabel.textContent = '停止';
        // Deliberately user initiated: no scroll or network work during typing/uploading.
        // Keep returning to the top while ChatGPT prepends older pages. Wait for a stable
        // window before sweeping down, instead of racing its asynchronous history loader.
        let topSignature = '', stableTop = 0;
        for (let n = 0; n < 90 && epoch === navigation && route === wantedRoute; n++) {
            setScroll(scroller, 0); await pause(300); scan();
            const snapshot = (visibleRecords[0]?.id || '') + ':' + scroller.scrollHeight;
            stableTop = snapshot === topSignature ? stableTop + 1 : 0; topSignature = snapshot;
            status.textContent = '正在读取更早的提问 · 已读取 ' + records.length + ' 条';
            if (stableTop >= 5) break;
        }
        if (epoch !== navigation || route !== wantedRoute) return;
        let reachedEnd = false, stalled = 0, previousTop = -1;
        for (let n = 0; n < 240 && epoch === navigation && route === wantedRoute; n++) {
            await pause(n === 0 ? 350 : 180); scan();
            if (route !== wantedRoute || epoch !== navigation) break;
            status.textContent = '正在补全 · 已读取 ' + records.length + ' 条';
            const atEnd = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4;
            if (atEnd) { if (++stalled >= 3) { reachedEnd = true; break; } }
            else stalled = scroller.scrollTop === previousTop ? stalled + 1 : 0;
            if (stalled > 8) break;
            previousTop = scroller.scrollTop;
            setScroll(scroller, atEnd ? scroller.scrollHeight : scroller.scrollTop + Math.max(120, scroller.clientHeight * .7));
        }
        if (route !== wantedRoute || epoch !== navigation) return;
        complete = reachedEnd; swept = reachedEnd; busy = false; scanLabel.textContent = '补全目录'; migrateLegacy(); render(true);
        setScroll(scroller, savedTop); await pause(220); scan();
        const restored = anchor && byId.get(anchor.id);
        if (restored?.root.isConnected) setScroll(scroller, scroller.scrollTop + restored.root.getBoundingClientRect().top - rectTop(scroller) - anchorOffset);
        status.textContent = reachedEnd ? '已补全 ' + records.length + ' 条 · 已恢复阅读位置' : '已读取 ' + records.length + ' 条 · 可继续补全';
    }

    function updateTheme() {
        // Rendered background takes priority, covering Dark Reader and custom site themes too.
        const sample = document.querySelector('main') || document.body;
        let rgb;
        for (let el = sample; el; el = el.parentElement) {
            const parts = getComputedStyle(el).backgroundColor.match(/[\d.]+/g)?.map(Number);
            if (parts?.length >= 3 && (parts.length === 3 || parts[3] > .9)) { rgb = parts; break; }
        }
        const flags = [document.documentElement, document.body].map(el =>
            [el.getAttribute('data-mode'), el.getAttribute('data-theme'), el.getAttribute('data-color-scheme'), el.className].join(' ')).join(' ');
        const dark = rgb ? .2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2] < 145 :
            /(?:^|\s)(dark|dark-theme)(?:\s|$)/.test(flags) || !/(?:^|\s)(light|light-theme)(?:\s|$)/.test(flags) && matchMedia('(prefers-color-scheme: dark)').matches;
        const scheme = String(dark);
        if (scheme === lastScheme) return; lastScheme = scheme;
        const palette = dark ? ['#88d4be','#153f35','#b9efdd','#171d1b','#232d29','#e2e8e4','#b0beb7','#414c46'] : ['#246b58','#ceecdf','#103d30','#f3f8f5','#e4eee8','#18211c','#56635b','#bfcac2'];
        ['primary','container','on-container','surface','surface-high','ink','muted','line'].forEach((key,i) => host.style.setProperty('--' + key, palette[i]));
        host.style.setProperty('--state', dark ? 'rgba(240,240,240,.07)' : 'rgba(30,30,30,.06)');
        shell.dataset.theme = dark ? 'dark' : 'light'; shell.style.colorScheme = dark ? 'dark' : 'light';
    }
    const observer = new MutationObserver(mutations => {
        let relevant = false;
        for (const m of mutations) {
            const el = m.target.nodeType === 1 ? m.target : m.target.parentElement;
            if (!el || el === host || host.contains(el) || el.closest(editor)) continue;
            if (m.type === 'attributes' && (el === document.documentElement || el === document.body)) { updateTheme(); continue; }
            if (el.closest(userSelectors) || m.type === 'childList' && [...m.addedNodes, ...m.removedNodes].some(n => n.nodeType === 1 && (n.matches(userSelectors) || n.querySelector(userSelectors)))) relevant = true;
        }
        if (relevant) scheduleScan();
    });
    observer.observe(document.body, { subtree:true, childList:true, characterData:true, attributes:true, attributeFilter:['class','style','hidden','src','alt','data-mode','data-theme','data-color-scheme','data-darkreader-scheme'] });
    observer.observe(document.documentElement, { attributes:true, attributeFilter:['class','style','data-mode','data-theme','data-color-scheme','data-darkreader-scheme'] });
    document.addEventListener('scroll', event => {
        if (event.composedPath().includes(host)) return;
        if (!scrollFrame) scrollFrame = requestAnimationFrame(updateActive);
        // Virtual lists can materialize after scroll without mutating a currently mounted message.
        scheduleScan();
    }, { capture:true, passive:true });
    document.addEventListener('keydown', event => {
        if (event.altKey && event.shiftKey && event.code === 'KeyN') { event.preventDefault(); if (host.isConnected) setOpen(!opened); return; }
        if (event.key === 'Escape' && opened && !event.isComposing) { event.preventDefault(); if (busy) cancelWork(); setOpen(false); }
        if (!event.composedPath().includes(host) || shadow.activeElement === input || event.isComposing) return;
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') { event.preventDefault(); step(event.key === 'ArrowUp' ? -1 : 1); }
    });
    const userInterrupted = event => { if (busy && !event.composedPath().includes(host)) cancelWork(); };
    document.addEventListener('wheel', userInterrupted, { passive:true });
    document.addEventListener('touchstart', userInterrupted, { passive:true });
    document.addEventListener('beforeinput', () => { if (busy) cancelWork(); }, true);
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', updateTheme);
    window.addEventListener('popstate', scheduleScan);
    setInterval(() => { if (route !== routeKey()) scan(); }, 750);
    reset(); scan();
    return true;
}
