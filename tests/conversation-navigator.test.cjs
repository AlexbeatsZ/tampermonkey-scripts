const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const { user, fixture, image } = require('./navigator-fixture.cjs');
const source = fs.readFileSync(path.join(__dirname,'../scripts/ai-conversation-navigator.user.js'),'utf8');
const sleep = ms => new Promise(r=>setTimeout(r,ms));
function setup(t, html = fixture(), url = 'https://chatgpt.com/c/test', saved = {}) {
    const dom = new JSDOM(html,{ url, runScripts:'outside-only', pretendToBeVisual:true });
    const w = dom.window, values = new Map(Object.entries(saved)), scrolls=[];
    w.matchMedia = () => ({matches:false,addEventListener(){}});
    w.GM_getValue = (k,d)=>values.has(k)?values.get(k):d; w.GM_setValue=(k,v)=>values.set(k,v);
    w.GM_deleteValue=k=>values.delete(k); w.GM_listValues=()=>[...values.keys()];
    w.GM_addStyle = css => {const el=w.document.createElement('style');el.textContent=css;w.document.head.append(el)};
    Object.defineProperty(w.document,'scrollingElement',{value:w.document.documentElement});
    w.HTMLElement.prototype.scrollTo=function(o){scrolls.push({el:this,top:o.top});this.scrollTop=o.top;};
    w.HTMLElement.prototype.scrollIntoView=function(){};
    w.eval(source); t.after(()=>w.close());
    const ui = () => w.document.querySelector('#acn-md3')?.shadowRoot;
    return {w,values,scrolls,ui,rows:()=>[...ui().querySelectorAll('.row')],texts:()=>[...ui().querySelectorAll('.excerpt')].map(e=>e.textContent)};
}
test('current ChatGPT semantic markup yields one row per user turn, including image-only turns',t=>{
    const app=setup(t); assert.equal(app.rows().length,6);
    assert.equal(app.texts()[2],'图片提问');
    assert.equal(app.rows()[1].querySelector('.chip').textContent,'3 张图片');
    assert.equal(app.rows()[3].querySelectorAll('.chip').length,2);
    assert.ok(!app.texts().join('').includes('ChatGPT 说')); assert.ok(!app.texts().join('').includes('编辑'));
});
test('legacy user-role markup is still recognized and avatar/SVG controls are not attachments',t=>{
    const app=setup(t,`<main><div data-message-author-role="user" data-message-id="old"><img class="avatar" alt="user avatar"><div class="whitespace-pre-wrap">旧版问题</div><button><svg></svg></button></div><div data-message-author-role="assistant">回答</div></main>`);
    assert.deepEqual(app.texts(),['旧版问题']); assert.equal(app.rows()[0].querySelectorAll('.chip').length,0);
});
test('failed image placeholders remain image-only questions and their error text is excluded',t=>{
    const app=setup(t,'<main><div data-accepted-prompt-id="failed"><div role="img" aria-label="图片加载失败"><span>失败</span></div></div></main>');
    assert.deepEqual(app.texts(),['图片提问']);assert.equal(app.rows()[0].querySelector('.chip').textContent,'1 张图片');
});
test('two user messages inside one virtual turn have distinct accepted prompt IDs',t=>{
    const app=setup(t,`<main><div data-virtualized-turn><div data-turn-key="a">${user('a','第一个问题')}${user('b','第二个问题')}</div></div></main>`);
    assert.equal(app.rows().length,2); assert.notEqual(app.rows()[0].dataset.id,app.rows()[1].dataset.id);
});
test('full virtual window eviction retains previously discovered questions',async t=>{
    const app=setup(t,`<main><div id="window" data-virtualized-turn>${user('a','前面的问题')}</div></main>`);
    app.w.document.querySelector('#window').innerHTML=user('b','后面的问题');await sleep(250);
    assert.equal(app.rows().length,2);
});
test('older prepended virtual history sorts before known messages even when pixel offsets reset',async t=>{
    const app=setup(t,`<main><div id="window" data-virtualized-turn>${user('later','后面的提问')}</div></main>`);
    app.w.document.querySelector('#window').innerHTML=user('earlier','更早的提问');await sleep(250);
    assert.deepEqual(app.texts(),['更早的提问','后面的提问']);
});
test('an unsent image and user-like markup in the composer never enter the directory or scroll the page',async t=>{
    const app=setup(t); const editor=app.w.document.querySelector('#prompt-textarea');
    editor.focus(); editor.innerHTML=`草稿<img src="${image}"><span data-user-message-bubble>未发送的图文</span>`;
    editor.dispatchEvent(new app.w.InputEvent('input',{bubbles:true}));
    await sleep(250); assert.equal(app.rows().length,6); assert.equal(app.scrolls.length,0); assert.equal(app.w.document.activeElement,editor);
});
test('posting an image-only message inserts exactly one navigable entry',async t=>{
    const app=setup(t); app.w.document.querySelector('#thread').insertAdjacentHTML('beforeend',user('q7','',2));
    await sleep(250); assert.equal(app.rows().length,7); assert.equal(app.rows()[6].querySelector('.chip').textContent,'2 张图片');
});
test('a replaced message node with identical preview is resolved by identity, never a stale cached element',async t=>{
    const app=setup(t); const node=app.w.document.querySelector('[data-turn-key="q2"]');
    const clone=node.cloneNode(true); node.replaceWith(clone); await sleep(250);
    app.rows()[1].querySelector('.jump').click(); await sleep(10);
    assert.equal(app.rows().length,6); assert.equal(app.ui().querySelector('.status').textContent,'已定位第 2 条提问'); assert.equal(app.scrolls.length,1);
});
test('late images update attachment count without resetting search or stealing focus',async t=>{
    const app=setup(t), input=app.ui().querySelector('input'); input.value='关键'; input.focus(); input.dispatchEvent(new app.w.Event('input'));
    const root=app.w.document.querySelector('[data-accepted-prompt-id="q6"]'); root.insertAdjacentHTML('afterbegin',`<img src="${image}" alt="上传图片">`);
    await sleep(250); assert.equal(input.value,'关键'); assert.equal(app.ui().activeElement,input); assert.equal(app.rows().length,1); assert.equal(app.rows()[0].querySelector('.chip').textContent,'1 张图片');
});
test('repeated identical questions remain distinct and hidden branch messages are ignored',t=>{
    const app=setup(t,`<main>${user('a','一样的问题')}${user('b','一样的问题')}<div hidden>${user('c','隐藏分支')}</div></main>`);
    assert.equal(app.rows().length,2); assert.notEqual(app.rows()[0].dataset.id,app.rows()[1].dataset.id);
});
test('switching a mounted branch removes stale entries',async t=>{
    const app=setup(t); app.w.document.querySelector('#thread').innerHTML=user('branch','新的分支',1); await sleep(250);
    assert.deepEqual(app.texts(),['新的分支']);
});
test('SPA transition to dot removes navigation, then a normal conversation recreates it',async t=>{
    const app=setup(t); app.w.history.pushState({},'', '/dots/example'); app.w.dispatchEvent(new app.w.PopStateEvent('popstate')); await sleep(250);
    assert.equal(app.ui(),undefined);
    app.w.history.pushState({},'', '/c/second'); app.w.document.querySelector('#thread').innerHTML=user('second','新对话'); app.w.dispatchEvent(new app.w.PopStateEvent('popstate')); await sleep(250);
    assert.deepEqual(app.texts(),['新对话']); assert.equal(app.ui().querySelector('.panel').hidden,true);
});
test('initial dot pages have no navigator host',t=>{ const app=setup(t,fixture(),'https://chatgpt.com/dots/example'); assert.equal(app.ui(),undefined); });
test('theme follows rendered site background and updates in place',async t=>{
    const app=setup(t); assert.equal(app.ui().querySelector('.shell').dataset.theme,'light');
    app.w.document.body.style.background='#111'; await sleep(20); assert.equal(app.ui().querySelector('.shell').dataset.theme,'dark');
});
test('search covers filenames and image-only questions',t=>{
    const app=setup(t), input=app.ui().querySelector('input'); input.value='实验报告.pdf';input.dispatchEvent(new app.w.Event('input'));
    assert.equal(app.rows().length,1); assert.match(app.texts()[0],/误差/);
    input.value='图片';input.dispatchEvent(new app.w.Event('input'));assert.equal(app.rows().length,3);
});
test('legacy numeric bookmarks migrate after a complete index without losing original storage identity',t=>{
    const old=Date.now()+'|2,3'; const app=setup(t,fixture(),'https://chatgpt.com/c/test',{'acn_chatgpt.com/c/test':old});
    const value=JSON.parse(app.values.get('acn_md3_bookmarks_chatgpt.com/c/test'));
    assert.deepEqual(value.ids,['native:q2','native:q3']); assert.match(app.values.get('acn_chatgpt.com/c/test'),/\|2,3$/);
    app.rows()[0].querySelector('.star').click(); assert.equal(app.rows()[0].querySelector('.star').getAttribute('aria-pressed'),'true');
});
test('index-only virtual placeholders retain already discovered user entries',async t=>{
    const app=setup(t); app.w.document.querySelector('#thread').innerHTML='<div data-virtualized-turn style="height:800px"></div>'+user('q7','历史后续'); await sleep(250);
    assert.equal(app.rows().length,7); assert.match(app.ui().querySelector('.status').textContent,/已读取/);
});
test('script remains self-contained and published build matches the maintained source',t=>{
    const library=fs.readFileSync(path.join(__dirname,'../lib/conversation-navigator.js'),'utf8').trim();
    assert.ok(source.includes(library)); assert.match(source,/@version\s+103\.0\.0-local/); assert.match(source,/@exclude\s+https:\/\/chatgpt.com\/dots\/\*/);
    assert.ok(!library.includes('fetch(')); assert.ok(!library.includes('XMLHttpRequest'));
});
