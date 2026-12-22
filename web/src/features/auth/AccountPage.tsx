import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type ChangeEvent, type FormEvent, useEffect, useRef, useState } from 'react';
import type { MfaSetupDto } from '../../../../shared/auth-contracts.js';
import {
  changePassword,
  fetchMe,
  mfaDisable,
  mfaSetup,
  mfaVerifySetup,
  removeAvatar,
  updateMe,
  uploadAvatar,
} from '../../app/api';
import { Button } from '../../components/Button';
import { Skeleton } from '../../components/Skeleton';
import shell from '../../styles/ui.module.css';
import styles from './auth.module.css';
import { prepareAvatar } from './avatar';
import { ProfilePicture } from './ProfilePicture';
import { ErrorNote, errorMessage, SuccessNote } from './shared';

export function AccountPage() {
  const queryClient = useQueryClient();
  const me = useQuery({ queryKey: ['auth-me'], queryFn: fetchMe });
  const user = me.data;

  const [displayName, setDisplayName] = useState('');
  const [profileError, setProfileError] = useState('');
  const [profileNote, setProfileNote] = useState('');
  const [profileBusy, setProfileBusy] = useState(false);
  const [avatarAction, setAvatarAction] = useState<'upload' | 'remove' | null>(null);
  const [avatarError, setAvatarError] = useState('');
  const [avatarNote, setAvatarNote] = useState('');
  const avatarInput = useRef<HTMLInputElement>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [passwordNote, setPasswordNote] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);

  const [setup, setSetup] = useState<MfaSetupDto | null>(null);
  const qrSrc = setup ? qrImageSrc(setup.qrCodeDataUrl) : null;
  const [setupCode, setSetupCode] = useState('');
  const [mfaError, setMfaError] = useState('');
  const [mfaNote, setMfaNote] = useState('');
  const [mfaBusy, setMfaBusy] = useState(false);
  const [disablePassword, setDisablePassword] = useState('');

  useEffect(() => {
    if (user) setDisplayName(user.displayName ?? '');
  }, [user?.userId, user?.displayName]);

  async function invalidate() {
    await queryClient.invalidateQueries({ queryKey: ['auth-me'] });
    await queryClient.invalidateQueries({ queryKey: ['bootstrap'] });
    await queryClient.invalidateQueries({ queryKey: ['run-history'] });
    await queryClient.invalidateQueries({ queryKey: ['run'] });
    await queryClient.invalidateQueries({ queryKey: ['user-usage'] });
  }

  async function onProfileSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (profileBusy) return;
    setProfileError('');
    setProfileNote('');
    setProfileBusy(true);
    try {
      await updateMe(displayName.trim());
      await invalidate();
      setProfileNote('Profile saved.');
    } catch (reason) {
      setProfileError(errorMessage(reason, 'Could not save your profile.'));
    } finally {
      setProfileBusy(false);
    }
  }

  async function onAvatarFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || avatarAction) return;
    setAvatarError('');
    setAvatarNote('');
    setAvatarAction('upload');
    try {
      await uploadAvatar(await prepareAvatar(file));
      await invalidate();
      setAvatarNote('Profile picture saved.');
    } catch (reason) {
      setAvatarError(errorMessage(reason, 'Could not save that picture.'));
    } finally {
      setAvatarAction(null);
    }
  }

  async function onRemoveAvatar() {
    if (avatarAction) return;
    setAvatarError('');
    setAvatarNote('');
    setAvatarAction('remove');
    try {
      await removeAvatar();
      await invalidate();
      setAvatarNote('Profile picture removed.');
    } catch (reason) {
      setAvatarError(errorMessage(reason, 'Could not remove the profile picture.'));
    } finally {
      setAvatarAction(null);
    }
  }

  async function onPasswordSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (passwordBusy) return;
    setPasswordError('');
    setPasswordNote('');
    setPasswordBusy(true);
    try {
      await changePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setPasswordNote('Password changed.');
    } catch (reason) {
      setPasswordError(errorMessage(reason, 'Could not change your password.'));
    } finally {
      setPasswordBusy(false);
    }
  }

  async function onEnableMfa() {
    if (mfaBusy) return;
    setMfaError('');
    setMfaNote('');
    setMfaBusy(true);
    try {
      const result = await mfaSetup();
      setSetup(result);
      setSetupCode('');
    } catch (reason) {
      setMfaError(errorMessage(reason, 'Could not start authenticator setup.'));
    } finally {
      setMfaBusy(false);
    }
  }

  async function onVerifyMfa(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mfaBusy) return;
    setMfaError('');
    setMfaNote('');
    setMfaBusy(true);
    try {
      await mfaVerifySetup(setupCode);
      setSetup(null);
      setSetupCode('');
      await invalidate();
      setMfaNote('Authenticator app enabled.');
    } catch (reason) {
      setMfaError(errorMessage(reason, 'Could not verify that code.'));
    } finally {
      setMfaBusy(false);
    }
  }

  async function onDisableMfa(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mfaBusy) return;
    setMfaError('');
    setMfaNote('');
    setMfaBusy(true);
    try {
      await mfaDisable({ currentPassword: disablePassword });
      setDisablePassword('');
      await invalidate();
      setMfaNote('Authenticator app disabled.');
    } catch (reason) {
      setMfaError(errorMessage(reason, 'Could not disable the authenticator app.'));
    } finally {
      setMfaBusy(false);
    }
  }

  if (me.isPending || !user) {
    return (
      <section className={styles.accountPage}>
        <h1 className={shell.pageTitle}>Account</h1>
        {me.isPending ? (
          <Skeleton variant="form" label="Loading your account." />
        ) : (
          <ErrorNote message={errorMessage(me.error, 'Could not load your account.')} />
        )}
      </section>
    );
  }

  return (
    <section className={styles.accountPage}>
      <h1 className={shell.pageTitle}>Account</h1>

      <section className={styles.section} data-pane="" aria-labelledby="profile-heading">
        <h2 id="profile-heading">Profile</h2>
        <div className={styles.profileRow}>
          <ProfilePicture
            name={user.displayName || user.email}
            revision={user.avatarRevision}
            size={72}
            alt="Profile picture"
          />
          <div className={styles.actions}>
            <Button
              type="button"
              onClick={() => avatarInput.current?.click()}
              disabled={avatarAction !== null}
              aria-busy={avatarAction === 'upload'}
            >
              {avatarAction === 'upload' ? 'Saving picture' : 'Choose picture'}
            </Button>
            {user.avatarRevision ? (
              <Button
                type="button"
                variant="ghost"
                onClick={() => void onRemoveAvatar()}
                disabled={avatarAction !== null}
                aria-busy={avatarAction === 'remove'}
              >
                {avatarAction === 'remove' ? 'Removing picture' : 'Remove picture'}
              </Button>
            ) : null}
            <input
              ref={avatarInput}
              className={styles.fileInput}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              aria-hidden="true"
              tabIndex={-1}
              onChange={(event) => {
                void onAvatarFile(event);
              }}
            />
          </div>
        </div>
        <p className={styles.hint}>A JPEG, PNG, or WebP. It shows here and in the sidebar.</p>
        <ErrorNote message={avatarError} />
        <SuccessNote message={avatarNote} />
        <div>
          <p className={styles.hint}>Email</p>
          <p className={styles.readonly}>{user.email}</p>
        </div>
        <form className={styles.form} onSubmit={onProfileSubmit}>
          <label className={styles.field} htmlFor="display-name">
            Display name
            <input
              id="display-name"
              data-glass="sunken"
              type="text"
              autoComplete="name"
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
            />
          </label>
          <ErrorNote message={profileError} />
          <SuccessNote message={profileNote} />
          <div className={styles.actions}>
            <Button type="submit" disabled={profileBusy} aria-busy={profileBusy}>
              {profileBusy ? 'Saving' : 'Save profile'}
            </Button>
          </div>
        </form>
      </section>

      <section className={styles.section} data-pane="" aria-labelledby="password-heading">
        <h2 id="password-heading">Change password</h2>
        <form className={styles.form} onSubmit={onPasswordSubmit}>
          <label className={styles.field} htmlFor="current-password">
            Current password
            <input
              id="current-password"
              data-glass="sunken"
              required
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
            />
          </label>
          <label className={styles.field} htmlFor="new-password">
            New password
            <input
              id="new-password"
              data-glass="sunken"
              required
              type="password"
              autoComplete="new-password"
              aria-describedby="new-password-hint"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
            />
          </label>
          <p className={styles.hint} id="new-password-hint">
            At least 12 characters with uppercase, lowercase, and a number.
          </p>
          <ErrorNote message={passwordError} />
          <SuccessNote message={passwordNote} />
          <div className={styles.actions}>
            <Button type="submit" disabled={passwordBusy} aria-busy={passwordBusy}>
              {passwordBusy ? 'Changing password' : 'Change password'}
            </Button>
          </div>
        </form>
      </section>

      <section className={styles.section} data-pane="" aria-labelledby="mfa-heading">
        <h2 id="mfa-heading">Authenticator app</h2>
        {user.mfaEnabled ? (
          <form className={styles.form} onSubmit={onDisableMfa}>
            <p className={styles.readonly}>On</p>
            <p className={styles.hint}>Enter your current password to turn the authenticator app off.</p>
            <label className={styles.field} htmlFor="mfa-disable-password">
              Current password to disable the authenticator app
              <input
                id="mfa-disable-password"
                data-glass="sunken"
                required
                type="password"
                autoComplete="current-password"
                value={disablePassword}
                onChange={(event) => setDisablePassword(event.target.value)}
              />
            </label>
            <ErrorNote message={mfaError} />
            <SuccessNote message={mfaNote} />
            <div className={styles.actions}>
              <Button type="submit" variant="ghost" disabled={mfaBusy} aria-busy={mfaBusy}>
                {mfaBusy ? 'Disabling' : 'Disable authenticator app'}
              </Button>
            </div>
          </form>
        ) : setup ? (
          <form className={styles.form} onSubmit={onVerifyMfa}>
            <p className={styles.hint}>
              Scan this code with Google Authenticator or another authenticator app, then enter the 6-digit code.
            </p>
            {qrSrc ? (
              <div className={styles.qrCard}>
                <img
                  className={styles.qr}
                  src={qrSrc}
                  width={220}
                  height={220}
                  alt="QR code for adding Parlay Slate to an authenticator app"
                />
              </div>
            ) : (
              <p className={styles.hint}>The QR code could not be shown. Enter the setup key instead.</p>
            )}
            <div>
              <p className={styles.hint}>Setup key</p>
              <code className={styles.codeBlock}>{setup.secretCode}</code>
              <p className={styles.hint}>Use this key if you cannot scan the code.</p>
            </div>
            <label className={styles.field} htmlFor="mfa-code">
              Authenticator code
              <input
                id="mfa-code"
                data-glass="sunken"
                required
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={setupCode}
                onChange={(event) => setSetupCode(event.target.value)}
              />
            </label>
            <ErrorNote message={mfaError} />
            <SuccessNote message={mfaNote} />
            <div className={styles.actions}>
              <Button type="submit" disabled={mfaBusy} aria-busy={mfaBusy}>
                {mfaBusy ? 'Verifying' : 'Verify and enable'}
              </Button>
            </div>
          </form>
        ) : (
          <>
            <p className={styles.readonly}>Off</p>
            <ErrorNote message={mfaError} />
            <SuccessNote message={mfaNote} />
            <div className={styles.actions}>
              <Button
                type="button"
                onClick={() => {
                  void onEnableMfa();
                }}
                disabled={mfaBusy}
                aria-busy={mfaBusy}
              >
                {mfaBusy ? 'Starting setup' : 'Enable authenticator app'}
              </Button>
            </div>
          </>
        )}
      </section>
    </section>
  );
}

function qrImageSrc(value: string): string | null {
  const prefix = 'data:image/png;base64,';
  if (!value.startsWith(prefix)) return null;
  const payload = value.slice(prefix.length);
  if (!payload || !/^[A-Za-z0-9+/]+={0,2}$/.test(payload)) return null;
  return value;
}
