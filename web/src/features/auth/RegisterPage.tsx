import { type FormEvent, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { authRegister } from '../../app/api';
import { Button } from '../../components/Button';
import styles from './auth.module.css';
import { AuthShell, ErrorNote, errorMessage } from './shared';

export function RegisterPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      const trimmedName = displayName.trim();
      await authRegister({ email, password, ...(trimmedName ? { displayName: trimmedName } : {}) });
      navigate('/confirm-email', { state: { email } });
    } catch (reason) {
      setError(errorMessage(reason, 'Registration failed.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell title="Create account">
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
            autoComplete="new-password"
            aria-describedby="password-hint"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        <p className={styles.hint} id="password-hint">
          At least 12 characters with uppercase, lowercase, and a number.
        </p>
        <label className={styles.field} htmlFor="display-name">
          Display name (optional)
          <input
            id="display-name"
            data-glass="sunken"
            type="text"
            autoComplete="name"
            value={displayName}
            onChange={(event) => setDisplayName(event.target.value)}
          />
        </label>
        <ErrorNote message={error} />
        <Button type="submit" disabled={busy} aria-busy={busy}>
          {busy ? 'Creating account' : 'Create account'}
        </Button>
      </form>
      <div className={styles.links}>
        <Link to="/login">Sign in</Link>
      </div>
    </AuthShell>
  );
}
