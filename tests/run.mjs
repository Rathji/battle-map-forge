// Serves the app from this repository on a local port, runs every browser suite against it, and prints one total.
// Usage: node tests/run.mjs [suite ...]   Set CHROME_PATH when Chrome is not in its default Windows folder.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { mkdtempSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), root = resolve(here, '..'), PORT = Number(process.env.BMF_PORT) || 8799;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };
const ALL = ['core', 'build', 'tables-resize', 'measure-display', 'doors-undo', 'groups-offline', 'theme', 'journal', 'monsters', 'media', 'server'];

const server = createServer(async (req, res) => {
  let file;
  try { const path = decodeURIComponent(new URL(req.url, 'http://x').pathname); file = normalize(join(root, path === '/' ? 'index.html' : path)); }
  catch (e) { res.writeHead(400); return res.end(); }
  if (file !== root && !file.startsWith(root + sep)) { res.writeHead(403); return res.end(); }
  try { const data = await readFile(file); res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' }); res.end(data); }
  catch (e) { res.writeHead(404); res.end('not found'); }
});
await new Promise(r => server.listen(PORT, '127.0.0.1', r));

const shots = mkdtempSync(join(tmpdir(), 'bmf-shots-')), picked = process.argv.slice(2);
let passed = 0, failed = 0;
for (const name of picked.length ? picked : ALL) {
  const out = await new Promise(done => {
    let text = '';
    const p = spawn(process.execPath, [join(here, name + '.mjs'), shots], { env: { ...process.env, BMF_URL: 'http://127.0.0.1:' + PORT + '/index.html' } });
    p.stdout.on('data', d => { text += d; }); p.stderr.on('data', d => { text += d; });
    p.on('close', () => done(text));
  });
  const m = /(\d+) passed, (\d+) failed/.exec(out);
  for (const line of out.split('\n')) if (/^(FAIL|TEST CRASH|EXC|LOG|error|warning) /.test(line) && !line.startsWith('LOG Failed to load resource')) console.log('  ' + line.slice(0, 300));
  if (m) { passed += +m[1]; failed += +m[2]; console.log(name + ': ' + m[0]); } else { failed++; console.log(name + ': no result\n' + out.slice(-600)); }
}
console.log('total: ' + passed + ' passed, ' + failed + ' failed. Screenshots: ' + shots);
server.close();
process.exit(failed ? 1 : 0);
