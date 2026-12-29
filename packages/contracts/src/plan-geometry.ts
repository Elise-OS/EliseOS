export type PlanPoint = { x: number; y: number };

/** Rooms are drawn on a 10-unit grid: anything thinner than this is a shared wall. */
const TOLERANCE = 0.5;

export function planBounds(points: PlanPoint[]) {
  const bounds = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
  for (const { x, y } of points) {
    bounds.minX = Math.min(bounds.minX, x);
    bounds.maxX = Math.max(bounds.maxX, x);
    bounds.minY = Math.min(bounds.minY, y);
    bounds.maxY = Math.max(bounds.maxY, y);
  }
  return bounds;
}

const edgesOf = (points: PlanPoint[]) =>
  points.map((start, index) => [start, points[(index + 1) % points.length]!] as const);

function distanceToSegment(point: PlanPoint, start: PlanPoint, end: PlanPoint) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = dx * dx + dy * dy;
  const ratio = length
    ? Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / length))
    : 0;
  return Math.hypot(point.x - start.x - ratio * dx, point.y - start.y - ratio * dy);
}

/** Inside the room for good: a point standing on a wall does not count. */
function isStrictlyInside(point: PlanPoint, room: PlanPoint[]) {
  let inside = false;
  for (const [a, b] of edgesOf(room)) {
    if (distanceToSegment(point, a, b) <= TOLERANCE) return false;
    if (
      a.y > point.y !== b.y > point.y &&
      point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x
    )
      inside = !inside;
  }
  return inside;
}

/** The middle of every stretch of wall between two meetings with the other room. */
function wallMiddles(room: PlanPoint[], other: PlanPoint[]) {
  return edgesOf(room).flatMap(([a, b]) => {
    const wall = { x: b.x - a.x, y: b.y - a.y };
    const length = wall.x * wall.x + wall.y * wall.y;
    if (!length) return [];
    const ratios = [0, 1];
    for (const [c, d] of edgesOf(other)) {
      const edge = { x: d.x - c.x, y: d.y - c.y };
      const cross = wall.x * edge.y - wall.y * edge.x;
      if (Math.abs(cross) > 1e-9)
        ratios.push(((c.x - a.x) * edge.y - (c.y - a.y) * edge.x) / cross);
      for (const corner of [c, d])
        ratios.push(((corner.x - a.x) * wall.x + (corner.y - a.y) * wall.y) / length);
    }
    const cuts = ratios.filter((ratio) => ratio >= 0 && ratio <= 1).sort((x, y) => x - y);
    return cuts.slice(1).map((cut, index) => {
      const ratio = (cut + cuts[index]!) / 2;
      return { x: a.x + ratio * wall.x, y: a.y + ratio * wall.y };
    });
  });
}

/** A plain rectangle fills its own bounds, whatever the corner it starts from. */
const isPlainBox = (room: PlanPoint[]) =>
  room.length === 4 &&
  room.every((point, index) => {
    const next = room[(index + 1) % 4]!;
    const after = room[(index + 2) % 4]!;
    return point.x === next.x ? next.y === after.y : point.y === next.y && next.x === after.x;
  });

/** A point well inside the room, whatever its shape. */
function innerPoint(room: PlanPoint[]): PlanPoint {
  const levels = [...new Set(room.map(({ y }) => y))].sort((a, b) => a - b);
  const y = (levels[0]! + (levels[1] ?? levels[0]!)) / 2;
  const crossings = edgesOf(room)
    .filter(([a, b]) => a.y > y !== b.y > y)
    .map(([a, b]) => ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x)
    .sort((a, b) => a - b);
  return { x: ((crossings[0] ?? 0) + (crossings[1] ?? 0)) / 2, y };
}

/**
 * True when two rooms cover a common area. Sharing a wall or a corner is not an overlap, but two
 * rooms with aligned walls, or one drawn exactly over the other, are.
 */
export function planRoomsOverlap(left: PlanPoint[], right: PlanPoint[]): boolean {
  const a = planBounds(left);
  const b = planBounds(right);
  if (
    a.maxX - b.minX <= TOLERANCE ||
    b.maxX - a.minX <= TOLERANCE ||
    a.maxY - b.minY <= TOLERANCE ||
    b.maxY - a.minY <= TOLERANCE
  )
    return false;
  if (isPlainBox(left) && isPlainBox(right)) return true;
  return (
    wallMiddles(left, right).some((point) => isStrictlyInside(point, right)) ||
    wallMiddles(right, left).some((point) => isStrictlyInside(point, left)) ||
    isStrictlyInside(innerPoint(left), right)
  );
}
