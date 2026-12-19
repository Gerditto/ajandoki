-- =============================================================================
-- Páros ajándék foglalásánál a foglaló bejelölheti, kinek veszi: mindkettőjüknek
-- vagy csak az egyiküknek. A foglalást (és így ezt is) csak a foglaló látja.
-- for_profiles = null → mindkettőjüknek (vagy nem páros ajándék).
-- =============================================================================

alter table public.reservations add column if not exists for_profiles uuid[];

-- A kapott listát a tétel két címzettjére szűkíti; ha mindkettő benne van, null.
create or replace function public.normalize_for_profiles(p_item uuid, p_for uuid[])
returns uuid[] language plpgsql stable security definer set search_path = public as $$
declare
  v_recipient uuid;
  v_co uuid;
  v_res uuid[];
begin
  select recipient_id, co_recipient_id into v_recipient, v_co from items where id = p_item;
  if p_for is null or v_co is null then return null; end if;
  select array_agg(x) into v_res from unnest(array[v_recipient, v_co]) x where x = any (p_for);
  if v_res is null then raise exception 'empty_for' using errcode = '22023'; end if;
  if cardinality(v_res) = 2 then return null; end if;
  return v_res;
end;
$$;
revoke all on function public.normalize_for_profiles(uuid, uuid[]) from public, anon, authenticated;

drop function if exists public.reserve_item(uuid, timestamptz);
create or replace function public.reserve_item(p_item uuid, p_expires_at timestamptz default null, p_for uuid[] default null)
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
    insert into reservations (item_id, recipient_id, giver_id, expires_at, for_profiles)
      values (p_item, v_recipient, auth.uid(), p_expires_at, normalize_for_profiles(p_item, p_for));
  exception when unique_violation then
    return 'unavailable';
  end;
  return 'ok';
end;
$$;
revoke all on function public.reserve_item(uuid, timestamptz, uuid[]) from public, anon;
grant execute on function public.reserve_item(uuid, timestamptz, uuid[]) to authenticated;

-- Utólag is módosítható (csak a saját foglalás).
create or replace function public.set_reservation_for(p_reservation uuid, p_for uuid[])
returns void language plpgsql security definer set search_path = public as $$
begin
  update reservations
    set for_profiles = normalize_for_profiles(item_id, p_for), updated_at = now()
    where id = p_reservation and giver_id = auth.uid()
      and status in ('reserved', 'ordered', 'arrived', 'wrapped', 'given');
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
end;
$$;
revoke all on function public.set_reservation_for(uuid, uuid[]) from public, anon;
grant execute on function public.set_reservation_for(uuid, uuid[]) to authenticated;
