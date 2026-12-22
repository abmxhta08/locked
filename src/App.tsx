import { lazy, Suspense, useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { Home, Utensils, Dumbbell, CalendarDays, MessageCircle } from 'lucide-react';
import type { Session } from '@supabase/supabase-js';
import { useStore } from './store/store';
import { supabase, cleanAuthParamsFromUrl } from './lib/supabase';
import { startSync, stopSync } from './lib/sync';
import { Toaster, Spinner, toast } from './components/ui';
import { ErrorBoundary } from './components/ErrorBoundary';
import { cn } from './lib/utils';
import Auth from './pages/Auth';
import Onboarding from './pages/Onboarding';
import Today from './pages/Today';
import Food from './pages/Food';
const Train = lazy(() => import('./pages/Train'));
const ActiveWorkoutPage = lazy(() => import('./pages/ActiveWorkout'));
const Plan = lazy(() => import('./pages/Plan'));
const Coach = lazy(() => import('./pages/Coach'));
const Progress = lazy(() => import('./pages/Progress'));
const Settings = lazy(() => import('./pages/Settings'));

const TABS = [
  { to: '/', label: 'Today', icon: Home },
  { to: '/food', label: 'Food', icon: Utensils },
  { to: '/train', label: 'Train', icon: Dumbbell },
  { to: '/plan', label: 'Plan', icon: CalendarDays },
  { to: '/coach', label: 'Coach', icon: MessageCircle },
];

function useHydrated() {
  const [h, setH] = useState(useStore.persist.hasHydrated());
  useEffect(() => {
    const unsub = useStore.persist.onFinishHydration(() => setH(true));
    setH(useStore.persist.hasHydrated());
    return unsub;
  }, []);
  return h;
}

async function askNewPassword() {
  if (!supabase) return;
  for (;;) {
    const pw = window.prompt('Choose a new password (at least 6 characters):');
    if (pw === null) return toast('Password not changed. You can reset it again from the sign-in screen.', 'error');
    if (pw.length < 6) continue;
    const { error } = await supabase.auth.updateUser({ password: pw });
    if (error) return toast(error.message, 'error');
    return toast('Password updated.', 'success');
  }
}

export default function App() {
  const hydrated = useHydrated();
  const onboarded = useStore((s) => s.profile.onboarded);
  const active = useStore((s) => s.active);
  const [session, setSession] = useState<Session | null | undefined>(supabase ? undefined : null);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      if (data.session) cleanAuthParamsFromUrl(); // tidy tokens left by email confirm/reset links
    });
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (s) cleanAuthParamsFromUrl();
      if (event === 'PASSWORD_RECOVERY') setTimeout(askNewPassword, 300); // opened a "reset password" email link
    });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    if (session?.user) startSync(session.user.id);
    else stopSync();
  }, [session?.user?.id, hydrated]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!hydrated || session === undefined) {
    return (
      <div className="flex h-dvh items-center justify-center">
        <Spinner className="size-8" />
      </div>
    );
  }
  if (supabase && !session) return (<><Auth /><Toaster /></>);
  if (!onboarded) return (<><Onboarding /><Toaster /></>);

  return (
    <div className="mx-auto min-h-dvh max-w-lg pb-24">
      <Toaster />
      <ErrorBoundary>
      <Suspense
        fallback={
          <div className="flex h-[60dvh] items-center justify-center">
            <Spinner className="size-7" />
          </div>
        }
      >
      <Routes>
        <Route path="/" element={<Today />} />
        <Route path="/food" element={<Food />} />
        <Route path="/train" element={<Train />} />
        <Route path="/workout" element={<ActiveWorkoutPage />} />
        <Route path="/plan" element={<Plan />} />
        <Route path="/coach" element={<Coach />} />
        <Route path="/progress" element={<Progress />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="*" element={<Navigate to="/" />} />
      </Routes>
      </Suspense>
      </ErrorBoundary>
      <nav className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-line bg-bg/95 backdrop-blur">
        <div className="mx-auto grid max-w-lg grid-cols-5">
          {TABS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to === '/train' && active ? '/workout' : to}
              end={to === '/'}
              className={({ isActive }) =>
                cn('relative flex flex-col items-center gap-0.5 pt-2 pb-1 text-[11px] font-medium', isActive ? 'text-accent' : 'text-muted')
              }
            >
              <Icon className="size-6" />
              {label}
              {to === '/train' && active && <span className="absolute top-1.5 right-[30%] size-2 rounded-full bg-accent" />}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
