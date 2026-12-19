-- =============================================================================
-- Páros ajándék: egy titkos ötlet két személynek szól (pl. egy párnak).
-- Mindkettejük profilján megjelenik a többi ajándékozónak, de a két érintett
-- közül egyik sem látja sehol (sem közvetlenül, sem a státuszokban, sem a
-- számokban).
-- =============================================================================

alter table public.items
  add column if not exists co_recipient_id uuid references public.profiles (id) on delete set null;

alter table public.items drop constraint if exists items_co_recipient_valid;
alter table public.items add constraint items_co_recipient_valid check (
  co_recipient_id is null or (origin <> 'owner' and co_recipient_id <> recipient_id)
);
create index if not exists items_co_recipient_idx on public.items (co_recipient_id) where co_recipient_id is not null;

-- Láthatja-e p_viewer ajándékozóként a tételt (páros ajándékkal együtt).
create or replace function public.can_see_item(p_viewer uuid, p_origin public.item_origin, p_recipient uuid, p_co uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select can_give_item(p_viewer, p_origin, p_recipient) and p_viewer is distinct from p_co;
$$;
revoke all on function public.can_see_item(uuid, public.item_origin, uuid, uuid) from public, anon;
grant execute on function public.can_see_item(uuid, public.item_origin, uuid, uuid) to authenticated;

drop policy if exists items_select on public.items;
create policy items_select on public.items for select to authenticated
  using (
    (recipient_id = auth.uid() and origin = 'owner')
    or public.can_see_item(auth.uid(), origin, recipient_id, co_recipient_id)
  );

drop policy if exists items_insert on public.items;
create policy items_insert on public.items for insert to authenticated
  with check (
    created_by = auth.uid()
    and (
      (origin = 'owner' and recipient_id = auth.uid() and co_recipient_id is null)
      or (origin in ('giver', 'ai') and public.can_suggest_for(auth.uid(), recipient_id)
          and (co_recipient_id is null or public.can_suggest_for(auth.uid(), co_recipient_id)))
    )
  );

drop policy if exists items_update on public.items;
create policy items_update on public.items for update to authenticated
  using (created_by = auth.uid())
  with check (created_by = auth.uid()
              and (origin = 'owner') = (recipient_id = auth.uid())
              and (co_recipient_id is null or public.can_suggest_for(auth.uid(), co_recipient_id)));

drop policy if exists marks_write on public.item_marks;
create policy marks_write on public.item_marks for all to authenticated
  using (giver_id = auth.uid())
  with check (
    giver_id = auth.uid()
    and exists (select 1 from public.items i where i.id = item_id
                and public.can_see_item(auth.uid(), i.origin, i.recipient_id, i.co_recipient_id))
  );

-- A páros ajándékhoz írt megjegyzést a társcímzett se lássa.
drop policy if exists notes_select on public.secret_notes;
create policy notes_select on public.secret_notes for select to authenticated
  using (
    recipient_id <> auth.uid()
    and public.is_group_member(group_id, auth.uid())
    and (item_id is null or not exists (
          select 1 from public.items i where i.id = item_id and i.co_recipient_id = auth.uid()))
  );

create or replace function public.reserve_item(p_item uuid, p_expires_at timestamptz default null)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_recipient uuid;
  v_co uuid;
  v_origin public.item_origin;
begin
  select recipient_id, co_recipient_id, origin into v_recipient, v_co, v_origin from items
    where id = p_item and archived_at is null
    for update;
  if not found or not can_see_item(auth.uid(), v_origin, v_recipient, v_co) then
    return 'not_found';
  end if;
  if p_expires_at is not null and p_expires_at <= now() then
    raise exception 'invalid_expiry' using errcode = '22023';
  end if;

  update reservations set status = 'expired', updated_at = now()
    where item_id = p_item and status = 'reserved' and expires_at is not null and expires_at <= now();

  begin
    insert into reservations (item_id, recipient_id, giver_id, expires_at)
      values (p_item, v_recipient, auth.uid(), p_expires_at);
  exception when unique_violation then
    return 'unavailable';
  end;
  return 'ok';
end;
$$;

create or replace function public.gift_status_for(p_recipient uuid)
returns table (
  item_id uuid,
  state text,
  reservation_id uuid,
  reservation_status public.reservation_status,
  reserved_by uuid,
  not_relevant_count int
)
language sql stable security definer set search_path = public as $$
  select i.id,
         case when r.id is null then 'free'
              when r.giver_id = auth.uid() then 'mine'
              else 'taken' end,
         case when r.giver_id = auth.uid() then r.id end,
         case when r.giver_id = auth.uid() then r.status end,
         case when r.giver_id = auth.uid() then r.giver_id end,
         (select count(*)::int from item_marks m where m.item_id = i.id and m.kind = 'not_relevant')
  from items i
  left join reservations r
    on r.item_id = i.id
   and r.status in ('reserved', 'ordered', 'arrived', 'wrapped', 'given')
   and not (r.status = 'reserved' and r.expires_at is not null and r.expires_at <= now())
  where (i.recipient_id = p_recipient or i.co_recipient_id = p_recipient)
    and i.archived_at is null
    and can_see_item(auth.uid(), i.origin, i.recipient_id, i.co_recipient_id);
$$;

-- Páros ajándék mindkét címzettnél számít.
create or replace function public.group_idea_counts(p_group uuid)
returns table (recipient_id uuid, open_count int, reserved_count int)
language sql stable security definer set search_path = public as $$
  with items_for as (
    select i.*, i.recipient_id as person from items i
    union all
    select i.*, i.co_recipient_id as person from items i where i.co_recipient_id is not null
  ),
  x as (
    select i.person,
           r.status as rstatus,
           exists (select 1 from item_marks m
                   where m.item_id = i.id and m.giver_id = auth.uid() and m.kind = 'not_relevant') as not_relevant
    from items_for i
    join group_members gm on gm.group_id = p_group and gm.profile_id = i.person
    left join reservations r
      on r.item_id = i.id
     and r.status in ('reserved', 'ordered', 'arrived', 'wrapped', 'given')
     and not (r.status = 'reserved' and r.expires_at is not null and r.expires_at <= now())
    where is_group_member(p_group, auth.uid())
      and i.person <> auth.uid()
      and i.archived_at is null
      and can_see_item(auth.uid(), i.origin, i.recipient_id, i.co_recipient_id)
  )
  select person,
         count(*) filter (where not not_relevant and (rstatus is null or rstatus = 'reserved'))::int,
         count(*) filter (where not not_relevant and rstatus = 'reserved')::int
  from x
  group by person;
$$;
revoke all on function public.group_idea_counts(uuid) from public, anon;
grant execute on function public.group_idea_counts(uuid) to authenticated;
