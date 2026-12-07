-- =============================================================
-- Daily Finance Report Bot — Supabase baza
-- Supabase > SQL Editor > New query > shu faylni to'liq qo'ying > Run
-- Qayta ishga tushirish xavfsiz (ma'lumot o'chmaydi).
--
-- Barcha ma'lumotga faqat server funksiyalari (Edge Functions, service_role)
-- orqali kiriladi. Ochiq (anon) kalit bilan jadvallarni o'qib bo'lmaydi.
-- =============================================================

create table if not exists app_users (
  tg_id            bigint primary key,
  first_name       text,
  username         text,
  lang             text not null default 'uz' check (lang in ('uz','ru','en')),
  tz               text not null default 'Asia/Tashkent',
  daily_report     boolean not null default true,
  report_hour      int not null default 21 check (report_hour between 0 and 23),
  monthly_budget   bigint not null default 0 check (monthly_budget >= 0),
  trial_until      timestamptz,
  paid_until       timestamptz,
  last_report_date date,
  remind_for       timestamptz,   -- qaysi tugash sanasi uchun "ertaga tugaydi" eslatmasi yuborilgan
  expired_for      timestamptz,   -- qaysi tugash sanasi uchun "tugadi" xabari yuborilgan
  bot_blocked      boolean not null default false,
  created_at       timestamptz not null default now(),
  last_seen        timestamptz not null default now()
);

create table if not exists categories (
  id        bigserial primary key,
  tg_id     bigint not null references app_users(tg_id) on delete cascade,
  type      text not null check (type in ('expense','income')),
  name      text not null,
  emoji     text not null default '📌',
  color     text not null default '#7A90A8',
  archived  boolean not null default false,
  sort      int not null default 100
);
create index if not exists categories_user on categories(tg_id);

create table if not exists transactions (
  id          bigserial primary key,
  tg_id       bigint not null references app_users(tg_id) on delete cascade,
  type        text not null check (type in ('expense','income')),
  amount      bigint not null check (amount > 0),
  category_id bigint references categories(id) on delete set null,
  note        text not null default '',
  date        date not null,
  created_at  timestamptz not null default now()
);
create index if not exists transactions_user_date on transactions(tg_id, date desc);

create table if not exists payments (
  id          bigserial primary key,
  tg_id       bigint not null references app_users(tg_id) on delete cascade,
  file_id     text,
  file_type   text,                     -- photo / document
  months      int,
  amount      bigint,
  status      text not null default 'pending' check (status in ('pending','approved','rejected')),
  admin_msgs  jsonb not null default '[]',  -- [{chat_id, message_id}] — adminlarga yuborilgan chek xabarlari
  created_at  timestamptz not null default now(),
  decided_at  timestamptz,
  decided_by  bigint
);
create index if not exists payments_status on payments(status, created_at desc);

