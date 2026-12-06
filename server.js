// Daily Finance Report Bot — server + Telegram bot + Mini App API
// Hech qanday npm paket kerak emas: Node.js 22.13+ (ichki node:sqlite va fetch ishlatiladi)

'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

// ---------- Sozlamalar ----------
loadDotEnv(path.join(__dirname, '.env'));
const BOT_TOKEN = process.env.BOT_TOKEN || '';
const WEBAPP_URL = (process.env.WEBAPP_URL || '').replace(/\/$/, '');
const PORT = Number(process.env.PORT || 3000);
const TZ = process.env.TZ_NAME || 'Asia/Tashkent';
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'finance.db');
const DEV_MODE = process.env.DEV_MODE === '1';
const TG = `https://api.telegram.org/bot${BOT_TOKEN}`;

function loadDotEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
}

// ---------- Ma'lumotlar bazasi ----------
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new DatabaseSync(DB_PATH);
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    first_name TEXT, username TEXT,
    daily_report INTEGER DEFAULT 1,
    report_hour INTEGER DEFAULT 21,
    monthly_budget INTEGER DEFAULT 0,
    last_report_date TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('expense','income')),
    name TEXT NOT NULL, emoji TEXT, color TEXT,
    archived INTEGER DEFAULT 0,
    sort INTEGER DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('expense','income')),
    amount INTEGER NOT NULL CHECK (amount > 0),
    category_id INTEGER,
    note TEXT,
    date TEXT NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_tx_user_date ON transactions(user_id, date);
  CREATE INDEX IF NOT EXISTS idx_cat_user ON categories(user_id);
