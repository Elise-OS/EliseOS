import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addSetupFloor,
  applyHomeSetup,
  areRoomsLinked,
  askedRoomIds,
  atHomeSetupStep,
  homePlanSchema,
  homeSetupFromPlan,
  homeSetupStep,
  linkCandidates,
  linkedRooms,
  nextFloorNumber,
  nextRoomToLink,
  planRoomsOverlap,
  removeSetupRoom,
  roomSensorPlacements,
  settleEntrance,
  toggleRoomLink,
  uniqueRoomName,
  unreachedRooms,
} from '../dist/index.js';

const emptyPlan = (levels = [['ground', 0]]) =>
  homePlanSchema.parse({
    schemaVersion: 4,
    revision: 0,
    configured: false,
    levels: levels.map(([id, floor], order) => ({
      id,
      name: id,
      floor,
      order,
      width: 1200,
      height: 800,
      rooms: [],
      openings: [],
      stairs: [],
      items: [],
    })),
    placements: [],
    connections: [],
  });

const room = (id, floorId = 'ground', kind = 'OTHER') => ({ id, name: id, kind, floorId });
const setupOf = (rooms, links = [], entranceRoomId = rooms[0]?.id ?? null, floors) => ({
  floors: floors ?? [{ id: 'ground', name: 'Rez-de-chaussée', floor: 0 }],
  rooms,
  links,
  entranceRoomId,
});
const box = (x, y, width = 300, height = 200) => [
  { x, y },
  { x: x + width, y },
  { x: x + width, y: y + height },
  { x, y: y + height },
];

/** The rules the server applies before it saves a plan. */
const assertValid = (plan) => {
  homePlanSchema.parse(plan);
  const rooms = plan.levels.flatMap((level) => level.rooms.map((item) => ({ ...item, level })));
  const byId = new Map(rooms.map((item) => [item.id, item]));
  assert.equal(byId.size, rooms.length);
  for (const level of plan.levels)
    for (const [index, left] of level.rooms.entries())
      for (const right of level.rooms.slice(index + 1))
        assert.equal(
          planRoomsOverlap(left.geometry.points, right.geometry.points),
          false,
          `${left.name} lies on ${right.name}`,
        );
  const openings = plan.levels.flatMap((level) => level.openings.map((item) => ({ item, level })));
  assert.equal(new Set(openings.map(({ item }) => item.id)).size, openings.length);
  assert.ok(openings.filter(({ item }) => item.isMainEntrance).length <= 1);
  for (const { item, level } of openings) {
    for (const id of item.roomIds) assert.equal(byId.get(id)?.level.id, level.id);
    if (item.isMainEntrance) {
      assert.equal(item.kind, 'DOOR');
      assert.equal(item.roomIds.length, 1);
    }
    assert.ok(item.x <= level.width && item.y <= level.height);
  }
  for (const level of plan.levels)
    for (const stair of level.stairs) {
      assert.equal(stair.fromFloorId, level.id);
      assert.equal(byId.get(stair.fromRoomId)?.level.id, stair.fromFloorId);
      assert.equal(byId.get(stair.toRoomId)?.level.id, stair.toFloorId);
      assert.notEqual(stair.fromFloorId, stair.toFloorId);
    }
  for (const placement of plan.placements) {
    assert.ok(byId.has(placement.roomId), `${placement.id} has no room`);
    if (placement.targetType === 'OPENING')
      assert.ok(
        openings.some(
          ({ item }) => item.id === placement.targetId && item.roomIds.includes(placement.roomId),
        ),
      );
    if (placement.targetType === 'STAIR') {
      const level = plan.levels.find(({ stairs }) =>
        stairs.some(({ id }) => id === placement.targetId),
      );
      assert.equal(placement.floorId, level?.id);
    } else assert.equal(placement.floorId, byId.get(placement.roomId).level.id);
  }
};

test('a described home becomes a valid plan, and reads back the same', () => {
  const setup = setupOf(
    ['entree', 'salon', 'cuisine', 'couloir', 'chambre', 'bain'].map((id) => room(id)),
    [
      ['entree', 'salon'],
      ['entree', 'couloir'],
      ['salon', 'cuisine'],
      ['couloir', 'chambre'],
      ['couloir', 'bain'],
    ],
  );
  const plan = applyHomeSetup(emptyPlan(), setup);
  assertValid(plan);
  const again = homeSetupFromPlan(plan);
  assert.deepEqual(again.rooms, setup.rooms);
  assert.equal(again.links.length, 5);
  for (const [first, second] of setup.links) assert.ok(areRoomsLinked(again, second, first));
  assert.equal(again.entranceRoomId, 'entree');
  assert.deepEqual(applyHomeSetup(plan, again), plan);
});

