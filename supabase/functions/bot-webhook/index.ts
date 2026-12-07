// Telegram bot (webhook)
// /start -> til tanlash -> 7 kun bepul sinov -> "Ilovani ochish"
// Tez kiritish: "25000 ovqat", "15k taksi", "+5mln ish haqi"
// Chek rasmi -> adminlarga tasdiqlash tugmalari bilan boradi
import { ADMIN_IDS, esc, isAdmin, num, parseRef, rpc, sendMessage, tgApi, webAppUrl } from "../_shared/common.ts";
import {
  appKeyboard, asLang, botName, dmy, LANG_KEYBOARD, LANG_PROMPT, langKeyboard, type Lang, money, notifyJoined, notifyRef, payInfoText, reportText, sendRefInfo,
  sendExport, sendPayInfo, statusLine, t,
} from "../_shared/texts.ts";

const WEBHOOK_SECRET = Deno.env.get("WEBHOOK_SECRET") ?? "";

// deno-lint-ignore no-explicit-any
type Any = any;

// ---------- Tez kiritishni tahlil qilish ----------
export function parseQuick(text: string) {
  const m = text.trim().match(/^(\+)?\s*(\d[\d\s.,]*)\s*(k|к|ming|тыс|mln|млн|m|м)?(?=\s|$)\s*(.*)$/i);
  if (!m) return null;
  let n = Number(m[2].replace(/[\s.,]/g, ""));
  const mult = (m[3] || "").toLowerCase();
  if (["k", "к", "ming", "тыс"].includes(mult)) n *= 1000;
  if (["mln", "млн", "m", "м"].includes(mult)) n *= 1e6;
  if (!n || n > 1e13) return null;
  return { type: m[1] ? "income" : "expense", amount: n, rest: m[4].trim() };
}

