-- Notificaciones push reales (web y celular) para UniLife.
-- Ejecutar en Supabase → SQL Editor (se puede volver a correr sin problema).
--
-- Cómo funciona:
--   1. Cada dispositivo que acepta notificaciones se guarda en push_dispositivos.
--   2. Cuando pasa algo (mensaje, solicitud, respuesta en foro, seguidor, nuevo
--      convenio, aviso/noticia), un trigger llama a la Edge Function
--      "enviar-notificaciones", que respeta las preferencias de cada persona,
--      guarda el aviso en el historial y envía el push.
--   3. El trigger se autentica con un secreto guardado en Supabase Vault con el
--      nombre 'notificaciones_webhook_secret' (el mismo valor va en el secreto
--      WEBHOOK_SECRET de la función). Si no existe, los triggers no hacen nada.

create extension if not exists pg_net with schema extensions;

-- 1. Dispositivos registrados ---------------------------------------------------
create table if not exists public.push_dispositivos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  plataforma text not null check (plataforma in ('web', 'expo')),
  token text not null unique,          -- endpoint (web) o ExponentPushToken (celular)
  suscripcion jsonb,                   -- web: { endpoint, keys: { p256dh, auth } }
  creado timestamptz not null default now(),
  actualizado timestamptz not null default now()
);
create index if not exists push_dispositivos_user_idx on public.push_dispositivos (user_id);
alter table public.push_dispositivos enable row level security;
drop policy if exists "push_dispositivos propios" on public.push_dispositivos;
create policy "push_dispositivos propios" on public.push_dispositivos
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- 2. Preferencias por persona (si no hay fila, todo está activado) ---------------
create table if not exists public.preferencias_notificaciones (
  user_id uuid primary key references auth.users (id) on delete cascade,
  mensajes boolean not null default true,
  solicitudes boolean not null default true,
  foros boolean not null default true,
  seguidores boolean not null default true,
  empleo boolean not null default true,
  noticias boolean not null default true,
  carrera_empleo text,
  actualizado timestamptz not null default now()
);
alter table public.preferencias_notificaciones enable row level security;
drop policy if exists "preferencias propias" on public.preferencias_notificaciones;
create policy "preferencias propias" on public.preferencias_notificaciones
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- 3. Historial de notificaciones (bandeja dentro de la app) ---------------------
create table if not exists public.notificaciones (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  tipo text not null,                  -- mensajes | solicitudes | foros | seguidores | empleo | noticias
  titulo text not null,
  cuerpo text,
  url text,
  leida boolean not null default false,
  creado timestamptz not null default now()
);
create index if not exists notificaciones_user_idx on public.notificaciones (user_id, creado desc);
alter table public.notificaciones enable row level security;
drop policy if exists "notificaciones leer propias" on public.notificaciones;
create policy "notificaciones leer propias" on public.notificaciones
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "notificaciones marcar propias" on public.notificaciones;
create policy "notificaciones marcar propias" on public.notificaciones
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "notificaciones borrar propias" on public.notificaciones;
create policy "notificaciones borrar propias" on public.notificaciones
  for delete to authenticated using (user_id = (select auth.uid()));
-- Sólo la Edge Function (service role) inserta notificaciones.

-- 4. Avisos, noticias y novedades para toda la comunidad -------------------------
create table if not exists public.avisos_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  creado timestamptz not null default now()
);
alter table public.avisos_admins enable row level security;
drop policy if exists "avisos_admins leer propio" on public.avisos_admins;
create policy "avisos_admins leer propio" on public.avisos_admins
  for select to authenticated using (user_id = (select auth.uid()));

create or replace function public.es_admin_avisos()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.avisos_admins a where a.user_id = (select auth.uid()));
$$;
revoke all on function public.es_admin_avisos() from public;
grant execute on function public.es_admin_avisos() to authenticated;

create table if not exists public.avisos (
  id uuid primary key default gen_random_uuid(),
  tipo text not null default 'noticia' check (tipo in ('noticia', 'novedad', 'evento')),
  titulo text not null check (char_length(titulo) between 3 and 120),
  cuerpo text check (char_length(cuerpo) <= 600),
  url text,
  autor uuid default auth.uid() references auth.users (id) on delete set null,
  creado timestamptz not null default now()
);
alter table public.avisos enable row level security;
drop policy if exists "avisos leer" on public.avisos;
create policy "avisos leer" on public.avisos for select to authenticated using (true);
drop policy if exists "avisos publicar admins" on public.avisos;
create policy "avisos publicar admins" on public.avisos
  for insert to authenticated with check ((select public.es_admin_avisos()));
drop policy if exists "avisos borrar admins" on public.avisos;
create policy "avisos borrar admins" on public.avisos
  for delete to authenticated using ((select public.es_admin_avisos()));

-- Quien ya administra profesores o empleo puede publicar avisos.
insert into public.avisos_admins (user_id)
  select user_id from public.profesores_admins
  union select user_id from public.empleo_admins
on conflict do nothing;

-- 5. Trigger que avisa a la Edge Function ---------------------------------------
create or replace function public.notificar_evento()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  secreto text;
begin
  select decrypted_secret into secreto from vault.decrypted_secrets
    where name = 'notificaciones_webhook_secret' limit 1;
  if secreto is null then
    return new;
  end if;
  perform net.http_post(
    url := 'https://xyyhianihpeutfvuuwfr.supabase.co/functions/v1/enviar-notificaciones',
    body := jsonb_build_object(
      'table', tg_table_name,
      'type', tg_op,
      'record', to_jsonb(new),
      'old_record', case when tg_op = 'UPDATE' then to_jsonb(old) else null end
    ),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', secreto),
    timeout_milliseconds := 5000
  );
  return new;
exception when others then
  -- Nunca bloquear el mensaje, la solicitud o la publicación por un fallo del aviso.
  return new;
end;
$$;
revoke all on function public.notificar_evento() from public, anon, authenticated;

drop trigger if exists notificar_mensajes on public.messages;
create trigger notificar_mensajes after insert on public.messages
  for each row execute function public.notificar_evento();

drop trigger if exists notificar_solicitudes on public.message_requests;
create trigger notificar_solicitudes after insert or update of status on public.message_requests
  for each row execute function public.notificar_evento();

drop trigger if exists notificar_respuestas on public.respuestas;
create trigger notificar_respuestas after insert on public.respuestas
  for each row execute function public.notificar_evento();

drop trigger if exists notificar_likes on public.likes_foros;
create trigger notificar_likes after insert on public.likes_foros
  for each row execute function public.notificar_evento();

drop trigger if exists notificar_seguidores on public.follows;
create trigger notificar_seguidores after insert on public.follows
  for each row execute function public.notificar_evento();

drop trigger if exists notificar_convenios on public.convenios;
create trigger notificar_convenios after insert on public.convenios
  for each row execute function public.notificar_evento();

drop trigger if exists notificar_avisos on public.avisos;
create trigger notificar_avisos after insert on public.avisos
  for each row execute function public.notificar_evento();

-- 6. Tiempo real para la bandeja ------------------------------------------------
do $$
begin
  alter publication supabase_realtime add table public.notificaciones;
exception when duplicate_object then null;
end $$;