test('a home with a hundred rooms still has a place for each', () => {
  const plan = applyHomeSetup(
    emptyPlan(),
    setupOf(Array.from({ length: 100 }, (_, index) => room(`piece-${index}`))),
  );
  assertValid(plan);
  assert.equal(plan.levels[0].rooms.length, 100);
});

test('two linked rooms on different floors are joined by a stair', () => {
  const floors = [
    { id: 'ground', name: 'Rez-de-chaussée', floor: 0 },
    { id: 'first', name: '1er étage', floor: 1 },
    { id: 'cellar', name: 'Sous-sol', floor: -1 },
  ];
  const setup = setupOf(
    [room('entree'), room('palier', 'first'), room('cave', 'cellar')],
    [
      ['palier', 'entree'],
      ['entree', 'cave'],
    ],
    'entree',
    floors,
  );
  const plan = applyHomeSetup(emptyPlan(), setup);
  assertValid(plan);
  assert.deepEqual(
    plan.levels.map(({ id }) => id),
    ['cellar', 'ground', 'first'],
  );
  assert.deepEqual(
    plan.levels.flatMap(({ stairs }) => stairs.map((s) => [s.fromRoomId, s.toRoomId])),
    [
      ['cave', 'entree'],
      ['entree', 'palier'],
    ],
  );
  assert.deepEqual(unreachedRooms(homeSetupFromPlan(plan)), []);
  assert.deepEqual(applyHomeSetup(plan, homeSetupFromPlan(plan)), plan);
});

test('a level without any room is not kept, but a home always has one level', () => {
  const plan = emptyPlan([
    ['ground', 0],
    ['first', 1],
  ]);
  const setup = homeSetupFromPlan(plan);
  assert.equal(applyHomeSetup(plan, setup).levels.length, 1);
  assert.deepEqual(
    applyHomeSetup(plan, { ...setup, rooms: [room('a', 'first')] }).levels.map(({ id }) => id),
    ['first'],
  );
});

/** A home drawn with an earlier version, with sensors on a door, a stair and a bed. */
const drawnPlan = () => {
  const plan = emptyPlan([
    ['ground', 0],
    ['first', 1],
  ]);
  plan.configured = true;
  plan.levels[0].rooms = [
    {
      id: 'entree',
      name: 'Entrée',
      kind: 'ENTRANCE',
      areaM2: 8,
      geometry: { points: box(0, 0), color: '#AABBCC' },
    },
    {
      id: 'salon',
      name: 'Salon',
      kind: 'LIVING_ROOM',
      areaM2: 24,
      geometry: { points: box(300, 0), color: '#AABBCC' },
    },
  ];
  plan.levels[1].rooms = [
    {
      id: 'chambre',
      name: 'Chambre',
      kind: 'BEDROOM',
      geometry: { points: box(0, 0), color: '#AABBCC' },
    },
  ];
  plan.levels[0].openings = [
    {
      id: 'front',
      kind: 'DOOR',
      roomIds: ['entree'],
      x: 150,
      y: 0,
      width: 90,
      rotation: 0,
      isMainEntrance: true,
    },
    {
      id: 'door',
      kind: 'DOOR',
      roomIds: ['entree', 'salon'],
      x: 300,
      y: 100,
      width: 90,
      rotation: 90,
    },
    { id: 'window', kind: 'WINDOW', roomIds: ['salon'], x: 450, y: 0, width: 90, rotation: 0 },
  ];
  plan.levels[0].stairs = [
    {
      id: 'stairs',
      fromFloorId: 'ground',
      toFloorId: 'first',
      fromRoomId: 'entree',
      toRoomId: 'chambre',
      x: 100,
      y: 100,
      width: 100,
      height: 180,
      rotation: 0,
    },
  ];
  plan.levels[1].items = [
    {
      id: 'bed',
      kind: 'BED',
      roomId: 'chambre',
      x: 50,
      y: 50,
      width: 100,
      height: 100,
      rotation: 0,
    },
  ];
  const sensor = (id, roomId, floorId, targetType, targetId) => ({
    id,
    kind: 'SENSOR',
    equipmentId: `device-${id}`,
    equipmentRefKind: 'DEVICE',
    roomId,
    floorId,
    openingId: targetType === 'OPENING' ? targetId : null,
    targetType,
    targetId,
    capabilityBindings: [],
    x: 10,
    y: 10,
    rotation: 0,
  });
  plan.placements = [
    sensor('front-contact', 'entree', 'ground', 'OPENING', 'front'),
    sensor('door-contact', 'salon', 'ground', 'OPENING', 'door'),
    sensor('stairs-motion', 'entree', 'ground', 'STAIR', 'stairs'),
    sensor('bed-mat', 'chambre', 'first', 'ITEM', 'bed'),
    sensor('salon-motion', 'salon', 'ground', 'ROOM', 'salon'),
    {
      ...sensor('camera', 'salon', 'ground', 'ROOM', 'salon'),
      kind: 'CAMERA',
      equipmentRefKind: 'CAMERA',
    },
  ];
  return homePlanSchema.parse(plan);
};
const placementOf = (plan, id) => plan.placements.find((item) => item.id === id);