const HINTS: Array<[number, RegExp]> = [
  // standart kategoriyalar tartibi (sort): 0 ovqat, 1 transport, 3 kommunal, 4 aloqa, 6 sog'liq
  [0, /ovqat|non|go'sht|bozor|kafe|tushlik|nonushta|kechki|market|korzinka|makro|продукт|еда|кафе|обед|food|lunch|dinner|grocer|cafe/],
  [1, /taksi|taxi|такси|benzin|бензин|metro|метро|avtobus|автобус|yandex|yo'l|gas|fuel|bus/],
  [3, /svet|gaz|suv|kommunal|свет|газ|вода|коммунал|electric|water|utilit/],
  [4, /internet|интернет|telefon|телефон|aloqa|связь|phone|mobile/],
  [6, /dori|apteka|аптека|лекарств|doctor|shifokor|врач|pharm|medic/],
];

function matchCategory(cats: Any[], type: string, rest: string) {
  const list = cats.filter((c) => c.type === type && !c.archived);
  const low = rest.toLowerCase().replace(/[ʻʼ‘’`]/g, "'");
  for (const c of list) {
    const name = String(c.name).toLowerCase();
    if (low.startsWith(name)) return { cat: c, note: rest.slice(c.name.length).trim() };
  }
  const first = low.split(/\s+/)[0] ?? "";
  if (first.length >= 3) {
    const c = list.find((c) => String(c.name).toLowerCase().startsWith(first.slice(0, 4)));
    if (c) return { cat: c, note: rest };
  }
  if (type === "expense") {
    for (const [sort, re] of HINTS) {
      if (re.test(low)) {
        const c = list.find((c) => c.sort === sort);
        if (c) return { cat: c, note: rest };
      }
    }
  }
  // "Boshqa" — standart ro'yxatda har bir turning oxirgisi
  const other = [...list].filter((c) => c.sort < 100).sort((a, b) => b.sort - a.sort)[0] ?? list[0];
  return { cat: other, note: rest };
}

async function setMenu(chatId: number, lang: Lang) {
  const url = webAppUrl(lang);
  if (url) {
    await tgApi("setChatMenuButton", { chat_id: chatId, menu_button: { type: "web_app", text: t(lang, "menu_button"), web_app: { url } } });
  }
}

const canUse = (u: Any) => u?.sub?.active || isAdmin(u?.tg_id);

async function needSub(chatId: number, lang: Lang) {
  const settings = await rpc("fx_public_settings");
  return sendMessage(chatId, t(lang, "sub_needed") + "\n\n" + payInfoText(lang, settings), { reply_markup: appKeyboard(lang) });
}

// ---------- Admin: chek xabari ----------
function adminCaption(pay: Any, user: Any, settings: Any, decision = "") {
  const name = esc(user.first_name || "—") + (user.username ? ` @${esc(user.username)}` : "");
  return [
    `🧾 <b>To'lov #${pay.id}</b>`,
    `👤 ${name} (<code>${user.tg_id}</code>)`,
    `📌 ${statusLine({ ...user, lang: "uz" })}`,
    `💵 Narx: ${num(settings.price)} so'm / oy`,
    decision ? `\n${decision}` : "\nChekdagi summaga qarab muddatni tanlang:",
  ].join("\n");
}
const ADMIN_PAY_KB = (id: number) => ({
  inline_keyboard: [
    [{ text: "✅ 1 oy", callback_data: `pay:ok:${id}:1` }, { text: "✅ 3 oy", callback_data: `pay:ok:${id}:3` }, { text: "✅ 12 oy", callback_data: `pay:ok:${id}:12` }],
    [{ text: "❌ Rad etish", callback_data: `pay:no:${id}` }],
  ],
});

async function onReceipt(msg: Any, user: Any) {
  const lang = asLang(user.lang);
  const fileId = msg.photo ? msg.photo[msg.photo.length - 1].file_id : msg.document?.file_id;
  const pay = await rpc("fx_payment_create", { p_tg_id: user.tg_id, p_file_id: fileId, p_file_type: msg.photo ? "photo" : "document" });
  const settings = await rpc("fx_public_settings");
  const sent: Any[] = [];
  for (const admin of ADMIN_IDS) {
    const r = await tgApi("copyMessage", {
      chat_id: admin, from_chat_id: msg.chat.id, message_id: msg.message_id,
      caption: adminCaption(pay, user, settings), parse_mode: "HTML", reply_markup: ADMIN_PAY_KB(pay.id),
    });
    if (r?.ok) sent.push({ chat_id: admin, message_id: r.result.message_id });
  }
  if (!sent.length) console.error("Chek hech bir adminga yetmadi — ADMIN_IDS ni tekshiring va admin botga /start bosganini tekshiring");
  await rpc("fx_payment_set_msgs", { p_id: pay.id, p_msgs: sent });
  return sendMessage(msg.chat.id, t(lang, "receipt_ok"));
}

async function onPayDecision(cq: Any, parts: string[]) {
  if (!isAdmin(cq.from.id)) return tgApi("answerCallbackQuery", { callback_query_id: cq.id, text: "⛔️" });
  const id = Number(parts[2]);
  const months = parts[1] === "ok" ? Number(parts[3] || 1) : 0;
  const res = await rpc("fx_payment_decide", { p_id: id, p_admin: cq.from.id, p_months: months });
  if (res.already) {
    return tgApi("answerCallbackQuery", { callback_query_id: cq.id, text: "Bu to'lov allaqachon ko'rib chiqilgan", show_alert: true });
  }
  await tgApi("answerCallbackQuery", { callback_query_id: cq.id, text: months ? "✅ Tasdiqlandi" : "❌ Rad etildi" });
  const u = res.user;
  const lang = asLang(u.lang);
  const settings = await rpc("fx_public_settings");
  const who = esc(cq.from.first_name || "admin");
  const decision = months
    ? `✅ <b>Tasdiqlandi: ${months} oy</b> (${who})\nObuna ${dmy(u.sub.until)} gacha`
    : `❌ <b>Rad etildi</b> (${who})`;
  const full = await rpc("fx_payment_get", { p_id: id });
  for (const m of full?.admin_msgs ?? []) {
    await tgApi("editMessageCaption", { chat_id: m.chat_id, message_id: m.message_id, caption: adminCaption(res.payment, u, settings, decision), parse_mode: "HTML" });
  }
  const support = settings.support ? ` (@${String(settings.support).replace(/^@/, "")})` : "";
  await sendMessage(u.tg_id, months ? t(lang, "approved", { date: dmy(u.sub.until) }) : t(lang, "rejected", { support: esc(support) }), {
    reply_markup: appKeyboard(lang),
  });
  await notifyRef(res.ref);
}

// ---------- Callback tugmalar ----------
async function onCallback(cq: Any) {
  const data = String(cq.data || "");
  const chatId = cq.message?.chat?.id ?? cq.from.id;
  const parts = data.split(":");

  if (parts[0] === "lang") {
    const lang = asLang(parts[1]);
    const before = await rpc("fx_get_user", { p_tg_id: cq.from.id });
    const u = await rpc("fx_ensure_user", {
      p_tg_id: cq.from.id, p_first_name: cq.from.first_name ?? null, p_username: cq.from.username ?? null, p_lang: lang, p_tz: null,
      p_ref: !before && parts[2] ? Number(parts[2]) : null,
    });
    if (!before) await notifyJoined(u);
    await tgApi("answerCallbackQuery", { callback_query_id: cq.id });
    if (cq.message) await tgApi("editMessageText", { chat_id: chatId, message_id: cq.message.message_id, text: t(lang, "lang_set") });
    await setMenu(chatId, lang);
    const settings = await rpc("fx_public_settings");
    const text = before
      ? t(lang, "welcome_back", { name: esc(u.first_name || ""), status: statusLine(u) })
      : t(lang, "welcome_new", { name: esc(u.first_name || ""), bot: botName(), days: u.referred_by ? u.sub.days_left : settings.trial_days }) +
        (u.referred_by ? t(lang, "ref_line", { days: u.sub.days_left }) : "");
    return sendMessage(chatId, text, { reply_markup: appKeyboard(lang, !u.sub.active) });
  }
  if (parts[0] === "pay" && parts.length > 1) return onPayDecision(cq, parts);
  if (data === "pay") {
    const u = await rpc("fx_get_user", { p_tg_id: cq.from.id });
    await tgApi("answerCallbackQuery", { callback_query_id: cq.id });
    return sendPayInfo(chatId, asLang(u?.lang));
  }
  if (parts[0] === "undo") {
    const u = await rpc("fx_get_user", { p_tg_id: cq.from.id });
    const lang = asLang(u?.lang);
    const ok = await rpc("fx_tx_delete", { p_tg_id: cq.from.id, p_id: Number(parts[1]) });
    await tgApi("answerCallbackQuery", { callback_query_id: cq.id, text: ok ? t(lang, "undone") : t(lang, "undo_gone") });
    if (ok && cq.message) await tgApi("editMessageText", { chat_id: chatId, message_id: cq.message.message_id, text: t(lang, "undone") });
    return;
  }
  return tgApi("answerCallbackQuery", { callback_query_id: cq.id });
}

// ---------- Xabarlar ----------
async function onMessage(msg: Any) {
  if (msg.chat?.type !== "private" || msg.from?.is_bot) return;
  const chatId = msg.chat.id;
  const text = String(msg.text || "").trim();
  const cmd = text.startsWith("/") ? text.split(/[\s@]/)[0].toLowerCase() : "";

  let user = await rpc("fx_get_user", { p_tg_id: msg.from.id });
  if (!user) {
    // /start ref_123 — taklif havolasi; ref til tanlash tugmasiga qo'shib yuboriladi
    const ref = cmd === "/start" ? parseRef(text.split(/\s+/)[1]) : null;
    return sendMessage(chatId, LANG_PROMPT, { reply_markup: langKeyboard(ref && ref !== msg.from.id ? ref : null) });
  }
  if (cmd === "/lang" || cmd === "/til") {
    return sendMessage(chatId, LANG_PROMPT, { reply_markup: LANG_KEYBOARD });
  }
  user = await rpc("fx_ensure_user", { p_tg_id: msg.from.id, p_first_name: msg.from.first_name ?? null, p_username: msg.from.username ?? null, p_lang: null, p_tz: null });
  const lang = asLang(user.lang);

  if (cmd === "/start") {
    await setMenu(chatId, lang);
    return sendMessage(chatId, t(lang, "welcome_back", { name: esc(user.first_name || ""), status: statusLine(user) }), {
      reply_markup: appKeyboard(lang, !user.sub.active),
    });
  }
  if (cmd === "/help" || cmd === "/yordam") return sendMessage(chatId, t(lang, "help", { bot: botName() }), { reply_markup: appKeyboard(lang) });
  if (cmd === "/id") return sendMessage(chatId, `<code>${chatId}</code>`);
  if (["/ref", "/referal", "/invite", "/taklif"].includes(cmd)) return sendRefInfo(chatId, lang);
  if (["/pay", "/obuna", "/tolov"].includes(cmd)) {
    return sendMessage(chatId, statusLine(user) + "\n\n" + payInfoText(lang, await rpc("fx_public_settings")));
  }
  if (cmd === "/admin" && isAdmin(msg.from.id)) {
    const s = await rpc("fx_admin_stats");
    const url = webAppUrl("uz", "&tab=admin");
    return sendMessage(chatId, [
      "👑 <b>Admin</b>",
      `👥 Foydalanuvchilar: <b>${s.users}</b> (7 kunda +${s.new_7d})`,
      `✅ To'lagan: <b>${s.paid}</b>   🎁 Sinovda: <b>${s.trial}</b>   ⛔️ Tugagan: <b>${s.expired}</b>`,
      `🧾 Kutilayotgan to'lovlar: <b>${s.pending}</b>`,
      `💵 Shu oy: <b>${num(s.revenue_month)} so'm</b>   Jami: ${num(s.revenue_total)} so'm`,
    ].join("\n"), { reply_markup: url ? { inline_keyboard: [[{ text: "👑 Admin panel", web_app: { url } }]] } : undefined });
  }

  // Chek (rasm yoki fayl)
  if (msg.photo || msg.document) return onReceipt(msg, user);

  // Qolgan hamma narsa obuna talab qiladi
  if (!canUse(user)) return needSub(chatId, lang);

  const reports: Record<string, string> = { "/today": "today", "/bugun": "today", "/week": "week", "/hafta": "week", "/month": "month", "/oy": "month" };
  if (reports[cmd]) {
    const txt = await reportText(user.tg_id, reports[cmd]);
    return sendMessage(chatId, txt ?? "—", { reply_markup: appKeyboard(lang) });
  }
  if (cmd === "/report" || cmd === "/hisobot") {
    const u = await rpc("fx_user_settings_save", { p_tg_id: user.tg_id, p: { daily_report: !user.daily_report } });
    return sendMessage(chatId, u.daily_report ? t(lang, "daily_on", { h: u.report_hour }) : t(lang, "daily_off"));
  }
  if (cmd === "/export" || cmd === "/excel") return sendExport(user.tg_id, lang);
  if (cmd) return sendMessage(chatId, t(lang, "help", { bot: botName() }), { reply_markup: appKeyboard(lang) });

  const quick = parseQuick(text);
  if (!quick) return sendMessage(chatId, t(lang, "not_understood"), { reply_markup: appKeyboard(lang) });
  const cats = await rpc("fx_categories", { p_tg_id: user.tg_id });
  const { cat, note } = matchCategory(cats, quick.type, quick.rest);
  const tx = await rpc("fx_tx_save", { p_tg_id: user.tg_id, p: { type: quick.type, amount: quick.amount, category_id: cat.id, note } });
  const rep = await rpc("fx_report", { p_tg_id: user.tg_id, p_kind: "today" });
  return sendMessage(chatId, t(lang, "saved", {
    icon: quick.type === "expense" ? "💸" : "💰",
    amount: money(quick.amount, lang),
    emoji: cat.emoji,
    cat: esc(cat.name),
    note: note ? `\n📝 ${esc(note)}` : "",
    total: money(rep.expense, lang),
  }), {
    reply_markup: { inline_keyboard: [[{ text: t(lang, "undo"), callback_data: `undo:${tx.id}` }], ...(appKeyboard(lang)?.inline_keyboard ?? [])] },
  });
}

Deno.serve(async (req) => {
  if (WEBHOOK_SECRET && req.headers.get("x-telegram-bot-api-secret-token") !== WEBHOOK_SECRET) {
    return new Response("forbidden", { status: 403 });
  }
  const update = await req.json().catch(() => ({}));
  try {
    if (update.callback_query) await onCallback(update.callback_query);
    else if (update.message) await onMessage(update.message);
  } catch (e) {
    console.error("update xatosi", e);
  }
  // Telegram'ga har doim 200 qaytaramiz, aks holda u xabarni qayta-qayta yuboradi
  return new Response("ok");
});
