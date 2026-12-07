// Mini App uchun API. Har so'rov Telegram initData imzosi bilan tekshiriladi.
// Body: { action: "...", ...ma'lumot }
import { cors, DbError, esc, isAdmin, json, parseRef, rpc, sendMessage, tgApi, verifyInitData } from "../_shared/common.ts";
import { appKeyboard, asLang, botName, LANG_KEYBOARD, LANG_PROMPT, notifyJoined, notifyRef, refInfo, reportText, sendExport, sendPayInfo, t } from "../_shared/texts.ts";

// deno-lint-ignore no-explicit-any
type Any = any;

// Obunasiz ham ishlaydigan amallar
const FREE = new Set(["bootstrap", "pay_intent", "settings_save", "ref_info"]);

const MSG: Record<string, string> = {
  bad_amount: "bad_amount",
  bad_category: "bad_category",
  bad_name: "bad_name",
  not_found: "not_found",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method" }, 405);

  const tgUser = await verifyInitData(req.headers.get("x-init-data") ?? "");
  if (!tgUser) return json({ error: "auth" }, 401);
  const b: Any = await req.json().catch(() => ({}));
  const action = String(b.action || "");
  const uid = tgUser.id;
  const admin = isAdmin(uid);

  try {
    // Foydalanuvchini yaratamiz/yangilaymiz (Mini App birinchi ochilganda ham ishlaydi)
    const known = await rpc("fx_get_user", { p_tg_id: uid });
    const user = await rpc("fx_ensure_user", {
      p_tg_id: uid,
      p_first_name: tgUser.first_name ?? null,
      p_username: tgUser.username ?? null,
      p_lang: known ? null : (b.lang ?? (["ru", "en"].includes(tgUser.language_code ?? "") ? tgUser.language_code : "uz")),
      p_tz: typeof b.tz === "string" ? b.tz : null,
      p_ref: known ? null : parseRef(tgUser._start),
    });
    if (!known) await notifyJoined(user);
    const lang = asLang(user.lang);

    if (!FREE.has(action) && !action.startsWith("admin_") && !user.sub.active && !admin) {
      return json({ error: "subscription", user }, 402);
    }
    if (action.startsWith("admin_") && !admin) return json({ error: "forbidden" }, 403);

    switch (action) {
      case "bootstrap": {
        const data = await rpc("fx_bootstrap", { p_tg_id: uid });
        // Mini App orqali birinchi marta kirgan bo'lsa (botda /start bosmasdan), botda salomlashamiz
        if (!known) {
          await sendMessage(uid, t(lang, "welcome_new", { name: esc(user.first_name || ""), bot: botName(), days: user.referred_by ? user.sub.days_left : data.settings.trial_days }) +
            (user.referred_by ? t(lang, "ref_line", { days: user.sub.days_left }) : ""));
          await sendMessage(uid, LANG_PROMPT, { reply_markup: LANG_KEYBOARD });
        }
        if (!user.sub.active && !admin) {
          data.transactions = [];
        }
        const s = data.settings;
        return json({ ...data, is_admin: admin, ref: await refInfo(uid).catch((e) => { console.error('refInfo', e); return null; }), settings: { price: s.price, card_number: s.card_number, card_holder: s.card_holder, support: s.support, trial_days: s.trial_days, ref_need: s.ref_need, ref_days: s.ref_days, ref_trial_days: s.ref_trial_days } });
      }
      case "tx_save":
        return json({ transaction: await rpc("fx_tx_save", { p_tg_id: uid, p: b.tx ?? {} }) });
      case "tx_delete":
        return json({ ok: await rpc("fx_tx_delete", { p_tg_id: uid, p_id: Number(b.id) }) });
      case "cat_save":
        return json({ category: await rpc("fx_cat_save", { p_tg_id: uid, p: b.category ?? {} }) });
      case "cat_delete":
        await rpc("fx_cat_delete", { p_tg_id: uid, p_id: Number(b.id) });
        return json({ categories: await rpc("fx_categories", { p_tg_id: uid }) });
      case "settings_save": {
        const u = await rpc("fx_user_settings_save", { p_tg_id: uid, p: b.settings ?? {} });
        if (b.settings?.lang && b.settings.lang !== lang) {
          const nl = asLang(u.lang);
          const url = appKeyboard(nl)?.inline_keyboard?.[0]?.[0] as Any;
          if (url) await tgApi("setChatMenuButton", { chat_id: uid, menu_button: { type: "web_app", text: t(nl, "menu_button"), web_app: url.web_app } });
        }
        return json({ user: u });
      }
      case "report_send": {
        const kind = ["today", "week", "month"].includes(b.kind) ? b.kind : "today";
        await sendMessage(uid, (await reportText(uid, kind)) ?? "—", { reply_markup: appKeyboard(lang) });
        return json({ ok: true });
      }
      case "export_send":
        await sendExport(uid, lang);
        return json({ ok: true });
      case "ref_info":
        return json({ ref: await refInfo(uid) });
      case "pay_intent":
        await sendPayInfo(uid, lang);
        return json({ ok: true });

      // ---------- Admin ----------
      case "admin_stats":
        return json({ stats: await rpc("fx_admin_stats"), settings: await rpc("fx_public_settings") });
      case "admin_users":
        return json({ users: await rpc("fx_admin_users", { p_search: String(b.search ?? ""), p_filter: String(b.filter ?? "all") }) });
      case "admin_payments":
        return json({ payments: await rpc("fx_admin_payments", { p_status: String(b.status ?? "pending") }) });
      case "admin_grant": {
        const u = await rpc("fx_admin_grant", { p_tg_id: Number(b.tg_id), p_days: Number(b.days) });
        if (Number(b.days) > 0 && b.notify !== false) {
          const l = asLang(u.lang);
          await sendMessage(u.tg_id, t(l, "approved", { date: String(u.sub.until).slice(0, 10).split("-").reverse().join(".") }), { reply_markup: appKeyboard(l) });
        }
        return json({ user: u });
      }
      case "admin_pay_decide": {
        // Mini App'dan tasdiqlash: bot orqali tasdiqlash bilan bir xil natija
        const res = await rpc("fx_payment_decide", { p_id: Number(b.id), p_admin: uid, p_months: Number(b.months) || 0 });
        if (!res.already) {
          const u = res.user;
          const l = asLang(u.lang);
          const settings = await rpc("fx_public_settings");
          const support = settings.support ? ` (@${String(settings.support).replace(/^@/, "")})` : "";
          const date = String(u.sub.until).slice(0, 10).split("-").reverse().join(".");
          await sendMessage(u.tg_id, Number(b.months) ? t(l, "approved", { date }) : t(l, "rejected", { support }), { reply_markup: appKeyboard(l) });
          await notifyRef(res.ref);
          const full = await rpc("fx_payment_get", { p_id: Number(b.id) });
          for (const m of full?.admin_msgs ?? []) {
            await tgApi("editMessageReplyMarkup", { chat_id: m.chat_id, message_id: m.message_id, reply_markup: { inline_keyboard: [] } });
            await tgApi("sendMessage", { chat_id: m.chat_id, reply_to_message_id: m.message_id, text: Number(b.months) ? `✅ Tasdiqlandi: ${b.months} oy (Mini App)` : "❌ Rad etildi (Mini App)" });
          }
        }
        return json(res);
      }
      case "admin_settings_save":
        return json({ settings: await rpc("fx_admin_settings_save", { p: b.settings ?? {} }) });
      case "admin_broadcast": {
        const text = String(b.text ?? "").trim().slice(0, 3500);
        if (!text) return json({ error: "empty" }, 400);
        if (b.test) {
          await sendMessage(uid, text);
          return json({ sent: 1, failed: 0 });
        }
        const targets: Any[] = await rpc("fx_admin_broadcast_targets", { p_filter: String(b.filter ?? "all") });
        let sent = 0, failed = 0;
        for (const tg of targets) {
          const r = await sendMessage(tg.tg_id, text, { reply_markup: appKeyboard(asLang(tg.lang)) });
          r?.ok ? sent++ : failed++;
          await new Promise((res) => setTimeout(res, 40)); // Telegram limiti: ~30 xabar/soniya
        }
        return json({ sent, failed });
      }
    }
    return json({ error: "unknown_action" }, 400);
  } catch (e) {
    if (e instanceof DbError) {
      const key = Object.keys(MSG).find((k) => e.message.includes(k));
      console.error(action, e.message);
      return json({ error: key ?? "db", detail: key ? undefined : e.message.slice(0, 160) }, key ? 400 : 500);
    }
    console.error(action, e);
    return json({ error: "server" }, 500);
  }
});
