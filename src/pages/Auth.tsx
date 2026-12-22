import { useEffect, useState } from 'react';
import { Lock } from 'lucide-react';
import { supabase, authErrorFromUrl, cleanAuthParamsFromUrl } from '../lib/supabase';
import { Button, Field, Input, Segmented, toast, errMsg } from '../components/ui';

export default function Auth() {
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const err = authErrorFromUrl();
    if (err) {
      toast(/expired|invalid/i.test(err) ? 'That email link expired. Sign in, or request a new one.' : err, 'error');
      cleanAuthParamsFromUrl();
    }
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    setBusy(true);
    try {
      if (mode === 'in') {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else {
        const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: window.location.origin } });
        if (error) throw error;
        if (!data.session) toast('Check your email to confirm your account, then sign in.', 'success');
      }
    } catch (err) {
      toast(errMsg(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function reset() {
    if (!supabase || !email) return toast('Enter your email first', 'error');
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin });
    toast(error ? error.message : 'Password reset email sent.', error ? 'error' : 'success');
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 px-6">
      <div className="flex flex-col items-center gap-3 text-center">
        <div className="flex size-16 items-center justify-center rounded-2xl bg-accent text-accent-ink">
          <Lock className="size-8" strokeWidth={2.5} />
        </div>
        <h1 className="text-3xl font-black tracking-tight">Locked</h1>
        <p className="text-muted">Nutrition, training and cardio — with an AI coach. Synced across your devices.</p>
      </div>
      <Segmented
        value={mode}
        onChange={setMode}
        options={[
          { value: 'in', label: 'Sign in' },
          { value: 'up', label: 'Create account' },
        ]}
      />
      <form onSubmit={submit} className="flex flex-col gap-3">
        <Field label="Email">
          <Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Password">
          <Input
            type="password"
            autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
            minLength={6}
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        <Button type="submit" size="lg" loading={busy} className="mt-2">
          {mode === 'in' ? 'Sign in' : 'Create account'}
        </Button>
        {mode === 'in' && (
          <button type="button" onClick={reset} className="text-sm text-muted underline-offset-4 hover:underline">
            Forgot password?
          </button>
        )}
      </form>
    </div>
  );
}
