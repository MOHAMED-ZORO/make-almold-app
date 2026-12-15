import './style.css';
import { db } from './db.js';
import { loadModel, isReady, toCanvas, embed, rank } from './ml.js';

/* ---------- ثوابت وأدوات ---------- */
const SURE = 0.80, MARGIN = 0.05, MAYBE = 0.50;   // حساسية التعرف
const TITLES = { cashier: 'الكاشير', products: 'المنتجات', sales: 'المبيعات' };
const P = {
  cam: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  box: '<path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  cart: '<path d="M3 4h2l2.5 11h10L20 7H6"/><circle cx="9" cy="19" r="1.5"/><circle cx="17" cy="19" r="1.5"/>',
  sliders: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
};
const ico = n => `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${P[n]}</svg>`;
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cur = () => localStorage.getItem('cur') || '';
const money = n => n.toFixed(2) + (cur() ? ' ' + cur() : '');
const bar = p => `<div class="bar"><i style="width:${Math.round(p * 100)}%"></i></div>`;
const tick = () => new Promise(r => setTimeout(r, 30));
const vib = () => navigator.vibrate?.(40);

let products = [], cart = new Map(), stream = null, tab = 'cashier';
let model = { s: 'loading', p: 0 }, ed = null;

function toast(t) {
  const el = $('#toast'); el.textContent = t; el.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('show'), 2400);
}
const msg = (t, k = '', extra = '') => { $('#msg').innerHTML = t ? `<div class="msg ${k}">${esc(t)}${extra}</div>` : ''; };

/* ---------- نموذج التعرف + شريط التقدم ---------- */
function renderModel() {
  const b = $('#banner');
  $('#scanBtn').disabled = !isReady();
  if (model.s === 'ready') b.innerHTML = '';
  else if (model.s === 'error') b.innerHTML = `<div class="card warn"><b>تعذر تجهيز نموذج التعرف</b><p>${esc(model.err)}</p><button class="btn" data-a="retryModel">إعادة المحاولة</button></div>`;
  else b.innerHTML = `<div class="card"><div class="card-h"><b>جاري تجهيز نموذج التعرف</b><span>${Math.round(model.p * 100)}%</span></div>${bar(model.p)}<small>يحدث مرة واحدة فقط، ثم يعمل التطبيق بدون إنترنت</small></div>`;
}
async function initModel() {
  model = { s: 'loading', p: 0 }; renderModel();
  try { await loadModel(p => { model.p = p; renderModel(); }); model = { s: 'ready' }; }
  catch { model = { s: 'error', err: navigator.onLine ? 'حدث خطأ أثناء التحميل.' : 'لا يوجد اتصال بالإنترنت. اتصل بالشبكة ثم أعد المحاولة.' }; }
  renderModel();
}

/* ---------- الكاميرا (تعمل فقط في تبويب الكاشير) ---------- */
async function camOn() {
  if (stream || tab !== 'cashier') return;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    $('#cam').srcObject = stream; msg('');
  } catch { msg('تعذر فتح الكاميرا. اسمح بصلاحية الكاميرا من إعدادات الهاتف.', 'err', '<button class="btn sm" data-a="retryCam">إعادة المحاولة</button>'); }
}
function camOff() { stream?.getTracks().forEach(t => t.stop()); stream = null; $('#cam').srcObject = null; }
document.addEventListener('visibilitychange', () => document.hidden ? camOff() : camOn());

/* ---------- التنقل ---------- */
function go(t) {
  tab = t; $('#title').textContent = TITLES[t];
  document.querySelectorAll('nav button').forEach(x => x.classList.toggle('on', x.dataset.tab === t));
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === 'v-' + t));
  t === 'cashier' ? camOn() : camOff();
  if (t === 'sales') renderSales();
  syncPay();
}
document.querySelectorAll('nav button').forEach(b => b.onclick = () => go(b.dataset.tab));

/* ---------- نافذة سفلية ---------- */
const openSheet = html => { $('#panel').innerHTML = '<div class="grab"></div>' + html; $('#sheet').classList.add('open'); };
const closeSheet = () => { $('#sheet').classList.remove('open'); ed = null; };

/* ---------- المنتجات ---------- */
async function load() { products = await db.all('products'); renderProducts(); }

