#!/usr/bin/env node
// End-to-end test of the Android app (the debug APK) on a running emulator or a
// phone plugged in over USB: the same journeys as e2e/app.spec.ts, inside the real
// app and its real WebView. Playwright can't drive an Android WebView, so this
// talks to it directly over the Chrome DevTools protocol, which Capacitor turns on
// in debug builds.
//
//   node e2e/android/run.mjs [path/to/app-debug.apk]
//
// Needs Node 22+ (for its built-in WebSocket) and adb on the PATH or in
// $ANDROID_HOME/platform-tools. Wipes the app's data first. On failure it saves a
// screenshot and the end of logcat to e2e-android-failure.png / .log.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const PKG = 'com.neuropocket.app';
const APK = process.argv[2] || 'android/app/build/outputs/apk/debug/app-debug.apk';
const PORT = 9333;

const MINUTE = 60 * 1000;

// ---------------------------------------------------------------- adb

// $ANDROID_HOME, else where Android Studio puts the SDK, else the PATH.
function adbPath() {
  const exe = process.platform === 'win32' ? 'adb.exe' : 'adb';
  const homeDir = process.env.HOME || process.env.USERPROFILE || '';
  const sdks = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk'),
    path.join(homeDir, 'Library', 'Android', 'sdk'),
    path.join(homeDir, 'Android', 'Sdk'),
  ];
  for (const sdk of sdks) {
    if (sdk && fs.existsSync(path.join(sdk, 'platform-tools', exe))) return path.join(sdk, 'platform-tools', exe);
  }
  return 'adb';
}
const ADB = adbPath();

function adb(args, opts = {}) {
  return execFileSync(ADB, args, { encoding: opts.binary ? 'buffer' : 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function log(message) {
  console.log(`[${new Date().toISOString().slice(11, 19)}] ${message}`);
}

// ---------------------------------------------------------------- DevTools connection

// The WebView's DevTools socket is named webview_devtools_remote_<app's process id>.
async function findDevToolsSocket() {
  for (let i = 0; i < 60; i++) {
    let pid = '';
    try {
      pid = adb(['shell', 'pidof', PKG]).trim().split(/\s+/)[0];
    } catch {
      // Not running yet (pidof exits 1).
    }
    if (pid) {
      const sockets = adb(['shell', 'cat', '/proc/net/unix']);
      const name = `webview_devtools_remote_${pid}`;
      if (sockets.includes(`@${name}`)) return name;
    }
    await sleep(1000);
  }
  throw new Error('The app never opened a WebView DevTools socket (is this a debug build?)');
}

async function connect() {
  const socket = await findDevToolsSocket();
  adb(['forward', `tcp:${PORT}`, `localabstract:${socket}`]);
  let target;
  for (let i = 0; i < 60 && !target; i++) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
      target = targets.find((t) => t.type === 'page' && /^https?:\/\/localhost/.test(t.url));
    } catch {
      // Not listening yet.
    }
    if (!target) await sleep(1000);
  }
  if (!target) throw new Error('The app\'s page never showed up in DevTools');
  log(`Connected to ${target.url}`);

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('Could not open the DevTools WebSocket'));
  });

  let nextId = 1;
  const pending = new Map();
  const errors = [];
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
      return;
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      errors.push(`uncaught: ${(d.exception && d.exception.description) || d.text}`);
    } else if (msg.method === 'Runtime.consoleAPICalled') {
      const text = msg.params.args.map((a) => (a.value !== undefined ? a.value : a.description)).join(' ');
      if (msg.params.type === 'error' && !/fonts\.(googleapis|gstatic)\.com|Failed to load resource/i.test(text)) {
        errors.push(`console.error: ${text}`);
      }
      if (process.env.E2E_VERBOSE) log(`page ${msg.params.type}: ${text}`);
    }
  };

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  await send('Runtime.enable');
  return { send, errors, close: () => ws.close() };
}

// ---------------------------------------------------------------- in-page helpers

// Runs inside the WebView, which on old phones is Chrome 61-69: plain ES2017, no
// optional chaining or ??. Finds things the way a person does: by the text, label,
// title or alt text they show, among the visible ones.
const PAGE_HELPERS = String.raw`
function visible(el) {
  var r = el.getBoundingClientRect();
  if (r.width === 0 || r.height === 0) return false;
  var s = getComputedStyle(el);
  return s.visibility !== 'hidden' && s.display !== 'none';
}
function names(el) {
  return [
    (el.innerText || '').trim(),
    el.getAttribute('aria-label') || '',
    el.getAttribute('title') || '',
    el.getAttribute('alt') || ''
  ];
}
function matches(el, name) {
  var n = names(el);
  for (var i = 0; i < n.length; i++) {
    if (name.re ? new RegExp(name.re).test(n[i]) : n[i] === name.text) return true;
  }
  return false;
}
// Visible elements matching name, innermost first (a button and the span inside it
// count once).
function findAll(name, selector) {
  var all = [].filter.call(document.querySelectorAll(selector || '*'), function (el) {
    return matches(el, name) && visible(el);
  });
  return all.filter(function (el) {
    return !all.some(function (other) { return other !== el && el.contains(other); });
  });
}
function clickable(name) {
  return findAll(name, 'button, [role=button], a, img, input').filter(function (el) { return !el.disabled; });
}
function setValue(input, value) {
  var setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  setter.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}
`;

