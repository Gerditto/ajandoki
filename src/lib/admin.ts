import 'server-only';
import { notFound } from 'next/navigation';
import { requireProfile } from '@/lib/auth';

/** Csak alkalmazás-adminnak; mindenki másnak 404 (nem árulja el, hogy létezik az oldal). */
export async function requireAppAdmin() {
  const ctx = await requireProfile();
  const { data } = await ctx.supabase.from('app_admins').select('profile_id').eq('profile_id', ctx.user.id).maybeSingle();
  if (!data) notFound();
  return ctx;
}

export async function isAppAdmin(supabase: Awaited<ReturnType<typeof requireProfile>>['supabase'], userId: string) {
  const { data, error } = await supabase.from('app_admins').select('profile_id').eq('profile_id', userId).maybeSingle();
  return !error && !!data;
}
