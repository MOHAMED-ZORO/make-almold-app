import './style.css';
import { db } from './db.js';
import { loadModel, toCanvas, embed, rank } from './ml.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => n.toFixed(2);
const SURE = 0.80, MARGIN = 0.04, MAYBE = 0.5;

let products = [], cart = new Map(), draft = [], stream = null, tab = 'cashier';

function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('show'), 2500); }
const msg = (t, k = '') => { const m = $('#msg'); m.textContent = t; m.className = 'msg ' + k; };

/* ---------- الكاميرا: تعمل فقط داخل تبويب الكاشير ---------- */
async function camOn() {
  if (stream || tab !== 'cashier') return;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    $('#cam').srcObject = stream;
  } catch (e) { msg('تعذر فتح الكاميرا — اسمح بالصلاحية (يلزم HTTPS)', 'err'); }
}
function camOff() { stream?.getTracks().forEach(t => t.stop()); stream = null; $('#cam').srcObject = null; }
document.addEventListener('visibilitychange', () => document.hidden ? camOff() : camOn());

/* ---------- التبويبات ---------- */
document.querySelectorAll('nav button').forEach(b => b.onclick = () => {
  tab = b.dataset.tab;
  document.querySelectorAll('nav button').forEach(x => x.classList.toggle('on', x === b));
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === 'v-' + tab));
  tab === 'cashier' ? camOn() : camOff();
  if (tab === 'sales') renderSales();
});

/* ---------- المنتجات ---------- */
async function load() { products = await db.all('products'); renderProducts(); }

function renderProducts() {
  $('#grid').innerHTML = products.length ? products.map(p => `
    <div class="pcard"><img src="${p.thumb}" alt="">
      <b>${esc(p.name)}</b><span class="price">${money(p.price)}</span>
      <div class="row"><button class="btn sm" data-a="add" data-id="${p.id}">＋ سلة</button>
      <button class="btn sm danger" data-a="del" data-id="${p.id}">حذف</button></div>
    </div>`).join('') : '<p class="empty">لا توجد منتجات بعد</p>';
}

function renderDraft() {
  $('#photos').innerHTML = draft.map((d, i) => `<div class="th"><img src="${d.thumb}"><button data-a="rmPhoto" data-i="${i}">✕</button></div>`).join('');
  $('#saveBtn').disabled = !draft.length;
}

async function addPhotos(files) {
  for (const f of files) {
    const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' });
    const c = toCanvas(bmp, bmp.width, bmp.height);
    draft.push({ thumb: toCanvas(bmp, bmp.width, bmp.height, 160).toDataURL('image/jpeg', .8), emb: await embed(c) });
    bmp.close();
  }
  renderDraft();
}
$('#fCam').onchange = async e => { await addPhotos(e.target.files); e.target.value = ''; };
$('#fPick').onchange = async e => { await addPhotos(e.target.files); e.target.value = ''; };

async function saveProduct() {
  const name = $('#pName').value.trim(), price = parseFloat($('#pPrice').value);
  if (!name) return toast('أدخل اسم المنتج');
  if (!(price >= 0)) return toast('أدخل سعراً صحيحاً');
  await db.put('products', { name, price, thumb: draft[0].thumb, embs: draft.map(d => d.emb), createdAt: Date.now() });
  draft = []; $('#pName').value = ''; $('#pPrice').value = ''; renderDraft();
  await load(); toast('✓ تم الحفظ');
}

/* ---------- المسح ---------- */
async function scan() {
  const v = $('#cam');
  if (!stream || v.readyState < 2) return msg('الكاميرا غير جاهزة', 'err');
  if (!products.length) return msg('أضف منتجات أولاً', 'err');
  msg('🔍 جاري التعرف…', 'info'); $('#cands').innerHTML = '';
  const r = rank(await embed(toCanvas(v, v.videoWidth, v.videoHeight)), products);
  const [a, b] = r;
  if (a.s >= SURE && (!b || a.s - b.s >= MARGIN)) {
    addToCart(a.p); msg(`✓ ${a.p.name} (${Math.round(a.s * 100)}%)`, 'ok');
  } else {
    const c = r.filter(x => x.s >= MAYBE).slice(0, 3);
    msg(c.length ? 'لم أتأكد — اختر المنتج:' : 'لم يتم التعرف على المنتج', 'err');
    $('#cands').innerHTML = c.map(x => `<button class="btn" data-a="add" data-id="${x.p.id}"><img src="${x.p.thumb}">${esc(x.p.name)}</button>`).join('');
  }
}

