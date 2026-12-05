// The parts of TensorFlow.js the app uses, instead of the whole '@tensorflow/tfjs'
// bundle: that also pulls in the WebGL backend and tfjs-data, which the app never
// runs (it uses WebAssembly, falling back to plain JavaScript on the CPU), and which
// made up a large share of the download.
// Adds the tensor.mul(), tensor.expandDims()... methods, as '@tensorflow/tfjs' does.
import '@tensorflow/tfjs-core/dist/public/chained_ops/register_all_chained_ops';
import '@tensorflow/tfjs-backend-cpu';
import { setWasmPaths } from '@tensorflow/tfjs-backend-wasm';
import wasmUrl from '@tensorflow/tfjs-backend-wasm/dist/tfjs-backend-wasm.wasm?url';
import wasmSimdUrl from '@tensorflow/tfjs-backend-wasm/dist/tfjs-backend-wasm-simd.wasm?url';
import wasmThreadedSimdUrl from '@tensorflow/tfjs-backend-wasm/dist/tfjs-backend-wasm-threaded-simd.wasm?url';

export * from '@tensorflow/tfjs-core';
export * from '@tensorflow/tfjs-layers';
export * from '@tensorflow/tfjs-converter';

// Point tf.js at the .wasm files Vite emits. Only one is downloaded: SIMD where the
// browser supports it, else the plain build. The threaded build is only used on
// cross-origin-isolated pages, which the app isn't, so the service worker doesn't
// precache it (see vite.config.ts), but it stays listed in case that ever changes.
setWasmPaths({
  'tfjs-backend-wasm.wasm': wasmUrl,
  'tfjs-backend-wasm-simd.wasm': wasmSimdUrl,
  'tfjs-backend-wasm-threaded-simd.wasm': wasmThreadedSimdUrl,
});
