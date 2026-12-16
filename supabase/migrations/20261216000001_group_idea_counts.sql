-- =============================================================================
-- Ötletszámok a csoport taglistájához, egy hívással.
-- open_count:     még aktuális ötletek (nincs megvéve, és én nem jelöltem nem relevánsnak)
-- reserved_count: ezek közül hányat foglalt le valaki (de még nem vette meg)
-- Ki foglalta, azt nem adja vissza. A saját soromat nem számolja.
-- =============================================================================
create or replace function public.group_idea_counts(p_group uuid)
returns table (recipient_id uuid, open_count int, reserved_count int)
language sql stable security definer set search_path = public as $$
  with x as (
    select i.recipient_id,
           r.status as rstatus,
           exists (select 1 from item_marks m
                   where m.item_id = i.id and m.giver_id = auth.uid() and m.kind = 'not_relevant') as not_relevant
    from items i
    join group_members gm on gm.group_id = p_group and gm.profile_id = i.recipient_id
    left join reservations r
      on r.item_id = i.id
     and r.status in ('reserved', 'ordered', 'arrived', 'wrapped', 'given')
     and not (r.status = 'reserved' and r.expires_at is not null and r.expires_at <= now())
    where is_group_member(p_group, auth.uid())
      and i.recipient_id <> auth.uid()
      and i.archived_at is null
      and can_give_item(auth.uid(), i.origin, i.recipient_id)
  )
  select recipient_id,
         count(*) filter (where not not_relevant and (rstatus is null or rstatus = 'reserved'))::int,
         count(*) filter (where not not_relevant and rstatus = 'reserved')::int
  from x
  group by recipient_id;
$$;
revoke all on function public.group_idea_counts(uuid) from public, anon;
grant execute on function public.group_idea_counts(uuid) to authenticated;