/* ---------- السلة والمبيعات ---------- */
function addToCart(p) { cart.set(p.id, (cart.get(p.id) || 0) + 1); renderCart(); }
function cartTotal() { let t = 0; for (const [id, q] of cart) t += (products.find(p => p.id === id)?.price || 0) * q; return t; }

function renderCart() {
  $('#cart').innerHTML = cart.size ? [...cart].map(([id, q]) => {
    const p = products.find(x => x.id === id); if (!p) return '';
    return `<div class="line"><img src="${p.thumb}"><div class="grow"><b>${esc(p.name)}</b><small>${money(p.price)} × ${q}</small></div>
      <button class="btn sm" data-a="qty" data-id="${id}" data-d="-1">−</button><b>${q}</b>
      <button class="btn sm" data-a="qty" data-id="${id}" data-d="1">+</button></div>`;
  }).join('') : '<p class="empty">السلة فارغة</p>';
  $('#total').textContent = 'المجموع: ' + money(cartTotal());
  $('#co').disabled = !cart.size;
}

async function checkout() {
  const items = [...cart].map(([id, q]) => { const p = products.find(x => x.id === id); return { name: p.name, price: p.price, qty: q }; });
  const total = cartTotal();
  await db.put('sales', { items, total, ts: Date.now() });
  cart.clear(); renderCart(); $('#cands').innerHTML = ''; msg(''); toast(`✓ تم البيع: ${money(total)}`);
}

async function renderSales() {
  const sales = (await db.all('sales')).sort((a, b) => b.ts - a.ts);
  const d0 = new Date().setHours(0, 0, 0, 0);
  const today = sales.filter(s => s.ts >= d0);
  $('#today').textContent = `اليوم: ${money(today.reduce((s, x) => s + x.total, 0))} (${today.length} عملية)`;
  $('#sales').innerHTML = sales.slice(0, 100).map(s => `<div class="card sale"><b>${money(s.total)}</b>
    <small>${new Date(s.ts).toLocaleString('ar')}</small>
    <div>${s.items.map(i => `${esc(i.name)} ×${i.qty}`).join('، ')}</div></div>`).join('') || '<p class="empty">لا مبيعات بعد</p>';
}

/* ---------- نسخ احتياطي ---------- */
async function exportData() {
  const blob = new Blob([JSON.stringify({ products, sales: await db.all('sales') })], { type: 'application/json' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `cashier-${Date.now()}.json` });
  a.click(); URL.revokeObjectURL(a.href);
}
$('#fImport').onchange = async e => {
  try {
    const d = JSON.parse(await e.target.files[0].text());
    if (!confirm('سيتم استبدال البيانات الحالية. متابعة؟')) return;
    await db.clear('products'); await db.clear('sales');
    for (const p of d.products) await db.put('products', p);
    for (const s of d.sales) await db.put('sales', s);
    await load(); renderSales(); toast('✓ تمت الاستعادة');
  } catch { toast('ملف غير صالح'); }
  e.target.value = '';
};

/* ---------- الأحداث (تفويض واحد بدل onclick) ---------- */
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-a]'); if (!el) return;
  const id = +el.dataset.id, p = products.find(x => x.id === id);
  switch (el.dataset.a) {
    case 'scan': return scan();
    case 'save': return saveProduct();
    case 'shoot': return $('#fCam').click();
    case 'pick': return $('#fPick').click();
    case 'rmPhoto': draft.splice(+el.dataset.i, 1); return renderDraft();
    case 'add': if (p) { addToCart(p); $('#cands').innerHTML = ''; toast('✓ ' + p.name); } return;
    case 'del': if (confirm('حذف هذا المنتج؟')) { await db.del('products', id); cart.delete(id); await load(); renderCart(); } return;
    case 'qty': { const q = (cart.get(id) || 0) + +el.dataset.d; q > 0 ? cart.set(id, q) : cart.delete(id); return renderCart(); }
    case 'checkout': return checkout();
    case 'export': return exportData();
    case 'import': return $('#fImport').click();
  }
});

/* ---------- تشغيل ---------- */
(async () => {
  await load(); renderCart(); camOn();
  loadModel().then(() => { $('#mlState').textContent = 'جاهز ✓'; }).catch(() => { $('#mlState').textContent = 'تعذر تحميل النموذج'; });
})();