function makePage(cdp) {
  async function evaluate(body) {
    const expression = `(function () {${PAGE_HELPERS}\n${body}\n})()`;
    const result = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) {
      const d = result.exceptionDetails;
      throw new Error(`in page: ${(d.exception && d.exception.description) || d.text}`);
    }
    return result.result.value;
  }

  // Polls body (which returns a value) until it returns something truthy.
  async function waitFor(what, body, timeout = MINUTE) {
    const end = Date.now() + timeout;
    for (;;) {
      const value = await evaluate(body);
      if (value) return value;
      if (Date.now() > end) throw new Error(`Timed out after ${timeout / 1000}s waiting for ${what}`);
      await sleep(250);
    }
  }

  const nameArg = (name) => JSON.stringify(name instanceof RegExp ? { re: name.source } : { text: name });

  return {
    evaluate,
    waitFor,
    // Clicks the index-th visible, enabled button/link/image with this name.
    async click(name, { index = 0, timeout = MINUTE } = {}) {
      await waitFor(
        `"${name}" to click`,
        `var el = clickable(${nameArg(name)})[${index}]; if (!el) return false; el.click(); return true;`,
        timeout
      );
    },
    async waitForText(text, { count = 1, timeout = MINUTE } = {}) {
      return waitFor(`text "${text}"`, `var f = findAll(${nameArg(text)}); return f.length >= ${count} && f[0].innerText.trim();`, timeout);
    },
    async waitForNoText(text, { timeout = MINUTE } = {}) {
      await waitFor(`"${text}" to go away`, `return findAll(${nameArg(text)}).length === 0;`, timeout);
    },
    async fill(placeholder, value) {
      await waitFor(
        `input "${placeholder || 'text'}"`,
        `var inputs = [].filter.call(document.querySelectorAll('input[type=text], input[type=search], input:not([type])'), function (i) {
           return visible(i) && ${placeholder ? `i.placeholder === ${JSON.stringify(placeholder)}` : 'true'};
         });
         if (!inputs.length) return false;
         setValue(inputs[0], ${JSON.stringify(value)});
         return true;`
      );
    },
    async goto(hash) {
      await evaluate(`location.hash = ${JSON.stringify(hash)}; return true;`);
    },
  };
}

// ---------------------------------------------------------------- the journeys

const SEARCH = 'Search, e.g. lion, banana, bus';
// A confidence such as 87% or 87.5%. Regexes go into page code as JSON, so their
// backslashes survive.
const PERCENT = JSON.stringify({ re: /^\d+(\.\d)?%$/.source });

async function createProject(page, name) {
  await page.click('Create Project');
  await page.fill(null, name);
  await page.click('Create');
  await page.waitFor('the project page', `return location.hash.indexOf('#/project/') === 0;`);
}

async function addGroupFromLibrary(page, groupName, libraryClass, groupIndex) {
  await page.click(groupIndex === 0 ? 'Add Your First Group' : 'Add Group');
  await page.fill(null, groupName);
  await page.click('Create');
  await page.waitForText(groupName);
  await page.click('Pick Examples', { index: groupIndex });
  await page.fill(SEARCH, libraryClass);
  await page.click(libraryClass);
  await page.click('Select all');
  await page.click(/^Add Photos \(\d+\)$/);
  // Cutting the photos out of the library sheet takes a moment on a slow phone.
  await page.waitFor('the library to close', `return !document.querySelector('.fixed.inset-0.bg-opacity-90');`, 2 * MINUTE);
}

async function predictWithExample(page, libraryClass, tile) {
  await page.click('3. Model');
  const previous = await page.evaluate(`var p = document.querySelector('img[alt=Preview]'); return p ? p.src : null;`);
  await page.click('Pick Example');
  await page.fill(SEARCH, libraryClass);
  await page.click(libraryClass);
  // Library pictures are named for screen readers, e.g. "banana, picture 3 of 30".
  const escaped = libraryClass.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  await page.click(new RegExp(`^${escaped}, picture ${tile} of \\d+$`));
  return page.waitFor(
    `a prediction for ${libraryClass} ${tile}`,
    `var img = document.querySelector('img[alt=Preview]');
     if (!img || img.src === ${JSON.stringify(previous)}) return false;
     var heading = findAll({ text: 'Prediction Results' }, 'h3').filter(function (h) { return !/text-gray-400/.test(h.className); })[0];
     var box = heading && heading.closest('div.bg-gray-50');
     if (!box) return false;
     var name = box.querySelector('p.text-xl');
     var pct = findAll(${PERCENT}).filter(function (el) { return box.contains(el); })[0];
     if (!name || !pct) return false;
     return { group: name.innerText.trim(), confidence: parseFloat(pct.innerText) };`,
    2 * MINUTE
  );
}

