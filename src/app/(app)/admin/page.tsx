import { requireAppAdmin } from '@/lib/admin';
import { createServiceClient } from '@/lib/supabase/server';
import { Button, Card } from '@/components/ui';
import { UserActions } from './forms';
import { markDone } from './actions';

export const metadata = { title: 'Admin – Súgj!' };

const tz = 'Europe/Budapest';
const fmtDate = new Intl.DateTimeFormat('hu-HU', { year: 'numeric', month: 'short', day: 'numeric', timeZone: tz });
const fmtTime = new Intl.DateTimeFormat('hu-HU', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: tz });

function activity(lastSeen: string | null) {
  if (!lastSeen) return { label: 'még nem használta', active: false };
  const min = (Date.now() - Date.parse(lastSeen)) / 60_000;
  if (min < 10) return { label: 'aktív most', active: true };
  if (min < 60) return { label: `aktív volt ${Math.round(min)} perce`, active: false };
  return { label: `utoljára aktív: ${fmtTime.format(new Date(lastSeen))}`, active: false };
}

/** Admin oldal: fiókadatok, segítségkérések, javaslatok. Ajándékadatot nem olvas. */
export default async function AdminPage() {
  await requireAppAdmin();
  let admin;
  try {
    admin = createServiceClient();
  } catch {
    return <p>A szerveren hiányzik a titkos kulcs.</p>;
  }
  const [{ data: list }, { data: profiles }, { data: help }, { data: suggestions }] = await Promise.all([
    admin.auth.admin.listUsers({ page: 1, perPage: 1000 }),
    admin.from('profiles').select('id, display_name, last_seen_at'),
    admin.from('login_help_requests').select('id, email, note, created_at').is('resolved_at', null).order('created_at', { ascending: false }).limit(50),
    admin.from('suggestions').select('id, author_id, body, created_at').is('done_at', null).order('created_at', { ascending: false }).limit(100),
  ]);
  const profileOf = new Map((profiles ?? []).map((p) => [p.id, p]));
  const users = (list?.users ?? [])
    .map((u) => {
      const p = profileOf.get(u.id);
      return { id: u.id, email: u.email ?? '—', name: p?.display_name ?? '(még nincs profil)', created: u.created_at, seen: p?.last_seen_at ?? u.last_sign_in_at ?? null };
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'hu'));
  const userByEmail = new Map(users.map((u) => [u.email.toLowerCase(), u]));
  const activeCount = users.filter((u) => activity(u.seen).active).length;

  return (
    <div className="flex flex-col gap-10">
      <div>
        <h1 className="text-3xl">Admin</h1>
        <p className="mt-2 text-sm text-muted">Csak te látod ezt az oldalt. Ajándékokat, foglalásokat és sorsolásokat innen sem lehet látni.</p>
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl">Belépési segítségkérések ({help?.length ?? 0})</h2>
        {!help?.length && <p className="text-sm text-muted">Nincs nyitott kérés.</p>}
        <ul className="flex flex-col gap-3">
          {help?.map((h) => {
            const u = userByEmail.get(h.email);
            return (
              <li key={h.id}>
                <Card className="flex flex-col gap-2 border-gold/60">
                  <p className="font-medium break-all">{h.email}</p>
                  <p className="text-sm text-muted">
                    {fmtTime.format(new Date(h.created_at))} · {u ? `fiók: ${u.name}` : 'ezzel a címmel nincs regisztrált fiók'}
                  </p>
                  {h.note && <p className="text-sm">„{h.note}”</p>}
                  {u && <UserActions userId={u.id} email={u.email} />}
                  <form action={markDone}>
                    <input type="hidden" name="id" value={h.id} />
                    <input type="hidden" name="kind" value="help" />
                    <Button variant="ghost" type="submit">Megoldva</Button>
                  </form>
                </Card>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl">Fejlesztési javaslatok ({suggestions?.length ?? 0})</h2>
        {!suggestions?.length && <p className="text-sm text-muted">Nincs új javaslat.</p>}
        <ul className="flex flex-col gap-3">
          {suggestions?.map((s) => (
            <li key={s.id}>
              <Card className="flex flex-col gap-2">
                <p className="whitespace-pre-wrap">{s.body}</p>
                <p className="text-sm text-muted">{profileOf.get(s.author_id)?.display_name ?? 'ismeretlen'} · {fmtTime.format(new Date(s.created_at))}</p>
                <form action={markDone}>
                  <input type="hidden" name="id" value={s.id} />
                  <input type="hidden" name="kind" value="suggestion" />
                  <button className="min-h-11 text-sm text-muted underline">Kész / elolvastam</button>
                </form>
              </Card>
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl">Felhasználók ({users.length}) · most aktív: {activeCount}</h2>
        <p className="text-sm text-muted">„Aktív most” = az elmúlt 10 percben használta az appot.</p>
        <ul className="flex flex-col gap-3">
          {users.map((u) => {
            const a = activity(u.seen);
            return (
              <li key={u.id}>
                <Card className="flex flex-col gap-2">
                  <div>
                    <p className="flex items-center gap-2 font-medium">
                      <span aria-hidden className={`inline-block size-2.5 rounded-full ${a.active ? 'bg-success' : 'bg-border'}`} />
                      {u.name}
                    </p>
                    <p className="break-all text-sm">{u.email}</p>
                    <p className="text-xs text-muted">
                      {a.label} · regisztrált: {u.created ? fmtDate.format(new Date(u.created)) : '—'}
                    </p>
                  </div>
                  {u.email !== '—' && <UserActions userId={u.id} email={u.email} />}
                </Card>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