function renderProducts() {
  const q = $('#q').value.trim().toLowerCase();
  const list = products.filter(p => p.name.toLowerCase().includes(q));
  $('#grid').innerHTML = list.length ? list.map(p => `
    <div class="pcard" data-a="edit" data-id="${p.id}">
      <img src="${p.thumb}" alt="">
      <b>${esc(p.name)}</b>
      <div class="pf"><span class="price">${money(p.price)}</span>
        <button class="round" data-a="add" data-id="${p.id}" aria-label="إضافة للسلة">${ico('plus')}</button></div>
    </div>`).join('') : `<p class="empty">${products.length ? 'لا نتائج' : 'لا توجد منتجات بعد.<br>اضغط + لإضافة أول منتج'}</p>`;
}
$('#q').oninput = renderProducts;

function openProduct(id) {
  const p = id ? products.find(x => x.id === id) : null;
  ed = { id, photos: [] };
  openSheet(`<h3>${p ? 'تعديل المنتج' : 'منتج جديد'}</h3>
    <label>الاسم</label><input id="eName" value="${p ? esc(p.name) : ''}" placeholder="مثال: عصير برتقال">
    <label>السعر</label><input id="ePrice" type="number" inputmode="decimal" min="0" step="0.01" value="${p ? p.price : ''}" placeholder="0.00">
    <label>الصور ${p ? `<small>(محفوظ: ${p.embs.length})</small>` : ''}</label>
    <p class="hint">أضف 2–4 صور من زوايا مختلفة لرفع دقة التعرف.</p>
    <div id="photos" class="thumbs"></div><div id="busy"></div>
    <button class="btn" data-a="addPhoto">${ico('cam')} إضافة صورة</button>
    <div class="row mt"><button class="btn primary" id="saveBtn" data-a="saveProduct">حفظ</button>
    ${p ? `<button class="btn danger" data-a="del" data-id="${id}">${ico('trash')} حذف</button>` : ''}</div>`);
  renderPhotos();
}
function renderPhotos() {
  $('#photos').innerHTML = ed.photos.map((d, i) => `<div class="th"><img src="${d.thumb}"><button data-a="rmPhoto" data-i="${i}">${ico('x')}</button></div>`).join('');
  $('#saveBtn').disabled = !ed.id && !ed.photos.length;
}
async function addPhotos(files) {
  if (!isReady()) return toast('انتظر اكتمال تجهيز نموذج التعرف');
  const fs = [...files];
  for (let i = 0; i < fs.length; i++) {
    $('#busy').innerHTML = `<small>تحليل الصورة ${i + 1} من ${fs.length}</small>${bar(i / fs.length)}`; await tick();
    const bmp = await createImageBitmap(fs[i], { imageOrientation: 'from-image' });
    ed.photos.push({ thumb: toCanvas(bmp, bmp.width, bmp.height, 160).toDataURL('image/jpeg', .8), emb: await embed(toCanvas(bmp, bmp.width, bmp.height)) });
    bmp.close();
  }
  $('#busy').innerHTML = ''; renderPhotos();
}
$('#fPhoto').onchange = async e => { await addPhotos(e.target.files); e.target.value = ''; };

async function saveProduct() {
  const name = $('#eName').value.trim(), price = parseFloat($('#ePrice').value);
  if (!name) return toast('أدخل اسم المنتج');
  if (!(price >= 0)) return toast('أدخل سعراً صحيحاً');
  const embs = ed.photos.map(d => d.emb);
  if (ed.id) { const p = products.find(x => x.id === ed.id); Object.assign(p, { name, price, embs: [...p.embs, ...embs] }); await db.put('products', p); }
  else await db.put('products', { name, price, thumb: ed.photos[0].thumb, embs, createdAt: Date.now() });
  closeSheet(); await load(); renderCart(); toast('✓ تم الحفظ');
}

