-- =============================================================
-- Kunlik hisobot va obuna eslatmalari uchun jadval (har 15 daqiqada)
-- 1) Quyidagi ikki qiymatni o'zingiznikiga almashtiring:
--      XXXX          — Supabase loyiha ID'si (https://XXXX.supabase.co)
--      CRON_SECRET   — `supabase secrets set CRON_SECRET=...` da yozgan maxfiy so'zingiz
-- 2) Supabase > SQL Editor da Run qiling.
-- =============================================================
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule('finance-bot-cron') where exists (select 1 from cron.job where jobname = 'finance-bot-cron');

select cron.schedule(
  'finance-bot-cron',
  '*/15 * * * *',
  $$
  select net.http_post(
    url     := 'https://XXXX.supabase.co/functions/v1/cron',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', 'CRON_SECRET'),
    body    := '{}'::jsonb
  );
  $$
);