async function projectJourney(page) {
  await page.waitForText('My Projects', { timeout: 2 * MINUTE });
  await createProject(page, 'Fruit or bus');
  await addGroupFromLibrary(page, 'Fruit', 'banana', 0);
  await addGroupFromLibrary(page, 'Bus', 'school bus', 1);
  await page.waitForText(/^You have 2 groups with 60 images./);

  await page.click('2. Training');
  // The model loads in the background; Train Model is enabled once it's ready.
  await page.click('Train Model', { timeout: 3 * MINUTE });
  const started = Date.now();
  await page.waitForText('Your AI is Ready!', { timeout: 10 * MINUTE });
  log(`  trained on 60 pictures in ${((Date.now() - started) / 1000).toFixed(1)}s`);

  for (const [libraryClass, group] of [['banana', 'Fruit'], ['school bus', 'Bus']]) {
    const result = await predictWithExample(page, libraryClass, 3);
    log(`  ${libraryClass} 3 -> ${result.group} ${result.confidence}%`);
    if (result.group !== group) throw new Error(`Expected ${libraryClass} to be ${group}, got ${result.group}`);
    if (!(result.confidence > 60)) throw new Error(`Expected confidence over 60% for ${libraryClass}, got ${result.confidence}%`);
  }
}

async function biasChallenge(page) {
  await page.goto('#/challenge');
  await page.click('Start Challenge');
  for (let i = 0; i < 4; i++) {
    // Each picture is named by what it shows, e.g. "Black bear, on rocks".
    await page.click(/\bbear, /, { index: i });
    await page.click(/\bdog, /, { index: i });
  }
  await page.waitForText('Selected: 4/10', { count: 2 });
  await page.click(/^Continue to Training/);
  await page.click('Train Model', { timeout: 3 * MINUTE });
  await page.click(/^Run All Tests/, { timeout: 10 * MINUTE });
  const passed = await page.waitForText(/^Passed: \d\/4/, { timeout: 5 * MINUTE });
  log(`  ${passed.split('\n')[0]}`);
}

// ---------------------------------------------------------------- main

function launch() {
  adb(['shell', 'monkey', '-p', PKG, '-c', 'android.intent.category.LAUNCHER', '1']);
}

function saveFailureEvidence() {
  try {
    fs.writeFileSync('e2e-android-failure.png', adb(['exec-out', 'screencap', '-p'], { binary: true }));
    const logcat = adb(['logcat', '-d', '-t', '400']);
    fs.writeFileSync('e2e-android-failure.log', logcat);
    console.log('Saved e2e-android-failure.png and e2e-android-failure.log');
  } catch (e) {
    console.log(`Could not save failure evidence: ${e.message}`);
  }
}

async function step(cdp, name, fn) {
  log(`${name}...`);
  const started = Date.now();
  await fn();
  if (cdp.errors.length) throw new Error(`Errors in the page during "${name}":\n  ${cdp.errors.join('\n  ')}`);
  log(`${name}: passed (${((Date.now() - started) / 1000).toFixed(1)}s)`);
}

async function main() {
  const sdk = adb(['shell', 'getprop', 'ro.build.version.sdk']).trim();
  const release = adb(['shell', 'getprop', 'ro.build.version.release']).trim();
  log(`Device: Android ${release} (API ${sdk})`);

  log(`Installing ${APK}`);
  try {
    adb(['install', '-r', APK]);
  } catch (error) {
    // A release build (newer version, other signing key) is installed: replace it.
    if (!/INSTALL_FAILED_(VERSION_DOWNGRADE|UPDATE_INCOMPATIBLE)/.test(String(error.stderr || error.message))) throw error;
    log('Replacing the installed build');
    adb(['uninstall', PKG]);
    adb(['install', APK]);
  }
  adb(['shell', 'pm', 'clear', PKG]);
  adb(['logcat', '-c']);
  launch();

  let cdp = await connect();
  const webview = await makePage(cdp).evaluate('return navigator.userAgent.match(/Chrome\\/[\\d.]+/)[0];');
  log(`WebView: ${webview}`);

  await step(cdp, 'Project: pick pictures, train, predict', () => projectJourney(makePage(cdp)));

  // Close the app completely and open it again: the project must still be there.
  await step(cdp, 'Project is saved across an app restart', async () => {
    cdp.close();
    adb(['shell', 'am', 'force-stop', PKG]);
    launch();
    cdp = await connect();
    await makePage(cdp).waitForText('Fruit or bus', { timeout: 2 * MINUTE });
  });

  await step(cdp, 'Bias Challenge', () => biasChallenge(makePage(cdp)));

  if (adb(['logcat', '-d']).match(/FATAL EXCEPTION/)) throw new Error('FATAL EXCEPTION in logcat');
  cdp.close();
  adb(['forward', '--remove', `tcp:${PORT}`]);
  log('All Android end-to-end tests passed.');
}

main().catch((error) => {
  console.error(`\nFAILED: ${error.message}`);
  saveFailureEvidence();
  process.exit(1);
});
