// Bot xabarlari (3 til) va umumiy xabar quruvchilar: hisobot, to'lov ma'lumoti, obuna holati
import { BOT_NAME, esc, getBotUsername, num, rpc, sendDocument, sendMessage, webAppUrl } from "./common.ts";

export type Lang = "uz" | "ru" | "en";
export const asLang = (l: unknown): Lang => (["uz", "ru", "en"].includes(l as string) ? (l as Lang) : "uz");

const T: Record<Lang, Record<string, string>> = {
  uz: {
    cur: "so'm",
    ref_line: "\n\n🤝 Do'stingiz taklif qilgani uchun sinov muddati <b>{days} kun</b>.",
    ref_joined: "🎉 <b>{name}</b> sizning havolangiz orqali qo'shildi! U to'lov qilganda hisoblanadi.",
    ref_progress: "💳 Siz taklif qilgan <b>{name}</b> obuna to'ladi! Hisob: <b>{p}/{need}</b>. Yana {left} ta to'lagan do'st — va sizga <b>{days} kun</b> bepul.",
    ref_reward: "🏆 Tabriklaymiz! {need} ta do'stingiz obuna to'ladi — sizga <b>{days} kun bepul</b> qo'shildi. Obuna {date} gacha.",
    ref_info: "🤝 <b>Do'stlarni taklif qiling</b>\n\nHar <b>{need} ta</b> to'lov qilgan do'st uchun — <b>{days} kun bepul</b> obuna.\nDo'stingiz ham <b>{trial} kun</b> bepul sinov oladi (oddiy 7 kun o'rniga).\n\nTaklif qilganlar: <b>{invited}</b>, to'laganlar: <b>{paid}</b>\nKeyingi bonusgacha: <b>{prog}/{need}</b>\n\nSizning havolangiz:\n{link}",
    ref_share_btn: "📤 Do'stlarga yuborish",
    ref_share_text: "Kunlik xarajatlarimni shu bot bilan yuritaman — juda qulay! Havola orqali kirsangiz, {trial} kun bepul 👇",
    lang_set: "Til: O'zbekcha 🇺🇿",
    welcome_new:
      "Assalomu alaykum, {name}! 👋\n\n<b>{bot}</b> kunlik xarajat va daromadlaringizni yuritadi, statistikani ko'rsatadi va har kuni kechqurun hisobot yuboradi.\n\n🎁 Sizga <b>{days} kun bepul</b> sinov berildi.\n\nIlovani oching yoki shu yerga tez yozing:\n<code>25000 ovqat</code> — xarajat\n<code>15k taksi</code> — 15 000 so'm\n<code>+5mln ish haqi</code> — daromad",
    welcome_back: "Xush kelibsiz, {name}! 👋\n\n{status}",
    open_app: "📊 Ilovani ochish",
    menu_button: "Hisob",
    help:
      "<b>{bot}</b>\n\nTez kiritish:\n<code>25000 ovqat</code>, <code>15k taksi</code>, <code>+5mln ish haqi</code>\n\n/today — bugungi hisobot\n/week — shu hafta\n/month — shu oy\n/report — kunlik hisobotni yoqish/o'chirish\n/export — yozuvlarni Excel (CSV) faylda olish\n/pay — obuna va to'lov\n/ref — do'stlarni taklif qilib bepul obuna olish\n/lang — tilni o'zgartirish",
    saved: "{icon} <b>{amount}</b> — {emoji} {cat}{note}\n\nBugun jami xarajat: {total}",
    undo: "↩️ Bekor qilish",
    undone: "↩️ Bekor qilindi.",
    undo_gone: "Allaqachon o'chirilgan",
    not_understood: "Tushunmadim 🙂 Masalan: <code>25000 ovqat</code> deb yozing yoki ilovani oching.",
    st_trial: "🎁 Bepul sinov: yana <b>{days} kun</b> ({date} gacha)",
    st_paid: "✅ Obuna faol: <b>{date}</b> gacha",
    st_expired: "⛔️ Obuna muddati tugagan.",
    sub_needed: "⛔️ Obuna muddati tugagan. Ma'lumotlaringiz saqlanib turibdi — to'lov qilsangiz, hammasi qaytadi.",
    pay_info:
      "💳 <b>Obuna narxi: {price} / oy</b>\n\nKarta: <code>{card}</code>{holder}\n\n1, 3 yoki 12 oyga to'lashingiz mumkin. To'lovdan keyin <b>chek rasmini (skrinshot)</b> shu chatga yuboring — admin tekshirib, obunani yoqadi.",
    pay_not_set: "💳 To'lov ma'lumotlari hali kiritilmagan. Iltimos, admin bilan bog'laning{support}.",
    pay_btn: "💳 Obunani to'lash",
    receipt_ok: "✅ Chek qabul qilindi. Admin tekshirib, tez orada obunani yoqadi.",
    approved: "🎉 To'lov tasdiqlandi! Obuna <b>{date}</b> gacha faol. Rahmat!",
    rejected: "❌ To'lov tasdiqlanmadi. Chekni qayta yuboring yoki admin bilan bog'laning{support}.",
    remind_trial: "⏳ Bepul sinov muddati <b>24 soat ichida</b> tugaydi. Ilovadan foydalanishni davom ettirish uchun obunani to'lang.",
    remind_paid: "⏳ Obunangiz <b>24 soat ichida</b> tugaydi. Uzaytirish uchun to'lov qiling.",
    expired: "⛔️ Obuna muddati tugadi. Ma'lumotlaringiz saqlanib turibdi — to'lov qilsangiz, davom etasiz.",
    r_today: "Bugungi hisobot",
    r_week: "Haftalik hisobot",
    r_month: "Oylik hisobot",
    r_empty: "Bu davrda hali hech narsa kiritilmagan.",
    r_exp: "💸 Xarajat",
    r_inc: "💰 Daromad",
    r_bal: "Balans",
    r_cats: "Kategoriyalar bo'yicha:",
    r_budget: "🎯 Oylik byudjet",
    r_left: "Qoldi: <b>{n}</b>",
    r_over: "⚠️ Byudjetdan <b>{n}</b> oshib ketdi",
    daily_on: "✅ Kunlik hisobot yoqildi — har kuni soat {h}:00 da keladi.",
    daily_off: "🔕 Kunlik hisobot o'chirildi.",
    export_cap: "📁 Barcha yozuvlar ({n} ta). Excel'da ochish mumkin.",
    csv_head: "Sana;Turi;Kategoriya;Summa;Izoh",
    t_expense: "Xarajat",
    t_income: "Daromad",
  },
  ru: {
    cur: "сум",
    ref_line: "\n\n🤝 Вас пригласил друг, поэтому бесплатный период — <b>{days} дн.</b>",
    ref_joined: "🎉 <b>{name}</b> присоединился по вашей ссылке! Засчитается после его оплаты.",
    ref_progress: "💳 <b>{name}</b>, которого вы пригласили, оплатил подписку! Счёт: <b>{p}/{need}</b>. Ещё {left} оплативших друга — и вам <b>{days} дн.</b> бесплатно.",
    ref_reward: "🏆 Поздравляем! {need} ваших друга оплатили подписку — вам добавлено <b>{days} дн. бесплатно</b>. Подписка до {date}.",
    ref_info: "🤝 <b>Приглашайте друзей</b>\n\nЗа каждые <b>{need}</b> оплативших друга — <b>{days} дн. бесплатно</b>.\nДруг тоже получит <b>{trial} дн.</b> бесплатно (вместо обычных 7).\n\nПриглашено: <b>{invited}</b>, оплатили: <b>{paid}</b>\nДо следующего бонуса: <b>{prog}/{need}</b>\n\nВаша ссылка:\n{link}",
    ref_share_btn: "📤 Отправить друзьям",
    ref_share_text: "Веду ежедневные расходы в этом боте — очень удобно! По ссылке {trial} дней бесплатно 👇",
    lang_set: "Язык: Русский 🇷🇺",
    welcome_new:
      "Здравствуйте, {name}! 👋\n\n<b>{bot}</b> ведёт ваши ежедневные расходы и доходы, показывает статистику и каждый вечер присылает отчёт.\n\n🎁 Вам открыт <b>бесплатный период на {days} дн.</b>\n\nОткройте приложение или пишите прямо сюда:\n<code>25000 продукты</code> — расход\n<code>15k такси</code> — 15 000 сум\n<code>+5mln зарплата</code> — доход",
    welcome_back: "С возвращением, {name}! 👋\n\n{status}",
    open_app: "📊 Открыть приложение",
    menu_button: "Учёт",
    help:
      "<b>{bot}</b>\n\nБыстрый ввод:\n<code>25000 продукты</code>, <code>15k такси</code>, <code>+5mln зарплата</code>\n\n/today — отчёт за сегодня\n/week — за неделю\n/month — за месяц\n/report — вкл/выкл ежедневный отчёт\n/export — все записи в файле Excel (CSV)\n/pay — подписка и оплата\n/ref — пригласить друзей и получить подписку бесплатно\n/lang — сменить язык",
    saved: "{icon} <b>{amount}</b> — {emoji} {cat}{note}\n\nВсего расходов сегодня: {total}",
    undo: "↩️ Отменить",
    undone: "↩️ Отменено.",
    undo_gone: "Уже удалено",
    not_understood: "Не понял 🙂 Например, напишите: <code>25000 продукты</code> или откройте приложение.",
    st_trial: "🎁 Бесплатный период: ещё <b>{days} дн.</b> (до {date})",
    st_paid: "✅ Подписка активна до <b>{date}</b>",
    st_expired: "⛔️ Срок подписки истёк.",
    sub_needed: "⛔️ Срок подписки истёк. Ваши данные сохранены — после оплаты всё вернётся.",
    pay_info:
      "💳 <b>Подписка: {price} / мес.</b>\n\nКарта: <code>{card}</code>{holder}\n\nМожно оплатить на 1, 3 или 12 месяцев. После оплаты отправьте <b>фото чека (скриншот)</b> в этот чат — админ проверит и включит подписку.",
    pay_not_set: "💳 Реквизиты для оплаты ещё не указаны. Пожалуйста, свяжитесь с админом{support}.",
    pay_btn: "💳 Оплатить подписку",
    receipt_ok: "✅ Чек получен. Админ проверит и скоро включит подписку.",
    approved: "🎉 Оплата подтверждена! Подписка активна до <b>{date}</b>. Спасибо!",
    rejected: "❌ Оплата не подтверждена. Отправьте чек ещё раз или свяжитесь с админом{support}.",
    remind_trial: "⏳ Бесплатный период закончится <b>в течение 24 часов</b>. Чтобы продолжить, оплатите подписку.",
    remind_paid: "⏳ Ваша подписка закончится <b>в течение 24 часов</b>. Оплатите, чтобы продлить.",
    expired: "⛔️ Срок подписки истёк. Ваши данные сохранены — после оплаты можно продолжить.",
    r_today: "Отчёт за сегодня",
    r_week: "Отчёт за неделю",
    r_month: "Отчёт за месяц",
    r_empty: "За этот период ещё ничего не записано.",
    r_exp: "💸 Расходы",
    r_inc: "💰 Доходы",
    r_bal: "Баланс",
    r_cats: "По категориям:",
    r_budget: "🎯 Бюджет на месяц",
    r_left: "Осталось: <b>{n}</b>",
    r_over: "⚠️ Бюджет превышен на <b>{n}</b>",
    daily_on: "✅ Ежедневный отчёт включён — каждый день в {h}:00.",
    daily_off: "🔕 Ежедневный отчёт выключен.",
    export_cap: "📁 Все записи ({n} шт.). Можно открыть в Excel.",
    csv_head: "Дата;Тип;Категория;Сумма;Комментарий",
    t_expense: "Расход",
    t_income: "Доход",
  },
  en: {
    cur: "UZS",
    ref_line: "\n\n🤝 A friend invited you, so your free trial is <b>{days} days</b>.",
    ref_joined: "🎉 <b>{name}</b> joined with your link! It counts once they pay.",
    ref_progress: "💳 <b>{name}</b>, whom you invited, paid for a subscription! Count: <b>{p}/{need}</b>. {left} more paying friends and you get <b>{days} days</b> free.",
    ref_reward: "🏆 Congrats! {need} of your friends paid — <b>{days} free days</b> added. Subscription until {date}.",
    ref_info: "🤝 <b>Invite friends</b>\n\nFor every <b>{need}</b> friends who pay — <b>{days} days free</b>.\nYour friend also gets a <b>{trial}-day</b> free trial (instead of 7).\n\nInvited: <b>{invited}</b>, paid: <b>{paid}</b>\nNext bonus: <b>{prog}/{need}</b>\n\nYour link:\n{link}",
    ref_share_btn: "📤 Send to friends",
    ref_share_text: "I track my daily spending with this bot — really handy! Use the link for {trial} free days 👇",
    lang_set: "Language: English 🇬🇧",
    welcome_new:
      "Hello, {name}! 👋\n\n<b>{bot}</b> keeps track of your daily expenses and income, shows statistics and sends you a report every evening.\n\n🎁 You have a <b>{days}-day free trial</b>.\n\nOpen the app or type right here:\n<code>25000 food</code> — expense\n<code>15k taxi</code> — 15 000\n<code>+5mln salary</code> — income",
    welcome_back: "Welcome back, {name}! 👋\n\n{status}",
    open_app: "📊 Open app",
    menu_button: "Finance",
    help:
      "<b>{bot}</b>\n\nQuick entry:\n<code>25000 food</code>, <code>15k taxi</code>, <code>+5mln salary</code>\n\n/today — today's report\n/week — this week\n/month — this month\n/report — turn the daily report on/off\n/export — all records as an Excel (CSV) file\n/pay — subscription and payment\n/ref — invite friends, get free days\n/lang — change language",
    saved: "{icon} <b>{amount}</b> — {emoji} {cat}{note}\n\nSpent today: {total}",
    undo: "↩️ Undo",
    undone: "↩️ Undone.",
    undo_gone: "Already deleted",
    not_understood: "I didn't get that 🙂 Try <code>25000 food</code> or open the app.",
    st_trial: "🎁 Free trial: <b>{days} more days</b> (until {date})",
    st_paid: "✅ Subscription active until <b>{date}</b>",
    st_expired: "⛔️ Your subscription has expired.",
    sub_needed: "⛔️ Your subscription has expired. Your data is kept — pay to continue.",
    pay_info:
      "💳 <b>Subscription: {price} / month</b>\n\nCard: <code>{card}</code>{holder}\n\nYou can pay for 1, 3 or 12 months. After paying, send a <b>photo of the receipt (screenshot)</b> to this chat — the admin will check it and turn on your subscription.",
    pay_not_set: "💳 Payment details haven't been set yet. Please contact the admin{support}.",
    pay_btn: "💳 Pay for subscription",
    receipt_ok: "✅ Receipt received. The admin will check it and turn on your subscription soon.",
    approved: "🎉 Payment confirmed! Subscription active until <b>{date}</b>. Thank you!",
    rejected: "❌ Payment was not confirmed. Send the receipt again or contact the admin{support}.",
    remind_trial: "⏳ Your free trial ends <b>within 24 hours</b>. Pay for a subscription to keep using the app.",
    remind_paid: "⏳ Your subscription ends <b>within 24 hours</b>. Pay to extend it.",
    expired: "⛔️ Your subscription has expired. Your data is kept — pay to continue.",
    r_today: "Today's report",
    r_week: "Weekly report",
    r_month: "Monthly report",
    r_empty: "Nothing recorded for this period yet.",
    r_exp: "💸 Expenses",
    r_inc: "💰 Income",
    r_bal: "Balance",
    r_cats: "By category:",
    r_budget: "🎯 Monthly budget",
    r_left: "Left: <b>{n}</b>",
    r_over: "⚠️ Over budget by <b>{n}</b>",
    daily_on: "✅ Daily report on — every day at {h}:00.",
    daily_off: "🔕 Daily report off.",
    export_cap: "📁 All records ({n}). Opens in Excel.",
    csv_head: "Date;Type;Category;Amount;Note",
    t_expense: "Expense",
    t_income: "Income",
  },
};

