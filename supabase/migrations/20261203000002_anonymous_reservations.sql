-- =============================================================================
-- Névtelen foglalás: a többi ajándékozó csak annyit lát, hogy "lefoglalva".
-- Hogy ki foglalta, azt csak maga a foglaló látja (így a Titkos Mikulás
-- párosítása sem következtethető ki a foglalásokból).
-- =============================================================================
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
  where i.recipient_id = p_recipient
    and i.archived_at is null
    and can_give_item(auth.uid(), i.origin, p_recipient);
$$;
