import { type FormEvent, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { authForgot } from '../../app/api';
import { Button } from '../../components/Button';
import styles from './auth.module.css';
import { AuthShell, ErrorNote, errorMessage } from './shared';

export function ForgotPasswordPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      await authForgot({ email });
      navigate('/reset-password', { state: { email } });
    } catch (reason) {
      setError(errorMessage(reason, 'Could not start the password reset.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell title="Forgot password">
      <form className={styles.form} onSubmit={onSubmit}>
        <p className={styles.hint}>Enter your email and we&apos;ll send a reset code.</p>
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
        <ErrorNote message={error} />
        <Button type="submit" disabled={busy} aria-busy={busy}>
          {busy ? 'Sending code' : 'Send reset code'}
        </Button>
      </form>
      <div className={styles.links}>
        <Link to="/login">Sign in</Link>
      </div>
    </AuthShell>
  );
}
