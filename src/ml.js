import * as tf from '@tensorflow/tfjs';

const HUB = 'https://tfhub.dev/google/tfjs-model/imagenet/mobilenet_v2_100_224/feature_vector/3/default/1';
const LOCAL = 'indexeddb://cashier-model';
let model = null, loading = null;

export const isReady = () => !!model;

// يحمّل النموذج مرة واحدة مع نسبة التقدم، ثم يحفظه على الجهاز للعمل بدون إنترنت
export function loadModel(onProgress = () => {}) {
  return (loading ??= (async () => {
    await tf.ready();
    try { model = await tf.loadGraphModel(LOCAL); }
    catch {
      model = await tf.loadGraphModel(HUB, { fromTFHub: true, onProgress });
      try { await model.save(LOCAL); } catch { /* التخزين اختياري */ }
    }
    tf.tidy(() => model.predict(tf.zeros([1, 224, 224, 3])));
    onProgress(1);
    return model;
  })().catch(e => { loading = null; throw e; }));
}

// قص مربّع من المنتصف وتصغير
export function toCanvas(src, w, h, size = 224) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const s = Math.min(w, h);
  c.getContext('2d').drawImage(src, (w - s) / 2, (h - s) / 2, s, s, 0, 0, size, size);
  return c;
}

export async function embed(canvas) {
  const t = tf.tidy(() => model.predict(tf.browser.fromPixels(canvas).toFloat().div(255).expandDims(0)).squeeze());
  const v = Array.from(await t.data());
  t.dispose();
  const n = Math.hypot(...v) || 1;
  return v.map(x => x / n);
}

const cos = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

export const rank = (emb, products) =>
  products.map(p => ({ p, s: Math.max(...p.embs.map(e => cos(emb, e))) })).sort((a, b) => b.s - a.s);