-- Referal (do'stni taklif qilish)
alter table app_users add column if not exists referred_by bigint;
alter table app_users add column if not exists ref_rewarded boolean not null default false; -- bu foydalanuvchining birinchi to'lovi taklif qilganga hisoblanganmi
create index if not exists app_users_referred_by on app_users(referred_by);

create table if not exists settings (
  key   text primary key,
  value jsonb not null
);
insert into settings(key, value) values
  ('price', '20000'),               -- oylik narx, so'm
  ('trial_days', '7'),
  ('card_number', '""'),            -- admin paneldan kiritiladi
  ('card_holder', '""'),
  ('support', '""'),                -- yordam uchun Telegram username
  ('ref_need', '3'),                -- nechta to'lagan do'st uchun bonus beriladi
  ('ref_days', '30'),               -- taklif qilganga bonus, kun
  ('ref_trial_days', '10')          -- havola orqali kelgan do'stning sinov muddati, kun
on conflict (key) do nothing;

-- Jadvallarni ochiq kalitdan yopamiz (RLS yoqilgan, siyosat yo'q = hech kim o'qiy olmaydi)
alter table app_users    enable row level security;
alter table categories   enable row level security;
alter table transactions enable row level security;
alter table payments     enable row level security;
alter table settings     enable row level security;

-- =============================================================
-- Yordamchi funksiyalar
-- =============================================================
create or replace function fx_setting(p_key text) returns jsonb
language sql stable security definer set search_path = public as $$
  select value from settings where key = p_key
$$;

create or replace function fx_local_today(p_tz text) returns date
language sql stable as $$
  select (now() at time zone coalesce(nullif(p_tz,''), 'Asia/Tashkent'))::date
$$;

-- Obuna holati
create or replace function fx_sub(u app_users) returns jsonb
language sql stable as $$
  select jsonb_build_object(
    'active', greatest(u.trial_until, u.paid_until) > now(),
    'until',  greatest(u.trial_until, u.paid_until),
    'kind',   case when u.paid_until > now() then 'paid'
                   when u.trial_until > now() then 'trial'
                   else 'expired' end,
    'days_left', greatest(0, ceil(extract(epoch from (greatest(u.trial_until, u.paid_until) - now())) / 86400))::int
  )
$$;

create or replace function fx_user_json(u app_users) returns jsonb
language sql stable as $$
  select to_jsonb(u) - 'remind_for' - 'expired_for' || jsonb_build_object('sub', fx_sub(u), 'today', fx_local_today(u.tz))
$$;

-- =============================================================
-- Foydalanuvchi
-- =============================================================
-- Yangi bo'lsa: yaratadi, sinov muddatini beradi, standart kategoriyalarni tanlangan tilda qo'shadi
drop function if exists fx_ensure_user(bigint, text, text, text, text);
create or replace function fx_ensure_user(p_tg_id bigint, p_first_name text default null, p_username text default null,
                                          p_lang text default null, p_tz text default null, p_ref bigint default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  u app_users;
  l text := case when p_lang in ('uz','ru','en') then p_lang else 'uz' end;
  tzv text := null;
  cats jsonb;
  c jsonb;
  i int := 0;
  v_ref bigint := null;
begin
  -- Vaqt mintaqasi to'g'riligini tekshiramiz
  if p_tz is not null and exists (select 1 from pg_timezone_names where name = p_tz) then tzv := p_tz; end if;

  select * into u from app_users where tg_id = p_tg_id;
  if not found then
    -- Taklif qilgan odam mavjud bo'lsa va o'zi bo'lmasa — referal sifatida yozamiz
    if p_ref is not null and p_ref <> p_tg_id and exists (select 1 from app_users where tg_id = p_ref) then v_ref := p_ref; end if;
    insert into app_users(tg_id, first_name, username, lang, tz, trial_until, referred_by)
    values (p_tg_id, p_first_name, p_username, l, coalesce(tzv, 'Asia/Tashkent'),
            now() + make_interval(days => case when v_ref is not null
                                              then coalesce((fx_setting('ref_trial_days'))::int, 10)
                                              else coalesce((fx_setting('trial_days'))::int, 7) end),
            v_ref)
    returning * into u;

    cats := case l
      when 'ru' then '[["expense","Продукты","🍔","#FFC23D"],["expense","Транспорт","🚕","#2F7BFF"],["expense","Жильё","🏠","#7B61FF"],["expense","Коммуналка","💡","#00D1B2"],["expense","Связь и интернет","📱","#00E5FF"],["expense","Одежда","👕","#38BDF8"],["expense","Здоровье","💊","#FF4D4D"],["expense","Развлечения","🎉","#5B6CFF"],["expense","Образование","🎓","#4F8BFF"],["expense","Хозтовары","🛒","#B6FF3B"],["expense","Подарки","🎁","#FF8A1F"],["expense","Другое","📦","#7A90A8"],["income","Зарплата","💼","#2BFFB8"],["income","Бизнес","💰","#00FF9C"],["income","Подарок","🎁","#FF8A1F"],["income","Другое","📦","#7A90A8"]]'
      when 'en' then '[["expense","Food","🍔","#FFC23D"],["expense","Transport","🚕","#2F7BFF"],["expense","Housing","🏠","#7B61FF"],["expense","Utilities","💡","#00D1B2"],["expense","Phone & internet","📱","#00E5FF"],["expense","Clothes","👕","#38BDF8"],["expense","Health","💊","#FF4D4D"],["expense","Entertainment","🎉","#5B6CFF"],["expense","Education","🎓","#4F8BFF"],["expense","Household","🛒","#B6FF3B"],["expense","Gifts","🎁","#FF8A1F"],["expense","Other","📦","#7A90A8"],["income","Salary","💼","#2BFFB8"],["income","Business","💰","#00FF9C"],["income","Gift","🎁","#FF8A1F"],["income","Other","📦","#7A90A8"]]'
      else '[["expense","Oziq-ovqat","🍔","#FFC23D"],["expense","Transport","🚕","#2F7BFF"],["expense","Uy-joy","🏠","#7B61FF"],["expense","Kommunal","💡","#00D1B2"],["expense","Aloqa va internet","📱","#00E5FF"],["expense","Kiyim","👕","#38BDF8"],["expense","Sog''liq","💊","#FF4D4D"],["expense","Ko''ngilochar","🎉","#5B6CFF"],["expense","Ta''lim","🎓","#4F8BFF"],["expense","Xo''jalik","🛒","#B6FF3B"],["expense","Sovg''alar","🎁","#FF8A1F"],["expense","Boshqa","📦","#7A90A8"],["income","Ish haqi","💼","#2BFFB8"],["income","Biznes","💰","#00FF9C"],["income","Sovg''a","🎁","#FF8A1F"],["income","Boshqa","📦","#7A90A8"]]'
    end::jsonb;
    for c in select * from jsonb_array_elements(cats) loop
      insert into categories(tg_id, type, name, emoji, color, sort) values (p_tg_id, c->>0, c->>1, c->>2, c->>3, i);
      i := i + 1;
    end loop;
  else
    update app_users set
      first_name = coalesce(p_first_name, first_name),
      username   = coalesce(p_username, username),
      lang       = case when p_lang in ('uz','ru','en') then p_lang else lang end,
      tz         = coalesce(tzv, tz),
      bot_blocked = false,
      last_seen  = now()
    where tg_id = p_tg_id returning * into u;
  end if;
  return fx_user_json(u);
end $$;

create or replace function fx_get_user(p_tg_id bigint) returns jsonb
language sql stable security definer set search_path = public as $$
  select fx_user_json(u) from app_users u where tg_id = p_tg_id
$$;

create or replace function fx_public_settings() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_object_agg(key, value) from settings
$$;

create or replace function fx_bootstrap(p_tg_id bigint) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'user', fx_get_user(p_tg_id),
    'settings', fx_public_settings(),
    'categories', coalesce((select jsonb_agg(to_jsonb(c) order by c.type, c.sort, c.id) from categories c where c.tg_id = p_tg_id), '[]'),
    'transactions', coalesce((select jsonb_agg(to_jsonb(t) order by t.date desc, t.id desc) from transactions t where t.tg_id = p_tg_id), '[]')
  )
$$;

create or replace function fx_user_settings_save(p_tg_id bigint, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u app_users;
begin
  update app_users set
    daily_report   = coalesce((p->>'daily_report')::boolean, daily_report),
    report_hour    = least(23, greatest(0, coalesce((p->>'report_hour')::int, report_hour))),
    monthly_budget = greatest(0, coalesce((p->>'monthly_budget')::bigint, monthly_budget)),
    lang           = case when p->>'lang' in ('uz','ru','en') then p->>'lang' else lang end
  where tg_id = p_tg_id returning * into u;
  return fx_user_json(u);
end $$;

create or replace function fx_set_blocked(p_tg_id bigint, p_blocked boolean) returns void
language sql security definer set search_path = public as $$
  update app_users set bot_blocked = p_blocked where tg_id = p_tg_id
$$;

-- =============================================================
-- Yozuvlar va kategoriyalar
-- =============================================================
create or replace function fx_tx_save(p_tg_id bigint, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_type text := case when p->>'type' = 'income' then 'income' else 'expense' end;
  v_amount bigint;
  v_cat bigint;
  v_date date;
  v_note text := left(trim(coalesce(p->>'note','')), 200);
  t transactions;
  u app_users;
begin
  select * into u from app_users where tg_id = p_tg_id;
  begin v_amount := round((p->>'amount')::numeric); exception when others then v_amount := null; end;
  if v_amount is null or v_amount <= 0 or v_amount > 10000000000000 then raise exception 'bad_amount'; end if;
  select id into v_cat from categories where id = (p->>'category_id')::bigint and tg_id = p_tg_id;
  if v_cat is null then raise exception 'bad_category'; end if;
  begin v_date := (p->>'date')::date; exception when others then v_date := null; end;
  v_date := coalesce(v_date, fx_local_today(u.tz));

  if p ? 'id' and p->>'id' is not null then
    update transactions set type = v_type, amount = v_amount, category_id = v_cat, note = v_note, date = v_date
    where id = (p->>'id')::bigint and tg_id = p_tg_id returning * into t;
    if not found then raise exception 'not_found'; end if;
  else
    insert into transactions(tg_id, type, amount, category_id, note, date)
    values (p_tg_id, v_type, v_amount, v_cat, v_note, v_date) returning * into t;
  end if;
  return to_jsonb(t);
end $$;

create or replace function fx_tx_delete(p_tg_id bigint, p_id bigint) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  delete from transactions where id = p_id and tg_id = p_tg_id;
  return found;
end $$;

create or replace function fx_categories(p_tg_id bigint) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(to_jsonb(c) order by c.type, c.sort, c.id), '[]') from categories c where c.tg_id = p_tg_id
$$;

create or replace function fx_cat_save(p_tg_id bigint, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  c categories;
  v_name text := left(trim(coalesce(p->>'name','')), 40);
begin
  if v_name = '' then raise exception 'bad_name'; end if;
  if p ? 'id' and p->>'id' is not null then
    update categories set name = v_name,
      emoji = left(coalesce(nullif(p->>'emoji',''), emoji), 8),
      color = left(coalesce(nullif(p->>'color',''), color), 9)
    where id = (p->>'id')::bigint and tg_id = p_tg_id returning * into c;
    if not found then raise exception 'not_found'; end if;
  else
    insert into categories(tg_id, type, name, emoji, color)
    values (p_tg_id, case when p->>'type' = 'income' then 'income' else 'expense' end, v_name,
            left(coalesce(nullif(p->>'emoji',''), '📌'), 8), left(coalesce(nullif(p->>'color',''), '#7A90A8'), 9))
    returning * into c;
  end if;
  return to_jsonb(c);
end $$;

-- Ishlatilgan kategoriya o'chirilmaydi, yashiriladi — eski yozuvlar statistikada qoladi
create or replace function fx_cat_delete(p_tg_id bigint, p_id bigint) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from transactions where category_id = p_id and tg_id = p_tg_id) then
    update categories set archived = true where id = p_id and tg_id = p_tg_id;
  else
    delete from categories where id = p_id and tg_id = p_tg_id;
  end if;
  return found;
end $$;

-- CSV eksport uchun
create or replace function fx_export(p_tg_id bigint) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('date', t.date, 'type', t.type, 'category', c.name, 'amount', t.amount, 'note', t.note)
         order by t.date desc, t.id desc), '[]')
  from transactions t left join categories c on c.id = t.category_id
  where t.tg_id = p_tg_id
