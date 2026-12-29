// @vitest-environment jsdom

import { planBounds, planRoomsOverlap, type HomePlan } from '@elise/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HomePlanEditor } from './HomePlanEditor';

const box = (x: number, y: number, width: number, height: number) => [
  { x, y },
  { x: x + width, y },
  { x: x + width, y: y + height },
  { x, y: y + height },
];

const plan: HomePlan = {
  schemaVersion: 4,
  revision: 1,
  configured: true,
  levels: [
    {
      id: 'ground',
      name: 'Rez-de-chaussée',
      floor: 0,
      order: 0,
      width: 1_200,
      height: 800,
      scaleCmPerUnit: null,
      rooms: [
        {
          id: 'living',
          name: 'Salon',
          kind: 'LIVING_ROOM',
          geometry: { color: '#E8F0F3', points: box(100, 100, 300, 200) },
        },
        {
          id: 'kitchen',
          name: 'Cuisine',
          kind: 'KITCHEN',
          geometry: { color: '#F5EAD8', points: box(600, 100, 200, 200) },
        },
      ],
      openings: [
        {
          id: 'door',
          kind: 'DOOR',
          roomIds: ['kitchen', 'living'],
          hostRoomId: 'kitchen',
          logical: true,
          x: 600,
          y: 200,
          width: 90,
          rotation: 90,
        },
      ],
      stairs: [],
      items: [],
    },
  ],
  placements: [],
  connections: [],
  adjacencies: [],
  understanding: {
    levels: [],
    isolatedRoomIds: [],
    adjacentWithoutPassage: [],
    nearAdjacencyIds: [],
    floorsWithoutStairs: [],
    incompleteStairIds: [],
    mainEntranceOpeningId: null,
  },
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('rooms on the home plan', () => {
  let container: HTMLDivElement;
  let root: Root;
  let stored: HomePlan;

  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    // jsdom has no SVG geometry: one unit of the plan is one pixel of the screen.
    Object.assign(window.SVGElement.prototype, {
      createSVGPoint: () => ({
        x: 0,
        y: 0,
        matrixTransform() {
          return { x: this.x, y: this.y };
        },
      }),
      getScreenCTM: () => ({ inverse: () => null }),
      setPointerCapture: () => undefined,
    });
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        if (url === '/api/v1/household/plan' && init?.method === 'PUT')
          return Promise.resolve(json(JSON.parse(init.body as string)));
        if (url === '/api/v1/household/plan') return Promise.resolve(json(stored));
        if (url === '/api/v1/sensor-devices') return Promise.resolve(json([]));
        return Promise.resolve(json({}, 500));
      }),
    );
    vi.stubGlobal(
      'EventSource',
      class {
        onmessage: (() => void) | null = null;
        close() {}
      },
    );
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    stored = plan;
    await open();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
    for (const name of ['createSVGPoint', 'getScreenCTM', 'setPointerCapture'])
      Reflect.deleteProperty(window.SVGElement.prototype, name);
  });

  const open = async () => {
    act(() =>
      root.render(
        <HomePlanEditor
          locale="fr"
          home={undefined}
          sensors={[]}
          cameras={[]}
          onSaved={() => undefined}
        />,
      ),
    );
    await flush();
  };
  const flush = () =>
    act(async () => {
      for (let index = 0; index < 5; index += 1) await Promise.resolve();
    });
  const pointer = (target: Element, type: string, x: number, y: number) =>
    act(() => {
      target.dispatchEvent(
        new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, buttons: 1 }),
      );
    });
  const drag = (target: () => Element, from: [number, number], to: [number, number]) => {
    pointer(target(), 'pointerdown', ...from);
    pointer(target(), 'pointermove', ...to);
    pointer(target(), 'pointerup', ...to);
  };
  const roomElement = (id: string) => container.querySelector(`.plan-room[data-room-id="${id}"]`)!;
  const shape = (id: string) =>
    roomElement(id)
      .querySelector('polygon')!
      .getAttribute('points')!
      .split(' ')
      .map((point) => {
        const [x, y] = point.split(',').map(Number);
        return { x: x!, y: y! };
      });
  const overlapping = () => planRoomsOverlap(shape('living'), shape('kitchen'));

  it('sets a room dropped on another one against its wall, with its door', async () => {
    drag(() => roomElement('kitchen'), [700, 200], [450, 200]);

    expect(overlapping()).toBe(false);
    expect(planBounds(shape('kitchen')).minX).toBe(400);

    // Leaving the page saves the plan as it is drawn.
    act(() => root.render(<div />));
    await flush();
    const saved = vi.mocked(fetch).mock.calls.find(([, init]) => init?.method === 'PUT')!;
    const level = (JSON.parse(saved[1]!.body as string) as HomePlan).levels[0]!;
    expect(planBounds(level.rooms[1]!.geometry.points).minX).toBe(400);
    expect(level.openings[0]).toMatchObject({ x: 400, roomIds: ['kitchen', 'living'] });
  });

  it('sets side by side the rooms an earlier version saved on top of each other', async () => {
    act(() => root.render(<div />));
    stored = structuredClone(plan);
    const level = stored.levels[0]!;
    level.rooms[1]!.geometry.points = box(350, 150, 200, 200);
    level.openings[0]!.x = 350;
    stored.placements = [
      {
        id: 'sensor',
        kind: 'CAMERA',
        equipmentId: 'camera',
        roomId: 'kitchen',
        floorId: 'ground',
        openingId: null,
        targetType: 'ROOM',
        targetId: 'kitchen',
        capabilityBindings: [],
        x: 450,
        y: 250,
        rotation: 0,
      },
    ];
    await open();

    expect(overlapping()).toBe(false);
    expect(planBounds(shape('living')).minX).toBe(100);
    expect(planBounds(shape('kitchen')).minX).toBe(400);
    expect(container.querySelector('.plan-equipment')!.getAttribute('transform')).toBe(
      'translate(500 250)',
    );
  });

  it('stops a room being enlarged at the wall of its neighbour', () => {
    pointer(roomElement('living'), 'pointerdown', 200, 200);
    pointer(roomElement('living'), 'pointerup', 200, 200);
    const handle = () => roomElement('living').querySelector('.handle-e')!;
    drag(handle, [400, 200], [750, 200]);

    expect(planBounds(shape('living')).maxX).toBe(600);
    expect(overlapping()).toBe(false);
  });

  it('moves a room drawn over another one beside it', () => {
    act(() => {
      Array.from(container.querySelectorAll('button'))
        .find(({ textContent }) => textContent?.trim() === 'Pièce')!
        .click();
    });
    drag(() => container.querySelector('svg.home-plan-canvas')!, [350, 150], [550, 290]);

    const drawn = Array.from(container.querySelectorAll<SVGGElement>('.plan-room'))
      .map(({ dataset }) => dataset.roomId!)
      .find((id) => id !== 'living' && id !== 'kitchen')!;
    expect(planBounds(shape(drawn))).toMatchObject({ minX: 400, maxX: 600 });
    for (const id of ['living', 'kitchen'])
      expect(planRoomsOverlap(shape(drawn), shape(id))).toBe(false);
  });
});
