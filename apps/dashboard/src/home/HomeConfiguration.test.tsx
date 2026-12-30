// @vitest-environment jsdom

import { homeSetupFromPlan, linkedRooms, type HomePlan } from '@elise/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HomeConfiguration } from './HomeConfiguration';
import { previewSetupPlan } from './plan-data';

vi.mock('../realtime', () => ({ subscribeRealtime: () => () => undefined }));

const home = {
  name: 'Maison de Jeanne',
  type: 'HOUSE',
  address: null,
  timezone: 'Europe/Paris',
  installationStatus: 'DRAFT',
};

let container: HTMLDivElement;
let root: Root;

const button = (text: string) => {
  const found = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
    (item) => item.textContent?.trim() === text || item.getAttribute('aria-label') === text,
  );
  if (!found) throw new Error(`no button « ${text} »`);
  return found;
};
const click = (target: HTMLElement) =>
  act(async () => {
    target.click();
    await Promise.resolve();
  });
const press = (text: string) => click(button(text));
const tick = (room: string) => {
  const label = Array.from(document.querySelectorAll<HTMLLabelElement>('.room-links label')).find(
    (item) => item.textContent === room,
  );
  if (!label) throw new Error(`no room « ${room} » to tick`);
  return click(label.querySelector('input')!);
};
const type = (label: string, value: string) =>
  act(async () => {
    const input = document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await Promise.resolve();
  });
const title = () => container.querySelector('h1')?.textContent;

