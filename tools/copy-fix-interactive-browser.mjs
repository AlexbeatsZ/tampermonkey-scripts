import {createRequire} from 'node:module';
import {readFile,writeFile,mkdir,mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium,expect} from '@playwright/test';
const require=createRequire(import.meta.url);
const fixture=require('../tests/interactive-fixture.cjs');
const source=await readFile(process.env.COPY_FIX_SCRIPT || new URL('../scripts/chatgpt-copy-fix.user.js',import.meta.url),'utf8');
const base=path.join(os.tmpdir(),'.agents');await mkdir(base,{recursive:true});
const scratch=await mkdtemp(path.join(base,'cgpt-interactive-'));
const htmlPath=path.join(scratch,'export.html');
const browser=await chromium.launch({executablePath:process.env.COPY_FIX_BROWSER || (process.platform==='darwin'?'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome':undefined),headless:true});
try{
 const ctx=await browser.newContext();const errors=[];
 ctx.on('page',page=>page.on('pageerror',error=>errors.push(error.message)));
 await ctx.addInitScript(()=>{
   const values=new Map();
   window.GM_getValue=(key,fallback)=>values.has(key)?values.get(key):fallback;
   window.GM_setValue=(key,value)=>values.set(key,value);
   window.GM_deleteValue=key=>values.delete(key);window.GM_listValues=()=>[...values.keys()];
   window.GM_addStyle=css=>{const el=document.createElement('style');el.textContent=css;document.head.append(el)};
   window.GM_registerMenuCommand=()=>{};window.GM_xmlhttpRequest=()=>{};
 });
 const p=await ctx.newPage();
 await p.route('https://chatgpt.com/**',r=>r.fulfill({contentType:'text/html',body:'<!doctype html>'+fixture.html}));
 await p.goto('https://chatgpt.com/');
 await p.evaluate(program=>{
 const root=document.querySelector('[data-dil-response]');root.__reactFiber$fixture={memoizedProps:{compiled:program},return:null};
 Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>window.copied=text}});
 },fixture.program);
 await p.addScriptTag({content:source});
 const btn=p.locator('.cgpt-copy-svg-source');await p.locator('img').hover();await btn.click({modifiers:['Alt']});
 await expect(btn).toHaveAttribute('data-copy-state','copied');
 await expect(btn).toHaveText('');
 const html=await p.evaluate(()=>window.copied);
 await btn.click();
 const widget=await p.evaluate(()=>window.copied);
 await writeFile(path.join(scratch,'widget.md'),widget);
 if(process.env.COPY_FIX_WIDGET_OUTPUT) await writeFile(process.env.COPY_FIX_WIDGET_OUTPUT,widget);
 const widgetSource=widget.split('\n').slice(1,-1).join('\n');await writeFile(htmlPath,html);
 const q=await ctx.newPage();q.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
 await ctx.setOffline(true);
 await q.goto(pathToFileURL(htmlPath).href);
 await expect(q.locator('#interactive-root')).toHaveAttribute('data-export-state','ready');
 await expect(q.locator('input[type=range]')).toHaveValue('0.52');
 const img=q.locator('[data-d-component=svg]');const before=await img.innerHTML();
 await q.locator('input[type=range]').fill('0.1');await q.locator('input[type=range]').dispatchEvent('input');
 await expect.poll(()=>img.innerHTML()).not.toBe(before);
 await expect(q.locator('#interactive-root')).toContainText('0.10');
 const range=q.locator('input[type=range]');const box=await range.boundingBox();
 await q.mouse.move(box.x+box.width*0.15,box.y+box.height/2);await q.mouse.down();await q.mouse.move(box.x+box.width*0.8,box.y+box.height/2,{steps:8});await q.mouse.up();
 await expect(range).not.toHaveValue('0.1');
 if(process.env.COPY_FIX_SCREENSHOT) await q.screenshot({path:process.env.COPY_FIX_SCREENSHOT});
 const w=await ctx.newPage();
 await w.goto('about:blank');
 await w.setContent('<div id="widget-container"></div>');
 await w.evaluate(source=>new Function('container','onCleanup','setHtmlExport',source)(document.querySelector('#widget-container'),()=>{},provider=>window.exportGraph=provider),widgetSource);
 await expect(w.locator('#interactive-root')).toHaveAttribute('data-export-state','ready');
 await expect(w.locator('input[type=range]')).toHaveValue('0.52');
 const widgetImage=w.locator('[data-d-component=svg]'), widgetBefore=await widgetImage.innerHTML();
 await w.locator('input[type=range]').fill('0.2');await w.locator('input[type=range]').dispatchEvent('input');
 await expect.poll(()=>widgetImage.innerHTML()).not.toBe(widgetBefore);
 const converted=await w.evaluate(()=>window.exportGraph());
 const convertedPath=path.join(scratch,'converted.html');await writeFile(convertedPath,converted.html);
 const reopened=await ctx.newPage();await reopened.goto(pathToFileURL(convertedPath).href);
 await expect(reopened.locator('#interactive-root')).toHaveAttribute('data-export-state','ready');
 await expect(reopened.locator('input[type=range]')).toHaveValue('0.2');
 const reopenedBefore=await reopened.locator('[data-d-component=svg]').innerHTML();await reopened.locator('input[type=range]').fill('0.4');await reopened.locator('input[type=range]').dispatchEvent('input');
 await expect.poll(()=>reopened.locator('[data-d-component=svg]').innerHTML()).not.toBe(reopenedBefore);
 const vectorProgram={...fixture.program,code:fixture.program.code.replace('__dil.jsx("svg",{content:svg})',`__dil.jsx("svg",{viewBox:"0 0 340 186"},
   __dil.jsx("defs",null,
     __dil.jsx("marker",{id:"arrow",markerWidth:6,markerHeight:6,refX:5,refY:3,orient:"auto"},__dil.jsx("path",{d:"M0 0 L6 3 L0 6Z",fill:"#2563eb"})),
     __dil.jsx("symbol",{id:"dot",viewBox:"0 0 10 10"},__dil.jsx("circle",{cx:5,cy:5,r:4})),
     __dil.jsx("pattern",{id:"grid",width:10,height:10,patternUnits:"userSpaceOnUse"},__dil.jsx("rect",{width:1,height:1,fill:"#aaa"}))),
   __dil.jsx("rect",{width:340,height:186,fill:"url(#grid)"}),
   __dil.jsx("use",{href:"#dot",x:10,y:10,width:20,height:20}),
   __dil.jsx("path",{d:points,stroke:"#2563eb",fill:"none",markerEnd:"url(#arrow)"}))`)};
 await p.evaluate(program=>{document.querySelector('[data-dil-response]').__reactFiber$fixture.memoizedProps.compiled=program},vectorProgram);
 await btn.click({modifiers:['Alt']});
 const vectorHtml=await p.evaluate(()=>window.copied);const vectorPath=path.join(scratch,'vector.html');await writeFile(vectorPath,vectorHtml);
 const v=await ctx.newPage();await v.goto(pathToFileURL(vectorPath).href);
 await expect(v.locator('#interactive-root')).toHaveAttribute('data-export-state','ready');
 const vectorImg=v.locator('[data-d-component=svg]'),vectorBefore=await vectorImg.innerHTML();
 await v.locator('input[type=range]').fill('0.3');await v.locator('input[type=range]').dispatchEvent('input');
 await expect.poll(()=>vectorImg.innerHTML()).not.toBe(vectorBefore);
 async function checkNativeSvg(page) {
   for(const tag of ['marker','symbol','pattern']){
     const element=page.locator('svg '+tag);await expect(element).toHaveCount(1);
     expect(await element.evaluate(el=>el.namespaceURI)).toBe('http://www.w3.org/2000/svg');
   }
   await expect(page.locator('marker')).toHaveAttribute('markerWidth','6');
   await expect(page.locator('marker')).toHaveAttribute('refX','5');
   await expect(page.locator('pattern')).toHaveAttribute('patternUnits','userSpaceOnUse');
   await expect(page.locator('svg > path')).toHaveAttribute('marker-end','url(#arrow)');
   await expect(page.locator('use')).toHaveAttribute('href','#dot');
 }
 await checkNativeSvg(v);
 await btn.click();
 const vectorWidget=await p.evaluate(()=>window.copied);
 const vectorFrame=await ctx.newPage();await vectorFrame.goto('about:blank');await vectorFrame.setContent('<div id="widget-container"></div>');
 await vectorFrame.evaluate(source=>new Function('container','onCleanup','setHtmlExport',source)(document.querySelector('#widget-container'),()=>{},provider=>window.exportGraph=provider),vectorWidget.split('\n').slice(1,-1).join('\n'));
 await expect(vectorFrame.locator('#interactive-root')).toHaveAttribute('data-export-state','ready');
 await checkNativeSvg(vectorFrame);
 await vectorFrame.locator('input[type=range]').fill('0.25');await vectorFrame.locator('input[type=range]').dispatchEvent('input');
 await expect(vectorFrame.locator('#interactive-root')).toContainText('0.25');await checkNativeSvg(vectorFrame);
 const vectorConverted=await vectorFrame.evaluate(()=>window.exportGraph());
 const vectorConvertedPath=path.join(scratch,'vector-converted.html');await writeFile(vectorConvertedPath,vectorConverted.html);
 const vectorReopened=await ctx.newPage();await vectorReopened.goto(pathToFileURL(vectorConvertedPath).href);
 await expect(vectorReopened.locator('#interactive-root')).toHaveAttribute('data-export-state','ready');
 await expect(vectorReopened.locator('input[type=range]')).toHaveValue('0.25');await checkNativeSvg(vectorReopened);
 // A control card without any drawing still exports its complete program and current value.
 const controlProgram={...fixture.program,code:fixture.program.code.replace('__dil.jsx("svg",{content:svg})','__dil.jsx("row",null,__dil.jsx("box",{size:"10px",radius:"full",background:"#478CCB"}),__dil.jsx("caption",null,"legend"))')};
 await p.goto('https://chatgpt.com/');
 await p.evaluate(program=>{
   const image=document.querySelector('img');image.remove();
   document.querySelector('[data-dil-response]').__reactFiber$fixture={memoizedProps:{compiled:program},return:null};
   Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>window.copied=text}});
 },controlProgram);
 await p.addScriptTag({content:source});
 const controlButton=p.locator('.cgpt-copy-control-source');await expect(controlButton).toHaveCount(1);
 await controlButton.click({force:true,modifiers:['Alt']});await expect(controlButton).toHaveAttribute('data-copy-state','copied');
 const controlHtml=await p.evaluate(()=>window.copied),controlPath=path.join(scratch,'controls.html');await writeFile(controlPath,controlHtml);
 const controls=await ctx.newPage();await controls.goto(pathToFileURL(controlPath).href);
 await expect(controls.locator('#interactive-root')).toHaveAttribute('data-export-state','ready');
 await expect(controls.locator('input[type=range]')).toHaveValue('0.52');
 await controls.locator('input[type=range]').fill('0.25');await controls.locator('input[type=range]').dispatchEvent('input');
 await expect(controls.locator('#interactive-root')).toContainText('0.25');
 const dot=controls.locator('[data-d-component=box]').last();
 const style=await dot.evaluate(e=>({width:e.getBoundingClientRect().width,height:e.getBoundingClientRect().height,color:getComputedStyle(e).backgroundColor}));
 if(style.width!==10||style.height!==10||style.color!=='rgb(71, 140, 203)')throw new Error('Legend dot missing: '+JSON.stringify(style));

 // Pure box/icon hierarchy is exported through the real button and reopens offline.
 await p.goto('https://chatgpt.com/');
 await p.setContent(fixture.layoutHtml);
 await p.evaluate(program=>{
   document.querySelector('[data-dil-response]').__reactFiber$fixture={memoizedProps:{compiled:program},return:null};
   Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>window.copied=text}});
 },fixture.layoutProgram);
 await p.addScriptTag({content:source});
 const layoutButton=p.locator('[data-cgpt-layout-export] > .cgpt-copy-svg-source');
 await expect(layoutButton).toHaveCount(1);
 await p.locator('[data-cgpt-layout-export]').hover();
 await layoutButton.click({modifiers:['Alt']});
 await expect(layoutButton).toHaveAttribute('data-copy-state','copied');
 const layoutPath=path.join(scratch,'layout.html');await writeFile(layoutPath,await p.evaluate(()=>window.copied));
 const layoutPage=await ctx.newPage();await layoutPage.goto(pathToFileURL(layoutPath).href);
 await expect(layoutPage.locator('#interactive-root')).toHaveAttribute('data-export-state','ready');
 await expect(layoutPage.locator('#interactive-root')).toContainText('Whole system');
 await expect(layoutPage.locator('#interactive-root')).toContainText('Signal');
 await expect(layoutPage.locator('#interactive-root')).toContainText('Cell');
 await expect(layoutPage.locator('#interactive-root .dil-icon svg')).toHaveCount(2);
 await expect(layoutPage.locator('#interactive-root')).not.toContainText('Before');
 await layoutButton.click();
 const layoutWidget=(await p.evaluate(()=>window.copied)).split('\n').slice(1,-1).join('\n');
 const layoutFrame=await ctx.newPage();await layoutFrame.goto('about:blank');await layoutFrame.setContent('<div id="widget-container"></div>');
 await layoutFrame.evaluate(source=>new Function('container','onCleanup','setHtmlExport',source)(document.querySelector('#widget-container'),()=>{},provider=>window.exportGraph=provider),layoutWidget);
 await expect(layoutFrame.locator('#interactive-root')).toHaveAttribute('data-export-state','ready');
 const layoutConverted=await layoutFrame.evaluate(()=>window.exportGraph());
 const layoutConvertedPath=path.join(scratch,'layout-converted.html');await writeFile(layoutConvertedPath,layoutConverted.html);
 const layoutReopened=await ctx.newPage();await layoutReopened.goto(pathToFileURL(layoutConvertedPath).href);
 await expect(layoutReopened.locator('#interactive-root')).toHaveAttribute('data-export-state','ready');
 await expect(layoutReopened.locator('#interactive-root .dil-icon svg')).toHaveCount(2);
 expect(errors).toEqual([]);
 console.log(JSON.stringify({pass:true,offlineSlider:'0.52 → 0.1',svgChanged:true,widget:true,svgTree:true,nativeSvg:['marker','symbol','pattern'],svgWidgetReexport:true,conversionState:true,controlOnly:true,layoutHierarchy:true,legendDot:style,errors}));
}finally{await browser.close();await rm(scratch,{recursive:true,force:true})}
