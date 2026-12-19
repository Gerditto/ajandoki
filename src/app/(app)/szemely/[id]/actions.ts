'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { fieldErrors, formToObject, itemSchema } from '@/lib/validation/schemas';

export type ActionState = { ok?: boolean; message?: string; errors?: Record<string, string> };

const STATUSES = ['reserved', 'ordered', 'arrived', 'wrapped', 'given'] as const;

async function authed() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect('/belepes');
  return { supabase, userId: data.user.id };
}

export async function reserveItem(formData: FormData) {
  const { supabase } = await authed();
  const recipient = String(formData.get('recipient_id'));
  const days = Number(formData.get('days') ?? 0);
  const expires = days > 0 ? new Date(Date.now() + days * 24 * 3600 * 1000).toISOString() : null;
  const forIds = formData.getAll('for').map(String).filter((v) => z.string().uuid().safeParse(v).success);
  await supabase.rpc('reserve_item', {
    p_item: String(formData.get('item_id')), p_expires_at: expires, ...(forIds.length ? { p_for: forIds } : {}),
  });
  revalidatePath('/ma');
  // 'unavailable' esetén az oldal újratöltve már "foglalt"-ként mutatja – ez a helyes, szándékosan semmitmondó visszajelzés.
  revalidatePath(`/szemely/${recipient}`);
}

/** Páros ajándéknál: kinek veszi a foglaló (mindkettőjüknek vagy csak az egyiküknek). */
export async function setReservationFor(formData: FormData) {
  const { supabase } = await authed();
  const forIds = formData.getAll('for').map(String).filter((v) => z.string().uuid().safeParse(v).success);
  await supabase.rpc('set_reservation_for', {
    p_reservation: String(formData.get('reservation_id')), p_for: forIds.length ? forIds : null,
  });
  revalidatePath(`/szemely/${formData.get('recipient_id')}`);
  revalidatePath('/ma');
}

export async function releaseReservation(formData: FormData) {
  const { supabase } = await authed();
  await supabase.rpc('release_reservation', { p_reservation: String(formData.get('reservation_id')) });
  revalidatePath(`/szemely/${formData.get('recipient_id')}`);
  revalidatePath('/ma');
}

export async function setReservationStatus(formData: FormData) {
  const status = z.enum(STATUSES).safeParse(formData.get('status'));
  if (!status.success) return;
  const { supabase } = await authed();
  await supabase.rpc('set_reservation_status', {
    p_reservation: String(formData.get('reservation_id')), p_status: status.data,
  });
  revalidatePath(`/szemely/${formData.get('recipient_id')}`);
  revalidatePath('/ma');
}

export async function toggleNotRelevant(formData: FormData) {
  const { supabase, userId } = await authed();
  const itemId = String(formData.get('item_id'));
  if (formData.get('on') === '1') {
    await supabase.from('item_marks').upsert({ item_id: itemId, giver_id: userId, kind: 'not_relevant' });
  } else {
    await supabase.from('item_marks').delete().eq('item_id', itemId).eq('giver_id', userId);
  }
  revalidatePath(`/szemely/${formData.get('recipient_id')}`);
}

/** Titkos ötlet hozzáadása valaki más profiljához (a címzett soha nem látja). */
export async function addSecretIdea(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = itemSchema.safeParse(formToObject(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const { supabase, userId } = await authed();
  const recipient = String(formData.get('$recipient'));
  const d = parsed.data;
  const coRaw = String(formData.get('co_recipient_id') ?? '');
  const co = z.string().uuid().safeParse(coRaw).success && coRaw !== recipient ? coRaw : null;
  const { error } = await supabase.from('items').insert({
    recipient_id: recipient, co_recipient_id: co, created_by: userId, origin: 'giver',
    title: d.title, url: d.url ?? null, price_max: d.price_max ?? null, description: d.description ?? null,
  });
  if (error) return { errors: { _: 'Nem sikerült menteni.' } };
  revalidatePath(`/szemely/${recipient}`);
  if (co) revalidatePath(`/szemely/${co}`);
  return { ok: true, message: co ? 'Páros ajándék elmentve, mindkettejük profilján látszik.' : 'Titkos ötlet elmentve.' };
}

const noteSchema = z.object({
  body: z.string().trim().min(1, 'Írj valamit').max(2000),
  group_id: z.string().uuid('Válassz csoportot'),
});

export async function addSecretNote(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = noteSchema.safeParse({ body: formData.get('body'), group_id: formData.get('group_id') });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const { supabase, userId } = await authed();
  const recipient = String(formData.get('$recipient'));
  const { error } = await supabase.from('secret_notes').insert({
    recipient_id: recipient, group_id: parsed.data.group_id, author_id: userId, body: parsed.data.body,
  });
  if (error) return { errors: { _: 'Nem sikerült menteni.' } };
  revalidatePath(`/szemely/${recipient}`);
  return { ok: true };
}

/** Saját titkos ötlet visszavonása. Ha valaki más már lefoglalta, nem törölhető. */
export async function deleteSecretIdea(formData: FormData) {
  const { supabase, userId } = await authed();
  const itemId = String(formData.get('item_id'));
  const recipient = String(formData.get('recipient_id'));
  const { data: item } = await supabase.from('items').select('id, origin, created_by').eq('id', itemId).maybeSingle();
  if (!item || item.origin === 'owner' || item.created_by !== userId) redirect(`/szemely/${recipient}`);
  const { data: statuses } = await supabase.rpc('gift_status_for', { p_recipient: recipient });
  const st = ((statuses ?? []) as { item_id: string; state: string }[]).find((s) => s.item_id === itemId);
  if (st?.state === 'taken') {
    redirect(`/szemely/${recipient}?hiba=${encodeURIComponent('Ezt az ötletet már valaki lefoglalta, ezért nem törölhető.')}`);
  }
  await supabase.from('items').delete().eq('id', itemId).eq('created_by', userId);
  revalidatePath(`/szemely/${recipient}`);
  redirect(`/szemely/${recipient}`);
}
