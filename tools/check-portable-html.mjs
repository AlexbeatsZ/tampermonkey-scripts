// Replay a private local export with the current portable runtime. Never writes the input.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { buildSync } from 'esbuild';
import { chromium, expect } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
const [input, output] = process.argv.slice(2);
await mkdir(output, {recursive:true});
const source=await readFile(input,'utf8');
const payload=JSON.parse(source.match(/<script type="application\/json" id="cgpt-interactive-payload">([\s\S]*?)<\/script>/)[1]);
payload.player=buildSync({entryPoints:['lib/interactive-export/player.js'],bundle:true,format:'iife',minify:true,write:false}).outputFiles[0].text;
payload.worker=await readFile('vendor/intelligent-ui/worker.js','utf8');
payload.css=await readFile('vendor/intelligent-ui/dil.css','utf8');
const html=source.replace(/<script type="application\/json" id="cgpt-interactive-payload">([\s\S]*?)<\/script>/,()=>'<script type="application/json" id="cgpt-interactive-payload">'+JSON.stringify(payload).replace(/</g,'\\u003c')+'</script>');
const file=path.join(output,'updated-export.html');await writeFile(file,html);
const browser=await chromium.launch({executablePath:process.platform==='darwin'?'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome':undefined});
try {
 const context=await browser.newContext({viewport:{width:1000,height:1200},colorScheme:'dark'});await context.setOffline(true);
 const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(pathToFileURL(file).href);
 await expect(page.locator('#interactive-root')).toHaveAttribute('data-export-state','ready');
 const dots=await page.locator('[data-d-component="box"]').evaluateAll(nodes=>nodes.map(e=>({width:e.getBoundingClientRect().width,height:e.getBoundingClientRect().height,color:getComputedStyle(e).backgroundColor})).filter(e=>e.width===10&&e.height===10));
 if(dots.length!==5)throw new Error('Expected five legend dots: '+JSON.stringify(dots));
 await page.screenshot({path:path.join(output,'legend-restored.png'),fullPage:true});
 const result={offline:true,legendDots:dots,errors};await writeFile(path.join(output,'checks.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
}finally{await browser.close();}
