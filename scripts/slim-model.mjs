// Makes the MobileNet in public/model smaller for download, without retraining it.
//
//   node scripts/slim-model.mjs <source dir> <output dir> [--keep-logits] [--float32]
//
// 1. Drops the ImageNet classification layer (MobilenetV2/Logits/Conv2d_1c_1x1: a
//    1280x1001 float32 matrix, 5.1 MB of the original 6.7 MB). NeuroPocket trains its
//    own small classifier on top, so it only needs MobileNet's 1280 image features:
//    the graph now ends at the global average pool. (This is what Teachable Machine
//    and most transfer-learning setups use as features.)
// 2. Stores the weights as 16-bit floats (tf.js decodes them back to float32 when the
//    model loads), halving the rest. The features change by well under 1%.
//
// The original model is in git history (public/model before this script was added).
import fs from 'node:fs';
import path from 'node:path';

const [src, out, ...flags] = process.argv.slice(2);
if (!src || !out) {
  console.error('usage: node scripts/slim-model.mjs <source dir> <output dir> [--keep-logits] [--float32]');
  process.exit(1);
}
const keepLogits = flags.includes('--keep-logits');
const float16 = !flags.includes('--float32');

const model = JSON.parse(fs.readFileSync(path.join(src, 'model.json'), 'utf8'));
const BYTES = { float32: 4, int32: 4, uint8: 1, bool: 1 };

// Read every weight, in manifest order, from the concatenated shards.
const weights = [];
for (const group of model.weightsManifest) {
  const buf = Buffer.concat(group.paths.map((p) => fs.readFileSync(path.join(src, p))));
  let off = 0;
  for (const w of group.weights) {
    if (w.quantization) throw new Error(`${w.name} is already quantized`);
    const n = w.shape.reduce((a, b) => a * b, 1) * BYTES[w.dtype];
    weights.push({ spec: w, data: buf.subarray(off, off + n) });
    off += n;
  }
  if (off !== buf.length) throw new Error('shard size does not match the manifest');
}

let nodes = model.modelTopology.node;
if (!keepLogits) {
  const LOGITS_CONV = 'module_apply_default/MobilenetV2/Logits/Conv2d_1c_1x1/BiasAdd';
  const AVG_POOL = 'module_apply_default/MobilenetV2/Logits/AvgPool';
  const SQUEEZE = 'module_apply_default/MobilenetV2/Logits/Squeeze';
  const dropWeights = new Set([
    'module/MobilenetV2/Logits/Conv2d_1c_1x1/weights',
    'module/MobilenetV2/Logits/Conv2d_1c_1x1/biases',
  ]);
  const squeeze = nodes.find((n) => n.name === SQUEEZE);
  if (!squeeze || squeeze.input[0] !== LOGITS_CONV || !nodes.some((n) => n.name === AVG_POOL)) {
    throw new Error('unexpected graph: is this the original MobileNet v2 model?');
  }
  // [N,1,1,1280] average pool -> Squeeze(1,2) -> [N,1280] features.
  squeeze.input = [AVG_POOL];
  nodes = nodes.filter((n) => n.name !== LOGITS_CONV && !dropWeights.has(n.name));
  model.modelTopology.node = nodes;
  for (let i = weights.length - 1; i >= 0; i--) if (dropWeights.has(weights[i].spec.name)) weights.splice(i, 1);
}

// IEEE 754 float32 -> float16 (round to nearest even), as tf.js's float16 decoder expects.
const f32 = new Float32Array(1);
const u32 = new Uint32Array(f32.buffer);
function toHalf(v) {
  f32[0] = v;
  const x = u32[0];
  const sign = (x >>> 16) & 0x8000;
  const exp = (x >>> 23) & 0xff;
  let mant = x & 0x7fffff;
  if (exp === 0xff) return sign | 0x7c00 | (mant ? 0x200 : 0);
  let e = exp - 127 + 15;
  if (e >= 0x1f) return sign | 0x7c00;
  if (e <= 0) {
    if (e < -10) return sign;
    mant |= 0x800000;
    const shift = 14 - e;
    let half = mant >>> shift;
    const rem = mant & ((1 << shift) - 1);
    const mid = 1 << (shift - 1);
    if (rem > mid || (rem === mid && half & 1)) half++;
    return sign | half;
  }
  let half = (e << 10) | (mant >>> 13);
  const rem = mant & 0x1fff;
  if (rem > 0x1000 || (rem === 0x1000 && half & 1)) half++;
  return sign | half;
}

const parts = [];
const specs = [];
for (const { spec, data } of weights) {
  if (float16 && spec.dtype === 'float32') {
    const src32 = new Float32Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.length));
    const half = new Uint16Array(src32.length);
    for (let i = 0; i < src32.length; i++) half[i] = toHalf(src32[i]);
    parts.push(Buffer.from(half.buffer));
    specs.push({ ...spec, quantization: { dtype: 'float16' } });
  } else {
    parts.push(Buffer.from(data));
    specs.push(spec);
  }
}
const weightData = Buffer.concat(parts);

fs.mkdirSync(out, { recursive: true });
for (const f of fs.readdirSync(out)) if (/^group\d+-shard\d+of\d+\.bin$|^model\.json$/.test(f)) fs.rmSync(path.join(out, f));
const shard = 'group1-shard1of1.bin';
fs.writeFileSync(path.join(out, shard), weightData);
model.weightsManifest = [{ paths: [shard], weights: specs }];
fs.writeFileSync(path.join(out, 'model.json'), JSON.stringify(model));
console.log(
  `wrote ${out}: ${(weightData.length / 1048576).toFixed(2)} MB of weights` +
    ` (${keepLogits ? 'kept' : 'dropped'} ImageNet layer, ${float16 ? 'float16' : 'float32'})`
);
