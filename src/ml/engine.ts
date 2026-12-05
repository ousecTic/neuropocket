// Everything that runs TensorFlow.js. The store loads this module with import() the
// first time the model is needed, so the app's first screen doesn't wait for
// TensorFlow.js to download and start.
import * as tf from './tf';
import {
  MOBILE_NET_INPUT_WIDTH,
  MOBILE_NET_INPUT_HEIGHT,
  TRAINING_EPOCHS,
  BATCH_SIZE,
  LEARNING_RATE,
} from '../constants';

export type MobileNet = tf.GraphModel;
export type Classifier = tf.Sequential;

// Run the model with WebAssembly on the CPU rather than WebGL on the GPU. On low-end
// phones whose GPU can't build WebGL shaders in the background, the first WebGL run
// froze the app for 15+ seconds after install (measured on a Galaxy A12), and WASM
// also processed each image faster there (88 ms vs 350 ms).
async function selectBackend(): Promise<void> {
  try {
    if (await tf.setBackend('wasm')) return;
  } catch (error) {
    console.warn('WASM backend unavailable:', error);
  }
  // Old WebViews (e.g. Chrome 69 on an un-updated Android 9) can't start this WASM
  // build. Fall back to plain JavaScript on the CPU: slower, but WebGL on those same
  // old WebViews crashed the app on a 1 GB test device.
  console.warn('WASM backend failed to start; using the CPU backend');
  await tf.setBackend('cpu');
}

export async function loadMobileNet(): Promise<MobileNet> {
  const start = performance.now();
  await selectBackend();

  // In the offline (single-file) build the model is embedded and loaded
  // from memory, since fetch() of local files is blocked over file://.
  let mobilenet: MobileNet;
  if (import.meta.env.VITE_OFFLINE_BUILD) {
    const { loadEmbeddedModel } = await import('../offline/loadEmbeddedModel');
    mobilenet = await loadEmbeddedModel();
  } else {
    mobilenet = await tf.loadGraphModel('./model/model.json');
  }

  // Run it once so the first real image isn't slow.
  const dummyInput = tf.zeros([1, MOBILE_NET_INPUT_WIDTH, MOBILE_NET_INPUT_HEIGHT, 3]);
  const warmupResult = mobilenet.predict(dummyInput) as tf.Tensor;
  await warmupResult.data();
  console.log('Feature shape:', warmupResult.shape);
  console.log(`MobileNet ready on ${tf.getBackend()} in ${Math.round(performance.now() - start)}ms`);
  warmupResult.dispose();
  dummyInput.dispose();

  return mobilenet;
}

// An image (data URL) as a [height, width, 3] tensor of values in 0..1, the size
// MobileNet takes.
function imageToTensor(imageData: string): Promise<tf.Tensor3D | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = MOBILE_NET_INPUT_WIDTH;
      canvas.height = MOBILE_NET_INPUT_HEIGHT;
      canvas.getContext('2d')!.drawImage(img, 0, 0, MOBILE_NET_INPUT_WIDTH, MOBILE_NET_INPUT_HEIGHT);
      resolve(tf.tidy(() => tf.browser.fromPixels(canvas).toFloat().div(255) as tf.Tensor3D));
    };
    img.onerror = () => resolve(null);
    img.src = imageData;
  });
}

// A randomly flipped, brightened and contrasted copy of an image tensor, to give
// small datasets more variety.
function augmentImage(imageTensor: tf.Tensor3D): tf.Tensor3D {
  return tf.tidy(() => {
    let augmented = imageTensor;
    if (Math.random() > 0.5) {
      augmented = tf.image.flipLeftRight(augmented.expandDims(0) as tf.Tensor4D).squeeze([0]) as tf.Tensor3D;
    }
    // Brightness -10% to +10%.
    augmented = augmented.mul(1 + (Math.random() - 0.5) * 0.2) as tf.Tensor3D;
    // Contrast 0.8 to 1.2.
    const contrastFactor = 0.8 + Math.random() * 0.4;
    const mean = augmented.mean();
    augmented = augmented.sub(mean).mul(contrastFactor).add(mean) as tf.Tensor3D;
    return augmented.clipByValue(0, 1) as tf.Tensor3D;
  });
}

// MobileNet's features for each training image, kept between trainings: running
// MobileNet is most of the time training takes, and pressing Train again after adding
// a few pictures then only has to look at the new ones. Keyed by the image's data URL;
// each entry holds the image's features and, for small datasets, those of its
// augmented copies (one row each). Entries for images no longer being trained on are
// dropped after each training.
const featureCache = new Map<string, tf.Tensor2D>();

async function featuresFor(mobilenet: MobileNet, imageData: string, copies: number): Promise<tf.Tensor2D | null> {
  const cached = featureCache.get(imageData);
  if (cached && cached.shape[0] === copies) return cached;
  if (cached) {
    cached.dispose();
    featureCache.delete(imageData);
  }
  const image = await imageToTensor(imageData);
  if (!image) return null;
  // The original and its augmented copies go through MobileNet as one batch.
  const features = tf.tidy(() => {
    const versions = [image];
    for (let i = 1; i < copies; i++) versions.push(augmentImage(image));
    return mobilenet.predict(tf.stack(versions)) as tf.Tensor2D;
  });
  image.dispose();
  featureCache.set(imageData, features);
  return features;
}

