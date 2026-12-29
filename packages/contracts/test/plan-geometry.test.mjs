import assert from 'node:assert/strict';
import test from 'node:test';
import { planRoomsOverlap } from '../dist/index.js';

const box = (x, y, width, height) => [
  { x, y },
  { x: x + width, y },
  { x: x + width, y: y + height },
  { x, y: y + height },
];
const either = (left, right) => {
  assert.equal(planRoomsOverlap(left, right), planRoomsOverlap(right, left));
  return planRoomsOverlap(left, right);
};

test('rooms that share a wall or a corner do not overlap', () => {
  assert.equal(either(box(0, 0, 300, 200), box(300, 0, 200, 200)), false);
  assert.equal(either(box(0, 0, 300, 200), box(300, 200, 200, 200)), false);
  assert.equal(either(box(0, 0, 300, 200), box(500, 0, 200, 200)), false);
});

test('rooms crossing each other overlap', () => {
  assert.equal(either(box(0, 0, 300, 200), box(200, 100, 300, 200)), true);
  // A cross: no corner of one room lies in the other.
  assert.equal(either(box(100, 0, 100, 300), box(0, 100, 300, 100)), true);
});

test('rooms with aligned walls still overlap', () => {
  assert.equal(either(box(0, 0, 300, 200), box(200, 0, 300, 200)), true);
  assert.equal(either(box(0, 0, 300, 200), box(0, 0, 150, 200)), true);
  assert.equal(either(box(0, 0, 300, 200), box(100, 0, 100, 200)), true);
  assert.equal(either(box(0, 0, 300, 200), box(0, 0, 300, 200)), true);
});

test('a room can sit in the notch of an L-shaped one', () => {
  const lShape = [
    { x: 0, y: 0 },
    { x: 400, y: 0 },
    { x: 400, y: 200 },
    { x: 200, y: 200 },
    { x: 200, y: 400 },
    { x: 0, y: 400 },
  ];
  assert.equal(either(lShape, box(200, 200, 200, 200)), false);
  assert.equal(either(lShape, box(190, 200, 200, 200)), true);
  assert.equal(either(lShape, lShape), true);
});
