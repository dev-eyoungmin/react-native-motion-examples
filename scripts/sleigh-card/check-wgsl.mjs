// Resolve the shaders to WGSL on the Mac, then compile them in headless Chrome (WebGPU on Metal) to catch errors
// before an app build. Writes out/wgsl/*.wgsl.   node scripts/sleigh-card/check-wgsl.mjs
import { transformFileSync } from '@babel/core';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const tmp = join(root, 'out', 'sleigh-card', 'wgsl-check'); mkdirSync(tmp, { recursive: true });
const { code } = transformFileSync(join(root, 'src', 'examples', 'sleigh-card', 'shaders.ts'), { babelrc: false, configFile: false, presets: [['@babel/preset-typescript', { onlyRemoveTypeImports: false }]] });
writeFileSync(join(tmp, 'shaders.mjs'), code);
const M = await import(pathToFileURL(join(tmp, 'shaders.mjs')).href);
const W = M.resolveAll({ P: 7, D: 0.12, satin: 0.22 });
const out = join(root, 'out', 'sleigh-card', 'wgsl'); mkdirSync(out, { recursive: true });
for (const [k, v] of Object.entries(W)) writeFileSync(join(out, k + '.wgsl'), v);
console.log('resolved', Object.entries(W).map(([k, v]) => `${k} ${v.length}`).join(', '));
// compile in Chrome
const PORT = 9373;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--enable-unsafe-webgpu', '--use-angle=metal',
  `--remote-debugging-port=${PORT}`, '--no-first-run', '--no-default-browser-check',
  '--user-data-dir=/private/tmp/claude-501/s/649437037310/scratchpad/chrome-sleigh-check', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let tabs; for (let i = 0; i < 60; i++) { try { tabs = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); if (tabs.length) break; } catch {} await sleep(200); }
const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map();
ws.onmessage = (m) => { const msg = JSON.parse(m.data); if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); } };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
writeFileSync(join(tmp, 'blank.html'), '<!doctype html><title>x</title>');
await send('Page.enable'); await send('Page.navigate', { url: 'file://' + join(tmp, 'blank.html') }); await sleep(800);
const r = await send('Runtime.evaluate', { awaitPromise: true, returnByValue: true, expression: `(async () => {
  const ad = await navigator.gpu.requestAdapter(); const dev = await ad.requestDevice(); const res = [];
  for (const [k, code] of Object.entries(${JSON.stringify(W)})) {
    const m = dev.createShaderModule({ code }); const info = await m.getCompilationInfo();
    const msgs = info.messages.filter((x) => x.type !== 'info').map((x) => x.type + ' ' + x.lineNum + ':' + x.linePos + ' ' + x.message + ' | ' + code.split('\\n')[x.lineNum - 1]?.trim().slice(0, 140));
    res.push(k + ': ' + (msgs.length ? '\\n  ' + msgs.join('\\n  ') : 'ok'));
  }
  return res.join('\\n'); })()` });
console.log(r.result?.result?.value ?? JSON.stringify(r.result?.exceptionDetails ?? r).slice(0, 1200));
const bad = !String(r.result?.result?.value).split('\n').every((l) => l.endsWith(': ok'));
ws.close(); chrome.kill(); process.exit(bad ? 1 : 0);