$$;

-- Hisobot: kind = today / week / month (foydalanuvchining o'z vaqt mintaqasida)
create or replace function fx_report(p_tg_id bigint, p_kind text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  u app_users;
  d_to date;
  d_from date;
  r jsonb;
begin
  select * into u from app_users where tg_id = p_tg_id;
  if not found then return null; end if;
  d_to := fx_local_today(u.tz);
  d_from := case p_kind
    when 'week'  then d_to - ((extract(isodow from d_to))::int - 1)
    when 'month' then date_trunc('month', d_to)::date
    else d_to end;
  select jsonb_build_object(
    'kind', p_kind, 'from', d_from, 'to', d_to, 'lang', u.lang, 'budget', u.monthly_budget,
    'expense', coalesce(sum(amount) filter (where type = 'expense'), 0),
    'income',  coalesce(sum(amount) filter (where type = 'income'), 0),
    'count',   count(*),
    'month_expense', (select coalesce(sum(amount), 0) from transactions
                      where tg_id = p_tg_id and type = 'expense' and date between date_trunc('month', d_to)::date and d_to),
    'top', coalesce((select jsonb_agg(x order by (x->>'sum')::bigint desc) from (
             select jsonb_build_object('name', coalesce(c.name, '—'), 'emoji', coalesce(c.emoji, '📦'), 'sum', sum(t.amount)) x
             from transactions t left join categories c on c.id = t.category_id
             where t.tg_id = p_tg_id and t.type = 'expense' and t.date between d_from and d_to
             group by c.name, c.emoji) s), '[]')
  ) into r
  from transactions where tg_id = p_tg_id and date between d_from and d_to;
  return r;
end $$;

-- =============================================================
-- To'lovlar (karta orqali, admin qo'lda tasdiqlaydi)
-- =============================================================
create or replace function fx_payment_create(p_tg_id bigint, p_file_id text, p_file_type text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pay payments;
begin
  insert into payments(tg_id, file_id, file_type) values (p_tg_id, p_file_id, p_file_type) returning * into pay;
  return to_jsonb(pay);
end $$;

create or replace function fx_payment_set_msgs(p_id bigint, p_msgs jsonb) returns void
language sql security definer set search_path = public as $$
  update payments set admin_msgs = p_msgs where id = p_id
$$;

-- Obunani uzaytirish: hozirgi tugash sanasidan (yoki bugundan) boshlab
create or replace function fx_extend(p_tg_id bigint, p_months int, p_days int) returns app_users
language plpgsql security definer set search_path = public as $$
declare u app_users;
begin
  update app_users set paid_until =
    greatest(now(), coalesce(paid_until, now()), coalesce(trial_until, now()))
    + make_interval(months => coalesce(p_months, 0), days => coalesce(p_days, 0))
  where tg_id = p_tg_id returning * into u;
  return u;
end $$;

-- approve: p_months > 0; reject: p_months = 0
create or replace function fx_payment_decide(p_id bigint, p_admin bigint, p_months int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  pay payments;
  u app_users;
  r app_users;
  v_price bigint := coalesce((fx_setting('price'))::bigint, 0);
  v_need int := greatest(1, coalesce((fx_setting('ref_need'))::int, 3));
  v_days int := coalesce((fx_setting('ref_days'))::int, 30);
  v_paid int;
  v_ref jsonb := null;
begin
  select * into pay from payments where id = p_id for update;
  if not found then raise exception 'not_found'; end if;
  if pay.status <> 'pending' then
    return jsonb_build_object('payment', to_jsonb(pay), 'already', true, 'user', fx_get_user(pay.tg_id));
  end if;
  if coalesce(p_months, 0) > 0 then
    u := fx_extend(pay.tg_id, p_months, 0);
    update payments set status = 'approved', months = p_months, amount = v_price * p_months,
      decided_at = now(), decided_by = p_admin where id = p_id returning * into pay;
    -- Referal: do'stning birinchi tasdiqlangan to'lovi taklif qilganga hisoblanadi
    if u.referred_by is not null and not u.ref_rewarded then
      update app_users set ref_rewarded = true where tg_id = u.tg_id returning * into u;
      select count(*) into v_paid from app_users where referred_by = u.referred_by and ref_rewarded;
      if v_paid % v_need = 0 and v_days > 0 then
        r := fx_extend(u.referred_by, 0, v_days);
      else
        select * into r from app_users where tg_id = u.referred_by;
      end if;
      if r.tg_id is not null then
        v_ref := jsonb_build_object('tg_id', r.tg_id, 'lang', r.lang, 'paid', v_paid, 'need', v_need, 'days', v_days,
                                    'rewarded', v_paid % v_need = 0 and v_days > 0, 'friend', u.first_name, 'user', fx_user_json(r));
      end if;
    end if;
  else
    update payments set status = 'rejected', decided_at = now(), decided_by = p_admin where id = p_id returning * into pay;
    select * into u from app_users where tg_id = pay.tg_id;
  end if;
  return jsonb_build_object('payment', to_jsonb(pay), 'already', false, 'user', fx_user_json(u), 'ref', v_ref);
end $$;

-- Referal ma'lumoti (Mini App va /ref uchun)
create or replace function fx_ref_info(p_tg_id bigint) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'invited', (select count(*) from app_users where referred_by = p_tg_id),
    'paid',    (select count(*) from app_users where referred_by = p_tg_id and ref_rewarded),
    'need',    greatest(1, coalesce((fx_setting('ref_need'))::int, 3)),
    'days',    coalesce((fx_setting('ref_days'))::int, 30),
    'trial',   coalesce((fx_setting('ref_trial_days'))::int, 10)
  )
$$;

-- =============================================================
-- Admin
-- =============================================================
create or replace function fx_admin_stats() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'users',    (select count(*) from app_users),
    'new_7d',   (select count(*) from app_users where created_at > now() - interval '7 days'),
    'paid',     (select count(*) from app_users where paid_until > now()),
    'trial',    (select count(*) from app_users where trial_until > now() and (paid_until is null or paid_until <= now())),
    'expired',  (select count(*) from app_users where greatest(trial_until, paid_until) <= now()),
    'active_7d',(select count(distinct tg_id) from transactions where created_at > now() - interval '7 days'),
    'pending',  (select count(*) from payments where status = 'pending'),
    'ref_users',(select count(*) from app_users where referred_by is not null),
    'ref_paid', (select count(*) from app_users where ref_rewarded),
    'top_ref',  coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('tg_id', r.tg_id, 'first_name', r.first_name, 'username', r.username,
               'invited', count(u.*), 'paid', count(u.*) filter (where u.ref_rewarded)) x
        from app_users u join app_users r on r.tg_id = u.referred_by
        group by r.tg_id, r.first_name, r.username
        order by count(u.*) filter (where u.ref_rewarded) desc, count(u.*) desc limit 5) s), '[]'),
    'revenue_month', (select coalesce(sum(amount), 0) from payments where status = 'approved'
                      and decided_at >= date_trunc('month', now() at time zone 'Asia/Tashkent') at time zone 'Asia/Tashkent'),
    'revenue_total', (select coalesce(sum(amount), 0) from payments where status = 'approved'),
    'by_month', coalesce((select jsonb_agg(jsonb_build_object('m', m, 'sum', s, 'n', n) order by m) from (
        select to_char(decided_at at time zone 'Asia/Tashkent', 'YYYY-MM') m, sum(amount) s, count(*) n
        from payments where status = 'approved' and decided_at > now() - interval '12 months'
        group by 1) s), '[]')
  )