/* ---------- المسح ---------- */
async function scan() {
  const v = $('#cam');
  if (!stream || v.readyState < 2) return msg('الكاميرا غير جاهزة بعد', 'err');
  if (!products.length) return msg('أضف منتجات أولاً من تبويب المنتجات', 'err');
  $('#scanBtn').disabled = true; $('#cands').innerHTML = ''; msg('جاري التعرف…', 'info');
  try {
    const r = rank(await embed(toCanvas(v, v.videoWidth, v.videoHeight)), products), [a, b] = r;
    if (a.s >= SURE && (!b || a.s - b.s >= MARGIN)) { addToCart(a.p); vib(); msg(`✓ ${a.p.name}`, 'ok'); }
    else {
      const c = r.filter(x => x.s >= MAYBE).slice(0, 3);
      msg(c.length ? 'لم أتأكد، اختر المنتج:' : 'لم يتم التعرف على المنتج. جرّب زاوية أخرى أو أضفه يدوياً.', 'err');
      $('#cands').innerHTML = c.map(x => `<button class="chip" data-a="add" data-id="${x.p.id}"><img src="${x.p.thumb}">${esc(x.p.name)}</button>`).join('');
    }
  } catch { msg('حدث خطأ أثناء المسح', 'err'); }
  $('#scanBtn').disabled = !isReady();
}

/* ---------- السلة والدفع ---------- */
const lineOf = id => products.find(p => p.id === id);
const cartTotal = () => [...cart].reduce((s, [id, q]) => s + (lineOf(id)?.price || 0) * q, 0);
function addToCart(p) { cart.set(p.id, (cart.get(p.id) || 0) + 1); renderCart(); }

function renderCart() {
  for (const id of [...cart.keys()]) if (!lineOf(id)) cart.delete(id);
  $('#clearBtn').hidden = !cart.size;
  $('#cart').innerHTML = cart.size ? [...cart].map(([id, q]) => { const p = lineOf(id); return `
    <div class="line"><img src="${p.thumb}" alt="">
      <div class="grow"><b>${esc(p.name)}</b><small>${money(p.price)} × ${q} = ${money(p.price * q)}</small></div>
      <div class="qty"><button data-a="qty" data-id="${id}" data-d="-1">${ico('minus')}</button><b>${q}</b><button data-a="qty" data-id="${id}" data-d="1">${ico('plus')}</button></div>
    </div>`; }).join('') : '<p class="empty">السلة فارغة<br><small>امسح منتجاً بالكاميرا لبدء البيع</small></p>';
  $('#payTotal').textContent = money(cartTotal());
  syncPay();
}
const syncPay = () => { $('#pay').hidden = !(tab === 'cashier' && cart.size); };

function openPay() {
  openSheet(`<h3>إتمام البيع</h3><div class="big-total">${money(cartTotal())}</div>
    <label>المبلغ المستلم (اختياري)</label><input id="recv" type="number" inputmode="decimal" placeholder="${cartTotal().toFixed(2)}">
    <div id="change" class="change"></div>
    <button class="btn ok big" data-a="confirmPay">تأكيد البيع</button>`);
}
document.addEventListener('input', e => {
  if (e.target.id !== 'recv') return;
  const d = parseFloat(e.target.value) - cartTotal();
  $('#change').innerHTML = isNaN(d) ? '' : d >= 0 ? `الباقي للعميل: <b>${money(d)}</b>` : `<span class="neg">المبلغ ناقص ${money(-d)}</span>`;
});
async function confirmPay() {
  const items = [...cart].map(([id, q]) => { const p = lineOf(id); return { name: p.name, price: p.price, qty: q }; });
  const total = cartTotal();
  await db.put('sales', { items, total, ts: Date.now() });
  cart.clear(); closeSheet(); renderCart(); $('#cands').innerHTML = ''; msg(''); toast(`✓ تم البيع: ${money(total)}`);
}

/* ---------- المبيعات ---------- */
async function renderSales() {
  const sales = (await db.all('sales')).sort((a, b) => b.ts - a.ts);
  const d0 = new Date().setHours(0, 0, 0, 0), t = sales.filter(s => s.ts >= d0);
  const sum = a => a.reduce((s, x) => s + x.total, 0);
  $('#stats').innerHTML = `<div class="stat"><small>مبيعات اليوم</small><b>${money(sum(t))}</b><small>${t.length} عملية</small></div>
    <div class="stat"><small>الإجمالي</small><b>${money(sum(sales))}</b><small>${sales.length} عملية</small></div>`;
  $('#sales').innerHTML = sales.slice(0, 100).map(s => `
    <div class="card sale"><div class="card-h"><b>${money(s.total)}</b>
      <button class="icon-btn sm" data-a="delSale" data-id="${s.id}" aria-label="حذف">${ico('trash')}</button></div>
      <small>${new Date(s.ts).toLocaleString('ar')}</small>
      <div>${s.items.map(i => `${esc(i.name)} ×${i.qty}`).join('، ')}</div></div>`).join('') || '<p class="empty">لا توجد مبيعات بعد</p>';
}

