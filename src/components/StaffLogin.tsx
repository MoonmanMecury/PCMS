'use client';

import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import type { User } from '@/types';
import { Button } from './ui/Button';
import { Input } from './ui/Input';
import { Eye, EyeOff, Package } from 'lucide-react';
import styles from './StaffLogin.module.css';

interface Session {
  user: User;
  token: string;
  expiresAt: number;
}

const SESSION_KEY = 'pcms.staff-session';

function saveSession(session: Session | null) {
  try {
    if (session) sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // Sign-in remains available when browser storage is disabled.
  }
}

export function StaffLogin({ children }: { children: (user: User, token: string, signOut: () => void) => ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [restoring, setRestoring] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('password')) return;
    url.searchParams.delete('username');
    url.searchParams.delete('password');
    window.history.replaceState(window.history.state, '', url);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    async function restore() {
      try {
        const raw = sessionStorage.getItem(SESSION_KEY);
        if (!raw) return;
        const saved = JSON.parse(raw) as Session;
        if (!saved?.user?.id || typeof saved.token !== 'string' ||
          !Number.isFinite(saved.expiresAt) || saved.expiresAt <= Date.now()) {
          saveSession(null);
          return;
        }

        const response = await fetch('/api/v1/auth/me', {
          headers: { Authorization: 'Bearer ' + saved.token },
          signal: controller.signal, cache: 'no-store',
        });
        if (controller.signal.aborted) return;
        if (response.status === 401 || response.status === 403) {
          saveSession(null);
          setError('Your session has ended. Sign in again.');
          return;
        }
        if (!response.ok) throw new Error('Unable to restore session.');
        const { data } = await response.json();
        if (controller.signal.aborted) return;
        if (data.user_id !== saved.user.id || saved.expiresAt <= Date.now()) {
          saveSession(null);
          return;
        }
        setSession(saved);
      } catch {
        if (!controller.signal.aborted) setError('Could not restore your session. Sign in again or refresh to retry.');
      } finally {
        if (!controller.signal.aborted) setRestoring(false);
      }
    }
    void restore();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!session) return;
    const controller = new AbortController();
    function expire() {
      saveSession(null);
      setSession(null);
      setError('Your session has ended. Sign in again.');
    }
    async function checkSession() {
      try {
        const response = await fetch('/api/v1/auth/me', {
          headers: { Authorization: 'Bearer ' + session?.token },
          signal: controller.signal, cache: 'no-store',
        });
        if (!controller.signal.aborted && (response.status === 401 || response.status === 403)) expire();
      } catch { /* Temporary loss of connectivity does not extend the expiry. */ }
    }
    const timer = window.setTimeout(expire, Math.max(0, session.expiresAt - Date.now()));
    const interval = window.setInterval(checkSession, 60000);
    window.addEventListener('focus', checkSession);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      window.clearInterval(interval);
      window.removeEventListener('focus', checkSession);
    };
  }, [session]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/v1/auth/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: form.get('username'), password: form.get('password') }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || 'Sign-in failed.');
      const { user, access_token, expires_in_seconds } = result.data;
      setShowPassword(false);
      const nextSession: Session = {
        user: { id: user.user_id, employeeNumber: user.employee_number, username: user.username,
          fullName: user.full_name, role: user.role, mobilePhone: user.mobile_phone, homeBranchId: user.home_branch_id, tenantId: user.tenant_id },
        token: access_token, expiresAt: Date.now() + expires_in_seconds * 1000,
      };
      saveSession(nextSession);
      setSession(nextSession);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to reach PCMS.');
    } finally { setBusy(false); }
  }

  if (session) return children(session.user, session.token, () => {
    saveSession(null);
    setSession(null);
    void fetch('/api/v1/auth/logout', {
      method: 'POST', headers: { Authorization: 'Bearer ' + session.token }, keepalive: true,
    }).then(response => {
      if (!response.ok && response.status !== 401) setError('Signed out locally. Server revocation could not be confirmed.');
    }).catch(() => setError('Signed out locally. Server revocation could not be confirmed.'));
  });

  return <main className={styles.page}>
    <section className={styles.panel} aria-labelledby={restoring ? undefined : "login-title"}>
      <div className={styles.wordmark}><Package aria-hidden="true" size={20} /> Platinum Courier</div>
      {restoring ? <p className={styles.form} role="status">Checking your session…</p> : <form method="post" onSubmit={submit} className={styles.form} aria-labelledby="login-title">
        <h1 id="login-title">Staff sign in</h1>
        <Input name="username" label="Staff username" autoComplete="username" autoCapitalize="none" spellCheck={false} required />
        <div className={styles.password}>
          <Input name="password" label="Password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" required />
          <button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword(value => !value)}>
            {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        </div>
        {error && <p role="alert" className={styles.error}>{error}</p>}
        <Button type="submit" fullWidth loading={busy}>{busy ? 'Signing in…' : 'Sign in'}</Button>
      </form>}
    </section>
  </main>;
}