`);

const DEFAULT_CATEGORIES = [
  ['expense', 'Oziq-ovqat', '🍔', '#F59E0B'],
  ['expense', 'Transport', '🚕', '#3B82F6'],
  ['expense', 'Uy-joy', '🏠', '#8B5CF6'],
  ['expense', 'Kommunal', '💡', '#14B8A6'],
  ['expense', 'Aloqa va internet', '📱', '#06B6D4'],
  ['expense', 'Kiyim', '👕', '#EC4899'],
  ['expense', "Sog'liq", '💊', '#EF4444'],
  ['expense', "Ko'ngilochar", '🎉', '#A855F7'],
  ['expense', "Ta'lim", '🎓', '#6366F1'],
  ['expense', "Xo'jalik", '🛒', '#84CC16'],
  ['expense', "Sovg'alar", '🎁', '#F97316'],
  ['expense', 'Boshqa', '📦', '#64748B'],
  ['income', 'Ish haqi', '💼', '#10B981'],
  ['income', 'Biznes', '💰', '#22C55E'],
  ['income', "Sovg'a", '🎁', '#F97316'],
  ['income', 'Boshqa', '📦', '#64748B'],
];

const q = {
  getUser: db.prepare('SELECT * FROM users WHERE id = ?'),
  insertUser: db.prepare('INSERT INTO users (id, first_name, username) VALUES (?, ?, ?)'),
  touchUser: db.prepare('UPDATE users SET first_name = ?, username = ? WHERE id = ?'),
  insertCat: db.prepare('INSERT INTO categories (user_id, type, name, emoji, color, sort) VALUES (?, ?, ?, ?, ?, ?)'),
  cats: db.prepare('SELECT * FROM categories WHERE user_id = ? AND archived = 0 ORDER BY type, sort, id'),
  allCats: db.prepare('SELECT * FROM categories WHERE user_id = ? ORDER BY type, sort, id'),
  cat: db.prepare('SELECT * FROM categories WHERE id = ? AND user_id = ?'),
  txRange: db.prepare('SELECT * FROM transactions WHERE user_id = ? AND date BETWEEN ? AND ? ORDER BY date DESC, id DESC'),
  tx: db.prepare('SELECT * FROM transactions WHERE id = ? AND user_id = ?'),
  insertTx: db.prepare('INSERT INTO transactions (user_id, type, amount, category_id, note, date) VALUES (?, ?, ?, ?, ?, ?)'),
  updateTx: db.prepare('UPDATE transactions SET type = ?, amount = ?, category_id = ?, note = ?, date = ? WHERE id = ? AND user_id = ?'),
  deleteTx: db.prepare('DELETE FROM transactions WHERE id = ? AND user_id = ?'),
  catUsed: db.prepare('SELECT COUNT(*) AS n FROM transactions WHERE category_id = ? AND user_id = ?'),
  reportUsers: db.prepare('SELECT * FROM users WHERE daily_report = 1'),
  markReported: db.prepare('UPDATE users SET last_report_date = ? WHERE id = ?'),
};

function ensureUser(tgUser) {
  let u = q.getUser.get(tgUser.id);
  if (!u) {
    q.insertUser.run(tgUser.id, tgUser.first_name || '', tgUser.username || '');
    DEFAULT_CATEGORIES.forEach(([type, name, emoji, color], i) => q.insertCat.run(tgUser.id, type, name, emoji, color, i));
    u = q.getUser.get(tgUser.id);
  } else if (tgUser.first_name !== undefined) {
    q.touchUser.run(tgUser.first_name || '', tgUser.username || '', tgUser.id);
  }
  return u;
}

// ---------- Sana yordamchilari (Toshkent vaqti) ----------
function todayStr(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
function hourNow() {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hour12: false }).format(new Date()));
}
function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function weekStart(dateStr) {
  const dow = (new Date(dateStr + 'T00:00:00Z').getUTCDay() + 6) % 7; // Dushanba = 0
  return addDays(dateStr, -dow);
}
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const fmt = (n) => Math.round(n).toLocaleString('ru-RU').replace(/ /g, ' ');
const uzDate = (s) => s.split('-').reverse().join('.');

// ---------- Hisobot ----------
function summary(userId, from, to) {
  const rows = q.txRange.all(userId, from, to);
  const cats = new Map(q.allCats.all(userId).map((c) => [c.id, c]));
  let expense = 0, income = 0;
  const byCat = new Map();
  for (const t of rows) {
    if (t.type === 'expense') {
      expense += t.amount;
      byCat.set(t.category_id, (byCat.get(t.category_id) || 0) + t.amount);
    } else income += t.amount;
  }
  const top = [...byCat.entries()].sort((a, b) => b[1] - a[1]).map(([id, sum]) => ({ cat: cats.get(id) || { name: 'Boshqa', emoji: '📦' }, sum }));
  return { expense, income, count: rows.length, top };
}

function reportText(userId, kind) {
  const today = todayStr();
  const u = q.getUser.get(userId);
  let from = today, title = 'Bugungi hisobot', label = uzDate(today);
  if (kind === 'week') { from = weekStart(today); title = 'Haftalik hisobot'; label = `${uzDate(from)} – ${uzDate(today)}`; }
  if (kind === 'month') { from = today.slice(0, 8) + '01'; title = 'Oylik hisobot'; label = `${uzDate(from)} – ${uzDate(today)}`; }
  const s = summary(userId, from, today);
  const lines = [`📊 <b>${title}</b>`, `<i>${label}</i>`, ''];
  if (!s.count) {
    lines.push('Bu davrda hali hech narsa kiritilmagan.');
  } else {
    lines.push(`💸 Xarajat: <b>${fmt(s.expense)} so'm</b>`);
    lines.push(`💰 Daromad: <b>${fmt(s.income)} so'm</b>`);
    const bal = s.income - s.expense;
    lines.push(`${bal >= 0 ? '🟢' : '🔴'} Balans: <b>${bal >= 0 ? '+' : '−'}${fmt(Math.abs(bal))} so'm</b>`);
    if (s.top.length) {
      lines.push('', '<b>Kategoriyalar bo\'yicha:</b>');
      for (const { cat, sum } of s.top.slice(0, 8)) {
        const pct = s.expense ? Math.round((sum / s.expense) * 100) : 0;
        lines.push(`${cat.emoji || '•'} ${escapeHtml(cat.name)} — ${fmt(sum)} (${pct}%)`);
      }
    }
  }
  if (u && u.monthly_budget > 0) {
    const m = summary(userId, today.slice(0, 8) + '01', today);
    const left = u.monthly_budget - m.expense;
    const pct = Math.round((m.expense / u.monthly_budget) * 100);
    lines.push('', `🎯 Oylik byudjet: ${fmt(m.expense)} / ${fmt(u.monthly_budget)} (${pct}%)`);
    lines.push(left >= 0 ? `Qoldi: <b>${fmt(left)} so'm</b>` : `⚠️ Byudjetdan <b>${fmt(-left)} so'm</b> oshib ketdi`);
  }
  return lines.join('\n');
}
const escapeHtml = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);