/* ---------- الإعدادات والنسخ الاحتياطي ---------- */
function openSettings() {
  openSheet(`<h3>الإعدادات</h3>
    <label>رمز العملة</label><input id="cur" value="${esc(cur())}" placeholder="مثال: ر.س">
    <label>النسخ الاحتياطي</label>
    <div class="row"><button class="btn" data-a="export">تصدير</button><button class="btn" data-a="import">استعادة</button></div>
    <button class="btn danger big" data-a="wipe">حذف كل البيانات</button>
    <p class="hint center">كاشير 2.0</p>`);
}
document.addEventListener('change', e => { if (e.target.id === 'cur') { localStorage.setItem('cur', e.target.value.trim()); renderProducts(); renderCart(); toast('✓ تم الحفظ'); } });

async function exportData() {
  const blob = new Blob([JSON.stringify({ products, sales: await db.all('sales') })], { type: 'application/json' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `cashier-${new Date().toISOString().slice(0, 10)}.json` });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); toast('تم تصدير النسخة');
}
$('#fImport').onchange = async e => {
  try {
    const d = JSON.parse(await e.target.files[0].text());
    if (!Array.isArray(d.products) || !Array.isArray(d.sales)) throw 0;
    if (!confirm('سيتم استبدال البيانات الحالية. متابعة؟')) return;
    await db.clear('products'); await db.clear('sales');
    for (const p of d.products) await db.put('products', p);
    for (const s of d.sales) await db.put('sales', s);
    closeSheet(); await load(); renderCart(); renderSales(); toast('✓ تمت الاستعادة');
  } catch { toast('ملف غير صالح'); }
  e.target.value = '';
};

/* ---------- الأحداث ---------- */
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-a]'); if (!el) return;
  const id = +el.dataset.id, p = lineOf(id), a = el.dataset.a;
  if (a === 'scan') return scan();
  if (a === 'retryCam') return camOn();
  if (a === 'retryModel') return initModel();
  if (a === 'close') return closeSheet();
  if (a === 'settings') return openSettings();
  if (a === 'newProduct') return openProduct(null);
  if (a === 'edit') return openProduct(id);
  if (a === 'addPhoto') return $('#fPhoto').click();
  if (a === 'rmPhoto') { ed.photos.splice(+el.dataset.i, 1); return renderPhotos(); }
  if (a === 'saveProduct') return saveProduct();
  if (a === 'add') { if (p) { addToCart(p); $('#cands').innerHTML = ''; vib(); toast('✓ ' + p.name); } return; }
  if (a === 'qty') { const q = (cart.get(id) || 0) + +el.dataset.d; q > 0 ? cart.set(id, q) : cart.delete(id); return renderCart(); }
  if (a === 'clearCart') { cart.clear(); return renderCart(); }
  if (a === 'pay') return openPay();
  if (a === 'confirmPay') return confirmPay();
  if (a === 'export') return exportData();
  if (a === 'import') return $('#fImport').click();
  if (a === 'del' && confirm('حذف هذا المنتج؟')) { await db.del('products', id); closeSheet(); await load(); renderCart(); toast('تم الحذف'); return; }
  if (a === 'delSale' && confirm('حذف عملية البيع هذه؟')) { await db.del('sales', id); return renderSales(); }
  if (a === 'wipe' && confirm('سيتم حذف المنتجات والمبيعات نهائياً. متابعة؟')) { await db.clear('products'); await db.clear('sales'); cart.clear(); closeSheet(); await load(); renderCart(); toast('تم حذف كل البيانات'); }
});

/* ---------- التشغيل ---------- */
document.querySelectorAll('[data-i]').forEach(el => el.insertAdjacentHTML('afterbegin', ico(el.dataset.i)));
(async () => {
  navigator.storage?.persist?.();
  await load(); renderCart(); camOn(); initModel();
})();
