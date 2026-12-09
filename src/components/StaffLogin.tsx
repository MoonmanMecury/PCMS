'use client';

import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import type { User } from '@/types';
import { Button } from './ui/Button';
import { Input } from './ui/Input';
import { ArrowRight, Eye, EyeOff, Package, Route } from 'lucide-react';
import styles from './StaffLogin.module.css';

interface Session {
  user: User;
  token: string;
  expiresAt: number;
}

export function StaffLogin({ children }: { children: (user: User, token: string, signOut: () => void) => ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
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
    if (!session) return;
    const controller = new AbortController();
    function expire() {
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
      setSession({
        user: { id: user.user_id, employeeNumber: user.employee_number, username: user.username,
          fullName: user.full_name, role: user.role, mobilePhone: user.mobile_phone, homeBranchId: user.home_branch_id },
        token: access_token, expiresAt: Date.now() + expires_in_seconds * 1000,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to reach PCMS.');
    } finally { setBusy(false); }
  }

  if (session) return children(session.user, session.token, () => {
    setSession(null);
    void fetch('/api/v1/auth/logout', {
      method: 'POST', headers: { Authorization: 'Bearer ' + session.token }, keepalive: true,
    }).then(response => {
      if (!response.ok && response.status !== 401) setError('Signed out locally. Server revocation could not be confirmed.');
    }).catch(() => setError('Signed out locally. Server revocation could not be confirmed.'));
  });

  return <main className={styles.page}>
    <div className={styles.panel}>
      <div className={styles.brand}>
        <div className={styles.wordmark}><Package aria-hidden="true" /> Platinum Courier</div>
        <div aria-hidden="true" className={styles.route}><Route strokeWidth={0.85} /></div>
      </div>
      <form method="post" onSubmit={submit} className={styles.form} aria-labelledby="login-title">
        <div><h1 id="login-title">Staff sign in</h1>
          <p>Use your staff account to open your workspace.</p></div>
        <Input name="username" label="Staff username" autoComplete="username" autoCapitalize="none" spellCheck={false} required />
        <div className={styles.password}>
          <Input name="password" label="Password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" required />
          <button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword(value => !value)}>
            {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        </div>
        {error && <p role="alert" className={styles.error}>{error}</p>}
        <Button type="submit" fullWidth loading={busy} rightIcon={<ArrowRight size={17} />}>{busy ? 'Signing in…' : 'Sign in'}</Button>
      </form>
    </div>
  </main>;
}
