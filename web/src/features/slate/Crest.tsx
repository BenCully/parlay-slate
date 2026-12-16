import { useState } from 'react';
import styles from './crest.module.css';
import { initialsOf, type Crest as CrestView } from './crests';

export function CrestMark({ crests, small = false }: { crests: readonly CrestView[]; small?: boolean }) {
  // Decorative: the team name is always text beside the mark, and the initials would
  // otherwise join a button's or a heading's accessible name.
  return (
    <span className={styles.row} aria-hidden="true">
      {crests.map((crest) => (
        <Disc key={`${crest.name}-${crest.src ?? crest.initials}`} crest={crest} small={small || crests.length > 1} />
      ))}
    </span>
  );
}

function Disc({ crest, small }: { crest: CrestView; small: boolean }) {
  const [failed, setFailed] = useState(false);
  const show = Boolean(crest.src) && !failed;
  return (
    <span className={small ? styles.discSmall : styles.disc} data-glass="still" title={crest.name}>
      {show ? (
        <img src={crest.src ?? ''} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} />
      ) : (
        <span className={styles.initials}>{crest.initials || initialsOf(crest.name)}</span>
      )}
    </span>
  );
}