test('a home drawn with an earlier version is kept exactly as it is', () => {
  const plan = drawnPlan();
  assertValid(plan);
  const setup = homeSetupFromPlan(plan);
  assert.deepEqual(setup.links, [
    ['entree', 'salon'],
    ['entree', 'chambre'],
  ]);
  assert.equal(setup.entranceRoomId, 'entree');
  assert.deepEqual(applyHomeSetup(plan, setup), plan);
});

test('adding a room and a link leaves the drawn rooms and their sensors alone', () => {
  const plan = drawnPlan();
  const setup = homeSetupFromPlan(plan);
  const next = applyHomeSetup(
    plan,
    toggleRoomLink({ ...setup, rooms: [...setup.rooms, room('cuisine')] }, 'cuisine', 'salon'),
  );
  assertValid(next);
  assert.deepEqual(next.placements, plan.placements);
  assert.deepEqual(next.levels[0].rooms.slice(0, 2), plan.levels[0].rooms);
  assert.equal(next.levels[0].openings.at(-1).logical, true);
});

test('a sensor whose door is gone stays in its room', () => {
  const plan = drawnPlan();
  const next = applyHomeSetup(plan, toggleRoomLink(homeSetupFromPlan(plan), 'entree', 'salon'));
  assertValid(next);
  const contact = placementOf(next, 'door-contact');
  assert.deepEqual(
    [contact.roomId, contact.targetType, contact.targetId, contact.openingId],
    ['salon', 'ROOM', 'salon', null],
  );
  assert.equal(placementOf(next, 'front-contact').targetId, 'front');
});

test('a stair that is no longer used gives its sensor back to the room', () => {
  const plan = drawnPlan();
  const next = applyHomeSetup(plan, toggleRoomLink(homeSetupFromPlan(plan), 'entree', 'chambre'));
  assertValid(next);
  assert.equal(next.levels[0].stairs.length, 0);
  assert.equal(placementOf(next, 'stairs-motion').targetType, 'ROOM');
  assert.equal(placementOf(next, 'stairs-motion').targetId, 'entree');
});

test('the front door moves to another room with its sensor', () => {
  const plan = drawnPlan();
  const next = applyHomeSetup(plan, { ...homeSetupFromPlan(plan), entranceRoomId: 'salon' });
  assertValid(next);
  const front = next.levels[0].openings.find(({ isMainEntrance }) => isMainEntrance);
  assert.equal(front.id, 'front');
  assert.deepEqual(front.roomIds, ['salon']);
  assert.equal(placementOf(next, 'front-contact').roomId, 'salon');
});

