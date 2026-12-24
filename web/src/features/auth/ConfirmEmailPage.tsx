import { type FormEvent, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { authConfirm, authResend } from '../../app/api';
import { Button } from '../../components/Button';
import styles from './auth.module.css';
import { AuthShell, ErrorNote, errorMessage, SuccessNote } from './shared';

export function ConfirmEmailPage() {
  const location = useLocation();
  const [params] = useSearchParams();
  const state = location.state as { email?: unknown } | null;
  const initialEmail = typeof state?.email === 'string' && state.email ? state.email : (params.get('email') ?? '');
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [resendBusy, setResendBusy] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      await authConfirm({ email, code });
      setConfirmed(true);
    } catch (reason) {
      setError(errorMessage(reason, 'Confirmation failed.'));
    } finally {
      setBusy(false);
    }
  }

  async function onResend() {
    if (resendBusy || resendCooldown || !email) return;
    setError('');
    setNotice('');
    setResendBusy(true);
    try {
      await authResend({ email });
      setNotice('A new confirmation code is on its way.');
      setResendCooldown(true);
      timer.current = setTimeout(() => setResendCooldown(false), 30_000);
    } catch (reason) {
      setError(errorMessage(reason, 'Could not resend the code.'));
    } finally {
      setResendBusy(false);
    }
  }

  if (confirmed) {
    return (
      <AuthShell title="Confirm email">
        <p className={styles.success} role="status">
          Email confirmed. If your account needs approval, you&apos;ll be able to sign in once it&apos;s activated.
        </p>
        <div className={styles.links}>
          <Link to="/login">Sign in</Link>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Confirm email">
      <form className={styles.form} onSubmit={onSubmit}>
        {initialEmail ? (
          <p className={styles.readonly}>We sent a code to {initialEmail}.</p>
        ) : (
          <label className={styles.field} htmlFor="email">
            Email
            <input
              id="email"
              data-glass="sunken"
              required
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
        )}
        <label className={styles.field} htmlFor="confirmation-code">
          Confirmation code
          <input
            id="confirmation-code"
            data-glass="sunken"
            required
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            onChange={(event) => setCode(event.target.value)}
          />
        </label>
        <ErrorNote message={error} />
        <SuccessNote message={notice} />
        <Button type="submit" disabled={busy} aria-busy={busy}>
          {busy ? 'Confirming' : 'Confirm email'}
        </Button>
      </form>
      <div className={styles.actions}>
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            void onResend();
          }}
          disabled={resendBusy || resendCooldown || !email}
        >
          {resendCooldown ? 'Code resent' : 'Resend code'}
        </Button>
      </div>
      <div className={styles.links}>
        <Link to="/login">Sign in</Link>
      </div>
    </AuthShell>
  );
}
