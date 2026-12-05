// Isolated installed-app acceptance. Never opens a daily Vault/profile.
import { _electron as electron, expect } from '@playwright/test';
import { createRequire } from 'node:module';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const require = createRequire(import.meta.url);
const { JSDOM } = require('jsdom');
const fixture = require('../tests/interactive-fixture.cjs');
const source = await fs.readFile(new URL('../scripts/chatgpt-copy-fix.user.js', import.meta.url), 'utf8');
const dom = new JSDOM(fixture.html, { url: 'https://chatgpt.com/', runScripts: 'outside-only', pretendToBeVisual: true });
let widget;
try {
    dom.window.TextDecoder = TextDecoder;
    Object.defineProperty(dom.window.navigator, 'clipboard', { value: { async writeText(text) { widget = text; } } });
    fixture.installProgram(dom.window);
    dom.window.eval(source);
    dom.window.document.querySelector('.cgpt-copy-svg-source').click();
    await new Promise(resolve => setTimeout(resolve, 0));
    if (!widget?.includes('js-widget')) throw new Error('Widget was not exported');
} finally { dom.window.close(); }
const base = path.join(os.tmpdir(), '.agents'); await fs.mkdir(base, { recursive: true });
const scratch = await fs.mkdtemp(path.join(base, 'cgpt-shale-widget-'));
const vault = path.join(scratch, 'vault'), profile = path.join(scratch, 'profile');
await fs.mkdir(vault); await fs.mkdir(profile);
await fs.writeFile(path.join(vault, 'Graph.md'), '# Interactive export\n\n' + widget + '\n\nEnd');
await fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify({ vaultPath: vault, trustedPlugins: false }));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
let app;
try {
    app = await electron.launch({ executablePath: process.argv[2] || '/Applications/Shale.app/Contents/MacOS/Shale', args: [...(process.env.COPY_FIX_SHALE_MAIN ? [process.env.COPY_FIX_SHALE_MAIN] : []), `--user-data-dir=${profile}`, '--use-mock-keychain', '--shale-test-background'], cwd: scratch, env, timeout: 120000 });
    const page = await app.firstWindow();
    page.on('console', m=>{if(m.type()==='error')console.log('CONSOLE',m.text())});
    page.on('pageerror',e=>console.log('PAGEERROR',e.message));
    await page.waitForURL(/^http:\/\/127\.0\.0\.1:\d+\//, { timeout: 120000 });
    await expect(page.locator('.workspace-launcher')).toBeVisible({ timeout: 60000 });
    await page.keyboard.press(`${process.platform === 'darwin' ? 'Meta' : 'Control'}+o`);
    await page.locator('.palette-input').fill('Graph'); await page.keyboard.press('Enter');
    const frame = page.frameLocator('.main-pane .interactive-js-frame');
    await expect(frame.locator('#interactive-root')).toHaveAttribute('data-export-state', 'ready', { timeout: 35000 });
    await expect(frame.locator('input[type=range]')).toHaveValue('0.52');
    const before = await frame.locator('[data-d-component=svg]').innerHTML();
    await frame.locator('input[type=range]').fill('0.1');
    await frame.locator('input[type=range]').dispatchEvent('input');
    await expect.poll(()=>frame.locator('[data-d-component=svg]').innerHTML()).not.toBe(before);
    await expect(frame.locator('#interactive-root')).toContainText('0.10');
    if (process.env.COPY_FIX_CONVERT) {
        const button=page.getByRole('button',{name:'转为 HTML 附件并保留显式引用',exact:true});
        await expect(button).toBeVisible();await expect(button).toHaveText('');
        await button.click();
        await expect.poll(async()=>{try{return (await fs.readdir(path.join(vault,'attachments'))).filter(n=>n.endsWith('.html')).length}catch{return 0}}).toBe(1);
        await expect(page.locator('.main-pane .html-attachment-frame')).toBeVisible();
        const saved=(await fs.readdir(path.join(vault,'attachments'))).find(n=>n.endsWith('.html'));
        const attachment=await fs.readFile(path.join(vault,'attachments',saved),'utf8');
        if(!attachment.startsWith('<!doctype html>'))throw new Error('Not standalone HTML');
        const embedded=page.frameLocator('.main-pane .html-attachment-frame');
        await expect(embedded.locator('#interactive-root')).toHaveAttribute('data-export-state','ready');
        await expect(embedded.locator('input[type=range]')).toHaveValue('0.1');
        const after=await embedded.locator('[data-d-component=svg]').innerHTML();
        await embedded.locator('input[type=range]').fill('0.3');await embedded.locator('input[type=range]').dispatchEvent('input');
        await expect.poll(()=>embedded.locator('[data-d-component=svg]').innerHTML()).not.toBe(after);
        await page.locator('.main-pane .cm-editor .cm-content').click();
        await page.keyboard.press(`${process.platform==='darwin'?'Meta':'Control'}+s`);
        await expect.poll(()=>fs.readFile(path.join(vault,'Graph.md'),'utf8')).toContain('![[attachments/'+saved+']]');
        await page.keyboard.press(`${process.platform==='darwin'?'Meta':'Control'}+z`);
        await expect(page.locator('.main-pane .interactive-js-frame')).toBeVisible();
        console.log('PASS conversion: attachment folder, explicit reference, current state, interactive HTML embed, undo');
    }
    if (process.env.COPY_FIX_SCREENSHOT) await page.screenshot({ path: process.env.COPY_FIX_SCREENSHOT });
    console.log('PASS installed Shale isolated Vault: exported js-widget mounts, current slider value preserved, input changes SVG and label');
} finally {
    if (app) { await app.evaluate(({ app }) => setImmediate(() => app.quit())).catch(() => {}); await app.close().catch(() => {}); }
    await fs.rm(scratch, { recursive: true, force: true });
}