$$;

create or replace function fx_admin_users(p_search text default '', p_filter text default 'all') returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x), '[]') from (
    select jsonb_build_object('tg_id', u.tg_id, 'first_name', u.first_name, 'username', u.username, 'lang', u.lang,
      'created_at', u.created_at, 'last_seen', u.last_seen, 'bot_blocked', u.bot_blocked, 'sub', fx_sub(u),
      'tx_count', (select count(*) from transactions t where t.tg_id = u.tg_id),
      'referred_by', u.referred_by,
      'invited', (select count(*) from app_users x where x.referred_by = u.tg_id),
      'ref_paid', (select count(*) from app_users x where x.referred_by = u.tg_id and x.ref_rewarded)) x
    from app_users u
    where (coalesce(p_search,'') = '' or u.first_name ilike '%'||p_search||'%' or u.username ilike '%'||p_search||'%' or u.tg_id::text = p_search)
      and case p_filter
        when 'paid'    then u.paid_until > now()
        when 'trial'   then u.trial_until > now() and (u.paid_until is null or u.paid_until <= now())
        when 'expired' then greatest(u.trial_until, u.paid_until) <= now()
        else true end
    order by u.last_seen desc
    limit 200
  ) s
$$;

create or replace function fx_admin_payments(p_status text default 'pending') returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(to_jsonb(p) - 'admin_msgs' || jsonb_build_object('first_name', u.first_name, 'username', u.username)
         order by p.created_at desc), '[]')
  from (select * from payments where status = p_status or p_status = 'all' order by created_at desc limit 100) p
  join app_users u on u.tg_id = p.tg_id