export function t(lang: Lang, key: string, vars: Record<string, string | number> = {}) {
  let s = T[lang]?.[key] ?? T.uz[key] ?? key;
  for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}
export const money = (n: number | string, lang: Lang) => `${num(n)} ${T[lang].cur}`;
export const dmy = (iso: string) => {
  const d = String(iso).slice(0, 10).split("-");
  return `${d[2]}.${d[1]}.${d[0]}`;
};

export const langKeyboard = (ref?: number | null) => ({
  inline_keyboard: [[
    { text: "🇺🇿 O'zbekcha", callback_data: `lang:uz${ref ? ":" + ref : ""}` },
    { text: "🇷🇺 Русский", callback_data: `lang:ru${ref ? ":" + ref : ""}` },
    { text: "🇬🇧 English", callback_data: `lang:en${ref ? ":" + ref : ""}` },
  ]],
});
export const LANG_KEYBOARD = langKeyboard();
export const LANG_PROMPT = "🇺🇿 Tilni tanlang\n🇷🇺 Выберите язык\n🇬🇧 Choose a language";

export function appKeyboard(lang: Lang, withPay = false) {
  const rows: unknown[][] = [];
  const url = webAppUrl(lang);
  if (url) rows.push([{ text: t(lang, "open_app"), web_app: { url } }]);
  if (withPay) rows.push([{ text: t(lang, "pay_btn"), callback_data: "pay" }]);
  return rows.length ? { inline_keyboard: rows } : undefined;
}

