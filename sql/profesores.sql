-- Fichas académicas de profesores para UniLife.
-- Ejecutar una vez en Supabase > SQL Editor.

create table if not exists public.profesores_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.profesores (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  carrera text,
  materias text[] not null default '{}',
  materias_info jsonb not null default '[]'::jsonb,
  correo_institucional text,
  horario_asesoria text,
  lugar_asesoria text,
  contacto_url text,
  materiales text[] not null default '{}',
  publicado boolean not null default false,
  actualizado_at timestamptz not null default now(),
  actualizado_por uuid references auth.users(id) on delete set null
);

-- Catálogo compartido que se llena automáticamente al guardar horarios escaneados.
-- Solo conserva el nombre de materia y profesor, sin datos del horario personal.
create table if not exists public.materias_detectadas (
  clave text primary key,
  materia text not null,
  grado text not null default '',
  grupo text not null default '',
  tutor text not null default '',
  profesor text,
  detectada_at timestamptz not null default now(),
  ultima_deteccion timestamptz not null default now()
);

alter table public.materias_detectadas
  add column if not exists grado text not null default '',
  add column if not exists grupo text not null default '',
  add column if not exists tutor text not null default '';

-- Actualiza instalaciones que ya tenían la primera versión de la tabla.
-- Conserva el estado publicado de las fichas previamente verificadas.
alter table public.profesores
  add column if not exists publicado boolean not null default false;

alter table public.profesores
  add column if not exists materias_info jsonb not null default '[]'::jsonb;

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'profesores'
      and column_name = 'verificado'
  ) then
    execute 'update public.profesores set publicado = verificado where verificado and not publicado';
  end if;
end;
$$;

create unique index if not exists profesores_correo_institucional_unique
  on public.profesores (lower(correo_institucional))
  where correo_institucional is not null and correo_institucional <> '';

create or replace function public.es_admin_profesores()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profesores_admins a where a.user_id = (select auth.uid())
  );
$$;

revoke all on function public.es_admin_profesores() from public;
grant execute on function public.es_admin_profesores() to authenticated;

alter table public.materias_detectadas enable row level security;
drop policy if exists "materias detectadas admin lectura" on public.materias_detectadas;
create policy "materias detectadas admin lectura" on public.materias_detectadas
  for select to authenticated using ((select public.es_admin_profesores()));
revoke all on public.materias_detectadas from anon, authenticated;
grant select on public.materias_detectadas to authenticated;

create or replace function public.registrar_materias_detectadas(p_items jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.materias_detectadas (clave, materia, grado, grupo, tutor, profesor)
  select
    trim(item.value ->> 'clave'),
    trim(item.value ->> 'materia'),
    coalesce(trim(item.value ->> 'grado'), ''),
    coalesce(trim(item.value ->> 'grupo'), ''),
    coalesce(trim(item.value ->> 'tutor'), ''),
    nullif(trim(item.value ->> 'profesor'), '')
  from jsonb_array_elements(
    case when jsonb_typeof(p_items) = 'array' then p_items else '[]'::jsonb end
  ) as item(value)
  where (select auth.uid()) is not null
    and coalesce(trim(item.value ->> 'clave'), '') <> ''
    and coalesce(trim(item.value ->> 'materia'), '') <> ''
  on conflict (clave) do update set ultima_deteccion = now()
$$;

revoke all on function public.registrar_materias_detectadas(jsonb) from public;
grant execute on function public.registrar_materias_detectadas(jsonb) to authenticated;

alter table public.profesores_admins enable row level security;
alter table public.profesores enable row level security;

drop policy if exists "profesores_admins leer propio" on public.profesores_admins;
create policy "profesores_admins leer propio" on public.profesores_admins
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "profesores lectura publicados o admin" on public.profesores;
create policy "profesores lectura publicados o admin" on public.profesores
  for select to authenticated using (publicado or (select public.es_admin_profesores()));

drop policy if exists "profesores admin insertar" on public.profesores;
create policy "profesores admin insertar" on public.profesores
  for insert to authenticated with check ((select public.es_admin_profesores()));

drop policy if exists "profesores admin actualizar" on public.profesores;
create policy "profesores admin actualizar" on public.profesores
  for update to authenticated using ((select public.es_admin_profesores()))
  with check ((select public.es_admin_profesores()));

drop policy if exists "profesores admin borrar" on public.profesores;
create policy "profesores admin borrar" on public.profesores
  for delete to authenticated using ((select public.es_admin_profesores()));

revoke all on public.profesores_admins from anon, authenticated;
grant select on public.profesores_admins to authenticated;
revoke all on public.profesores from anon, authenticated;
grant select, insert, update, delete on public.profesores to authenticated;

-- Para dar de alta a la primera persona administradora, ejecutar después de
-- reemplazar el correo por el de una cuenta ya registrada en UniLife:
-- insert into public.profesores_admins (user_id)
-- select id from auth.users where lower(email) = lower('CORREO_DE_LA_CUENTA')
-- on conflict (user_id) do nothing;