$$;

create or replace function fx_payment_get(p_id bigint) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(p) from payments p where id = p_id
$$;

-- Admin qo'lda obuna beradi (yoki manfiy kun bilan qisqartiradi)
create or replace function fx_admin_grant(p_tg_id bigint, p_days int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u app_users;
begin
  if p_days >= 0 then
    u := fx_extend(p_tg_id, 0, p_days);
  else
    update app_users set paid_until = paid_until + make_interval(days => p_days), trial_until = least(trial_until, now())
    where tg_id = p_tg_id returning * into u;
  end if;
  if u.tg_id is null then raise exception 'not_found'; end if;
  return fx_user_json(u);
end $$;

create or replace function fx_admin_settings_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare k text;
begin
  for k in select * from jsonb_object_keys(p) loop
    if k in ('price','trial_days','ref_days','ref_trial_days') then
      insert into settings values (k, to_jsonb(greatest(0, (p->>k)::bigint))) on conflict (key) do update set value = excluded.value;
    elsif k = 'ref_need' then
      insert into settings values (k, to_jsonb(greatest(1, (p->>k)::bigint))) on conflict (key) do update set value = excluded.value;
    elsif k in ('card_number','card_holder','support') then
      insert into settings values (k, to_jsonb(left(trim(p->>k), 80))) on conflict (key) do update set value = excluded.value;
    end if;
  end loop;
  return fx_public_settings();
end $$;

create or replace function fx_admin_broadcast_targets(p_filter text default 'all') returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('tg_id', tg_id, 'lang', lang)), '[]') from app_users u
  where not bot_blocked and case p_filter
    when 'paid'    then u.paid_until > now()
    when 'trial'   then u.trial_until > now() and (u.paid_until is null or u.paid_until <= now())
    when 'expired' then greatest(u.trial_until, u.paid_until) <= now()
    else true end
