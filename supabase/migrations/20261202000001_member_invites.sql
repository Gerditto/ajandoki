-- =============================================================================
-- Meghívás: bármelyik csoporttag hívhat meg új tagot (sima tagként).
-- Admin vagy tulajdonos szerepkörrel csak a csoport adminja hívhat meg.
-- =============================================================================
create or replace function public.create_invite(p_group uuid, p_expires_at timestamptz default null,
                                                p_max_uses int default null,
                                                p_role public.member_role default 'member')
returns text language plpgsql security definer set search_path = public as $$
declare
  v_code text;
begin
  if not is_group_member(p_group, auth.uid())
     or (p_role <> 'member' and not is_group_admin(p_group, auth.uid())) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  -- 10 karakter, félreérthető karakterek nélkül (0/O, 1/I/L)
  select string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + (get_byte(b, i) % 31), 1), '')
    into v_code
    from (select extensions.gen_random_bytes(10) as b) r, generate_series(0, 9) as i;
  insert into group_invites (group_id, code_hash, role, created_by, expires_at, max_uses)
    values (p_group, encode(extensions.digest(v_code, 'sha256'), 'hex'), p_role, auth.uid(), p_expires_at, p_max_uses);
  return v_code;
end;
$$;