/** The server: it keeps the plan, gives it a revision, and refuses one based on an older version. */
function server(plan: HomePlan) {
  const state = { plan, fail: false };
  const answer = (status: number, body: unknown) =>
    Promise.resolve(new Response(JSON.stringify(body), { status }));
  const fetchMock = vi.fn((url: string, init?: RequestInit) => {
    if (url === '/api/v1/sensor-devices') return answer(200, []);
    if (url === '/api/v1/household/plan/equipment-coverage')
      return answer(200, {
        recommendations: [],
        profiles: [],
        summary: {
          main: [],
          optional: [],
          totals: { required: 0, covered: 0, toAdd: 0, optional: 0 },
          warnings: [],
        },
      });
    if (url !== '/api/v1/household/plan') return answer(200, {});
    if (init?.method !== 'PUT') return answer(200, state.plan);
    if (state.fail) return Promise.reject(new TypeError('offline'));
    const sent = JSON.parse(init.body as string) as HomePlan;
    if (sent.revision !== state.plan.revision) return answer(409, { message: 'conflict' });
    state.plan = { ...sent, revision: sent.revision + 1 };
    return answer(200, state.plan);
  });
  vi.stubGlobal('fetch', fetchMock);
  return { state, fetchMock };
}
const show = (props: Partial<Parameters<typeof HomeConfiguration>[0]> = {}) =>
  act(async () => {
    root.render(
      <HomeConfiguration
        locale="fr"
        home={home}
        cameras={[]}
        onSaved={() => undefined}
        {...props}
      />,
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
const linkNames = (plan: HomePlan, name: string) => {
  const setup = homeSetupFromPlan(plan);
  return linkedRooms(setup, setup.rooms.find((room) => room.name === name)!.id).map(
    (room) => room.name,
  );
};

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

/** From the usual rooms to the summary, going through the living room. */
const linkUsualRooms = async () => {
  await press('Continuer');
  expect(title()).toBe('Depuis l’entrée, où peut-on aller ?');
  await tick('Salon');
  await press('Suivant : le salon');
  expect(title()).toBe('Depuis le salon, où peut-on aller ?');
  for (const room of ['Cuisine', 'Chambre', 'Salle de bain', 'Toilettes']) await tick(room);
  await press('Vérifier');
  expect(title()).toBe('C’est bien ça ?');
};

describe('setting up a home', () => {
  it('runs the whole tour without any network request', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const onClose = vi.fn();
    await show({ home: undefined, setupPreview: true, onSetupPreviewClose: onClose });

    expect(title()).toBe('Quelles pièces y a-t-il ?');
    await linkUsualRooms();
    await press('Voir les capteurs conseillés');
    expect(container.querySelector('.home-setup')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('saves every step, and opens again where the person stopped', async () => {
    const { state } = server(previewSetupPlan());
    await show();
    await press('Ajouter Chambre');
    await press('Continuer');
    expect(state.plan.levels[0]!.rooms.map(({ name }) => name)).toEqual([
      'Entrée',
      'Salon',
      'Cuisine',
      'Chambre',
      'Salle de bain',
      'Toilettes',
      'Chambre 2',
    ]);
    await tick('Salon');
    await press('Suivant : le salon');
    expect(linkNames(state.plan, 'Salon')).toEqual(['Entrée']);

    // Another device opens the same home.
    act(() => root.unmount());
    root = createRoot(container);
    await show();
    expect(title()).toBe('Depuis le salon, où peut-on aller ?');
    expect(state.plan.configured).toBe(false);
  });

  it('links a room of another floor by the stairs', async () => {
    const { state } = server(previewSetupPlan());
    await show();
    await press('Ajouter un étage');
    await press('Ajouter Bureau');
    await press('Continuer');
    await tick('Salon');
    await tick('Bureau');
    await press('Suivant : le salon');
    expect(state.plan.levels.flatMap(({ stairs }) => stairs)).toHaveLength(1);
    expect(linkNames(state.plan, 'Bureau')).toEqual(['Entrée']);
  });

  it('says which room was left aside, and opens it to correct it', async () => {
    const { state } = server(previewSetupPlan());
    await show();
    await press('Continuer');
    for (const room of ['Salon', 'Cuisine', 'Chambre', 'Salle de bain']) await tick(room);
    // Nobody ticks the toilets, whatever the room asked about.
    for (let index = 0; index < 5; index += 1)
      await click(container.querySelector<HTMLButtonElement>('.home-setup-actions .btn--primary')!);
    await click(container.querySelector<HTMLButtonElement>('.home-setup-actions .btn--primary')!);
    expect(title()).toBe('C’est bien ça ?');
    expect(container.textContent).toContain('Une pièce n’est pas reliée au reste du logement.');
    const toilets = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.home-rooms button'),
    ).find((item) => item.textContent?.includes('Toilettes'))!;
    await click(toilets);
    await tick('Cuisine');
    await press('Valider');
    expect(title()).toBe('C’est bien ça ?');
    expect(container.textContent).not.toContain('n’est pas reliée au reste');
    expect(linkNames(state.plan, 'Toilettes')).toEqual(['Cuisine']);
  });

  it('asks for a name when two rooms carry the same one', async () => {
    const { state, fetchMock } = server(previewSetupPlan());
    await show();
    await press('Changer les noms');
    await type('Nom de Cuisine', 'salon');
    fetchMock.mockClear();
    await press('Continuer');
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('le même nom');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(state.plan.revision).toBe(0);
  });

  it('keeps the answers on the screen when the connection is lost', async () => {
    const { state } = server(previewSetupPlan());
    await show();
    state.fail = true;
    await press('Continuer');
    expect(title()).toBe('Quelles pièces y a-t-il ?');
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Pas de connexion');
    state.fail = false;
    await press('Continuer');
    expect(title()).toBe('Depuis l’entrée, où peut-on aller ?');
  });

  it('shows the version saved on the other device instead of erasing it', async () => {
    const { state } = server(previewSetupPlan());
    await show();
    state.plan = { ...state.plan, revision: 7 };
    await press('Continuer');
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('un autre appareil');
    await press('Continuer');
    expect(state.plan.revision).toBe(8);
  });

  it('finishes the home once the sensors were presented', async () => {
    const { state } = server(previewSetupPlan());
    const onBack = vi.fn();
    await show({ onBack });
    await linkUsualRooms();
    await press('Voir les capteurs conseillés');
    expect(state.plan.setupDraft?.stage).toBe('RECOMMENDATIONS');
    const next = Array.from(document.querySelectorAll<HTMLButtonElement>('.btn--primary')).at(-1)!;
    await click(next);
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(state.plan.configured).toBe(true);
    expect(state.plan.setupDraft).toBeNull();
    expect(onBack).toHaveBeenCalledOnce();
  });
});

describe('managing a home already set up', () => {
  const readyHome = async () => {
    const first = server(previewSetupPlan());
    await show();
    await linkUsualRooms();
    act(() => root.unmount());
    root = createRoot(container);
    return { ...first.state.plan, configured: true, setupDraft: null };
  };
  const ready = { ...home, installationStatus: 'ACTIVE' };

  it('adds a room and links it in one go', async () => {
    const { state } = server(await readyHome());
    await show({ home: ready });
    expect(container.textContent).toContain('Gérer mon logement');
    await press('Ajouter une pièce');
    await act(async () => {
      const kind = document.querySelector<HTMLSelectElement>('.room-settings select')!;
      kind.value = 'OFFICE';
      kind.dispatchEvent(new Event('change', { bubbles: true }));
      await Promise.resolve();
    });
    await tick('Salon');
    await press('Enregistrer');
    expect(linkNames(state.plan, 'Bureau')).toEqual(['Salon']);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('refuses to delete a room where a sensor is installed', async () => {
    const plan = await readyHome();
    const kitchen = plan.levels[0]!.rooms.find(({ name }) => name === 'Cuisine')!;
    plan.placements = [
      {
        id: 'placement-1',
        kind: 'SENSOR',
        equipmentId: 'device-1',
        equipmentRefKind: 'DEVICE',
        targetType: 'ROOM',
        targetId: kitchen.id,
        capabilityBindings: [],
        roomId: kitchen.id,
        floorId: 'floor-0',
        openingId: null,
        x: 0,
        y: 0,
        rotation: 0,
      },
    ];
    const { state } = server(plan);
    await show({ home: ready });
    const open = (name: string) =>
      click(
        Array.from(container.querySelectorAll<HTMLButtonElement>('.home-rooms button')).find(
          (item) => item.querySelector('strong')?.textContent === name,
        )!,
      );
    await open('Cuisine');
    await press('Supprimer la pièce');
    expect(document.querySelector('.room-settings [role="alert"]')?.textContent).toContain(
      'Un capteur est installé',
    );
    await press('Annuler');
    await open('Toilettes');
    await press('Supprimer la pièce');
    await press('Supprimer');
    expect(state.plan.levels[0]!.rooms.map(({ name }) => name)).not.toContain('Toilettes');
    expect(state.plan.levels[0]!.rooms.map(({ name }) => name)).toContain('Cuisine');
  });
});