// Lets the page handle input and draw, then carries on. Not tf.nextFrame(): that
// waits for an animation frame, and browsers stop those while the page is in the
// background (a phone's screen locks, the user switches app or tab), so training sat
// frozen until the user came back. A message posted to ourselves still runs there.
function yieldToPage(): Promise<void> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(null);
  });
}

export interface EpochProgress {
  epoch: number;
  loss: number;
  accuracy: number;
}

// Trains a small classifier on MobileNet's features of each class's images.
export async function trainClassifier(
  mobilenet: MobileNet,
  classes: { name: string; images: string[] }[],
  onEpochEnd: (progress: EpochProgress) => void
): Promise<Classifier | null> {
  const totalImages = classes.reduce((sum, c) => sum + c.images.length, 0);
  // Small datasets also train on 2 augmented copies of every image.
  const copies = totalImages < 50 ? 3 : 1;
  console.log(`Dataset size: ${totalImages} images. Augmentation: ${copies > 1 ? 'ENABLED' : 'DISABLED'}`);

  const start = performance.now();
  const features: tf.Tensor2D[] = [];
  const labels: number[] = [];
  const inUse = new Set<string>();
  for (let i = 0; i < classes.length; i++) {
    for (const imageData of classes[i].images) {
      const f = await featuresFor(mobilenet, imageData, copies);
      if (!f) {
        console.error(`Failed to process image for class ${classes[i].name}`);
        continue;
      }
      inUse.add(imageData);
      features.push(f);
      for (let k = 0; k < f.shape[0]; k++) labels.push(i);
      // Let the page draw between images so it doesn't look frozen.
      await yieldToPage();
    }
  }
  for (const [key, f] of featureCache) {
    if (!inUse.has(key)) {
      f.dispose();
      featureCache.delete(key);
    }
  }
  if (features.length === 0) {
    console.error('No valid features extracted from images');
    return null;
  }

  const xs = tf.concat(features);
  const ys = tf.oneHot(labels, classes.length);
  const featuresMs = performance.now() - start;
  const featureShape = xs.shape[1];

  // Adaptive model architecture based on dataset size: larger datasets get more
  // complex models, smaller datasets simpler ones.
  const hiddenUnits1 = Math.min(256, Math.max(128, totalImages * 4));
  const hiddenUnits2 = Math.floor(hiddenUnits1 / 2);
  const dropoutRate = totalImages < 50 ? 0.3 : 0.5; // Lower dropout for small datasets
  // 0.001 for every dataset size. Larger datasets used 0.0001, which needed 50 rounds
  // to converge; at 0.001 the benchmark's library tasks reach the same or better test
  // accuracy in 20 (bench/README.md), and training takes less than half as long.
  const learningRate = LEARNING_RATE;
  console.log(`Model architecture: [${featureShape}] -> [${hiddenUnits1}] -> [${hiddenUnits2}] -> [${classes.length}]`);

  const model = tf.sequential({
    layers: [
      tf.layers.dense({ inputShape: [featureShape], units: hiddenUnits1, activation: 'relu', kernelInitializer: 'heNormal' }),
      tf.layers.dropout({ rate: dropoutRate }),
      tf.layers.dense({ units: hiddenUnits2, activation: 'relu', kernelInitializer: 'heNormal' }),
      tf.layers.dropout({ rate: dropoutRate * 0.5 }),
      tf.layers.dense({ units: classes.length, activation: 'softmax' }),
    ],
  });
  model.compile({
    optimizer: tf.train.adam(learningRate),
    loss: 'categoricalCrossentropy',
    metrics: ['accuracy'],
  });

  // Train on every image (no validation hold-back: nothing uses the score, and tf.js
  // would take it from the end of the class-ordered data, i.e. mostly the last
  // class). Weight each class by its size so a group with fewer images isn't
  // out-voted; equal-sized groups all get 1.0.
  const classWeight: { [classIndex: number]: number } = {};
  classes.forEach((c, i) => {
    classWeight[i] = totalImages / (classes.length * c.images.length);
  });

  try {
    await model.fit(xs, ys, {
      epochs: TRAINING_EPOCHS,
      batchSize: BATCH_SIZE,
      classWeight,
      // tf.js's default ('auto') yields with tf.nextFrame(), which never returns while
      // the page is in the background (see yieldToPage), so yield ourselves instead.
      yieldEvery: 'never',
      callbacks: {
        onBatchEnd: () => yieldToPage(),
        onEpochEnd: async (epoch, logs) => {
          if (logs) onEpochEnd({ epoch, loss: logs.loss, accuracy: logs.acc });
          await yieldToPage();
        },
      },
    });
  } catch (error) {
    model.dispose();
    throw error;
  } finally {
    xs.dispose();
    ys.dispose();
  }
  console.log(
    `Trained in ${Math.round(performance.now() - start)} ms ` +
      `(image features ${Math.round(featuresMs)} ms, fitting ${Math.round(performance.now() - start - featuresMs)} ms)`
  );
  return model;
}

// The classifier's probability for each class, for one image (data URL).
export async function classify(mobilenet: MobileNet, model: Classifier, imageData: string): Promise<Float32Array | null> {
  const image = await imageToTensor(imageData);
  if (!image) return null;
  try {
    return tf.tidy(() => {
      const features = mobilenet.predict(image.expandDims(0)) as tf.Tensor;
      return (model.predict(features) as tf.Tensor).dataSync() as Float32Array;
    });
  } finally {
    image.dispose();
  }
}

export function disposeClassifier(model: Classifier): void {
  model.dispose();
}
