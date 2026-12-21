import { useState } from 'react';
import styles from './picture.module.css';

export function ProfilePicture({
  name,
  revision,
  size,
  alt,
}: {
  name: string;
  revision: string | null;
  size: number;
  alt: string;
}) {
  const [failedRevision, setFailedRevision] = useState<string | null>(null);
  const letter = (name.trim()[0] || '?').toUpperCase();
  if (!revision || failedRevision === revision) {
    const style = { width: size, height: size, fontSize: Math.round(size * 0.4) };
    if (!alt) {
      return (
        <span className={styles.picture} style={style} aria-hidden="true">
          {letter}
        </span>
      );
    }
    return (
      <span className={styles.picture} style={style} role="img" aria-label={alt}>
        {letter}
      </span>
    );
  }
  return (
    <img
      className={styles.picture}
      src={`/auth/api/me/avatar?v=${encodeURIComponent(revision)}`}
      width={size}
      height={size}
      alt={alt}
      onError={() => setFailedRevision(revision)}
    />
  );
}