$$;

-- =============================================================
-- Rejalashtiruvchi (har 15 daqiqada cron chaqiradi)
-- Qaytaradi: kimga kunlik hisobot, kimga "ertaga tugaydi", kimga "tugadi" xabari
-- =============================================================
create or replace function fx_cron_due() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  rep jsonb; rem jsonb; exp jsonb;
begin
  with due as (
    update app_users u set last_report_date = fx_local_today(u.tz)
    where u.daily_report and not u.bot_blocked
      and greatest(u.trial_until, u.paid_until) > now()
      and extract(hour from now() at time zone u.tz) >= u.report_hour
      and (u.last_report_date is null or u.last_report_date < fx_local_today(u.tz))
    returning u.tg_id, u.lang)
  select coalesce(jsonb_agg(jsonb_build_object('tg_id', tg_id, 'lang', lang)), '[]') into rep from due;

  with due as (
    update app_users u set remind_for = greatest(u.trial_until, u.paid_until)
    where not u.bot_blocked
      and greatest(u.trial_until, u.paid_until) between now() and now() + interval '24 hours'
      and u.remind_for is distinct from greatest(u.trial_until, u.paid_until)
    returning u.tg_id, u.lang, coalesce(u.paid_until > now(), false) as paid)
  select coalesce(jsonb_agg(jsonb_build_object('tg_id', tg_id, 'lang', lang, 'paid', paid)), '[]') into rem from due;

  with due as (
    update app_users u set expired_for = greatest(u.trial_until, u.paid_until)
    where not u.bot_blocked
      and greatest(u.trial_until, u.paid_until) between now() - interval '3 days' and now()
      and u.expired_for is distinct from greatest(u.trial_until, u.paid_until)
    returning u.tg_id, u.lang)
  select coalesce(jsonb_agg(jsonb_build_object('tg_id', tg_id, 'lang', lang)), '[]') into exp from due;

  return jsonb_build_object('reports', rep, 'remind', rem, 'expired', exp);
end $$;

-- =============================================================
-- Ruxsatlar: funksiyalarni faqat server (service_role) chaqira oladi
-- =============================================================
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'fx\_%' loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
end $$;
