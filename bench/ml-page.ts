// Runs the app's own model code (src/store/useMLStore) on fixed image sets and reports
// speed and accuracy into window.__mlResult. Driven by ml.mjs.
import { useMLStore } from '../src/store/useMLStore';
import manifest from '../src/library/libraryManifest.json';

type Task = { name: string; train: { name: string; images: string[] }[]; test: { label: string; image: string }[] };

let longestBlock = 0;
let blockedTotal = 0;
try {
  new PerformanceObserver((l) => {
    for (const e of l.getEntries()) {
      longestBlock = Math.max(longestBlock, e.duration);
      blockedTotal += e.duration;
    }
  }).observe({ type: 'longtask', buffered: true });
} catch {
  // longtask isn't supported everywhere; the numbers just stay 0.
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('failed ' + src));
    img.src = src;
  });
}

// A centre-cropped 300x300 JPEG data URL, as ImageUpload stores an uploaded photo.
async function photo(src: string): Promise<string> {
  const img = await loadImage(src);
  const size = Math.min(img.width, img.height);
  const c = document.createElement('canvas');
  c.width = c.height = 300;
  c.getContext('2d')!.drawImage(img, (img.width - size) / 2, (img.height - size) / 2, size, size, 0, 0, 300, 300);
  return c.toDataURL('image/jpeg', 0.85);
}

// The library's tiles as JPEG data URLs, as LibraryPicker adds them.
async function libraryTiles(slug: string): Promise<string[]> {
  const img = await loadImage(`./library/${slug}.jpg`);
  const cls = manifest.classes.find((c) => c.slug === slug)!;
  const out: string[] = [];
  for (let i = 0; i < cls.count; i++) {
    const c = document.createElement('canvas');
    c.width = c.height = manifest.tile;
    const col = i % manifest.cols;
    const row = Math.floor(i / manifest.cols);
    c.getContext('2d')!.drawImage(img, col * manifest.tile, row * manifest.tile, manifest.tile, manifest.tile, 0, 0, manifest.tile, manifest.tile);
    out.push(c.toDataURL('image/jpeg', 0.9));
  }
  return out;
}

async function libraryTask(name: string, slugs: string[], nTrain: number): Promise<Task> {
  const train: Task['train'] = [];
  const test: Task['test'] = [];
  for (const slug of slugs) {
    const tiles = await libraryTiles(slug);
    train.push({ name: slug, images: tiles.slice(0, nTrain) });
    for (const t of tiles.slice(nTrain)) test.push({ label: slug, image: t });
  }
  return { name, train, test };
}

async function bearsDogs(): Promise<Task> {
  const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  const p = (kind: string, n: number) => photo(`./challenge/bears-vs-dogs/${kind}s/${kind}-${n}.jpg`);
  const train = [
    { name: 'Bear', images: await Promise.all(range(1, 15).map((n) => p('bear', n))) },
    { name: 'Dog', images: await Promise.all(range(1, 15).map((n) => p('dog', n))) },
  ];
  const test: Task['test'] = [];
  for (const n of range(16, 20)) test.push({ label: 'Bear', image: await p('bear', n) });
  for (const n of range(16, 20)) test.push({ label: 'Dog', image: await p('dog', n) });
  for (const [label, file] of [['Bear', 'bear-validation-1'], ['Bear', 'bear-validation-2'], ['Dog', 'dog-validation-1'], ['Dog', 'dog-validation-2']]) {
    test.push({ label, image: await photo(`./challenge/bears-vs-dogs/validation/${file}.jpg`) });
  }
  return { name: 'bears-vs-dogs', train, test };
}

async function runTask(task: Task, runs: number) {
  const store = useMLStore.getState();
  const results = [];
  for (let r = 0; r < runs; r++) {
    store.resetTrainingState();
    longestBlock = 0;
    blockedTotal = 0;
    const t0 = performance.now();
    const ok = await useMLStore.getState().trainModel(`bench-${task.name}`, task.train);
    const trainMs = performance.now() - t0;
    const trainLongest = longestBlock;
    const trainBlocked = blockedTotal;
    if (!ok) throw new Error('training failed for ' + task.name);
    let correct = 0;
    const predictMs: number[] = [];
    for (const t of task.test) {
      const p0 = performance.now();
      const res = await useMLStore.getState().predict(t.image);
      predictMs.push(performance.now() - p0);
      if (res && res.className === t.label) correct++;
    }
    results.push({
      trainMs: Math.round(trainMs),
      longestBlockMs: Math.round(trainLongest),
      blockedMs: Math.round(trainBlocked),
      accuracy: correct / task.test.length,
      predictMsMedian: Math.round(predictMs.sort((a, b) => a - b)[Math.floor(predictMs.length / 2)]),
    });
  }
  const mean = (k: keyof (typeof results)[number]) => results.reduce((s, x) => s + (x[k] as number), 0) / results.length;
  return {
    task: task.name,
    trainImages: task.train.reduce((s, c) => s + c.images.length, 0),
    testImages: task.test.length,
    runs: results,
    meanAccuracy: +mean('accuracy').toFixed(3),
    meanTrainMs: Math.round(mean('trainMs')),
    meanLongestBlockMs: Math.round(mean('longestBlockMs')),
    meanPredictMs: Math.round(mean('predictMsMedian')),
  };
}

async function main() {
  const runs = Number(new URLSearchParams(location.search).get('runs') || 3);
  const t0 = performance.now();
  const loaded = await useMLStore.getState().loadModel();
  const modelReadyMs = Math.round(performance.now() - t0);
  if (!loaded) throw new Error('model failed to load');

  const tasks = [
    await bearsDogs(),
    await libraryTask('dog-breeds', ['golden-retriever', 'labrador-retriever', 'german-shepherd', 'chihuahua', 'poodle'], 15),
    await libraryTask('easy-objects', ['banana', 'school-bus', 'elephant', 'pizza', 'lighthouse'], 10),
    // The first 15 "best pick" library classes, A to Z by slug: a broader accuracy check.
    await libraryTask(
      '15-classes',
      manifest.classes.filter((c) => c.flag === 'best_pick').map((c) => c.slug).sort().slice(0, 15),
      10
    ),
  ];
  const out = [];
  for (const task of tasks) out.push(await runTask(task, runs));
  return { modelReadyMs, tasks: out };
}

main()
  .then((r) => {
    (window as unknown as { __mlResult: unknown }).__mlResult = r;
    document.getElementById('out')!.textContent = JSON.stringify(r, null, 2);
  })
  .catch((e) => {
    (window as unknown as { __mlResult: unknown }).__mlResult = { error: String(e && e.stack ? e.stack : e) };
    document.getElementById('out')!.textContent = String(e);
  });
