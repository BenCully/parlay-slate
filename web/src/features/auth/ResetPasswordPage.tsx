import { type FormEvent, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { authReset } from '../../app/api';
import { Button } from '../../components/Button';
import styles from './auth.module.css';
import { AuthShell, ErrorNote, errorMessage } from './shared';

export function ResetPasswordPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const state = location.state as { email?: unknown } | null;
  const initialEmail = typeof state?.email === 'string' && state.email ? state.email : (params.get('email') ?? '');
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setError('');
    setBusy(true);
    try {
      await authReset({ email, code, password });
      navigate('/login');
    } catch (reason) {
      setError(errorMessage(reason, 'Password reset failed.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell title="Reset password">
      <form className={styles.form} onSubmit={onSubmit}>
        {initialEmail ? (
          <p className={styles.readonly}>Resetting the password for {initialEmail}.</p>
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
        <label className={styles.field} htmlFor="reset-code">
          Reset code
          <input
            id="reset-code"
            data-glass="sunken"
            required
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            onChange={(event) => setCode(event.target.value)}
          />
        </label>
        <label className={styles.field} htmlFor="password">
          New password
          <input
            id="password"
            data-glass="sunken"
            required
            type="password"
            autoComplete="new-password"
            aria-describedby="password-hint"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        <p className={styles.hint} id="password-hint">
          At least 12 characters with uppercase, lowercase, and a number.
        </p>
        <label className={styles.field} htmlFor="confirm-password">
          Confirm new password
          <input
            id="confirm-password"
            data-glass="sunken"
            required
            type="password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
          />
        </label>
        <ErrorNote message={error} />
        <Button type="submit" disabled={busy} aria-busy={busy}>
          {busy ? 'Resetting password' : 'Reset password'}
        </Button>
      </form>
      <div className={styles.links}>
        <Link to="/login">Sign in</Link>
      </div>
    </AuthShell>
  );
}
