# 💼 Daily Finance Report Bot — obunali Telegram bot + Mini App

Kunlik xarajat va daromadlarni yuritish uchun Telegram bot. Foydalanuvchi 7 kun bepul ishlatadi, keyin oylik obuna to'laydi (kartaga, admin chekni qo'lda tasdiqlaydi). Server kerak emas: hammasi GitHub Pages + Supabase'da, bepul.

| Fayl | Nima |
|---|---|
| `index.html` | Mini App: kiritish, statistika, kategoriyalar, sozlamalar, to'lov oynasi, 👑 admin panel |
| `config.js` | Supabase manzili va ochiq kaliti |
| `privacy.html` | Maxfiylik siyosati (3 tilda) — Telegram talab qiladi |
| `supabase/schema.sql` | Baza: jadvallar, obuna mantig'i, xavfsizlik |
| `supabase/cron.sql` | Har 15 daqiqalik jadval: kunlik hisobot va obuna eslatmalari |
| `supabase/functions/api` | Mini App so'rovlari |
| `supabase/functions/bot-webhook` | Bot: buyruqlar, tez kiritish, cheklar, admin tasdig'i |
| `supabase/functions/cron` | Kunlik hisobot, "obuna ertaga tugaydi", "obuna tugadi" xabarlari |

**Qanday ishlaydi:**
1. Foydalanuvchi botga `/start` yozadi → tilni tanlaydi (🇺🇿 / 🇷🇺 / 🇬🇧) → **7 kun bepul sinov** boshlanadi.
2. Mini App'da yoki botda (`25000 ovqat`, `15k taksi`, `+5mln ish haqi`) xarajat kiritadi, statistikani ko'radi, har kuni kechqurun hisobot oladi.
3. Sinov tugashidan 24 soat oldin bot eslatadi. Tugagach Mini App yopiladi va **to'lov oynasi** chiqadi: narx, karta raqamingiz, "To'ladim — chekni yuborish" tugmasi.
4. Foydalanuvchi kartaga pul o'tkazib, **chek rasmini botga** yuboradi → chek sizga (adminga) **✅ 1 oy / ✅ 3 oy / ✅ 12 oy / ❌ Rad etish** tugmalari bilan keladi.
5. Tugmani bosasiz → obuna uzayadi, foydalanuvchiga "To'lov tasdiqlandi" xabari boradi. Ma'lumotlari hech qachon o'chmaydi.

> `config.js` bo'sh bo'lsa, `index.html` **DEMO rejimida** ochiladi. Ko'rish uchun: `?demo=admin&tab=admin` (admin panel), `?demo=expired` (to'lov oynasi), `?lang=ru` (til).

---

## O'rnatish (taxminan 30–40 daqiqa)

### 1. GitHub Pages — Mini App'ni joylash
1. Repo → *Settings → Pages → Source: Deploy from a branch → `main` / `(root)`* → **Save**.
2. 1–2 daqiqadan keyin sayt ochiladi: `https://walterblackhack505.github.io/my_exps_bot/`