// ---------- Telegram initData tekshiruvi ----------
function verifyInitData(initData) {
  if (!initData || !BOT_TOKEN) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return null;
  params.delete('hash');
  const dataCheck = [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(BOT_TOKEN).digest();
  const calc = crypto.createHmac('sha256', secret).update(dataCheck).digest('hex');
  if (calc.length !== hash.length || !crypto.timingSafeEqual(Buffer.from(calc), Buffer.from(hash))) return null;
  const authDate = Number(params.get('auth_date') || 0);
  if (Date.now() / 1000 - authDate > 7 * 24 * 3600) return null; // 7 kundan eski bo'lsa rad etiladi
  try { return JSON.parse(params.get('user')); } catch { return null; }
}

// ---------- HTTP server ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    let file = path.normalize(path.join(__dirname, 'public', url.pathname === '/' ? 'index.html' : url.pathname));
    if (!file.startsWith(path.join(__dirname, 'public')) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      file = path.join(__dirname, 'public', 'index.html');
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  } catch (e) {
    console.error(e);
    send(res, 500, { error: 'Server xatosi' });
  }
});

function send(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, X-Init-Data', 'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS' });
  res.end(JSON.stringify(body));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > 1e5) req.destroy(); });
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch { reject(new Error('JSON noto\'g\'ri')); } });
    req.on('error', reject);
  });
}

function validTx(b, userId) {
  const type = b.type === 'income' ? 'income' : 'expense';
  const amount = Math.round(Number(b.amount));
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e13) return { error: "Summa noto'g'ri" };
  const cat = q.cat.get(Number(b.category_id), userId);
  if (!cat) return { error: 'Kategoriya topilmadi' };
  const date = isDate(b.date) ? b.date : todayStr();
  const note = String(b.note || '').slice(0, 200).trim();
  return { type, amount, category_id: cat.id, note, date };
}

