import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CrestMark } from './Crest';

describe('crest disc', () => {
  it('replaces a failed image with initials', () => {
    const view = render(
      <CrestMark
        crests={[
          {
            name: 'Boise State',
            src: 'https://a.espncdn.com/i/teamlogos/ncaa/500/68.png',
            initials: 'BS',
          },
        ]}
      />,
    );
    fireEvent.error(view.container.querySelector('img')!);
    expect(view.container.querySelector('img')).toBeNull();
    expect(view.container.textContent).toContain('BS');
  });
});
