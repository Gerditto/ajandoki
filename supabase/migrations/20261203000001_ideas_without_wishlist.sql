-- =============================================================================
-- Titkos ötletek akkor is, ha a megajándékozott nem vett fel semmit, vagy nem
-- osztja meg a saját listáját. A saját (owner) kívánságokat továbbra is csak
-- akkor látják, ha megosztja; a mások által felvett ötleteket viszont minden
-- közös csoporttag látja és foglalhatja. A megajándékozott egyiket sem látja.
-- =============================================================================

create or replace function public.can_suggest_for(p_viewer uuid, p_recipient uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select p_viewer is not null and p_viewer <> p_recipient and shares_group(p_viewer, p_recipient);
$$;

-- Láthatja-e (és foglalhatja-e) p_viewer az adott tételt mint ajándékozó.
create or replace function public.can_give_item(p_viewer uuid, p_origin public.item_origin, p_recipient uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select case when p_origin = 'owner' then can_give_to(p_viewer, p_recipient)
              else can_suggest_for(p_viewer, p_recipient) end;
$$;

drop policy if exists items_select on public.items;
create policy items_select on public.items for select to authenticated
  using (
    (recipient_id = auth.uid() and origin = 'owner')
    or public.can_give_item(auth.uid(), origin, recipient_id)
  );

drop policy if exists items_insert on public.items;
create policy items_insert on public.items for insert to authenticated
  with check (
    created_by = auth.uid()
    and (
      (origin = 'owner' and recipient_id = auth.uid())
      or (origin in ('giver', 'ai') and public.can_suggest_for(auth.uid(), recipient_id))
    )
  );

drop policy if exists marks_write on public.item_marks;
create policy marks_write on public.item_marks for all to authenticated
  using (giver_id = auth.uid())
  with check (
    giver_id = auth.uid()
    and exists (select 1 from public.items i where i.id = item_id
                and public.can_give_item(auth.uid(), i.origin, i.recipient_id))
  );

create or replace function public.reserve_item(p_item uuid, p_expires_at timestamptz default null)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_recipient uuid;
  v_origin public.item_origin;
begin
  select recipient_id, origin into v_recipient, v_origin from items
    where id = p_item and archived_at is null
    for update;
  if not found or not can_give_item(auth.uid(), v_origin, v_recipient) then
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
         case when r.giver_id is not null and shares_group(auth.uid(), r.giver_id) then r.giver_id end,
         (select count(*)::int from item_marks m where m.item_id = i.id and m.kind = 'not_relevant')
  from items i
  left join reservations r
    on r.item_id = i.id
   and r.status in ('reserved', 'ordered', 'arrived', 'wrapped', 'given')
   and not (r.status = 'reserved' and r.expires_at is not null and r.expires_at <= now())
  where i.recipient_id = p_recipient
    and i.archived_at is null
    and can_give_item(auth.uid(), i.origin, p_recipient);
$$;

revoke all on function public.can_suggest_for(uuid, uuid) from public, anon;
revoke all on function public.can_give_item(uuid, public.item_origin, uuid) from public, anon;
grant execute on function public.can_suggest_for(uuid, uuid) to authenticated;
grant execute on function public.can_give_item(uuid, public.item_origin, uuid) to authenticated;