test('a room can change floor with its furniture, sensors and links', () => {
  const plan = drawnPlan();
  const setup = homeSetupFromPlan(plan);
  const move = (id, floorId) => ({
    ...setup,
    rooms: setup.rooms.map((item) => (item.id === id ? { ...item, floorId } : item)),
  });

  const upstairs = applyHomeSetup(plan, move('salon', 'first'));
  assertValid(upstairs);
  assert.equal(placementOf(upstairs, 'salon-motion').floorId, 'first');
  assert.equal(upstairs.levels[1].openings.find(({ id }) => id === 'window').kind, 'WINDOW');
  assert.ok(areRoomsLinked(homeSetupFromPlan(upstairs), 'entree', 'salon'));

  // The bedroom comes down: the stair becomes a plain passage and the bed stays with it.
  const downstairs = applyHomeSetup(plan, move('chambre', 'ground'));
  assertValid(downstairs);
  assert.equal(downstairs.levels.length, 1);
  assert.equal(downstairs.levels[0].items[0].id, 'bed');
  assert.equal(placementOf(downstairs, 'bed-mat').targetId, 'bed');
  assert.ok(areRoomsLinked(homeSetupFromPlan(downstairs), 'entree', 'chambre'));
});

test('removing a room takes its links, its openings and its cameras away', () => {
  const plan = drawnPlan();
  plan.placements = plan.placements.filter(
    ({ id }) => !['salon-motion', 'door-contact'].includes(id),
  );
  assert.deepEqual(roomSensorPlacements(plan, 'salon'), []);
  const next = applyHomeSetup(plan, removeSetupRoom(homeSetupFromPlan(plan), 'salon'));
  assertValid(next);
  assert.deepEqual(
    next.levels[0].openings.map(({ id }) => id),
    ['front'],
  );
  assert.equal(placementOf(next, 'camera'), undefined);
});

test('the questions follow the path from the front door and stop once every room is reached', () => {
  let setup = setupOf(['entree', 'salon', 'cuisine', 'couloir', 'chambre'].map((id) => room(id)));
  assert.equal(nextRoomToLink(setup, []), 'entree');
  setup = toggleRoomLink(toggleRoomLink(setup, 'entree', 'salon'), 'entree', 'couloir');
  assert.equal(nextRoomToLink(setup, ['entree']), 'salon');
  setup = toggleRoomLink(setup, 'salon', 'cuisine');
  assert.equal(nextRoomToLink(setup, ['entree', 'salon']), 'couloir');
  assert.equal(nextRoomToLink(setup, ['entree', 'salon', 'couloir']), 'cuisine');
  setup = toggleRoomLink(setup, 'chambre', 'couloir');
  assert.equal(nextRoomToLink(setup, ['entree', 'salon', 'couloir']), null);
  assert.deepEqual(
    linkedRooms(setup, 'couloir').map(({ id }) => id),
    ['entree', 'chambre'],
  );
  // Nothing ticked at all: the rooms left aside are still asked about, then the recap shows them.
  const alone = setupOf([room('entree'), room('garage')]);
  assert.equal(nextRoomToLink(alone, ['entree']), 'garage');
  assert.equal(nextRoomToLink(alone, ['entree', 'garage']), null);
  assert.deepEqual(
    unreachedRooms(alone).map(({ id }) => id),
    ['garage'],
  );
});

test('a link is ticked and unticked from either room', () => {
  const setup = setupOf([room('a'), room('b')]);
  const linked = toggleRoomLink(setup, 'a', 'b');
  assert.ok(areRoomsLinked(linked, 'b', 'a'));
  assert.equal(toggleRoomLink(linked, 'b', 'a').links.length, 0);
  assert.equal(toggleRoomLink(setup, 'a', 'a'), setup);
});

test('two rooms never share a name', () => {
  const setup = setupOf([
    { ...room('a'), name: 'Chambre' },
    { ...room('b'), name: 'chambre 2' },
  ]);
  assert.equal(uniqueRoomName(setup, 'Chambre'), 'Chambre 3');
  assert.equal(uniqueRoomName(setup, 'Salon'), 'Salon');
});

test('a setup started when the plan was drawn continues without typing the rooms again', () => {
  const plan = emptyPlan();
  plan.setupDraft = {
    stage: 'DRAW',
    tutorialCompleted: true,
    requestedRooms: [
      { id: 'r1', name: 'Entrée', kind: 'ENTRANCE', floor: 0 },
      { id: 'r2', name: 'Salon', kind: 'LIVING_ROOM', floor: 0 },
    ],
  };
  assert.equal(homeSetupStep(plan), 'LINKS');
  const setup = homeSetupFromPlan(plan);
  assert.equal(setup.entranceRoomId, 'r1');
  const next = atHomeSetupStep(applyHomeSetup(plan, setup), 'REVIEW');
  assertValid(next);
  assert.equal(homeSetupStep(next), 'REVIEW');
  assert.equal(next.setupDraft.requestedRooms.length, 0);
  assert.equal(homeSetupStep(emptyPlan()), 'ROOMS');
});

