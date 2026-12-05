# Performance benchmarks

Two scripts measure NeuroPocket the way a teacher on a budget phone and a slow
connection experiences it. They drive the installed Google Chrome (set `CHROME_PATH`
if it's somewhere else) and have their own `package.json`, so the app doesn't depend
on them.

```sh
cd bench
npm install          # puppeteer-core only; it uses your installed Chrome
```

## Loading: `load.mjs`

```sh
npm run build                         # in the project root: builds dist/
cd bench
node load.mjs --label after --profile 3g
```

Serves `dist/` from `throttle-server.mjs`, which behaves like a phone link to
Netlify: one shared download budget for the page and the service worker (Chrome's
own throttling gives each its own, which hides them competing), a round trip before
each response, brotli for text/JSON/WASM, and Netlify's `max-age=0, must-revalidate`
caching. The CPU is slowed 4x. It measures a first visit (fresh browser profile) and
a repeat visit, and writes `results/<label>-<profile>.json`.

| Profile | Download | Round trip |
|---|---|---|
| `slow` | 400 kbps | 400 ms |
| `3g` (default) | 1.6 Mbps | 150 ms (Lighthouse's mobile setting) |
| `4g` | 9 Mbps | 60 ms |

Measured: first paint, app screen up, **model ready** (training can start), offline
cache complete, MB transferred, and main-thread blocking. `--dist <dir>` measures
another build, e.g. one of `main` from a worktree.

## Training and accuracy: `ml.mjs`

```sh
cd bench
node ml.mjs --label after --runs 3 [--verbose 1]
```

Runs the app's own `useMLStore` (through the app's Vite config, see `ml-page.ts`)
with the CPU slowed 4x, on fixed picture sets:

- **bears-vs-dogs**: the Bias Challenge pictures (30 train, 14 test). The challenge
  is built so a model trained on it gets fooled, so this shows the challenge still
  works; it is not a measure of model quality.
- **dog-breeds**: 5 similar library classes, 15 train / 15 test each.
- **easy-objects**: 5 clearly different library classes, 10 train / 20 test each.
- **15-classes**: the first 15 "best pick" library classes, 10 train / 20 test each.

It reports test accuracy, training time, the longest main-thread freeze and
prediction time, averaged over `--runs` trainings. `--verbose 1` also prints how
training time splits between reading the pictures and fitting.

## Results (December 2026)

First visit over a simulated phone link, CPU slowed 4x:

| | `main`, 3G | this branch, 3G | `main`, slow | this branch, slow |
|---|---|---|---|---|
| App screen up | 4.2 s | 1.5 s | 13.4 s | 5.1 s |
| **Model ready (can train)** | **83.5 s** | **12.6 s** | **5 min 34 s** | **47.9 s** |
| Downloaded before model ready | 10.0 MB | 1.35 MB | 10.0 MB | 1.35 MB |
| Offline cache complete | 3 min 27 s | 2 min 10 s | | |
| Total first-visit download | 21.9 MB | 10.4 MB | | |

Repeat visits are served by the service worker on both (model ready in 1–3 s).

Training (CPU 4x, mean of 3 runs):

| Task | `main`: time, accuracy | this branch: time, accuracy |
|---|---|---|
| dog-breeds | 13.7 s, 49.8% | 6.4 s, 55.6% |
| easy-objects | 8.0 s, 88.0% | 3.5 s, 91.0% |
| 15-classes | 25.3 s, 57.3% | 11.8 s, 62.4% |

Offline single-file build (`npm run build:offline`): 17.0 MB on `main`, 8.6 MB on this
branch.