async function handleApi(req, res, url) {
  if (req.method === 'OPTIONS') return send(res, 204, {});
  let tgUser = verifyInitData(req.headers['x-init-data']);
  if (!tgUser && DEV_MODE) tgUser = { id: 1, first_name: 'Test' };
  if (!tgUser) return send(res, 401, { error: "Ilovani Telegram ichidan oching" });
  const user = ensureUser(tgUser);
  const uid = user.id;
  const p = url.pathname;
  const m = p.match(/^\/api\/(transactions|categories)\/(\d+)$/);

  if (req.method === 'GET' && p === '/api/bootstrap') {
    return send(res, 200, { user: q.getUser.get(uid), categories: q.cats.all(uid), today: todayStr() });
  }
  if (req.method === 'GET' && p === '/api/transactions') {
    const from = isDate(url.searchParams.get('from')) ? url.searchParams.get('from') : '0000-01-01';
    const to = isDate(url.searchParams.get('to')) ? url.searchParams.get('to') : '9999-12-31';
    return send(res, 200, { transactions: q.txRange.all(uid, from, to), categories: q.allCats.all(uid) });
  }
  if (req.method === 'POST' && p === '/api/transactions') {
    const t = validTx(await readBody(req), uid);
    if (t.error) return send(res, 400, t);
    const r = q.insertTx.run(uid, t.type, t.amount, t.category_id, t.note, t.date);
    return send(res, 200, { transaction: q.tx.get(Number(r.lastInsertRowid), uid) });
  }
  if (m && m[1] === 'transactions') {
    const id = Number(m[2]);
    if (!q.tx.get(id, uid)) return send(res, 404, { error: 'Topilmadi' });
    if (req.method === 'DELETE') { q.deleteTx.run(id, uid); return send(res, 200, { ok: true }); }
    if (req.method === 'PUT') {
      const t = validTx(await readBody(req), uid);
      if (t.error) return send(res, 400, t);
      q.updateTx.run(t.type, t.amount, t.category_id, t.note, t.date, id, uid);
      return send(res, 200, { transaction: q.tx.get(id, uid) });
    }
  }
  if (req.method === 'POST' && p === '/api/categories') {
    const b = await readBody(req);
    const name = String(b.name || '').trim().slice(0, 40);
    if (!name) return send(res, 400, { error: 'Nom kiriting' });
    const type = b.type === 'income' ? 'income' : 'expense';
    const r = q.insertCat.run(uid, type, name, String(b.emoji || '📌').slice(0, 8), String(b.color || '#64748B').slice(0, 9), 100);
    return send(res, 200, { category: q.cat.get(Number(r.lastInsertRowid), uid) });
  }
  if (m && m[1] === 'categories') {
    const id = Number(m[2]);
    const c = q.cat.get(id, uid);
    if (!c) return send(res, 404, { error: 'Topilmadi' });
    if (req.method === 'PUT') {
      const b = await readBody(req);
      const name = String(b.name ?? c.name).trim().slice(0, 40) || c.name;
      db.prepare('UPDATE categories SET name = ?, emoji = ?, color = ? WHERE id = ? AND user_id = ?')
        .run(name, String(b.emoji ?? c.emoji).slice(0, 8), String(b.color ?? c.color).slice(0, 9), id, uid);
      return send(res, 200, { category: q.cat.get(id, uid) });
    }
    if (req.method === 'DELETE') {
      // Ishlatilgan kategoriya o'chirilmaydi, faqat yashiriladi — eski yozuvlar statistikada qoladi
      if (q.catUsed.get(id, uid).n > 0) db.prepare('UPDATE categories SET archived = 1 WHERE id = ? AND user_id = ?').run(id, uid);
      else db.prepare('DELETE FROM categories WHERE id = ? AND user_id = ?').run(id, uid);
      return send(res, 200, { ok: true });
    }
  }
  if (req.method === 'PUT' && p === '/api/settings') {
    const b = await readBody(req);
    const daily = b.daily_report ? 1 : 0;
    const hour = Math.min(23, Math.max(0, Math.round(Number(b.report_hour ?? user.report_hour))));
    const budget = Math.max(0, Math.round(Number(b.monthly_budget ?? user.monthly_budget) || 0));
    db.prepare('UPDATE users SET daily_report = ?, report_hour = ?, monthly_budget = ? WHERE id = ?').run(daily, hour, budget, uid);
    return send(res, 200, { user: q.getUser.get(uid) });
  }
  if (req.method === 'POST' && p === '/api/report') {
    const b = await readBody(req);
    const kind = ['today', 'week', 'month'].includes(b.kind) ? b.kind : 'today';
    await tg('sendMessage', { chat_id: uid, text: reportText(uid, kind), parse_mode: 'HTML' });
    return send(res, 200, { ok: true });
  }
  if (req.method === 'POST' && p === '/api/export') {
    await sendCsv(uid);
    return send(res, 200, { ok: true });
  }
  return send(res, 404, { error: 'Topilmadi' });
}

