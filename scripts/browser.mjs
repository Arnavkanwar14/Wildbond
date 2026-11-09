// Drives a headless Brave (or Chrome) over the DevTools protocol, so a stage can be verified on
// the real GPU without taking over the browser window Arnav is using.
//
//   node scripts/browser.mjs <check.mjs> [url]
//
// A check module default-exports `async (page) => result`. `page` offers eval(expression),
// waitFor(expression), shot(file, clip?) and console (the page's log lines). The result prints
// as JSON. The browser runs in a throwaway profile that is deleted afterwards.
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const BROWSERS = [
  process.env.WILDBOND_BROWSER,
  'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
].filter(Boolean);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function withTimeout(promise, ms, what) {
  let timer;
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms: ${what.slice(0, 80)}`)), ms); }),
  ]);
}

async function connect(url) {
  const ws = new WebSocket(url);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(new Error(`cannot connect to ${url}`)); });
  let nextId = 0;
  const pending = new Map();
  const listeners = [];
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id !== undefined && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message)); else resolve(msg.result);
    } else if (msg.method) {
      for (const fn of listeners) fn(msg);
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    nextId += 1;
    pending.set(nextId, { resolve, reject });
    ws.send(JSON.stringify({ id: nextId, method, params }));
  });
  return { ws, send, listeners };
}

export async function openPage({ url, width = 1600, height = 900 } = {}) {
  const exe = BROWSERS.find((p) => existsSync(p));
  if (!exe) throw new Error('no Brave or Chrome found; set WILDBOND_BROWSER');
  const profile = mkdtempSync(path.join(tmpdir(), 'wildbond-check-'));
  const proc = spawn(exe, [
    '--headless=new', `--user-data-dir=${profile}`, '--remote-debugging-port=0',
    '--no-first-run', '--no-default-browser-check', '--enable-unsafe-webgpu', '--autoplay-policy=no-user-gesture-required', '--mute-audio',
    `--window-size=${width},${height}`, 'about:blank',
  ], { stdio: 'ignore' });

  // The browser writes the port it picked into the profile once it is listening.
  let active = null;
  for (let i = 0; i < 150 && !active; i += 1) {
    try {
      const lines = readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n');
      if (lines[1]) active = { port: lines[0].trim(), browserPath: lines[1].trim() };
    } catch { await sleep(100); }
  }
  if (!active) throw new Error('the browser never opened a debugging port');
  const targets = await (await fetch(`http://127.0.0.1:${active.port}/json/list`)).json();
  const target = targets.find((t) => t.type === 'page');
  const { ws, send, listeners } = await connect(target.webSocketDebuggerUrl);

  const lines = [];
  listeners.push((msg) => {
    if (msg.method === 'Runtime.consoleAPICalled') {
      lines.push(`[${msg.params.type}] ${msg.params.args.map((a) => (a.value !== undefined ? (typeof a.value === 'object' ? JSON.stringify(a.value) : a.value) : a.description ?? '')).join(' ')}`);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      lines.push(`[exception] ${d.exception?.description || d.text}`);
    }
  });
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Page.navigate', { url });

  const page = {
    console: lines,
    send,
    async eval(expression, timeoutMs = 60000) {
      const r = await withTimeout(send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }), timeoutMs, expression);
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    },
    async waitFor(expression, timeoutMs = 60000) {
      const end = Date.now() + timeoutMs;
      while (Date.now() < end) {
        try { if (await page.eval(`Boolean(${expression})`, 5000)) return true; } catch { /* page still loading */ }
        await sleep(250);
      }
      throw new Error(`waited ${timeoutMs} ms for ${expression}`);
    },
    async shot(file, clip) {
      const { data } = await withTimeout(send('Page.captureScreenshot', clip ? { format: 'png', clip: { scale: 1, ...clip } } : { format: 'png' }), 30000, 'screenshot');
      writeFileSync(file, Buffer.from(data, 'base64'));
      return file;
    },
    async close() {
      try {
        const browser = await connect(`ws://127.0.0.1:${active.port}${active.browserPath}`);
        await withTimeout(browser.send('Browser.close'), 3000, 'Browser.close');
      } catch { /* fall through to killing the process tree */ }
      ws.close();
      await sleep(500);
      try { execFileSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* already gone */ }
      await sleep(300);
      try { rmSync(profile, { recursive: true, force: true }); } catch { /* a child may still hold a file */ }
    },
  };
  return page;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [checkPath, url = 'http://localhost:5180/?notitle'] = process.argv.slice(2);
  if (!checkPath) {
    console.error('usage: node scripts/browser.mjs <check.mjs> [url]');
    process.exit(2);
  }
  const check = (await import(pathToFileURL(path.resolve(checkPath)).href)).default;
  const page = await openPage({ url });
  let code = 0;
  try {
    console.log(JSON.stringify(await check(page), null, 2));
  } catch (err) {
    console.error(`check failed: ${err.message}`);
    code = 1;
  } finally {
    if (page.console.length) console.log(`--- page console (last 40) ---\n${page.console.slice(-40).join('\n')}`);
    await page.close();
  }
  process.exit(code);
}
