# 💼 Daily Finance Report Bot

Kunlik xarajat va daromadlarni yuritish uchun Telegram bot + Mini App.

**Hech qanday npm paket kerak emas** — faqat Node.js 22.13+ (ichidagi SQLite ishlatiladi).

## Imkoniyatlar

**Mini App**
- 🏠 Asosiy: bugungi xarajat, oylik jami, kunlik o'rtacha, oylik byudjet progressi, so'nggi yozuvlar
- ➕ Tez kiritish: summa, kategoriya, izoh, sana (o'tgan kunlarni ham kiritsa bo'ladi), xarajat/daromad
- 📊 Statistika: Kun / Hafta / Oy / Yil / Hammasi, oldingi davrlarga o'tish, kategoriyalar diagrammasi, kunlik dinamika, o'tgan davr bilan solishtirish, kategoriya bo'yicha filtr
- 🗂 Kategoriyalar: qo'shish, emoji va rang tanlash, tahrirlash, o'chirish
- ⚙️ Sozlamalar: oylik byudjet, kunlik hisobot vaqti, CSV (Excel) eksport

**Bot**
- Chatda tez yozish: `25000 ovqat`, `15k taksi`, `+5mln ish haqi` (kategoriyani o'zi topadi, "↩️ Bekor qilish" tugmasi bor)
- `/bugun`, `/hafta`, `/oy` — hisobotlar
- Har kuni belgilangan soatda avtomatik kunlik hisobot
- `/excel` — barcha yozuvlarni CSV fayl qilib yuboradi

## Ishga tushirish

1. **@BotFather** da `/newbot` → tokenni oling.
2. `.env.example` ni `.env` ga nusxalang va to'ldiring:
   - `BOT_TOKEN` — token
   - `WEBAPP_URL` — server turgan **HTTPS** manzil (Telegram faqat HTTPS qabul qiladi)
3. `npm start`

Bot ishga tushganda menyu tugmasi ("📊 Hisob") va buyruqlar ro'yxatini o'zi o'rnatadi.

### Brauzerda sinash (Telegramsiz)
```
npm run dev
```
→ http://localhost:3000 (test foydalanuvchi bilan ochiladi)

### Qayerga joylash
- **VPS** (eng yaxshisi): `npm start` + nginx/Caddy orqali HTTPS, `pm2` bilan doimiy ishlatish.
- **Render / Railway**: Node servis sifatida; `data/` papka uchun **doimiy disk (persistent volume)** ulang, aks holda qayta ishga tushganda ma'lumot o'chadi.
- **GitHub Codespaces**: faqat sinov uchun — port 3000 ni *Public* qiling va shu manzilni `WEBAPP_URL` ga yozing.

## Xavfsizlik
- Har bir so'rov Telegram `initData` imzosi bilan tekshiriladi — har kim faqat o'z ma'lumotini ko'radi.
- Serverda `DEV_MODE=0` bo'lishi shart.
- Ma'lumotlar `data/finance.db` faylida — vaqti-vaqti bilan nusxa (backup) oling.

## Tuzilma
```
server.js          — API + bot + kunlik hisobot rejalashtiruvchisi
public/index.html  — Mini App (bitta fayl)
data/finance.db    — SQLite baza (avtomatik yaratiladi)
```
