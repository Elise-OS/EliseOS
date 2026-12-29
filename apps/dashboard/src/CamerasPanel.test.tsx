import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { CameraItem } from './app-types';
import { CamerasPanel } from './CamerasPanel';

const camera = (status: string) =>
  ({
    id: `camera-${status}`,
    name: 'Entrée',
    status,
    privacyMode: false,
    capabilities: { live: true, talk: false },
    room: { id: 'room-1', name: 'Entrée' },
  }) as unknown as CameraItem;

describe('camera state', () => {
  it('is written in words, never as a technical code', () => {
    const page = renderToStaticMarkup(
      <CamerasPanel
        locale="fr"
        cameras={['ONLINE', 'OFFLINE', 'DEGRADED', 'UNKNOWN'].map(camera)}
        recordings={[]}
        session={null}
        notice=""
        onOpen={() => undefined}
        onClose={() => undefined}
      />,
    );
    expect(page).toContain('En ligne');
    expect(page).toContain('Hors ligne');
    expect(page.split('À vérifier')).toHaveLength(3);
    expect(page).not.toMatch(/OFFLINE|DEGRADED|UNKNOWN/);
  });
});
