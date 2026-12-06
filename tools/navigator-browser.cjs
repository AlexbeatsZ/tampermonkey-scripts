const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require('@playwright/test');
const { fixture, user, image } = require('../tests/navigator-fixture.cjs');
const script = fs.readFileSync(path.join(__dirname,'../scripts/ai-conversation-navigator.user.js'),'utf8');
const output = process.env.ACN_OUTPUT_DIR;
async function main() {
    const launch = process.env.ACN_CHROMIUM ? {executablePath:process.env.ACN_CHROMIUM} : fs.existsSync(chromium.executablePath()) ? {executablePath:chromium.executablePath()} : {channel:'chrome'};
    const browser = await chromium.launch({headless:true,...launch});
    const context = await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:'reduce'});
    await context.route('https://chatgpt.com/**',route=>route.fulfill({contentType:'text/html',body:fixture()}));
    await context.addInitScript(()=>{
        const values = new Map();
        window.GM_getValue=(key,fallback)=>values.has(key)?values.get(key):fallback;
        window.GM_setValue=(key,value)=>values.set(key,value);
        window.GM_deleteValue=key=>values.delete(key);window.GM_listValues=()=>[...values.keys()];
        window.GM_addStyle=css=>{const el=document.createElement('style');el.textContent=css;document.head.append(el)};
    });
    const page = await context.newPage(), errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    const report=[];
    function check(name){report.push(name);console.log('PASS '+name);}
    try {
        await page.goto('https://chatgpt.com/c/fixture'); await page.addScriptTag({content:script});
        const rows=page.locator('#acn-md3 .row'); assert.equal(await rows.count(),6);check('semantic rows and image-only prompt');
        await page.locator('#acn-md3 .launcher').click();
        await rows.nth(2).locator('.jump').click();
        const pos=await page.locator('[data-accepted-prompt-id="q3"]').evaluate(el=>({top:el.getBoundingClientRect().top,scroller:document.querySelector('#thread').getBoundingClientRect().top}));
        assert.ok(Math.abs(pos.top-pos.scroller-96)<3,JSON.stringify(pos));check('image-only navigation aligns whole user turn');
        await page.locator('#acn-md3 .icon-button[aria-label="收起目录"]').click();
        const editor=page.locator('#prompt-textarea'); await editor.fill('还没发送的图片问题');
        await editor.evaluate((el,image)=>{el.insertAdjacentHTML('beforeend',`<img src="${image}" width="40" height="24" alt="草稿图片"><span data-user-message-bubble>草稿</span>`);},image);
        const before=await page.locator('#thread').evaluate(el=>el.scrollTop);await page.waitForTimeout(300);
        assert.equal(await rows.count(),6);assert.equal(await page.locator('#thread').evaluate(el=>el.scrollTop),before);assert.equal(await editor.evaluate(el=>el===document.activeElement),true);check('typing and unsent image preserve focus and scroll');
        await page.locator('#thread').evaluate((el,html)=>el.insertAdjacentHTML('beforeend',html),user('q7','刚发送的多图问题',2));
        await page.waitForTimeout(250);assert.equal(await rows.count(),7);assert.match(await rows.last().innerText(),/2 张图片/);check('posting multiple images adds one row');
        await page.locator('#acn-md3 .launcher').click();
        await page.locator('[data-turn-key="q2"]').evaluate(el=>el.replaceWith(el.cloneNode(true)));await page.waitForTimeout(250);
        await rows.nth(1).locator('.jump').click();
        const replaced=await page.locator('[data-accepted-prompt-id="q2"]').evaluate(el=>({top:el.getBoundingClientRect().top,scroller:document.querySelector('#thread').getBoundingClientRect().top}));
        assert.ok(Math.abs(replaced.top-replaced.scroller-96)<3);check('same-content node replacement still navigates');
        const search=page.locator('#acn-md3 input');await search.fill('实验报告.pdf');assert.equal(await rows.count(),1);check('attachment filename search');await search.fill('');
        await rows.nth(3).locator('.star').click();await page.locator('#acn-md3 .heading [aria-label="只看书签"]').click();assert.equal(await rows.count(),1);check('bookmark filter');await page.locator('#acn-md3 .heading [aria-label="只看书签"]').click();
        const pageScroll=await page.locator('#thread').evaluate(el=>el.scrollTop);await page.locator('#acn-md3 .list').evaluate(el=>el.scrollTop=200);assert.equal(await page.locator('#thread').evaluate(el=>el.scrollTop),pageScroll);check('directory scrolling does not move conversation');
        await page.locator('#thread').evaluate(el=>el.scrollTop=380);await page.waitForTimeout(240);
        if(output){fs.mkdirSync(output,{recursive:true});await page.screenshot({path:path.join(output,'chatgpt-navigator-light.png')});}
        await page.evaluate(()=>{document.body.style.background='#171717';document.body.style.color='#eee';document.querySelectorAll('[data-user-message-bubble]').forEach(el=>el.style.background='#303030');document.querySelector('aside').style.background='#101010'});
        await page.waitForTimeout(100);assert.equal(await page.locator('#acn-md3 .shell').getAttribute('data-theme'),'dark');check('live theme switch');
        if(output)await page.screenshot({path:path.join(output,'chatgpt-navigator-dark.png')});
        await page.setViewportSize({width:390,height:844});
        const mobile=await page.locator('#acn-md3 .panel').boundingBox();assert.ok(mobile.x>=0&&mobile.x+mobile.width<=390);check('mobile panel stays inside viewport');
        if(output)await page.screenshot({path:path.join(output,'chatgpt-navigator-mobile.png')});
        await page.setViewportSize({width:1440,height:1000});
        await page.evaluate(()=>{history.pushState({},'','/dots/example');dispatchEvent(new PopStateEvent('popstate'));});await page.waitForTimeout(250);assert.equal(await page.locator('#acn-md3').count(),0);check('SPA dot transition removes UI');
        await page.evaluate(()=>{history.pushState({},'','/c/other');document.querySelector('#thread').innerHTML='<div data-accepted-prompt-id="other"><div class="whitespace-pre-wrap">另一个对话</div></div>';dispatchEvent(new PopStateEvent('popstate'));});await page.waitForTimeout(250);assert.equal(await rows.count(),1);assert.match(await rows.innerText(),/另一个对话/);check('SPA conversation resets cache');
        await page.evaluate(html=>{
            history.pushState({},'','/c/virtual'); const thread=document.querySelector('#thread');
            thread.innerHTML=html.map((_,i)=>`<div data-virtualized-turn data-test-index="${i}" style="height:400px"></div>`).join('');
            const update=()=>{
                const start=Math.max(0,Math.floor(thread.scrollTop/400)-1),end=Math.ceil((thread.scrollTop+thread.clientHeight)/400)+1;
                [...thread.children].forEach((wrapper,i)=>{const mounted=i>=start&&i<=end;if(mounted&&!wrapper.firstChild)wrapper.innerHTML=html[i];else if(!mounted&&wrapper.firstChild)wrapper.replaceChildren()});
            };
            thread.addEventListener('scroll',update); thread.scrollTop=0;update();dispatchEvent(new PopStateEvent('popstate'));
        },Array.from({length:14},(_,i)=>user('v'+i,'虚拟提问 '+(i+1),i===2?1:0)));
        await page.waitForTimeout(250);await page.locator('#thread').evaluate(el=>el.scrollTop=2700);await page.waitForTimeout(250);
        await page.locator('#acn-md3 .launcher').click();const saved=await page.locator('#thread').evaluate(el=>el.scrollTop);
        await page.locator('#acn-md3 .scan').click();
        await page.locator('#acn-md3 .status').filter({hasText:'已补全 14 条'}).waitFor({timeout:20000});
        assert.equal(await rows.count(),14);assert.ok(Math.abs(await page.locator('#thread').evaluate(el=>el.scrollTop)-saved)<3);check('virtual history sweep collects all prompts and restores reading position');
        await rows.nth(2).locator('.jump').click();await page.waitForTimeout(500);
        const virtualPos=await page.locator('[data-accepted-prompt-id="v2"]').evaluate(el=>el.getBoundingClientRect().top-document.querySelector('#thread').getBoundingClientRect().top);
        assert.ok(Math.abs(virtualPos-96)<3);check('navigation remounts an evicted image question');
        await page.locator('#acn-md3 .scan').click();await page.locator('#acn-md3 .scan span').filter({hasText:'停止'}).waitFor();
        await page.locator('#prompt-textarea').fill('用户继续输入');await page.waitForTimeout(100);
        assert.equal(await page.locator('#acn-md3 .scan span').innerText(),'补全目录');check('typing cancels history scanning immediately');
        assert.deepEqual(errors,[]);check('no browser runtime errors');
        if(output){fs.writeFileSync(path.join(output,'chatgpt-navigator-preview.html'),fixture().replace('</body>',`<script>const values=new Map();window.GM_getValue=(k,d)=>values.get(k)??d;window.GM_setValue=(k,v)=>values.set(k,v);window.GM_deleteValue=k=>values.delete(k);window.GM_listValues=()=>[...values.keys()];<\/script><script>${script.replace("if (location.hostname !== 'chatgpt.com') return false;",'/* Standalone local preview. */')}<\/script></body>`));}
        console.log(JSON.stringify({passed:report.length,errors},null,2));
    } finally {await browser.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1});
