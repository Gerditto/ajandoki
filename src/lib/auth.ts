import 'server-only';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';

/** A bejelentkezett felhasználó és a profilja; ha nincs belépve, a belépésre irányít. */
export async function requireUser() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect('/belepes');
  return { supabase, user: data.user };
}

/** Mint a requireUser, de profil nélkül a bemutatkozó lépésre irányít. */
export async function requireProfile() {
  const { supabase, user } = await requireUser();
  const { data: profile } = await supabase
    .from('profiles')
    .select('id, display_name, avatar_path, birthday, nameday, locale, last_seen_at')
    .eq('id', user.id)
    .maybeSingle();
  if (!profile) redirect('/bemutatkozas');
  // Aktivitás jelzése az admin oldalhoz; legfeljebb 2 percenként írunk.
  const last = profile.last_seen_at ? Date.parse(profile.last_seen_at) : 0;
  if (Date.now() - last > 2 * 60_000) {
    await supabase.from('profiles').update({ last_seen_at: new Date().toISOString() }).eq('id', user.id);
  }
  return { supabase, user, profile };
}
