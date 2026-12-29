// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MedicationDoseItem, MedicationItem } from './app-types';
import { MedicationPanel } from './MedicationPanel';

const treatment = (overrides: Partial<MedicationItem> = {}): MedicationItem => ({
  id: 'medication-1',
  name: 'Traitement du matin',
  dosage: '1 comprimé',
  instructions: null,
  active: true,
  schedules: [
    { id: 'schedule-1', minuteOfDay: 510, daysOfWeek: [1, 3], graceMinutes: 60, active: true },
  ],
  ...overrides,
});

describe('treatments being followed', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const show = (medications: MedicationItem[], onStop?: (id: string) => Promise<void>) =>
    act(() =>
      root.render(
        <MedicationPanel
          locale="fr"
          medications={medications}
          doses={[]}
          submitting={false}
          notice=""
          onCreate={() => Promise.resolve(true)}
          onConfirm={() => undefined}
          onSkip={() => undefined}
          onStop={onStop}
        />,
      ),
    );
  const button = (label: string) =>
    Array.from(container.querySelectorAll('button')).find(
      (item) => item.textContent?.trim() === label,
    );

  it('stops a treatment after a confirmation', async () => {
    const onStop = vi.fn(() => Promise.resolve());
    show([treatment()], onStop);
    expect(container.textContent).toContain('08:30 · Lundi, Mercredi');

    act(() => button('Arrêter')!.click());
    expect(onStop).not.toHaveBeenCalled();
    await act(async () => {
      button('Arrêter ce traitement')!.click();
      await Promise.resolve();
    });

    expect(onStop).toHaveBeenCalledExactlyOnceWith('medication-1');
  });

  it('leaves the treatment alone when the question is cancelled', () => {
    const onStop = vi.fn(() => Promise.resolve());
    show([treatment()], onStop);

    act(() => button('Arrêter')!.click());
    act(() => button('Annuler')!.click());

    expect(onStop).not.toHaveBeenCalled();
    expect(button('Arrêter')).toBeDefined();
  });

  it('hides stopped treatments, and the control from people who may only read', () => {
    show([
      treatment(),
      treatment({ id: 'medication-2', name: 'Ancien traitement', active: false }),
    ]);
    expect(container.textContent).toContain('Traitement du matin');
    expect(container.textContent).not.toContain('Ancien traitement');
    expect(button('Arrêter')).toBeUndefined();
  });
});

describe('history of the doses', () => {
  it('leaves out the doses that have not come yet', () => {
    const dose = (name: string, offset: number) =>
      ({
        id: name,
        scheduledFor: new Date(Date.now() + offset).toISOString(),
        status: offset > 0 ? 'PENDING' : 'TAKEN',
        confirmedBy: null,
        schedule: { medication: { name, dosage: '1 comprimé', instructions: null } },
      }) as unknown as MedicationDoseItem;
    const page = document.createElement('div');
    page.innerHTML = renderToStaticMarkup(
      <MedicationPanel
        locale="fr"
        medications={[treatment()]}
        doses={[dose('Hier', -86_400_000), dose('Demain', 86_400_000)]}
        submitting={false}
        notice=""
        onCreate={() => Promise.resolve(true)}
        onConfirm={() => undefined}
        onSkip={() => undefined}
      />,
    );
    const history = page.querySelector('.dose-history')?.textContent;
    expect(history).toContain('Hier');
    expect(history).not.toContain('Demain');
  });
});
