import { requireAppAdmin } from '@/lib/admin';
import { createServiceClient } from '@/lib/supabase/server';
import { Card } from '@/components/ui';
import { UserActions } from './forms';

export const metadata = { title: 'Felhasználók – Súgj!' };

const fmt = new Intl.DateTimeFormat('hu-HU', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'Europe/Budapest' });

/** Admin oldal: csak fiókadatok (név, email, regisztráció, utolsó belépés). Ajándékadatot nem olvas. */
export default async function AdminPage() {
  await requireAppAdmin();
  let admin;
  try {
    admin = createServiceClient();
  } catch {
    return <p>A szerveren hiányzik a titkos kulcs.</p>;
  }
  const [{ data: list }, { data: profiles }] = await Promise.all([
    admin.auth.admin.listUsers({ page: 1, perPage: 1000 }),
    admin.from('profiles').select('id, display_name'),
  ]);
  const nameOf = new Map((profiles ?? []).map((p) => [p.id, p.display_name]));
  const users = (list?.users ?? [])
    .map((u) => ({ id: u.id, email: u.email ?? '—', name: nameOf.get(u.id) ?? '(még nincs profil)', created: u.created_at, last: u.last_sign_in_at }))
    .sort((a, b) => a.name.localeCompare(b.name, 'hu'));

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-3xl">Felhasználók ({users.length})</h1>
        <p className="mt-2 text-sm text-muted">Csak te látod ezt az oldalt. Ajándékokat, foglalásokat és sorsolásokat innen sem lehet látni.</p>
      </div>
      <ul className="flex flex-col gap-3">
        {users.map((u) => (
          <li key={u.id}>
            <Card className="flex flex-col gap-2">
              <div>
                <p className="font-medium">{u.name}</p>
                <p className="break-all text-sm">{u.email}</p>
                <p className="text-xs text-muted">
                  Regisztrált: {u.created ? fmt.format(new Date(u.created)) : '—'} · Utoljára belépett: {u.last ? fmt.format(new Date(u.last)) : 'még soha'}
                </p>
              </div>
              {u.email !== '—' && <UserActions userId={u.id} email={u.email} />}
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}
