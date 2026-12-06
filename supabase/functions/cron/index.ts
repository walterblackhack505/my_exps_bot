// Har 15 daqiqada Supabase cron chaqiradi (supabase/cron.sql):
// kunlik hisobotlar, "obuna ertaga tugaydi" eslatmasi, "obuna tugadi" xabari
import { json, sendMessage } from "../_shared/common.ts";
import { rpc } from "../_shared/common.ts";
import { appKeyboard, asLang, payInfoText, reportText, t } from "../_shared/texts.ts";

const CRON_SECRET = Deno.env.get("CRON_SECRET") ?? "";

// deno-lint-ignore no-explicit-any
type Any = any;

Deno.serve(async (req) => {
  if (!CRON_SECRET || req.headers.get("x-cron-secret") !== CRON_SECRET) return new Response("forbidden", { status: 403 });

  const due: Any = await rpc("fx_cron_due");
  const settings = await rpc("fx_public_settings");
  let sent = 0;

  for (const u of due.reports) {
    const txt = await reportText(u.tg_id, "today");
    if (txt && (await sendMessage(u.tg_id, txt, { reply_markup: appKeyboard(asLang(u.lang)) }))?.ok) sent++;
  }
  for (const u of due.remind) {
    const lang = asLang(u.lang);
    await sendMessage(u.tg_id, t(lang, u.paid ? "remind_paid" : "remind_trial") + "\n\n" + payInfoText(lang, settings), {
      reply_markup: appKeyboard(lang),
    });
    sent++;
  }
  for (const u of due.expired) {
    const lang = asLang(u.lang);
    await sendMessage(u.tg_id, t(lang, "expired") + "\n\n" + payInfoText(lang, settings), { reply_markup: appKeyboard(lang) });
    sent++;
  }
  return json({ reports: due.reports.length, remind: due.remind.length, expired: due.expired.length, sent });
});