// ---------- Telegram bot ----------
async function tg(method, body) {
  if (!BOT_TOKEN) return null;
  try {
    const r = await fetch(`${TG}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json();
    if (!j.ok) console.error(`[tg] ${method}:`, j.description);
    return j.result;
  } catch (e) {
    console.error(`[tg] ${method}:`, e.message);
    return null;
  }
}

async function sendCsv(uid) {
  const cats = new Map(q.allCats.all(uid).map((c) => [c.id, c]));
  const rows = q.txRange.all(uid, '0000-01-01', '9999-12-31');
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = '﻿' + ['Sana;Turi;Kategoriya;Summa;Izoh']
    .concat(rows.map((t) => [t.date, t.type === 'expense' ? 'Xarajat' : 'Daromad', cats.get(t.category_id)?.name || '', t.amount, t.note].map(esc).join(';')))
    .join('\n');
  const form = new FormData();
  form.append('chat_id', String(uid));
  form.append('caption', `📁 Barcha yozuvlar (${rows.length} ta). Excel'da ochish mumkin.`);
  form.append('document', new Blob([csv], { type: 'text/csv' }), `xarajatlar_${todayStr()}.csv`);
  await fetch(`${TG}/sendDocument`, { method: 'POST', body: form });
}

const openAppKeyboard = () => (WEBAPP_URL ? { inline_keyboard: [[{ text: '📊 Ilovani ochish', web_app: { url: WEBAPP_URL } }]] } : undefined);

const HELP = [
  '<b>Daily Finance Report Bot</b> 💼',
  '',
  'Xarajatlarni ilova orqali yoki shu yerda tez yozib kiritishingiz mumkin:',
  '<code>25000 ovqat</code> — xarajat (kategoriya nomi bilan)',
  '<code>15k taksi</code> — 15 000 so\'m',
  '<code>+5000000 ish haqi</code> — daromad',
  '',
  '/bugun — bugungi hisobot',
  '/hafta — shu hafta',
  '/oy — shu oy',
  '/hisobot — kunlik avtomatik hisobotni yoqish/o\'chirish',
  '/excel — barcha yozuvlarni fayl qilib olish',
].join('\n');

function parseQuick(text) {
  const m = text.trim().match(/^(\+)?\s*(\d[\d\s.,]*)\s*(k|ming|mln|m)?\b\s*(.*)$/i);
  if (!m) return null;
  let n = Number(m[2].replace(/[\s.,]/g, ''));
  const mult = (m[3] || '').toLowerCase();
  if (mult === 'k' || mult === 'ming') n *= 1000;
  if (mult === 'mln' || mult === 'm') n *= 1e6;
  if (!n) return null;
  return { type: m[1] ? 'income' : 'expense', amount: n, rest: m[4].trim() };
}

function matchCategory(uid, type, rest) {
  const cats = q.cats.all(uid).filter((c) => c.type === type);
  const low = rest.toLowerCase().replace(/[ʻʼ‘’`]/g, "'");
  const words = low.split(/\s+/).filter(Boolean);
  let best = null;
  for (const c of cats) {
    const name = c.name.toLowerCase();
    if (low.startsWith(name)) return { cat: c, note: rest.slice(c.name.length).trim() };
    if (words[0] && words[0].length >= 3 && name.startsWith(words[0].slice(0, 4))) best = best || c;
  }
  // Oddiy kalit so'zlar
  const hints = { 'Oziq-ovqat': /ovqat|non|go'sht|bozor|kafe|tushlik|nonushta|kechki|market|supermarket/, Transport: /taksi|taxi|benzin|metro|avtobus|yandex|yo'l/, Kommunal: /svet|gaz|suv|kommunal/, 'Aloqa va internet': /internet|telefon|aloqa|paynet/ };
  if (!best) for (const c of cats) if (hints[c.name] && hints[c.name].test(low)) { best = c; break; }
  best = best || cats.find((c) => c.name === 'Boshqa') || cats[0];
  return { cat: best, note: rest };
}

async function onMessage(msg) {
  const uid = msg.from.id;
  ensureUser(msg.from);
  const text = (msg.text || '').trim();
  const cmd = text.split(/[\s@]/)[0].toLowerCase();

  if (cmd === '/start') {
    return tg('sendMessage', {
      chat_id: uid, parse_mode: 'HTML', reply_markup: openAppKeyboard(),
      text: `Assalomu alaykum, ${escapeHtml(msg.from.first_name || '')}! 👋\n\nBu bot kunlik xarajat va daromadlaringizni yuritadi, har kuni kechqurun hisobot yuboradi.\n\n` + HELP.split('\n').slice(2).join('\n'),
    });
  }
  if (cmd === '/help' || cmd === '/yordam') return tg('sendMessage', { chat_id: uid, text: HELP, parse_mode: 'HTML', reply_markup: openAppKeyboard() });
  if (cmd === '/bugun' || cmd === '/today') return tg('sendMessage', { chat_id: uid, text: reportText(uid, 'today'), parse_mode: 'HTML', reply_markup: openAppKeyboard() });
  if (cmd === '/hafta' || cmd === '/week') return tg('sendMessage', { chat_id: uid, text: reportText(uid, 'week'), parse_mode: 'HTML', reply_markup: openAppKeyboard() });
  if (cmd === '/oy' || cmd === '/month') return tg('sendMessage', { chat_id: uid, text: reportText(uid, 'month'), parse_mode: 'HTML', reply_markup: openAppKeyboard() });
  if (cmd === '/excel' || cmd === '/export') return sendCsv(uid);
  if (cmd === '/hisobot') {
    const u = q.getUser.get(uid);
    const v = u.daily_report ? 0 : 1;
    db.prepare('UPDATE users SET daily_report = ? WHERE id = ?').run(v, uid);
    return tg('sendMessage', { chat_id: uid, text: v ? `✅ Kunlik hisobot yoqildi — har kuni soat ${u.report_hour}:00 da keladi.` : '🔕 Kunlik hisobot o\'chirildi.' });
  }

  const quick = parseQuick(text);
  if (quick) {
    const { cat, note } = matchCategory(uid, quick.type, quick.rest);
    const r = q.insertTx.run(uid, quick.type, quick.amount, cat.id, note, todayStr());
    const id = Number(r.lastInsertRowid);
    const s = summary(uid, todayStr(), todayStr());
    return tg('sendMessage', {
      chat_id: uid, parse_mode: 'HTML',
      text: `${quick.type === 'expense' ? '💸' : '💰'} <b>${fmt(quick.amount)} so'm</b> — ${cat.emoji} ${escapeHtml(cat.name)}${note ? `\n📝 ${escapeHtml(note)}` : ''}\n\nBugun jami xarajat: ${fmt(s.expense)} so'm`,
      reply_markup: { inline_keyboard: [[{ text: '↩️ Bekor qilish', callback_data: `undo:${id}` }], ...(WEBAPP_URL ? [[{ text: '📊 Ilova', web_app: { url: WEBAPP_URL } }]] : [])] },
    });
  }
  return tg('sendMessage', { chat_id: uid, text: "Tushunmadim 🙂 Masalan: <code>25000 ovqat</code> deb yozing yoki ilovani oching.", parse_mode: 'HTML', reply_markup: openAppKeyboard() });
}

async function onCallback(cb) {
  const uid = cb.from.id;
  const [action, idStr] = String(cb.data || '').split(':');
  if (action === 'undo') {
    const ok = q.deleteTx.run(Number(idStr), uid).changes > 0;
    await tg('answerCallbackQuery', { callback_query_id: cb.id, text: ok ? "O'chirildi" : 'Allaqachon o\'chirilgan' });
    if (ok && cb.message) await tg('editMessageText', { chat_id: uid, message_id: cb.message.message_id, text: '↩️ Bekor qilindi.' });
    return;
  }
  return tg('answerCallbackQuery', { callback_query_id: cb.id });
}

let offset = 0;
async function poll() {
  while (true) {
    try {
      const r = await fetch(`${TG}/getUpdates?timeout=50&offset=${offset}&allowed_updates=${encodeURIComponent('["message","callback_query"]')}`);
      const j = await r.json();
      if (!j.ok) { console.error('[poll]', j.description); await sleep(5000); continue; }
      for (const u of j.result) {
        offset = u.update_id + 1;
        try {
          if (u.message?.from && !u.message.from.is_bot) await onMessage(u.message);
          else if (u.callback_query) await onCallback(u.callback_query);
        } catch (e) { console.error('[update]', e); }
      }
    } catch (e) { console.error('[poll]', e.message); await sleep(5000); }
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Har daqiqada: kimga kunlik hisobot vaqti kelgan bo'lsa yuboradi
async function dailyReports() {
  const today = todayStr();
  const h = hourNow();
  for (const u of q.reportUsers.all()) {
    if (u.last_report_date === today || h < u.report_hour) continue;
    q.markReported.run(today, u.id);
    try { await tg('sendMessage', { chat_id: u.id, text: reportText(u.id, 'today'), parse_mode: 'HTML', reply_markup: openAppKeyboard() }); }
    catch (e) { console.error('[report]', e.message); }
  }
}

// ---------- Ishga tushirish ----------
server.listen(PORT, async () => {
  console.log(`✅ Server: http://localhost:${PORT}  (TZ: ${TZ}${DEV_MODE ? ', DEV_MODE' : ''})`);
  if (!BOT_TOKEN) { console.log('⚠️  BOT_TOKEN yo\'q — bot ishlamaydi, faqat Mini App (DEV_MODE uchun).'); return; }
  await tg('deleteWebhook', {});
  await tg('setMyCommands', { commands: [
    { command: 'bugun', description: 'Bugungi hisobot' },
    { command: 'hafta', description: 'Haftalik hisobot' },
    { command: 'oy', description: 'Oylik hisobot' },
    { command: 'hisobot', description: 'Kunlik hisobotni yoqish/o\'chirish' },
    { command: 'excel', description: 'Yozuvlarni fayl qilib olish' },
    { command: 'yordam', description: 'Yordam' },
  ] });
  if (WEBAPP_URL) await tg('setChatMenuButton', { menu_button: { type: 'web_app', text: '📊 Hisob', web_app: { url: WEBAPP_URL } } });
  else console.log('⚠️  WEBAPP_URL yo\'q — Mini App tugmasi chiqmaydi.');
  console.log('🤖 Bot ishga tushdi');
  setInterval(dailyReports, 60_000);
  poll();
});
