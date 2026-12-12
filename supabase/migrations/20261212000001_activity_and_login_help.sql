-- =============================================================================
-- 1) Utolsó aktivitás (az admin oldalon "aktív most" / "utoljára aktív").
-- 2) Belépési segítségkérés: a belépőoldalon bárki megadhatja az email-címét,
--    a kérés az admin oldalon jelenik meg. Nem küld levelet, és nem árulja el,
--    hogy létezik-e ilyen fiók.
-- =============================================================================
alter table public.profiles add column if not exists last_seen_at timestamptz;

create table if not exists public.login_help_requests (
  id           uuid primary key default gen_random_uuid(),
  email        text not null check (char_length(email) between 3 and 254),
  note         text check (note is null or char_length(note) <= 500),
  created_at   timestamptz not null default now(),
  resolved_at  timestamptz
);
alter table public.login_help_requests enable row level security;  -- policy nincs: csak a szerver olvassa
create index if not exists login_help_open_idx on public.login_help_requests (created_at desc) where resolved_at is null;

create or replace function public.request_login_help(p_email text, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(trim(p_email));
begin
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 254 then
    raise exception 'invalid_email' using errcode = '22023';
  end if;
  -- Visszaélés ellen: címenként óránként 3, összesen óránként 50 kérés.
  if (select count(*) from login_help_requests where email = v_email and created_at > now() - interval '1 hour') >= 3
     or (select count(*) from login_help_requests where created_at > now() - interval '1 hour') >= 50 then
    return;
  end if;
  insert into login_help_requests (email, note) values (v_email, nullif(left(trim(coalesce(p_note, '')), 500), ''));
end;
$$;
revoke all on function public.request_login_help(text, text) from public;
grant execute on function public.request_login_help(text, text) to anon, authenticated;

-- 3) Fejlesztési javaslatok: bármelyik bejelentkezett felhasználó írhat,
--    a saját javaslatait látja, az összeset csak az admin oldal (szerver) olvassa.
create table if not exists public.suggestions (
  id          uuid primary key default gen_random_uuid(),
  author_id   uuid not null references public.profiles (id) on delete cascade,
  body        text not null check (char_length(body) between 1 and 2000),
  created_at  timestamptz not null default now(),
  done_at     timestamptz
);
alter table public.suggestions enable row level security;
drop policy if exists suggestions_insert on public.suggestions;
create policy suggestions_insert on public.suggestions for insert to authenticated
  with check (author_id = auth.uid());
drop policy if exists suggestions_own on public.suggestions;
create policy suggestions_own on public.suggestions for select to authenticated
  using (author_id = auth.uid());

-- 4) Tag eltávolítása: a csoport létrehozója (vagy adminja) eltávolíthat tagot,
--    de a létrehozót senki más nem teheti ki.
drop policy if exists members_delete on public.group_members;
create policy members_delete on public.group_members for delete to authenticated
  using (profile_id = auth.uid()
         or (public.is_group_admin(group_id, auth.uid()) and role <> 'owner'));
