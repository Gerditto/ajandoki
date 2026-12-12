'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireAppAdmin } from '@/lib/admin';
import { createClient, createServiceClient } from '@/lib/supabase/server';

export type AdminState = { ok?: string; error?: string };

const idSchema = z.uuid();

/** Új jelszó közvetlen beállítása. Az admin jogot minden hívásnál a szerver ellenőrzi. */
export async function setUserPassword(_prev: AdminState, formData: FormData): Promise<AdminState> {
  const { user } = await requireAppAdmin();
  const id = idSchema.safeParse(formData.get('user_id'));
  const pw = z.string().min(8).max(72).safeParse(formData.get('password'));
  if (!id.success) return { error: 'Ismeretlen felhasználó.' };
  if (!pw.success) return { error: 'A jelszó legalább 8 karakter legyen.' };
  const admin = createServiceClient();
  const { error } = await admin.auth.admin.updateUserById(id.data, { password: pw.data });
  if (error) return { error: 'Nem sikerült beállítani a jelszót.' };
  console.log('admin_set_password', JSON.stringify({ by: user.id, target: id.data }));
  return { ok: 'Az új jelszó beállítva. Közöld vele személyesen, és kérd meg, hogy belépés után változtassa meg.' };
}

/** Jelszó-visszaállító kód küldése a felhasználó saját email-címére. */
export async function sendPasswordReset(_prev: AdminState, formData: FormData): Promise<AdminState> {
  const { user } = await requireAppAdmin();
  const email = z.email().safeParse(formData.get('email'));
  if (!email.success) return { error: 'Hiányzó email-cím.' };
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({ email: email.data, options: { shouldCreateUser: false } });
  if (error) {
    return { error: /rate|limit|seconds/i.test(error.message) ? 'Túl sok email ment ki az elmúlt órában. Próbáld később, vagy állíts be jelszót közvetlenül.' : 'Nem sikerült elküldeni.' };
  }
  console.log('admin_sent_reset', JSON.stringify({ by: user.id }));
  return { ok: 'Elküldtük. A levélben lévő kóddal a „Elfelejtettem a jelszavam” résznél tud belépni és új jelszót adni.' };
}

/** Segítségkérés vagy javaslat lezárása. */
export async function markDone(formData: FormData) {
  await requireAppAdmin();
  const id = idSchema.safeParse(formData.get('id'));
  const kind = formData.get('kind');
  if (!id.success) return;
  const admin = createServiceClient();
  if (kind === 'help') await admin.from('login_help_requests').update({ resolved_at: new Date().toISOString() }).eq('id', id.data);
  if (kind === 'suggestion') await admin.from('suggestions').update({ done_at: new Date().toISOString() }).eq('id', id.data);
  revalidatePath('/admin');
}
