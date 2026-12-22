import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronDown, Upload, Download, RefreshCw, LogOut, Eye, EyeOff, Trash2, UserRound } from 'lucide-react';
import type { User } from '@supabase/supabase-js';
import { useStore, pickData, type DataState } from '../store/store';
import { supabase, displayName, avatarUrl, signInMethod } from '../lib/supabase';
import { useSync, syncNow, stopSync } from '../lib/sync';
import { hevyCount, fullHevySync } from '../lib/hevy';
import { parseCsv } from '../lib/csvImport';
import { downloadFile, todayStr, cn } from '../lib/utils';
import { ProfileSection } from '../components/ProfileForm';
import { Button, Card, Field, IconButton, Input, PageHeader, Segmented, toast, errMsg } from '../components/ui';

function Section({ title, children, defaultOpen }: { title: string; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(!!defaultOpen);
  return (
    <Card className="p-0">
      <button onClick={() => setOpen(!open)} className="flex w-full items-center justify-between px-4 py-3.5 font-semibold">
        {title}
        <ChevronDown className={cn('size-5 text-muted transition', open && 'rotate-180')} />
      </button>
      {open && <div className="border-t border-line px-4 py-4">{children}</div>}
    </Card>
  );
}

function AccountCard({ user }: { user: User | null }) {
  const [imgOk, setImgOk] = useState(true);
  const pic = avatarUrl(user);
  return (
    <div className="flex items-center gap-3 rounded-xl bg-surface-2 p-3">
      {pic && imgOk ? (
        <img src={pic} alt="" referrerPolicy="no-referrer" onError={() => setImgOk(false)} className="size-12 rounded-full object-cover" />
      ) : (
        <div className="flex size-12 items-center justify-center rounded-full bg-accent/15 text-accent">
          <UserRound className="size-6" />
        </div>
      )}
      <div className="min-w-0">
        <div className="truncate font-semibold">{user ? displayName(user) : '…'}</div>
        <div className="truncate text-sm text-muted">{user?.email}</div>
        {user && <div className="text-xs text-muted">Signed in with {signInMethod(user)}</div>}
      </div>
    </div>
  );
}

function DeleteAccountButton() {
  const [busy, setBusy] = useState(false);
  async function del() {
    if (!supabase) return;
    if (!confirm('Delete your account? This permanently removes your account and all cloud data (food log, workouts, plans).')) return;
    if (prompt('Type DELETE to confirm') !== 'DELETE') return toast('Account not deleted', 'error');
    setBusy(true);
    try {
      stopSync();
      const { error } = await supabase.rpc('delete_my_account');
      if (error) {
        throw new Error(/function|schema cache|not find/i.test(error.message)
          ? 'Account deletion is not set up yet: run the latest supabase/schema.sql in Supabase → SQL Editor.'
          : error.message);
      }
      useStore.getState().resetAll();
      await supabase.auth.signOut({ scope: 'local' });
      location.href = '/';
    } catch (err) {
      toast(errMsg(err), 'error');
      setBusy(false);
    }
  }
  return (
    <Button variant="danger" onClick={del} loading={busy}>
      {!busy && <Trash2 className="size-4" />} Delete account
    </Button>
  );
}

export default function Settings() {
  const { profile, setProfile, settings, setSettings } = useStore();
  const sync = useSync();
  const [user, setUser] = useState<User | null>(null);
  useEffect(() => {
    supabase?.auth.getSession().then(({ data }) => setUser(data.session?.user ?? null)); // local, works offline
  }, []);

  return (
    <>
      <PageHeader
        title="Settings"
        right={
          <Link to="/">
            <IconButton aria-label="Back">
              <ChevronLeft className="size-5" />
            </IconButton>
          </Link>
        }
      />
      <div className="flex flex-col gap-3 px-4 pt-4">
        <Section title="Body & activity">
          <ProfileSection p={profile} set={setProfile} section="body" />
        </Section>
        <Section title="Goal">
          <ProfileSection p={profile} set={setProfile} section="goal" />
        </Section>
        <Section title="Daily targets">
          <ProfileSection p={profile} set={setProfile} section="targets" />
        </Section>
        <Section title="Training preferences">
          <ProfileSection p={profile} set={setProfile} section="training" />
        </Section>

        <Section title="Hevy" defaultOpen={!settings.hevyApiKey}>
          <HevySettings />
        </Section>

        <Section title="Import workouts / weight (CSV)">
          <CsvImport />
        </Section>

        <Section title="Workout settings">
          <Field label="Default rest timer">
            <Segmented
              value={String(settings.restTimerSec)}
              onChange={(v) => setSettings({ restTimerSec: Number(v) })}
              options={['0', '60', '90', '120', '180'].map((v) => ({ value: v, label: v === '0' ? 'Off' : `${Number(v) / 60}m` }))}
            />
          </Field>
        </Section>

        <Section title="Account & data">
          <div className="flex flex-col gap-3">
            {supabase ? (
              <>
                <AccountCard user={user} />
                <div className="text-sm text-muted">
                  Cloud sync: {sync.status}
                  {sync.last ? ` · last ${new Date(sync.last).toLocaleTimeString()}` : ''}
                  {sync.error && <div className="text-danger">{sync.error}</div>}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="secondary" onClick={() => syncNow()}>
                    <RefreshCw className="size-4" /> Sync now
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={async () => {
                      if (!confirm('Sign out? Data stays on this device and in the cloud.')) return;
                      await supabase!.auth.signOut();
                    }}
                  >
                    <LogOut className="size-4" /> Sign out
                  </Button>
                </div>
                <DeleteAccountButton />
              </>
            ) : (
              <div className="rounded-xl bg-surface-2 p-3 text-sm text-muted">
                On-device mode: your data is saved in this browser only. Add Supabase (see README) to get an account and sync between your phone and computer. Export a backup now and then.
              </div>
            )}
            <BackupButtons />
          </div>
        </Section>

        <Section title="AI & privacy">
          <div className="flex flex-col gap-3 text-sm text-muted">
            <p>
              Food photos, descriptions, plan requests and Coach messages are sent to <b className="text-text">Anthropic Claude</b> or <b className="text-text">Google Gemini</b> (whichever key is set up) through this app's server function to generate answers. Your data isn't
              sold or shared with anyone else. Hevy requests go only to Hevy. Food lookups use USDA FoodData Central and Open Food Facts.
            </p>
            <label className="flex items-center gap-3 text-text">
              <input type="checkbox" checked={settings.aiConsent} onChange={(e) => setSettings({ aiConsent: e.target.checked })} className="size-5 accent-[var(--color-accent)]" />
              Allow AI features
            </label>
          </div>
        </Section>

        <p className="py-4 text-center text-xs text-muted">Locked · nutrition estimates are approximate and not medical advice.</p>
      </div>
    </>
  );
}

function HevySettings() {
  const { settings, setSettings } = useStore();
  const [key, setKey] = useState(settings.hevyApiKey);
  const [show, setShow] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  async function connect() {
    setSettings({ hevyApiKey: key.trim() });
    setMsg('Checking key…');
    try {
      const n = await hevyCount();
      setMsg(`Key works — ${n} workouts in Hevy. Importing…`);
      const r = await fullHevySync(setMsg);
      toast(`Hevy connected: ${r.added} workouts imported`, 'success');
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setMsg(null);
    }
  }
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted">
        Get your API key at <b className="text-text">hevy.com → Settings → Developer</b> (needs Hevy Pro). Locked imports your workouts, routines and exercises, and can send workouts and AI-planned routines
        back to Hevy.
      </p>
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Input type={show ? 'text' : 'password'} value={key} onChange={(e) => setKey(e.target.value)} placeholder="Hevy API key" autoComplete="off" className="pr-10" />
          <button className="absolute top-1/2 right-2 -translate-y-1/2 p-1 text-muted" onClick={() => setShow(!show)} aria-label="Show key">
            {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        </div>
        <Button onClick={connect} loading={!!msg} disabled={!key.trim()}>
          {settings.hevyApiKey ? 'Sync' : 'Connect'}
        </Button>
      </div>
      {msg && <div className="text-sm text-muted">{msg}</div>}
      {settings.hevyLastSync && <div className="text-xs text-muted">Last synced {new Date(settings.hevyLastSync).toLocaleString()}</div>}
      <label className="flex items-center gap-3 text-sm">
        <input type="checkbox" checked={settings.pushToHevy} onChange={(e) => setSettings({ pushToHevy: e.target.checked })} className="size-5 accent-[var(--color-accent)]" />
        Also save workouts I finish here to Hevy
      </label>
      {settings.hevyApiKey && (
        <button
          className="text-left text-sm text-danger"
          onClick={() => {
            setSettings({ hevyApiKey: '', hevyLastSync: undefined, pushToHevy: false });
            setKey('');
          }}
        >
          Disconnect Hevy
        </button>
      )}
    </div>
  );
}

function CsvImport() {
  const ref = useRef<HTMLInputElement>(null);
  const units = useStore((s) => s.profile.units);
  const [assumeLbs, setAssumeLbs] = useState(units === 'imperial');
  async function onFile(f?: File) {
    if (!f) return;
    try {
      const res = parseCsv(await f.text(), assumeLbs);
      const s = useStore.getState();
      if (res.kind === 'workouts') {
        const r = s.mergeWorkouts(res.workouts);
        toast(`${res.format} import: ${r.added} workouts added${r.updated ? `, ${r.updated} updated` : ''}`, 'success');
      } else if (res.kind === 'measurements') {
        for (const w of res.weights) s.addWeight(w);
        toast(`Imported ${res.weights.length} weight entries`, 'success');
      } else {
        toast(`Unrecognized CSV columns: ${res.headers.slice(0, 6).join(', ')}`, 'error');
      }
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      if (ref.current) ref.current.value = '';
    }
  }
  return (
    <div className="flex flex-col gap-3 text-sm">
      <p className="text-muted">
        In Hevy: <b className="text-text">Profile → Settings → Export & Import Data → Export Workouts</b> (or Export Measurements for body weight). Strong-app CSVs work too. Re-importing is safe —
        duplicates are skipped.
      </p>
      <label className="flex items-center gap-3">
        <input type="checkbox" checked={assumeLbs} onChange={(e) => setAssumeLbs(e.target.checked)} className="size-5 accent-[var(--color-accent)]" />
        Unlabeled weight columns are in lb
      </label>
      <input ref={ref} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
      <Button variant="secondary" onClick={() => ref.current?.click()}>
        <Upload className="size-4" /> Choose CSV file
      </Button>
    </div>
  );
}

function BackupButtons() {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={() => downloadFile(`locked-backup-${todayStr()}.json`, JSON.stringify({ app: 'locked', version: 1, data: pickData(useStore.getState()) }))}>
          <Download className="size-4" /> Export backup
        </Button>
        <Button variant="secondary" onClick={() => ref.current?.click()}>
          <Upload className="size-4" /> Restore
        </Button>
      </div>
      <input
        ref={ref}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          try {
            const parsed = JSON.parse(await f.text());
            const data = (parsed.data || parsed) as Partial<DataState>;
            if (!data.profile) throw new Error('Not a Locked backup file');
            if (!confirm('Replace all data in the app with this backup?')) return;
            const now = Date.now();
            const meta = Object.fromEntries(Object.keys(data).map((k) => [k, now]));
            useStore.getState().applyRemote(data, meta);
            toast('Backup restored', 'success');
          } catch (err) {
            toast(errMsg(err), 'error');
          }
        }}
      />
      <Button
        variant="danger"
        onClick={() => {
          if (!confirm('Erase ALL data on this device? (Cloud copy, if any, will be overwritten on next sync.)')) return;
          if (!confirm('Really erase everything? This cannot be undone.')) return;
          useStore.getState().resetAll();
          location.href = '/';
        }}
      >
        Erase all data
      </Button>
    </>
  );
}
