-- =============================================================================
-- Alkalmazás-adminok. Csak az SQL Editorból (vagy a szerverről) vehető fel valaki;
-- a felhasználó csak azt láthatja, hogy ő maga admin-e. Az admin oldal kizárólag
-- fiókadatokat kezel (név, email, jelszó), ajándékokhoz és foglalásokhoz nem fér hozzá.
-- =============================================================================
create table if not exists public.app_admins (
  profile_id  uuid primary key references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now()
);
alter table public.app_admins enable row level security;
drop policy if exists app_admins_self on public.app_admins;
create policy app_admins_self on public.app_admins for select to authenticated
  using (profile_id = auth.uid());
