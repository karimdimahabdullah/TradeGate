// Your photo and trading name (menu and Settings, on every device), and logging out.
import { ImagePlus, LogOut, UserRound } from 'lucide-react';
import { useEffect, useState } from 'react';
import { db } from '../lib/db';
import { useLive } from '../lib/live';
import { logOut } from '../lib/logout';
import { saveTrader, useTrader } from '../lib/settings';
import { MAX_NAME } from '../shared/settings';
import './profile.css';

function Avatar({ name, photo }: { name: string; photo: string | null }) {
  const letters = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => [...w][0]).join('').toUpperCase();
  // <i>, not <span>: the closed menu hides its spans
  return <i className="avatar" aria-hidden style={{ fontStyle: 'normal' }}>{photo ? <img src={photo} alt="" /> : letters || <UserRound className="icon" />}</i>;
}

/** Menu entry: photo and trading name, opens the profile in Settings. */
export function MeLink() {
  const me = useTrader();
  return <a href="/settings#profile-h" className="nav-item me" title="Your profile"><Avatar {...me} /><span>{me.name || 'Your profile'}</span></a>;
}

const SIDE = 256;
/** The part of the picture inside the circle: a square, slid along the longer side (0 = top or left, 100 = bottom or right). */
function crop(pic: ImageBitmap, at: number): string {
  const c = document.createElement('canvas');
  c.width = c.height = SIDE;
  const s = Math.min(pic.width, pic.height);
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff'; // see-through pictures: no black behind them
  g.fillRect(0, 0, SIDE, SIDE);
  g.drawImage(pic, ((pic.width - s) * at) / 100, ((pic.height - s) * at) / 100, s, s, 0, 0, SIDE, SIDE);
  const webp = c.toDataURL('image/webp', 0.85);
  return webp.startsWith('data:image/webp') ? webp : c.toDataURL('image/jpeg', 0.85); // Safari can't write WebP
}

export function ProfilePanel() {
  const me = useTrader();
  // Until your saved profile has arrived, saving would replace it with an empty one.
  const loaded = !!useLive(() => db.meta.get('settings:trader'), []);
  const [draft, setDraft] = useState<{ name?: string; photo?: string | null }>({});
  const [pic, setPic] = useState<ImageBitmap | null>(null);
  const [at, setAt] = useState(50);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const v = { ...me, ...draft };
  const choose = async (f: File) => {
    setMsg(null);
    try {
      const p = await createImageBitmap(f);
      const start = p.height > p.width ? 25 : 50; // faces sit in the upper part of a tall photo
      setPic(p); setAt(start); setDraft((d) => ({ ...d, photo: crop(p, start) }));
    } catch { setMsg({ ok: false, text: 'That file is not a picture this browser can open (use JPEG, PNG or WebP).' }); }
  };
  const save = async () => {
    setBusy(true); setMsg(null);
    try {
      await saveTrader(v);
      setDraft({}); setPic(null);
      setMsg({ ok: true, text: 'Profile saved. Your other devices show it too.' });
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); } finally { setBusy(false); }
  };
  useEffect(() => { if (location.hash === '#profile-h') document.getElementById('profile-h')?.scrollIntoView({ block: 'center' }); }, []);
  return (
    <section className="card panel" aria-labelledby="profile-h">
      <h2 id="profile-h">Profile</h2>
      <p className="muted">Your photo and trading name, shown in the menu on all your devices.</p>
      <div className="me-edit">
        <Avatar {...v} />
        <div>
          <div className="row">
            <label className="btn"><ImagePlus className="icon" aria-hidden />{v.photo ? 'Change photo' : 'Add a photo'}
              <input type="file" accept="image/*" className="sr" disabled={!loaded || busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void choose(f); }} />
            </label>
            {v.photo && <button className="btn" disabled={busy} onClick={() => { setPic(null); setDraft((d) => ({ ...d, photo: null })); }}>Remove photo</button>}
          </div>
          {pic && pic.width !== pic.height && (
            <label className="field"><span>Move the photo in the circle</span>
              <input type="range" min={0} max={100} value={at} onChange={(e) => { const n = Number(e.target.value); setAt(n); setDraft((d) => ({ ...d, photo: crop(pic, n) })); }} />
            </label>
          )}
          <label className="field"><span>Trading name</span>
            <input value={loaded ? v.name : ''} maxLength={MAX_NAME} disabled={!loaded || busy} autoComplete="nickname" onChange={(e) => { const name = e.target.value; setDraft((d) => ({ ...d, name })); setMsg(null); }} />
          </label>
          <div className="row"><button className="btn btn-primary" disabled={!loaded || busy || !Object.keys(draft).length} onClick={() => void save()}>Save profile</button></div>
        </div>
      </div>
      {!loaded && <p className="form-msg" role="status">Loading your profile. The first time on a device this needs a connection.</p>}
      {msg && <p className={`form-msg ${msg.ok ? 'ok' : 'bad'}`} role="status">{msg.text}</p>}
      <LogOutBox />
    </section>
  );
}

function LogOutBox() {
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const only = useLive(() => db.conflicts.count(), []) ?? 0; // copies that exist nowhere but here and in a backup made here
  const go = async () => {
    setBusy(true); setErr('');
    try { await logOut(); } catch (e) { setErr((e as Error).message); setBusy(false); setAsk(false); }
  };
  return (
    <div className="me-out">
      {!ask ? <button className="btn" onClick={() => { setAsk(true); setErr(''); }}><LogOut className="icon" aria-hidden />Log out</button> : (
        <div role="alertdialog" aria-label="Log out" aria-describedby="out-p">
          <p id="out-p"><strong>Log out?</strong> Everything is saved on the server first. Then this device's copy of your trades and journal is removed and its alerts are turned off.
            Cloudflare signs you out everywhere, so your other devices will ask you to sign in again; they keep their data.</p>
          {only > 0 && <p className="bad">This device also holds {only} older {only === 1 ? 'version' : 'versions'} of records that were changed on two devices at once. Download a full backup first if you want to keep {only === 1 ? 'it' : 'them'}.</p>}
          <div className="row">
            <button className="btn btn-danger" disabled={busy} onClick={() => void go()}>{busy ? 'Logging out…' : 'Yes, log out'}</button>
            <button className="btn" autoFocus disabled={busy} onClick={() => setAsk(false)}>Cancel</button>
          </div>
        </div>
      )}
      {err && <p className="form-msg bad" role="alert">{err}</p>}
    </div>
  );
}
