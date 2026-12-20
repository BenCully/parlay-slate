import { type FormEvent, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { LoginChallengeDto } from '../../../../shared/auth-contracts.js';
import { authLogin } from '../../app/api';
import { Button } from '../../components/Button';
import styles from './auth.module.css';
import { AuthShell, ErrorNote, errorMessage, safeNext } from './shared';

export function LoginPage() {
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [challenge, setChallenge] = useState<LoginChallengeDto | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleResult(result: Awaited<ReturnType<typeof authLogin>>) {
    if ('challenge' in result) {
      setChallenge(result);
      setError('');
      return;
    }
    window.location.assign(result.location);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      if (challenge) {
        const challengeEmail = challenge.email || email;
        const result =
          challenge.challenge === 'new_password_required'
            ? await authLogin({
                email: challengeEmail,
                challengeSession: challenge.challengeSession,
                newPassword,
                next,
              })
            : await authLogin({ email: challengeEmail, challengeSession: challenge.challengeSession, totpCode, next });
        await handleResult(result);
      } else {
        const result = await authLogin({ email, password, next });
        await handleResult(result);
      }
    } catch (reason) {
      setError(errorMessage(reason, 'Sign-in failed.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell title="Sign in">
      {challenge?.challenge === 'new_password_required' ? (
        <form className={styles.form} onSubmit={onSubmit}>
          <p className={styles.hint}>Choose a new password to finish signing in.</p>
          <label className={styles.field} htmlFor="new-password">
            New password
            <input
              id="new-password"
              data-glass="sunken"
              required
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
            />
          </label>
          <p className={styles.hint}>At least 12 characters with uppercase, lowercase, and a number.</p>
          <ErrorNote message={error} />
          <Button type="submit" disabled={busy} aria-busy={busy}>
            {busy ? 'Signing in' : 'Set new password'}
          </Button>
        </form>
      ) : challenge?.challenge === 'software_token_mfa' ? (
        <form className={styles.form} onSubmit={onSubmit}>
          <p className={styles.hint}>Enter the 6-digit code from your authenticator app.</p>
          <label className={styles.field} htmlFor="totp-code">
            Authenticator code
            <input
              id="totp-code"
              data-glass="sunken"
              required
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={totpCode}
              onChange={(event) => setTotpCode(event.target.value)}
            />
          </label>
          <ErrorNote message={error} />
          <Button type="submit" disabled={busy} aria-busy={busy}>
            {busy ? 'Signing in' : 'Verify code'}
          </Button>
        </form>
      ) : (
        <form className={styles.form} onSubmit={onSubmit}>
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
          <label className={styles.field} htmlFor="password">
            Password
            <input
              id="password"
              data-glass="sunken"
              required
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
          <ErrorNote message={error} />
          <Button type="submit" disabled={busy} aria-busy={busy}>
            {busy ? 'Signing in' : 'Sign in'}
          </Button>
        </form>
      )}
      <div className={styles.links}>
        <Link to="/register">Create an account</Link>
        <Link to="/confirm-email">Confirm your email</Link>
        <Link to="/forgot-password">Forgot password?</Link>
      </div>
    </AuthShell>
  );
}