// deno-lint-ignore no-explicit-any
export function statusLine(user: any): string {
  const lang = asLang(user.lang);
  const s = user.sub;
  if (s.kind === "paid") return t(lang, "st_paid", { date: dmy(s.until) });
  if (s.kind === "trial") return t(lang, "st_trial", { days: s.days_left, date: dmy(s.until) });
  return t(lang, "st_expired");
}

// deno-lint-ignore no-explicit-any
export function payInfoText(lang: Lang, settings: any): string {
  const support = settings.support ? ` (@${String(settings.support).replace(/^@/, "")})` : "";
  if (!settings.card_number) return t(lang, "pay_not_set", { support: esc(support) });
  return t(lang, "pay_info", {
    price: money(settings.price, lang),
    card: esc(settings.card_number),
    holder: settings.card_holder ? `\n👤 ${esc(settings.card_holder)}` : "",
  });
}

export async function sendPayInfo(chatId: number, lang: Lang) {
  const settings = await rpc("fx_public_settings");
  return sendMessage(chatId, payInfoText(lang, settings));
}

// Hisobot matni: kind = today / week / month
export async function reportText(tgId: number, kind: string): Promise<string | null> {
  // deno-lint-ignore no-explicit-any
  const r: any = await rpc("fx_report", { p_tg_id: tgId, p_kind: kind });
  if (!r) return null;
  const lang = asLang(r.lang);
  const title = t(lang, kind === "week" ? "r_week" : kind === "month" ? "r_month" : "r_today");
  const range = r.from === r.to ? dmy(r.to) : `${dmy(r.from)} – ${dmy(r.to)}`;
  const lines = [`📊 <b>${title}</b>`, `<i>${range}</i>`, ""];
  if (!r.count) {
    lines.push(t(lang, "r_empty"));
  } else {
    const bal = Number(r.income) - Number(r.expense);
    lines.push(`${t(lang, "r_exp")}: <b>${money(r.expense, lang)}</b>`);
    lines.push(`${t(lang, "r_inc")}: <b>${money(r.income, lang)}</b>`);
    lines.push(`${bal >= 0 ? "🟢" : "🔴"} ${t(lang, "r_bal")}: <b>${bal >= 0 ? "+" : "−"}${money(Math.abs(bal), lang)}</b>`);
    if (r.top?.length) {
      lines.push("", `<b>${t(lang, "r_cats")}</b>`);
      for (const c of r.top.slice(0, 8)) {
        const pct = Number(r.expense) ? Math.round((Number(c.sum) / Number(r.expense)) * 100) : 0;
        lines.push(`${c.emoji} ${esc(c.name)} — ${num(c.sum)} (${pct}%)`);
      }
    }
  }
  if (Number(r.budget) > 0) {
    const left = Number(r.budget) - Number(r.month_expense);
    const pct = Math.round((Number(r.month_expense) / Number(r.budget)) * 100);
    lines.push("", `${t(lang, "r_budget")}: ${num(r.month_expense)} / ${num(r.budget)} (${pct}%)`);
    lines.push(left >= 0 ? t(lang, "r_left", { n: money(left, lang) }) : t(lang, "r_over", { n: money(-left, lang) }));
  }
  return lines.join("\n");
}

