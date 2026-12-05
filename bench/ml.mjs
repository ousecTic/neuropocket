// Speed and accuracy of the app's own training code (see ml-page.ts), with the CPU
// slowed 4x like a budget Android phone. Network is not throttled here: load.mjs
// covers downloads.
//
//   node ml.mjs --label baseline [--runs 3] [--cpu 4]
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, '..');
const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), [])
);
const label = args.label || 'run';
const runs = Number(args.runs || 3);
const cpu = Number(args.cpu || 4);
const chrome =
  args.chrome ||
  process.env.CHROME_PATH ||
  ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(
    (p) => fs.existsSync(p)
  );

// The app's own Vite, so the page is built exactly like the app's source.
const { createServer } = await import(pathToFileURL(path.join(projectRoot, 'node_modules/vite/dist/node/index.js')).href);
const vite = await createServer({ root: projectRoot, configFile: path.join(projectRoot, 'vite.config.ts'), server: { port: 0, host: '127.0.0.1' }, logLevel: 'warn' });
await vite.listen();
const port = vite.httpServer.address().port;

const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'np-ml-'));
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, userDataDir, protocolTimeout: 0, args: ['--no-first-run'] });
const page = await browser.newPage();
const cdp = await page.createCDPSession();
await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
page.on('pageerror', (e) => console.error('pageerror', e));
if (args.verbose) page.on('console', (m) => /Trained in|MobileNet ready/.test(m.text()) && console.log('   ', m.text()));
await page.goto(`http://127.0.0.1:${port}/bench/ml.html?runs=${runs}`, { timeout: 0 });
await page.waitForFunction(() => window.__mlResult, { timeout: 0, polling: 1000 });
const result = await page.evaluate(() => window.__mlResult);
await browser.close();
await vite.close();
fs.rmSync(userDataDir, { recursive: true, force: true });

if (result.error) {
  console.error(result.error);
  process.exit(1);
}
console.log(`[${label}] CPU ${cpu}x, ${runs} runs per task; model ready in ${result.modelReadyMs} ms`);
for (const t of result.tasks) {
  console.log(
    `  ${t.task.padEnd(14)} train ${String(t.trainImages).padStart(3)} / test ${String(t.testImages).padStart(3)}  ` +
      `accuracy ${(t.meanAccuracy * 100).toFixed(1)}%  train ${(t.meanTrainMs / 1000).toFixed(1)} s  ` +
      `longest freeze ${t.meanLongestBlockMs} ms  predict ${t.meanPredictMs} ms`
  );
}
fs.mkdirSync(path.join(here, 'results'), { recursive: true });
fs.writeFileSync(path.join(here, 'results', `ml-${label}.json`), JSON.stringify({ label, cpu, runs, ...result, at: new Date().toISOString() }, null, 2));
