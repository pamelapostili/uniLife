-- UniLife Empleo: ejecutar una vez en Supabase > SQL Editor.
-- Cada oferta se identifica por empresa + puesto para permitir importaciones
-- repetidas sin sobrescribir la información guardada.

create extension if not exists pgcrypto;

create table if not exists public.empleo_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create or replace function public.es_admin_empleo()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.empleo_admins a where a.user_id = (select auth.uid())
  );
$$;

revoke all on function public.es_admin_empleo() from public;
grant execute on function public.es_admin_empleo() to anon, authenticated;

create table if not exists public.convenios (
  id uuid primary key default gen_random_uuid(),
  empresa text not null,
  giro text not null,
  carrera text not null,
  tipo text not null check (tipo in ('Prácticas', 'Estadía', 'Empleo')),
  puesto text not null,
  modalidad text not null check (modalidad in ('Presencial', 'Híbrido', 'Remoto')),
  direccion text not null,
  colonia text not null,
  ciudad text not null,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  contacto text not null,
  correo text not null check (correo = lower(trim(correo)) and correo ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  telefono text not null check (telefono ~ '^[0-9+() .-]{7,24}$'),
  es_demo boolean not null default false,
  clave_importacion text generated always as (
    lower(trim(empresa)) || '|' || lower(trim(puesto)) || '|' || lower(trim(carrera))
  ) stored,
  clave_empresa_puesto text generated always as (
    lower(trim(empresa)) || '|' || lower(trim(puesto))
  ) stored,
  activo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (clave_importacion)
);

-- También agrega la llave a instalaciones anteriores sin alterar los datos.
alter table public.convenios
  add column if not exists clave_empresa_puesto text generated always as (
    lower(trim(empresa)) || '|' || lower(trim(puesto))
  ) stored;
create unique index if not exists convenios_empresa_puesto_unique
  on public.convenios (clave_empresa_puesto);

create index if not exists convenios_filtros_idx
  on public.convenios (carrera, giro, tipo, modalidad) where activo;
create index if not exists convenios_demo_idx on public.convenios (es_demo);

-- Habilita los eventos INSERT para avisos de convenios nuevos en tiempo real.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'convenios'
     ) then
    alter publication supabase_realtime add table public.convenios;
  end if;
end;
$$;

create table if not exists public.favoritos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  convenio_id uuid not null references public.convenios(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (user_id, convenio_id)
);
create index if not exists favoritos_user_idx on public.favoritos (user_id);

create table if not exists public.postulaciones (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  convenio_id uuid not null references public.convenios(id) on delete cascade,
  estado text not null default 'interesado'
    check (estado in ('interesado', 'en_proceso', 'entrevista', 'aceptado', 'rechazado')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, convenio_id)
);
create index if not exists postulaciones_user_idx on public.postulaciones (user_id);

alter table public.empleo_admins enable row level security;
alter table public.convenios enable row level security;
alter table public.favoritos enable row level security;
alter table public.postulaciones enable row level security;

-- El alta de administradores se hace manualmente desde SQL Editor por un
-- responsable de la universidad. No se permite que un usuario se promueva solo.
drop policy if exists "empleo_admins leer propio" on public.empleo_admins;
create policy "empleo_admins leer propio" on public.empleo_admins
  for select to authenticated using (user_id = (select auth.uid()));

-- El catálogo se puede consultar sin iniciar sesión para la landing/demo.
drop policy if exists "convenios lectura publica" on public.convenios;
create policy "convenios lectura publica" on public.convenios
  for select to anon, authenticated using (activo);
drop policy if exists "convenios admin insertar" on public.convenios;
create policy "convenios admin insertar" on public.convenios
  for insert to authenticated with check ((select public.es_admin_empleo()));
drop policy if exists "convenios admin actualizar" on public.convenios;
create policy "convenios admin actualizar" on public.convenios
  for update to authenticated using ((select public.es_admin_empleo()))
  with check ((select public.es_admin_empleo()));
drop policy if exists "convenios admin borrar" on public.convenios;
create policy "convenios admin borrar" on public.convenios
  for delete to authenticated using ((select public.es_admin_empleo()));

-- Cada estudiante solo ve, guarda y elimina sus propios favoritos.
drop policy if exists "favoritos leer propio" on public.favoritos;
create policy "favoritos leer propio" on public.favoritos
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "favoritos crear propio" on public.favoritos;
create policy "favoritos crear propio" on public.favoritos
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists "favoritos borrar propio" on public.favoritos;
create policy "favoritos borrar propio" on public.favoritos
  for delete to authenticated using (user_id = (select auth.uid()));

-- El estudiante puede registrar interés y consultar su propio seguimiento.
drop policy if exists "postulaciones leer propia" on public.postulaciones;
create policy "postulaciones leer propia" on public.postulaciones
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "postulaciones crear propia" on public.postulaciones;
create policy "postulaciones crear propia" on public.postulaciones
  for insert to authenticated with check (
    user_id = (select auth.uid()) and estado = 'interesado'
  );
drop policy if exists "postulaciones admin actualizar" on public.postulaciones;
create policy "postulaciones admin actualizar" on public.postulaciones
  for update to authenticated using ((select public.es_admin_empleo()))
  with check ((select public.es_admin_empleo()));

-- Supabase aplica RLS además de estos permisos SQL.
grant select on public.convenios to anon, authenticated;
grant insert, update, delete on public.convenios to authenticated;
grant select on public.empleo_admins to authenticated;
grant select, insert, delete on public.favoritos to authenticated;
grant select, insert, update on public.postulaciones to authenticated;