### 2. Telegram bot
1. [@BotFather](https://t.me/BotFather) → `/newbot` → nom: `Daily Finance Report`, username masalan `my_exps_bot`.
2. Bergan **tokenni** saqlab qo'ying (hech kimga, hatto chatga ham yubormang).

### 3. Supabase — baza
1. [supabase.com](https://supabase.com) → **New project** (region: Frankfurt yoki eng yaqini).
2. *SQL Editor → New query* → `supabase/schema.sql` ichidagini to'liq qo'ying → **Run**.
3. *Project Settings → API Keys* dan ikki qiymatni `config.js` ga yozing:
   - `SUPABASE_URL` — `https://xxxx.supabase.co`
   - `SUPABASE_ANON_KEY` — **anon public** (yoki **publishable**) kalit.
   ⚠️ `service_role` / `secret` kalitni hech qachon `config.js` ga qo'ymang!
4. `config.js` ni GitHub'ga yuklang (commit).

### 4. Server funksiyalari
Kompyuteringizda yoki Codespaces'da, repo papkasida:

```bash
npx supabase login
npx supabase link --project-ref XXXX        # XXXX = https://XXXX.supabase.co dagi qism

npx supabase secrets set \
  TELEGRAM_BOT_TOKEN="123456:ABC..." \
  WEBAPP_URL="https://walterblackhack505.github.io/my_exps_bot/" \
  WEBHOOK_SECRET="istalgan-uzun-maxfiy-soz-1" \
  CRON_SECRET="istalgan-uzun-maxfiy-soz-2" \
  BOT_NAME="Daily Finance"

npx supabase functions deploy api         --no-verify-jwt
npx supabase functions deploy bot-webhook --no-verify-jwt
npx supabase functions deploy cron        --no-verify-jwt
```

### 5. Botni serverga ulash (webhook)
Brauzerda oching (o'z qiymatlaringiz bilan):
```
https://api.telegram.org/bot<TOKEN>/setWebhook?url=https://XXXX.supabase.co/functions/v1/bot-webhook&secret_token=<WEBHOOK_SECRET>
```
`"ok":true` chiqsa tayyor.

### 6. O'zingizni admin qilish
1. Botga `/start` yozing, tilni tanlang, so'ng `/id` yozing — bot ID'ingizni yuboradi.
2. ```bash
   npx supabase secrets set ADMIN_IDS="123456789"
   ```
   Bir nechta admin bo'lsa vergul bilan: `"123456789,987654321"`. Cheklar hamma adminga boradi.
3. Endi Mini App'da pastki menyuda **👑 Admin** chiqadi (yoki botda `/admin`).
4. **👑 Admin → ⚙️ Sozlama**: **karta raqami**, karta egasi, narx (standart 20 000 so'm), sinov kunlari, yordam username'ini kiriting → **Saqlash**.

### 7. Kunlik hisobot jadvali
`supabase/cron.sql` ichidagi `XXXX` va `CRON_SECRET` ni o'zingiznikiga almashtiring → *SQL Editor* da **Run**.

### 8. Maxfiylik siyosati
Telegram pullik botlardan maxfiylik siyosatini talab qiladi. Havola: `https://walterblackhack505.github.io/my_exps_bot/privacy.html` — uni BotFather'da bot sozlamalariga va bot tavsifiga qo'shing.

✅ Tayyor! Boshqa akkauntdan botga kirib sinab ko'ring.

---

## Kundalik ish
- **Cheklar:** chek kelganda botda tugmani bosing. Yoki Mini App → 👑 Admin → 🧾 To'lov.
- **Qo'lda obuna berish** (do'stlarga, reklama uchun): 👑 Admin → 👥 Mijozlar → *+30 kun* / *+7 kun* / *Boshqa…* (manfiy son — muddatni qisqartiradi).
- **Statistika:** tushum (shu oy / jami / oylar bo'yicha), foydalanuvchilar, to'lagan / sinovda / tugagan, konversiya.
- **Xabar tarqatish:** 👑 Admin → 📣 Xabar. Hammaga yoki faqat to'laganlarga / sinovdagilarga / obunasi tugaganlarga. Avval *Sinov — o'zimga*. Haftasiga 1–2 tadan oshirmang.
- **Narxni o'zgartirish:** 👑 Admin → ⚙️ Sozlama. Keyingi to'lovlardan amal qiladi.

## Bot buyruqlari
`/start`, `/today` (`/bugun`), `/week` (`/hafta`), `/month` (`/oy`), `/report` — kunlik hisobotni yoqish/o'chirish, `/export` — Excel (CSV), `/pay` — obuna holati va to'lov, `/lang`, `/help`, `/id`, `/admin` (faqat admin).

## Xavfsizlik
- Har bir so'rov Telegram imzosi (`initData`) bilan tekshiriladi. Har kim faqat o'z yozuvlarini ko'radi.
- Jadvallarni ochiq kalit bilan o'qib bo'lmaydi — ma'lumotga faqat server funksiyalari kiradi.
- Admin panel faqat `ADMIN_IDS` dagi Telegram akkauntlarga ochiladi.
- Bir chekni ikki admin bir vaqtda tasdiqlasa ham, obuna ikki marta qo'shilmaydi.

## ⚠️ To'lov usuli haqida
Telegram qoidalariga ko'ra, bot ichida raqamli xizmatlar uchun to'lov Telegram Stars orqali qabul qilinishi kerak. Kartaga to'g'ridan-to'g'ri to'lov qabul qilish bu qoidaga zid, va Telegram botni cheklashi mumkin. Bu usul egasi tomonidan ongli tanlangan. Keyin Stars'ga o'tish kerak bo'lsa, to'lov qismini almashtirish mumkin — qolgan hamma narsa o'zgarmaydi.
