export function createInteractiveHtml(payload) {
    const standalone = { ...payload, inline: false };
    const json = JSON.stringify(standalone).replace(/</g, '\\u003c');
    const title = String(payload.title || '交互图').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
    return '<!doctype html>\n<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
        '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\' \'unsafe-eval\' blob:; style-src \'unsafe-inline\'; img-src data: blob:; worker-src blob:; connect-src \'none\'; base-uri \'none\'; form-action \'none\'">' +
        '<title>' + title + '</title><style>' + payload.css + '\nhtml,body{height:auto;min-height:0;background:transparent}body{display:flow-root;margin:0;padding:0;color:CanvasText;color-scheme:light dark}#interactive-root{max-width:1000px;margin:auto}#interactive-status{font:14px system-ui;color:#b45309}</style></head><body>' +
        '<p id="interactive-status">正在启动交互组件…</p><main id="interactive-root" class="dil-root"></main>' +
        '<script type="application/json" id="cgpt-interactive-payload">' + json + '</script><script>new Function(JSON.parse(document.querySelector("#cgpt-interactive-payload").textContent).player)();</script>' +
        '<!-- Portable renderer: Disdjj/intelligent-ui-demo (MIT).\n' + payload.license.replace(/--/g, '—') + '--></body></html>';
}
