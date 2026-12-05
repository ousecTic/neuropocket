// Measures a first visit and a repeat visit of the built app (../dist) over a slow,
// shared phone link (see throttle-server.mjs), with the CPU slowed 4x like a budget
// Android phone.
//
//   node load.mjs --label baseline --profile 3g
//
// Writes results/<label>-<profile>.json and prints a summary.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { startThrottledServer } from './throttle-server.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), [])
);

// Network profiles. "3g" is the 1.6 Mbps / 150 ms link Lighthouse uses for a mobile
// phone; "slow" is a weak rural signal; "4g" a good one.
const PROFILES = {
  slow: { kbps: 400, rttMs: 400 },
  '3g': { kbps: 1600, rttMs: 150 },
  '4g': { kbps: 9000, rttMs: 60 },
};
const profileName = args.profile || '3g';
const profile = PROFILES[profileName];
const label = args.label || 'run';
const cpu = Number(args.cpu || 4);
const root = path.resolve(here, args.dist || '../dist');
const chrome =
  args.chrome ||
  process.env.CHROME_PATH ||
  ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(
    (p) => fs.existsSync(p)
  );

const precacheCount = (() => {
  const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  // Unique URLs: the model files and two icons are listed twice (includeAssets and
  // globPatterns both pick them up), and the cache holds each once.
  return new Set(sw.match(/url:"[^"]+"/g) || []).size;
})();

const INSTRUMENT = `
  window.__np = { fcp: null, shell: null, model: null, longTasks: 0, longestTask: 0 };
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.name === 'first-contentful-paint') __np.fcp = e.startTime; })
      .observe({ type: 'paint', buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) { __np.longTasks += e.duration; __np.longestTask = Math.max(__np.longestTask, e.duration); } })
      .observe({ type: 'longtask', buffered: true });
  } catch (e) {}
  const origLog = console.log;
  console.log = function (...a) {
    if (__np.model == null && typeof a[0] === 'string' && a[0].indexOf('MobileNet ready') === 0) __np.model = performance.now();
    return origLog.apply(this, a);
  };
  document.addEventListener('DOMContentLoaded', () => {
    const root = document.getElementById('root');
    const check = () => {
      if (__np.shell == null && root && root.childElementCount > 0 && !root.querySelector('.np-boot')) __np.shell = performance.now();
    };
    new MutationObserver(check).observe(root, { childList: true, subtree: true });
    check();
  });
`;

async function precached(page) {
  return page.evaluate(async () => {
    if (!('caches' in window)) return 0;
    let n = 0;
    for (const k of await caches.keys()) if (k.includes('precache')) n += (await (await caches.open(k)).keys()).length;
    return n;
  });
}

async function visit(browser, server, url, { waitForPrecache }) {
  server.resetLog();
  const page = await browser.newPage();
  const cdp = await page.createCDPSession();
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  await page.setViewport({ width: 400, height: 800, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.evaluateOnNewDocument(INSTRUMENT);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const t0 = Date.now();
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 0 });

  const deadline = t0 + 20 * 60 * 1000;
  let np;
  let swDoneAt = null;
  let lastReport = 0;
  for (;;) {
    np = await page.evaluate(() => window.__np);
    const cached = waitForPrecache ? await precached(page) : 0;
    if (waitForPrecache && swDoneAt == null && cached >= precacheCount) swDoneAt = Date.now() - t0;
    if (Date.now() - lastReport > 10000) {
      lastReport = Date.now();
      const sent = server.log.reduce((s, r) => s + r.bytes, 0);
      console.log(`  t=${Math.round((Date.now() - t0) / 1000)}s shell=${np.shell != null} model=${np.model != null} precached=${cached}/${precacheCount} requests=${server.log.length} MB=${(sent / 1048576).toFixed(1)}`);
    }
    const done = np.shell != null && np.model != null && (!waitForPrecache || swDoneAt != null);
    if (done || Date.now() > deadline) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  // Let anything still on the wire finish so the byte count is complete.
  await new Promise((r) => setTimeout(r, 1500));
  const log = server.log.slice();
  const modelAbs = np.model != null ? t0 + np.model : null;
  const bytes = log.reduce((s, r) => s + r.bytes, 0);
  const bytesBeforeModel = modelAbs ? log.filter((r) => r.end && r.end <= modelAbs).reduce((s, r) => s + r.bytes, 0) : null;
  const lastByte = Math.max(...log.map((r) => r.end || 0)) - t0;
  await page.close();
  return {
    fcpMs: np.fcp && Math.round(np.fcp),
    shellMs: np.shell && Math.round(np.shell),
    modelReadyMs: np.model && Math.round(np.model),
    precacheDoneMs: swDoneAt,
    requests: log.length,
    requests304: log.filter((r) => r.status === 304).length,
    mbTransferred: +(bytes / 1048576).toFixed(2),
    mbBeforeModelReady: bytesBeforeModel != null ? +(bytesBeforeModel / 1048576).toFixed(2) : null,
    lastByteMs: lastByte,
    longTasksMs: Math.round(np.longTasks),
    longestTaskMs: Math.round(np.longestTask),
    errors,
  };
}

const server = await startThrottledServer({ root, ...profile });
const url = `http://127.0.0.1:${server.port}/`;
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'np-bench-'));
const browser = await puppeteer.launch({
  executablePath: chrome,
  headless: true,
  userDataDir,
  args: ['--no-first-run', '--no-default-browser-check', '--disable-extensions'],
});

console.log(`[${label}] profile=${profileName} (${profile.kbps} kbps, ${profile.rttMs} ms RTT), CPU ${cpu}x, precache entries=${precacheCount}`);
const first = await visit(browser, server, url, { waitForPrecache: true });
console.log('first visit ', first);
const repeat = await visit(browser, server, url, { waitForPrecache: false });
console.log('repeat visit', repeat);

await browser.close();
await server.close();
fs.rmSync(userDataDir, { recursive: true, force: true });

const out = { label, profile: profileName, ...profile, cpu, precacheCount, first, repeat, at: new Date().toISOString() };
fs.mkdirSync(path.join(here, 'results'), { recursive: true });
fs.writeFileSync(path.join(here, 'results', `${label}-${profileName}.json`), JSON.stringify(out, null, 2));
