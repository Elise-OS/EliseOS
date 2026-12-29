import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addSetupFloor,
  addSetupRoom,
  afterRoomsScreen,
  emptyHomePlan,
  homePlanSchema,
  nextSetupScreen,
  normalizeHomePlan,
  openingSetupScreen,
  shouldRunHomeSetup,
  startHomeSetup,
  toggleRoomLink,
  USUAL_ROOM_KINDS,
} from '../dist/index.js';

let ids = 0;
const words = {
  floor: (floor) => (floor === 0 ? 'Rez-de-chaussée' : `Étage ${floor}`),
  roomKind: (kind) => kind,
  newId: () => String((ids += 1)),
};
const start = () => startHomeSetup(emptyHomePlan(words), words);
const roomOf = (setup, kind) => setup.rooms.find((room) => room.kind === kind).id;

test('a new home is a valid plan and already has the usual rooms to choose from', () => {
  const plan = emptyHomePlan(words);
  assert.doesNotThrow(() => homePlanSchema.parse(plan));
  const setup = start();
  assert.deepEqual(
    setup.rooms.map(({ kind }) => kind),
    [...USUAL_ROOM_KINDS],
  );
  assert.ok(setup.rooms.every(({ floorId }) => floorId === 'floor-0'));
});

test('a second room of the same kind gets its own name and lands on the floor shown', () => {
  let setup = addSetupFloor(start(), 1, words.floor(1));
  const floorId = setup.floors.find(({ floor }) => floor === 1).id;
  setup = addSetupRoom(setup, { kind: 'BEDROOM', floorId }, words);
  const [first, second] = setup.rooms.filter(({ kind }) => kind === 'BEDROOM');
  assert.notEqual(first.name, second.name);
  assert.equal(second.floorId, floorId);
  assert.notEqual(first.id, second.id);
});

test('the setup only opens by itself for a home nobody has described', () => {
  const plan = emptyHomePlan(words);
  assert.equal(shouldRunHomeSetup({ plan, installationStatus: undefined }), true);
  const described = {
    ...plan,
    levels: [{ ...plan.levels[0], rooms: [{ id: 'salon' }] }],
  };
  assert.equal(shouldRunHomeSetup({ plan: described, installationStatus: 'COMPLETED' }), false);
  assert.equal(shouldRunHomeSetup({ plan: described, installationStatus: 'DRAFT' }), true);
  assert.equal(
    shouldRunHomeSetup({ plan: { ...described, configured: true }, installationStatus: 'DRAFT' }),
    false,
  );
});

test('after the rooms, each room is asked about until all are reached', () => {
  const rooms = start();
  let { setup, screen, asked } = afterRoomsScreen(rooms);
  assert.deepEqual(screen, { step: 'LINKS', roomId: roomOf(setup, 'ENTRANCE') });
  for (const room of setup.rooms)
    if (room.id !== screen.roomId) setup = toggleRoomLink(setup, screen.roomId, room.id);
  asked = [...asked, screen.roomId];
  assert.deepEqual(nextSetupScreen(setup, asked), { step: 'REVIEW' });
});

test('without an entrance hall, the front door is asked first', () => {
  const setup = start();
  const without = { ...setup, rooms: setup.rooms.filter(({ kind }) => kind !== 'ENTRANCE') };
  assert.deepEqual(afterRoomsScreen(without).screen, { step: 'ENTRANCE' });
  assert.deepEqual(openingSetupScreen(without, 'LINKS'), { step: 'ENTRANCE' });
});

test('a single room has nothing to be linked to', () => {
  const setup = start();
  const studio = { ...setup, rooms: [setup.rooms[1]] };
  const next = afterRoomsScreen(studio);
  assert.deepEqual(next.screen, { step: 'REVIEW' });
  assert.equal(next.setup.entranceRoomId, setup.rooms[1].id);
});

test('the setup opens where it was left', () => {
  const setup = afterRoomsScreen(start()).setup;
  assert.deepEqual(openingSetupScreen(setup, 'ROOMS'), { step: 'ROOMS' });
  assert.equal(openingSetupScreen(setup, 'LINKS').step, 'LINKS');
  assert.deepEqual(openingSetupScreen(setup, 'REVIEW'), { step: 'REVIEW' });
});

test('a plan saved by an earlier version keeps its rooms, its links and its sensors', () => {
  const plan = emptyHomePlan(words);
  const old = {
    ...plan,
    schemaVersion: 3,
    setupDraft: undefined,
    adjacencies: undefined,
    understanding: undefined,
    levels: [{ ...plan.levels[0], rooms: [{ id: 'salon' }], items: [{ id: 'sofa' }] }],
    placements: [{ id: 'p', kind: 'CAMERA', roomId: 'salon' }],
  };
  const value = normalizeHomePlan(old);
  assert.equal(value.schemaVersion, 4);
  assert.deepEqual(value.levels[0].items, []);
  assert.equal(value.levels[0].rooms[0].id, 'salon');
  assert.equal(value.placements[0].targetId, 'salon');
  assert.equal(value.placements[0].equipmentRefKind, 'CAMERA');
  assert.deepEqual(value.understanding.isolatedRoomIds, []);
});
