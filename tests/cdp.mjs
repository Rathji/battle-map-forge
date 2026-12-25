// Minimal Chrome DevTools Protocol driver for headless testing.
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export async function launch(port = 9333) {
  // A browser already on this port would be reused, with its stored service worker and old app files.
  const busy = await fetch('http://127.0.0.1:' + port + '/json').then(() => true, () => false);
  if (busy) throw new Error('debug port ' + port + ' is already in use; close the leftover Chrome and run again');
  const dir = mkdtempSync(join(tmpdir(), 'bmf-chrome-'));
  const proc = spawn(process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
    '--headless=new', '--remote-debugging-port=' + port, '--user-data-dir=' + dir, '--no-first-run', '--window-size=1280,800', 'about:blank'
  ], { stdio: 'ignore' });
  let target;
  for (let i = 0; i < 50; i++) {
    try {
      const list = await (await fetch('http://127.0.0.1:' + port + '/json')).json();
      target = list.find(t => t.type === 'page');
      if (target) break;
    } catch (e) { /* not up yet */ }
    await new Promise(r => setTimeout(r, 200));
  }
  if (!target) { proc.kill(); throw new Error('Chrome did not start on port ' + port + ' within 10 seconds'); }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise(r => (ws.onopen = r));
  let id = 0; const pending = new Map(); const errors = [];
  ws.onmessage = m => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { const p = pending.get(d.id); pending.delete(d.id); d.error ? p.rej(new Error(JSON.stringify(d.error))) : p.res(d.result); }
    else if (d.method === 'Runtime.exceptionThrown') errors.push('EXC ' + (d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text));
    else if (d.method === 'Runtime.consoleAPICalled' && (d.params.type === 'error' || d.params.type === 'warning')) errors.push(d.params.type + ' ' + d.params.args.map(a => a.value ?? a.description).join(' '));
    else if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') errors.push('LOG ' + d.params.entry.text + ' ' + (d.params.entry.url || ''));
  };
  const send = (method, params = {}) => new Promise((res, rej) => { pending.set(++id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
  await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
  const api = {
    errors, send,
    sleep: ms => new Promise(r => setTimeout(r, ms)),
    async goto(url) { await send('Page.navigate', { url }); await api.sleep(900); },
    async ev(expr) {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error('eval failed: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text) + '\n' + expr);
      return r.result.value;
    },
    async mouse(type, x, y, button = 'left', buttons = 1) { await send('Input.dispatchMouseEvent', { type, x, y, button, buttons, clickCount: 1 }); },
    async drag(x1, y1, x2, y2, button = 'left') { const bs = button === 'right' ? 2 : 1;
      await api.mouse('mouseMoved', x1, y1, 'none', 0);
      await api.mouse('mousePressed', x1, y1, button, bs);
      for (let i = 1; i <= 6; i++) await api.mouse('mouseMoved', x1 + (x2 - x1) * i / 6, y1 + (y2 - y1) * i / 6, button, bs);
      await api.mouse('mouseReleased', x2, y2, button, 0);
      await api.sleep(120);
    },
    async click(x, y) { await api.drag(x, y, x, y); },
    async key(key, code) { await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: code || key, windowsVirtualKeyCode: key === 'Delete' ? 46 : key === 'Escape' ? 27 : 0 }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: code || key }); await api.sleep(80); },
    async shot(file) { const r = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(file, Buffer.from(r.data, 'base64')); },
    async size(w, h, mobile = false) { await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile }); await send('Emulation.setTouchEmulationEnabled', { enabled: mobile }); await api.sleep(300); },
    close() { try { ws.close(); } catch (e) {} proc.kill(); }
  };
  return api;
}
