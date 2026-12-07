// Umumiy yordamchilar: sozlamalar, baza, Telegram initData tekshiruvi, bot API
import { createClient } from "jsr:@supabase/supabase-js@2";

export const BOT_TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "";
export const WEBAPP_URL = (Deno.env.get("WEBAPP_URL") ?? "").trim();
export const BOT_NAME = Deno.env.get("BOT_NAME") ?? "Daily Finance";
// Adminlar Telegram ID'lari, vergul bilan: "123456789,987654321"
export const ADMIN_IDS = (Deno.env.get("ADMIN_IDS") ?? "").split(",").map((s) => Number(s.trim())).filter(Boolean);
export const isAdmin = (id: number | string) => ADMIN_IDS.includes(Number(id));

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-init-data",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

// ---------- Baza: barcha so'rovlar schema.sql dagi fx_* funksiyalari orqali ----------
let client: ReturnType<typeof createClient> | null = null;
function db() {
  client ??= createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
  return client;
}

export class DbError extends Error {}

// deno-lint-ignore no-explicit-any
export async function rpc<T = any>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await db().rpc(fn, args);
  if (error) throw new DbError(error.message);
  return data as T;
}

// ---------- Telegram initData tekshiruvi ----------
const enc = new TextEncoder();
async function hmac(key: BufferSource, data: string) {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return await crypto.subtle.sign("HMAC", k, enc.encode(data));
}
const toHex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

export interface TgUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  language_code?: string;
  _start?: string | null; // Mini App startapp parametri (masalan ref_123)
}

export async function verifyInitData(initData: string, maxAgeSec = 7 * 86400): Promise<TgUser | null> {
  if (!initData || !BOT_TOKEN) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) return null;
  params.delete("hash");
  const dataCheckString = [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join("\n");
  const secret = await hmac(enc.encode("WebAppData"), BOT_TOKEN);
  const calc = toHex(await hmac(secret, dataCheckString));
  if (calc !== hash) return null;
  const authDate = Number(params.get("auth_date") ?? 0);
  if (!authDate || Date.now() / 1000 - authDate > maxAgeSec) return null;
  try {
    const u = JSON.parse(params.get("user") ?? "null");
    if (u) u._start = params.get("start_param");
    return u;
  } catch {
    return null;
  }
}

// ---------- Bot API ----------
// deno-lint-ignore no-explicit-any
export async function tgApi(method: string, body: Record<string, unknown>): Promise<any> {
  if (!BOT_TOKEN) return null;
  try {
    const r = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const d = await r.json();
    if (!d.ok) console.error(method, d.description);
    return d;
  } catch (e) {
    console.error(method, e);
    return null;
  }
}

export async function sendMessage(chatId: number | string, text: string, extra: Record<string, unknown> = {}) {
  const r = await tgApi("sendMessage", { chat_id: chatId, text, parse_mode: "HTML", disable_web_page_preview: true, ...extra });
  // Foydalanuvchi botni bloklagan bo'lsa, belgilab qo'yamiz (keyin xabar yuborilmaydi)
  if (r && !r.ok && r.error_code === 403) await rpc("fx_set_blocked", { p_tg_id: Number(chatId), p_blocked: true }).catch(() => {});
  return r;
}

export async function sendDocument(chatId: number, fileName: string, content: string, caption: string) {
  const form = new FormData();
  form.append("chat_id", String(chatId));
  form.append("caption", caption);
  form.append("document", new Blob([content], { type: "text/csv" }), fileName);
  const r = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendDocument`, { method: "POST", body: form });
  return await r.json().catch(() => null);
}

export const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const num = (n: number | string) => Math.round(Number(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");

// Bot username (getMe orqali, bir marta olinadi)
let botUsername = Deno.env.get("BOT_USERNAME") ?? "";
export async function getBotUsername(): Promise<string> {
  if (!botUsername) {
    const r = await tgApi("getMe", {});
    botUsername = r?.result?.username ?? "";
  }
  return botUsername;
}
// "ref_123" -> 123
export const parseRef = (s: unknown) => {
  const m = String(s ?? "").match(/^ref_?(\d{3,15})$/);
  return m ? Number(m[1]) : null;
};

export function webAppUrl(lang: string, extra = "") {
  if (!WEBAPP_URL) return "";
  return WEBAPP_URL + (WEBAPP_URL.includes("?") ? "&" : "?") + "lang=" + lang + extra;
}
