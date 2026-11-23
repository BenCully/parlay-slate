import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SceneHost } from './SceneHost';

const motion = { mode: 'full' as const, paused: false, enabled: false };

describe('SceneHost', () => {
  it('shows the still illustration and skips the canvas when 3D is off', () => {
    const { container } = render(
      <SceneHost
        mode="sport"
        sport="soccer"
        ticket={null}
        selectedLegId={null}
        motion={motion}
        quality="desktop"
        presentation="inline"
      />,
    );
    expect(container.querySelector('canvas')).toBeNull();
    expect(container.querySelector('[data-sport-illustration="soccer"]')).toBeTruthy();
  });

  it('keeps the preview closed until asked', () => {
    const { container } = render(
      <SceneHost
        mode="sport"
        sport="football"
        ticket={null}
        selectedLegId={null}
        motion={{ ...motion, enabled: true }}
        quality="mobile"
        presentation="collapsed"
      />,
    );
    expect(screen.getByRole('button', { name: 'Show 3D preview' })).toBeTruthy();
    expect(container.querySelector('canvas')).toBeNull();
  });
});