export const botName = () => esc(BOT_NAME);

export async function sendExport(tgId: number, lang: Lang) {
  // deno-lint-ignore no-explicit-any
  const rows: any[] = await rpc("fx_export", { p_tg_id: tgId });
  const q = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const csv = "﻿" + [t(lang, "csv_head")]
    .concat(rows.map((r) => [r.date, t(lang, r.type === "income" ? "t_income" : "t_expense"), r.category, r.amount, r.note].map(q).join(";")))
    .join("\n");
  const today = new Date().toISOString().slice(0, 10);
  return sendDocument(tgId, `finance_${today}.csv`, csv, t(lang, "export_cap", { n: rows.length }));
}


// ---------- Referal ----------
export async function refLink(tgId: number) {
  const u = await getBotUsername();
  return u ? `https://t.me/${u}?start=ref_${tgId}` : "";
}
export async function refInfo(tgId: number) {
  // deno-lint-ignore no-explicit-any
  const r: any = await rpc("fx_ref_info", { p_tg_id: tgId });
  return { ...r, link: await refLink(tgId), app_link: (await getBotUsername()) ? `https://t.me/${await getBotUsername()}?startapp=ref_${tgId}` : "" };
}
export function shareUrl(link: string, lang: Lang, trial: number) {
  return `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(t(lang, "ref_share_text", { trial }))}`;
}
export async function sendRefInfo(tgId: number, lang: Lang) {
  const r = await refInfo(tgId);
  return sendMessage(tgId, t(lang, "ref_info", { ...r, prog: Number(r.paid) % Number(r.need), link: r.link }), {
    reply_markup: r.link ? { inline_keyboard: [[{ text: t(lang, "ref_share_btn"), url: shareUrl(r.link, lang, r.trial) }]] } : undefined,
  });
}
// To'lov tasdiqlanganda taklif qilganga xabar
// deno-lint-ignore no-explicit-any
export async function notifyRef(ref: any) {
  if (!ref) return;
  const lang = asLang(ref.lang);
  const name = esc(ref.friend || "—");
  if (ref.rewarded) {
    await sendMessage(ref.tg_id, t(lang, "ref_reward", { need: ref.need, days: ref.days, date: dmy(ref.user?.sub?.until ?? "") }), { reply_markup: appKeyboard(lang) });
  } else {
    const p = Number(ref.paid) % Number(ref.need);
    await sendMessage(ref.tg_id, t(lang, "ref_progress", { name, p, need: ref.need, left: Number(ref.need) - p, days: ref.days }));
  }
}
// Yangi do'st havola orqali qo'shilganda
// deno-lint-ignore no-explicit-any
export async function notifyJoined(user: any) {
  if (!user?.referred_by) return;
  const ref = await rpc("fx_get_user", { p_tg_id: user.referred_by });
  if (ref) await sendMessage(ref.tg_id, t(asLang(ref.lang), "ref_joined", { name: esc(user.first_name || "—") }));
}