test('the walk resumes at the first room not answered yet, on any device', () => {
  let setup = setupOf(['entree', 'salon', 'cuisine', 'couloir', 'chambre'].map((id) => room(id)));
  assert.deepEqual(askedRoomIds(setup), []);
  assert.equal(nextRoomToLink(setup, askedRoomIds(setup)), 'entree');

  setup = toggleRoomLink(setup, 'entree', 'salon');
  setup = toggleRoomLink(setup, 'entree', 'couloir');
  assert.deepEqual(askedRoomIds(setup), ['entree']);
  assert.equal(nextRoomToLink(setup, askedRoomIds(setup)), 'salon');

  // Nothing beyond the living room, and the hallway leads to the bedroom: both were asked.
  setup = toggleRoomLink(setup, 'couloir', 'chambre');
  assert.deepEqual(askedRoomIds(setup), ['entree', 'salon', 'couloir']);
  assert.equal(nextRoomToLink(setup, askedRoomIds(setup)), 'chambre');
});

test('the rooms to tick come floor by floor, the nearest first', () => {
  const floors = [
    { id: 'cellar', name: 'Sous-sol', floor: -1 },
    { id: 'ground', name: 'Rez-de-chaussée', floor: 0 },
    { id: 'first', name: '1er étage', floor: 1 },
    { id: 'second', name: '2e étage', floor: 2 },
  ];
  const setup = setupOf(
    [
      room('cave', 'cellar'),
      room('entree'),
      room('salon'),
      room('palier', 'first'),
      room('grenier', 'second'),
    ],
    [],
    'entree',
    floors,
  );
  const names = (id) =>
    linkCandidates(setup, id).map(({ floor, rooms }) => [floor.id, rooms.map((item) => item.id)]);
  assert.deepEqual(names('entree'), [
    ['ground', ['salon']],
    ['cellar', ['cave']],
    ['first', ['palier']],
    ['second', ['grenier']],
  ]);
  assert.deepEqual(names('grenier')[0], ['first', ['palier']]);
  assert.deepEqual(linkCandidates(setup, 'inconnue'), []);
});

test('the front door is in the entrance unless the person says otherwise', () => {
  const rooms = [room('salon', 'ground', 'LIVING_ROOM'), room('entree', 'ground', 'ENTRANCE')];
  assert.equal(settleEntrance(setupOf(rooms, [], null)).entranceRoomId, 'entree');
  assert.equal(settleEntrance(setupOf(rooms, [], 'salon')).entranceRoomId, 'salon');
  assert.equal(settleEntrance(setupOf(rooms, [], 'partie')).entranceRoomId, 'entree');
  assert.equal(settleEntrance(setupOf([rooms[0]], [], null)).entranceRoomId, null);
});

test('floors are added above and below, within what a home can have', () => {
  let setup = setupOf([room('entree')], [], 'entree', [
    { id: 'floor-0', name: 'Rez-de-chaussée', floor: 0 },
  ]);
  assert.equal(nextFloorNumber(setup, 'UP'), 1);
  assert.equal(nextFloorNumber(setup, 'DOWN'), -1);
  setup = addSetupFloor(setup, 1, '1er étage');
  setup = addSetupFloor(setup, -1, 'Sous-sol');
  assert.deepEqual(
    setup.floors.map(({ id, floor }) => [id, floor]),
    [
      ['basement-1', -1],
      ['floor-0', 0],
      ['floor-1', 1],
    ],
  );
  assert.equal(nextFloorNumber(setup, 'UP'), 2);
  assert.equal(new Set(addSetupFloor(setup, 1, 'Autre').floors.map(({ id }) => id)).size, 4);
  assert.equal(nextFloorNumber({ floors: [{ id: 'top', name: 'top', floor: 20 }] }, 'UP'), null);
  assert.equal(nextFloorNumber({ floors: [{ id: 'low', name: 'low', floor: -10 }] }, 'DOWN'), null);
});
