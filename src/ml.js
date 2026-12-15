import '@tensorflow/tfjs';
import * as mobilenet from '@tensorflow-models/mobilenet';

let model;
export const loadModel = () => (model ??= mobilenet.load({ version: 2, alpha: 1.0 }));

// يرسم أي مصدر (video/bitmap) على canvas مصغّر مع قص مركزي مربّع
export function toCanvas(src, w, h, size = 224) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const s = Math.min(w, h);
  c.getContext('2d').drawImage(src, (w - s) / 2, (h - s) / 2, s, s, 0, 0, size, size);
  return c;
}

// بصمة دلالية (embedding) مطبّعة — أدق بكثير من pHash
export async function embed(canvas) {
  const m = await loadModel();
  const t = m.infer(canvas, true);
  const v = Array.from(await t.data());
  t.dispose();
  const n = Math.hypot(...v) || 1;
  return v.map(x => x / n);
}

export const cos = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

export function rank(emb, products) {
  return products
    .map(p => ({ p, s: Math.max(...p.embs.map(e => cos(emb, e))) }))
    .sort((a, b) => b.s - a.s);
}
