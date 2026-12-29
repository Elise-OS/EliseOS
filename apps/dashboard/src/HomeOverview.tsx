import type {
  EquipmentCoverage,
  FloorLayout,
  HomePlan,
  NightPathOverview,
  PlanRoom,
  PresenceEstimate,
  RoomSensorCategory,
  SensorDevice,
} from '@elise/contracts';
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  ChartNoAxesCombined as Stairs,
  ChevronDown,
  ChevronUp,
  CircleDot,
  Home,
  MoonStar,
  Plus,
  Radio,
  ShieldCheck,
  Wifi,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { HomeSensorOnboardingDialog } from './HomeSensorOnboardingDialog';
import { NightPathDialog } from './NightPathDialog';
import { COVERAGE_FAMILIES, coverageNeeds } from './coverage-model';
import { SensorCoverageRecommendations } from './SensorCoverageRecommendations';
import { sensorDeviceHealthStatus } from './sensor-ui';
import { DataLoadingScreen } from './DataLoadingScreen';
import { roomIcon, roomKindLabel } from './home-visuals';
import { assembleFloorForOverview, roomLabelBox } from './floor-assembly';
import './home-overview.css';
import { dateLocale, type Locale, t, textBlock } from './i18n';
import { coverageFamilyLabel } from './i18n/data';
import { subscribeRealtime } from './realtime';

export { roomIconKey } from './home-visuals';

type HomeInfo = {
  name: string;
  type: string;
  address: string | null;
  floorCount: number;
};

export function homeRealtimeEventAction(data: string): 'IGNORE' | 'PRESENCE' | 'REFRESH' {
  try {
    const type = (JSON.parse(data) as { type?: unknown }).type;
    if (type === 'connected' || type === 'heartbeat') return 'IGNORE';
    if (type === 'presence') return 'PRESENCE';
  } catch {
    // Unknown server events fall back to a full refresh.
  }
  return 'REFRESH';
}

type CameraItem = {
  id: string;
  name: string;
  status: string;
  privacyMode: boolean;
  room: { id: string; name: string } | null;
};

type Protocol = { id: string; available: boolean; native: boolean };
type CoverageStatus = 'COVERED' | 'PARTIAL' | 'NONE';

const emptyCoverage: EquipmentCoverage = {
  recommendations: [],
  profiles: [],
  summary: {
    main: [],
    optional: [],
    totals: { required: 0, covered: 0, toAdd: 0, optional: 0 },
    warnings: [],
  },
};

export const roomAreaM2 = (room: PlanRoom) =>
  room.areaM2 ??
  Math.abs(
    room.geometry.points.reduce((sum, point, index) => {
      const next = room.geometry.points[(index + 1) % room.geometry.points.length]!;
      return sum + point.x * next.y - next.x * point.y;
    }, 0) / 2,
  ) / 10_000;

export const roomAreaLabel = (areaM2: number) =>
  `${new Intl.NumberFormat(dateLocale(), { maximumFractionDigits: 1 }).format(areaM2)} m²`;

export function locatePlanRoom(plan: HomePlan, roomId: string | null | undefined) {
  if (!roomId) return null;
  for (const level of plan.levels) {
    const room = level.rooms.find(({ id }) => id === roomId);
    if (room) return { level, room };
  }
  return null;
}

const deviceState = (device: SensorDevice): 'ONLINE' | 'DEGRADED' | 'OFFLINE' => {
  return sensorDeviceHealthStatus(device);
};

const capabilityCategory = (capability: string) => {
  const value = capability.toLowerCase();
  if (['presence', 'occupancy', 'motion'].some((part) => value.includes(part))) return 'presence';
  if (['temperature', 'humidity'].some((part) => value.includes(part))) return 'climate';
  if (['water_leak', 'moisture', 'leak'].some((part) => value.includes(part))) return 'water';
  if (['power', 'energy', 'switch'].some((part) => value.includes(part))) return 'electric';
  if (['contact', 'door'].some((part) => value.includes(part))) return 'entrance';
  return null;
};

export function getCoverageStatus(
  category: string,
  plan: HomePlan,
  devices: SensorDevice[],
  coverage: EquipmentCoverage,
): CoverageStatus {
  const placedIds = new Set(
    plan.placements.filter(({ kind }) => kind === 'SENSOR').map(({ equipmentId }) => equipmentId),
  );
  const placedCapabilities = devices
    .filter((device) => placedIds.has(device.id) || Boolean(device.room))
    .flatMap(({ capabilities }) => capabilities.map(({ capability }) => capability));
  const matching = coverage.recommendations.filter(
    (recommendation) => capabilityCategory(recommendation.capability) === category,
  );
  const fulfilled = matching.filter(({ fulfilledByPlacementId }) =>
    Boolean(fulfilledByPlacementId),
  );
  const directCount = placedCapabilities.filter(
    (capability) => capabilityCategory(capability) === category,
  ).length;

  if (category === 'entrance') {
    const mainEntranceId = plan.understanding.mainEntranceOpeningId;
    const mainEntranceCovered = plan.placements.some(
      (placement) =>
        placement.kind === 'SENSOR' &&
        placement.targetType === 'OPENING' &&
        placement.targetId === mainEntranceId,
    );
    if (mainEntranceCovered || fulfilled.length > 0) return 'COVERED';
    return directCount > 0 ? 'PARTIAL' : 'NONE';
  }
  if (matching.length > 0) {
    if (fulfilled.length === matching.length) return 'COVERED';
    if (fulfilled.length > 0 || directCount > 0) return 'PARTIAL';
    return 'NONE';
  }
  return directCount > 0 ? 'COVERED' : 'NONE';
}

export function summarizeHome(plan: HomePlan, devices: SensorDevice[], cameras: CameraItem[]) {
  const rooms = plan.levels.flatMap((level) => level.rooms);
  const area = plan.understanding.levels.length
    ? plan.understanding.levels.reduce((sum, level) => sum + level.areaM2, 0)
    : rooms.reduce((sum, room) => sum + roomAreaM2(room), 0);
  const approximate = plan.understanding.levels.length
    ? plan.understanding.levels.some((level) => level.approximate)
    : plan.levels.some(({ scaleCmPerUnit }) => scaleCmPerUnit === null);
  const states = devices.map(deviceState);
  const online = states.filter((state) => state === 'ONLINE').length;
  const degraded = states.filter((state) => state === 'DEGRADED').length;
  const offline = states.filter((state) => state === 'OFFLINE').length;
  const onlineCameras = cameras.filter(({ status }) => status === 'ONLINE').length;
  return {
    levels: plan.levels.length,
    rooms: rooms.length,
    area,
    approximate,
    physicalDevices: new Set(
      devices.map((device) => device.physicalDeviceId).filter((id): id is string => Boolean(id)),
    ).size,
    online,
    degraded,
    offline,
    onlineCameras,
    activeEquipment: online + degraded + onlineCameras,
  };
}

const points = (room: PlanRoom) => room.geometry.points.map(({ x, y }) => `${x},${y}`).join(' ');

/** Rough width of a label at the size used on the plan, to keep it inside its room. */
const labelWidth = (text: string, size: number) => text.length * size * 0.56;

/** One or two lines, in a size that fits the room. */
export function roomLabel(name: string, width: number): { lines: string[]; size: number } {
  const room = width - 20;
  for (const size of [23, 20, 17]) {
    if (labelWidth(name, size) <= room) return { lines: [name], size };
    const words = name.split(' ');
    const halves = words
      .slice(1)
      .map((_, index) => [words.slice(0, index + 1).join(' '), words.slice(index + 1).join(' ')])
      .sort(
        (left, right) =>
          Math.max(...left.map(({ length }) => length)) -
          Math.max(...right.map(({ length }) => length)),
      )[0];
    if (halves && halves.every((half) => labelWidth(half, size) <= room))
      return { lines: halves, size };
  }
  const letters = Math.max(3, Math.floor(room / (17 * 0.56)) - 1);
  return {
    lines: [name.length > letters ? `${name.slice(0, letters).trimEnd()}…` : name],
    size: 17,
  };
}

function MiniPlan({
  floor,
  plan,
  presence,
  onSelect,
}: {
  floor: FloorLayout;
  plan: HomePlan;
  presence: PresenceEstimate | null;
  onSelect: (roomId: string) => void;
  locale: Locale;
}) {
  return (
    <svg
      className="home-overview-map"
      viewBox={`0 0 ${Math.max(floor.width, 400)} ${Math.max(floor.height, 300)}`}
      role="img"
      aria-label={t('homeOverview.floorPlan', { name: floor.name })}
    >
      {floor.rooms.map((room) => {
        const box = roomLabelBox(room.geometry.points);
        const { lines, size } = roomLabel(room.name, box.width);
        const occupied = room.id === presence?.roomId;
        // The name, the area and the presence dot are centred together in the room.
        const height = lines.length * (size + 3) + 24 + (occupied ? 40 : 0);
        const x = box.x + box.width / 2;
        const top = box.y + Math.max(0, box.height - height) / 2;
        const areaY = top + lines.length * (size + 3) + 18;
        return (
          <g
            key={room.id}
            className={`home-overview-room${occupied ? ' has-presence' : ''}`}
            onClick={() => onSelect(room.id)}
            role="button"
            tabIndex={0}
            aria-label={`${room.name}, ${roomAreaLabel(roomAreaM2(room))}`}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') onSelect(room.id);
            }}
          >
            <polygon points={points(room)} />
            <text style={{ fontSize: size }} textAnchor="middle">
              {lines.map((line, index) => (
                <tspan key={line} x={x} y={top + size * 0.86 + index * (size + 3)}>
                  {line}
                </tspan>
              ))}
            </text>
            <text className="room-area" x={x} y={areaY} textAnchor="middle">
              {roomAreaLabel(roomAreaM2(room))}
            </text>
            {occupied && (
              <g
                className="presence-marker"
                transform={`translate(${x} ${areaY + 32})`}
                aria-label={t('homeOverview.likelyPresenceIn', { name: room.name })}
              >
                <circle className="presence-marker-pulse" cx="0" cy="0" r="24" />
                <circle className="presence-marker-core" cx="0" cy="0" r="13" />
                <circle className="presence-marker-center" cx="0" cy="0" r="4" />
              </g>
            )}
          </g>
        );
      })}
      {floor.stairs.map((stair) => {
        const destination = plan.levels.find(({ id }) =>
          stair.fromFloorId === floor.id ? id === stair.toFloorId : id === stair.fromFloorId,
        );
        const upward = (destination?.floor ?? floor.floor) > floor.floor;
        return upward ? (
          <ChevronUp key={stair.id} x={stair.x - 18} y={stair.y - 18} size={36} />
        ) : (
          <ChevronDown key={stair.id} x={stair.x - 18} y={stair.y - 18} size={36} />
        );
      })}
    </svg>
  );
}

export function HomeOverview({
  locale,
  home,
  cameras,
  canManage,
  initialSensorCategory,
  onSensorCategoryOpened,
  onManage,
  onManageStair,
  residentName = '',
}: {
  locale: Locale;
  home: HomeInfo | undefined;
  cameras: CameraItem[];
  canManage: boolean;
  /** First name used in the night path sentences (« quand Jeanne bouge… »). */
  residentName?: string;
  initialSensorCategory?: RoomSensorCategory | null;
  onSensorCategoryOpened?: () => void;
  onManage: (roomId?: string) => void;
  onManageStair: (stairId: string) => void;
}) {
  const fr = locale === 'fr';
  const [plan, setPlan] = useState<HomePlan | null>(null);
  const [presence, setPresence] = useState<PresenceEstimate | null>(null);
  const [devices, setDevices] = useState<SensorDevice[]>([]);
  const [coverage, setCoverage] = useState<EquipmentCoverage>(emptyCoverage);
  const [coverageLoading, setCoverageLoading] = useState(true);
  const [coverageError, setCoverageError] = useState('');
  const [protocols, setProtocols] = useState<Protocol[]>([]);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [floorId, setFloorId] = useState('');
  const [showStairs, setShowStairs] = useState(false);
  const [coverageOpen, setCoverageOpen] = useState(false);
  const [sensorFlowOpen, setSensorFlowOpen] = useState(false);
  const [sensorFlowCategory, setSensorFlowCategory] = useState<RoomSensorCategory | undefined>();
  const [nightPathOpen, setNightPathOpen] = useState(false);
  const [nightPaths, setNightPaths] = useState<NightPathOverview | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetch('/api/v1/night-paths', { cache: 'no-store' })
      .then(async (response) =>
        response.ok ? ((await response.json()) as NightPathOverview) : null,
      )
      .then((next) => {
        if (!cancelled && next && Array.isArray(next.paths)) setNightPaths(next);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!initialSensorCategory) return;
    setSensorFlowCategory(initialSensorCategory);
    setSensorFlowOpen(true);
    onSensorCategoryOpened?.();
  }, [initialSensorCategory, onSensorCategoryOpened]);

  const refresh = useCallback(
    async (showLoading = false) => {
      if (showLoading) setCoverageLoading(true);
      try {
        const [
          planResponse,
          presenceResponse,
          devicesResponse,
          coverageResponse,
          protocolsResponse,
        ] = await Promise.all([
          fetch('/api/v1/household/plan', { cache: 'no-store' }),
          fetch('/api/v1/household/presence', { cache: 'no-store' }),
          fetch('/api/v1/sensor-devices', { cache: 'no-store' }),
          fetch('/api/v1/household/plan/equipment-coverage', { cache: 'no-store' }),
          fetch('/api/v1/sensor-devices/protocols', { cache: 'no-store' }),
        ]);
        if (!planResponse.ok) throw new Error('plan');
        const nextPlan = (await planResponse.json()) as HomePlan;
        const nextPresence = presenceResponse.ok
          ? ((await presenceResponse.json()) as PresenceEstimate)
          : null;
        setPlan(nextPlan);
        setFloorId((current) =>
          nextPlan.levels.some(({ id }) => id === current)
            ? current
            : (locatePlanRoom(nextPlan, nextPresence?.roomId)?.level.id ??
              nextPlan.levels[0]?.id ??
              ''),
        );
        if (nextPresence) setPresence(nextPresence);
        if (devicesResponse.ok) setDevices((await devicesResponse.json()) as SensorDevice[]);
        if (coverageResponse.ok) {
          setCoverage((await coverageResponse.json()) as EquipmentCoverage);
          setCoverageError('');
        } else {
          setCoverageError(t('homeOverview.theSensorAnalysisCouldNot'));
        }
        if (protocolsResponse.ok) setProtocols((await protocolsResponse.json()) as Protocol[]);
        setUnavailable(false);
      } catch {
        setUnavailable(true);
      } finally {
        setLoading(false);
        setCoverageLoading(false);
      }
    },
    [fr],
  );

  const refreshPresence = useCallback(async () => {
    const response = await fetch('/api/v1/household/presence', { cache: 'no-store' });
    if (!response.ok) return;
    const nextPresence = (await response.json()) as PresenceEstimate;
    setPresence(nextPresence);
    const occupiedLevel = plan ? locatePlanRoom(plan, nextPresence.roomId)?.level : null;
    if (occupiedLevel) setFloorId(occupiedLevel.id);
  }, [plan]);

  useEffect(() => void refresh(true), [refresh]);
  useEffect(() => {
    return subscribeRealtime((data) => {
      const action = homeRealtimeEventAction(data);
      if (action === 'PRESENCE') void refreshPresence();
      if (action === 'REFRESH') void refresh();
    });
  }, [refresh, refreshPresence]);

  const savedFloor = plan?.levels.find(({ id }) => id === floorId) ?? plan?.levels[0] ?? null;
  const floor = useMemo(
    () => (savedFloor ? assembleFloorForOverview(savedFloor) : null),
    [savedFloor],
  );
  const metrics = useMemo(
    () => (plan ? summarizeHome(plan, devices, cameras) : null),
    [plan, devices, cameras],
  );
  const activePresenceLocation = plan ? locatePlanRoom(plan, presence?.roomId) : null;
  const lastPresenceLocation = plan
    ? locatePlanRoom(plan, presence?.confirmedRoomId ?? presence?.roomId)
    : null;
  const unassignedCameras = cameras.filter(({ room }) => !room).length;
  const essentialMissing = coverage.recommendations.filter(
    ({ priority, fulfilledByPlacementId }) => priority === 'ESSENTIAL' && !fulfilledByPlacementId,
  ).length;
  const structuralIssues = plan
    ? plan.understanding.floorsWithoutStairs.length +
      plan.understanding.isolatedRoomIds.length +
      plan.understanding.incompleteStairIds.length
    : 0;
  const planNeedsSetup = !plan?.configured || (metrics?.rooms ?? 0) === 0;
  const cameraProblems = cameras.filter(({ status }) => status === 'OFFLINE').length;
  const deviceProblems = (metrics?.offline ?? 0) + (metrics?.degraded ?? 0);
  const equipmentProblems = deviceProblems + cameraProblems;
  const completionProblems =
    unassignedCameras + essentialMissing + structuralIssues + (planNeedsSetup ? 1 : 0);
  const overallStatus = equipmentProblems
    ? t('homeOverview.equipmentToCheck')
    : completionProblems
      ? t('homeOverview.toComplete')
      : t('homeOverview.operational');
  const statusClass = equipmentProblems ? 'attention' : completionProblems ? 'incomplete' : 'ready';
  const coverageCards = COVERAGE_FAMILIES.map((family) => {
    const needs = family.types.flatMap((type) => coverageNeeds(type, coverage, plan, devices));
    const covered = needs.filter((need) => need.covered).length;
    return {
      label: coverageFamilyLabel(family.id),
      text: needs.length
        ? t('homeOverview.equippedCount', { covered, total: needs.length })
        : t('homeOverview.explore'),
    };
  });
  const stairs = plan
    ? [
        ...new Map(
          plan.levels.flatMap(({ stairs: items }) => items).map((stair) => [stair.id, stair]),
        ).values(),
      ]
    : [];
  const roomById = new Map(
    plan?.levels.flatMap((level) => level.rooms.map((room) => [room.id, room] as const)) ?? [],
  );
  const levelById = new Map(plan?.levels.map((level) => [level.id, level] as const) ?? []);

  if (loading)
    return <DataLoadingScreen locale={locale} message={t('homeOverview.preparingYourHome')} />;

  return (
    <section className="home-overview-page">
      <header className="page-hero home-overview-hero">
        <div className="page-hero__copy home-overview-hero-copy">
          <div>
            <span className="page-hero__eyebrow">{t('homeOverview.overview')}</span>
            <h2 className="page-hero__title">{home?.name ?? t('homeOverview.myHome')}</h2>
            <div className="home-overview-meta">
              <span>
                {(textBlock('homeOverview.homeTypeLabels') as Record<string, string>)[
                  home?.type ?? ''
                ] ??
                  home?.type ??
                  t('homeOverview.home')}
              </span>
              {equipmentProblems === 0 && (
                <span className={`home-overview-status ${statusClass}`}>
                  <CircleDot /> {overallStatus}
                </span>
              )}
            </div>
          </div>
        </div>
        <div className="page-hero__actions home-overview-actions">
          {canManage && (
            <button className="btn btn--primary" onClick={() => onManage()}>
              <Home /> {t('homeOverview.manageMyHome')}
            </button>
          )}
          {canManage && (
            <button
              className="btn"
              onClick={() => {
                setSensorFlowCategory(undefined);
                setSensorFlowOpen(true);
              }}
            >
              <Plus /> {t('homeOverview.addASensor')}
            </button>
          )}
        </div>
      </header>

      {unavailable || !plan || !metrics ? (
        <div className="home-overview-empty">
          <AlertTriangle />
          <div>
            <h3>{t('homeOverview.thePlanIsTemporarilyUnavailable')}</h3>
            <p>{t('homeOverview.otherHomeInformationRemainsAvailable')}</p>
          </div>
          <button className="btn" onClick={() => void refresh(true)}>
            {t('homeOverview.tryAgain')}
          </button>
        </div>
      ) : (
        <>
          <div className="home-overview-main-grid">
            <article className="home-overview-plan-card">
              {!showStairs && (
                <header>
                  <div>
                    <span className="eyebrow">{t('homeOverview.interactivePlan')}</span>
                    <h3>{t('homeOverview.yourHomeAtAGlance')}</h3>
                  </div>
                </header>
              )}
              <div className="segmented home-overview-floor-tabs" role="tablist">
                {[...plan.levels]
                  .sort((a, b) => a.order - b.order)
                  .map((level) => (
                    <button
                      key={level.id}
                      role="tab"
                      aria-selected={!showStairs && floor?.id === level.id}
                      onClick={() => {
                        setShowStairs(false);
                        setFloorId(level.id);
                      }}
                    >
                      {level.name}
                    </button>
                  ))}
                <button role="tab" aria-selected={showStairs} onClick={() => setShowStairs(true)}>
                  {t('homeOverview.stairs')}
                </button>
              </div>
              {!showStairs && (
                <div className="home-overview-plan-layout">
                  {floor && (
                    <MiniPlan
                      floor={floor}
                      plan={plan}
                      presence={presence}
                      onSelect={onManage}
                      locale={locale}
                    />
                  )}
                </div>
              )}
              {!showStairs && (
                <footer className="home-overview-legend">
                  {activePresenceLocation ? (
                    <button
                      type="button"
                      className="presence-active"
                      onClick={() => setFloorId(activePresenceLocation.level.id)}
                    >
                      <CircleDot />
                      {t('homeOverview.probablePresence')} · {activePresenceLocation.room.name}
                    </button>
                  ) : lastPresenceLocation ? (
                    <span className="presence-stale">
                      <CircleDot />
                      {t('homeOverview.lastKnownPresence')} · {lastPresenceLocation.room.name}
                    </span>
                  ) : (
                    <span className="presence-empty">
                      <CircleDot />
                      {t('homeOverview.noRecentPresence')}
                    </span>
                  )}
                </footer>
              )}

              <section className="home-overview-rooms">
                <header>
                  <div>
                    <span className="eyebrow">
                      {showStairs ? t('homeOverview.betweenFloors') : t('homeOverview.roomByRoom')}
                    </span>
                    <h3>
                      {showStairs
                        ? t('homeOverview.stairsInThisHome')
                        : t('homeOverview.detailsForThisLevel')}
                    </h3>
                  </div>
                  <span>
                    {showStairs
                      ? t('homeOverview.stairCount', { count: stairs.length })
                      : t('homeOverview.roomCount', { count: floor?.rooms.length ?? 0 })}
                  </span>
                </header>
                <div className="home-overview-room-cards">
                  {showStairs
                    ? stairs.map((stair) => {
                        const fromRoom = roomById.get(stair.fromRoomId);
                        const toRoom = roomById.get(stair.toRoomId);
                        const fromLevel = levelById.get(stair.fromFloorId);
                        const toLevel = levelById.get(stair.toFloorId);
                        const placements = plan.placements.filter(
                          ({ kind, targetType, targetId }) =>
                            kind === 'SENSOR' && targetType === 'STAIR' && targetId === stair.id,
                        );
                        const placedIds = new Set(placements.map(({ equipmentId }) => equipmentId));
                        const sensorCount = devices.filter(
                          (device) =>
                            placedIds.has(device.id) ||
                            device.capabilities.some(({ sensorId }) => placedIds.has(sensorId)),
                        ).length;
                        return (
                          <button key={stair.id} onClick={() => onManageStair(stair.id)}>
                            <Stairs aria-hidden="true" />
                            <span className="room-card-copy">
                              <strong>
                                {t('homeOverview.stairs2')} · {fromRoom?.name ?? '—'} ↔{' '}
                                {toRoom?.name ?? '—'}
                              </strong>
                              <small>
                                {fromLevel?.name ?? '—'} → {toLevel?.name ?? '—'}
                              </small>
                              <i>
                                {t('homeOverview.sensorCount', { count: sensorCount })} ·{' '}
                                {t('homeOverview.motionAndPresence')}
                              </i>
                            </span>
                            <ArrowRight />
                          </button>
                        );
                      })
                    : floor?.rooms.map((room) => {
                        const stairPlacedDeviceIds = new Set(
                          plan.placements
                            .filter(
                              ({ kind, targetType }) => kind === 'SENSOR' && targetType === 'STAIR',
                            )
                            .map(({ equipmentId }) => equipmentId),
                        );
                        const placedDeviceIds = new Set(
                          plan.placements
                            .filter(
                              ({ roomId, kind, targetType }) =>
                                roomId === room.id && kind === 'SENSOR' && targetType !== 'STAIR',
                            )
                            .map(({ equipmentId }) => equipmentId),
                        );
                        const sensorCount = devices.filter(
                          (device) =>
                            !stairPlacedDeviceIds.has(device.id) &&
                            (device.room?.id === room.id || placedDeviceIds.has(device.id)),
                        ).length;
                        const cameraCount = cameras.filter(
                          ({ room: cameraRoom }) => cameraRoom?.id === room.id,
                        ).length;
                        const RoomIcon = roomIcon(room);
                        return (
                          <button key={room.id} onClick={() => onManage(room.id)}>
                            <RoomIcon aria-hidden="true" />
                            <span className="room-card-copy">
                              <strong>{room.name}</strong>
                              <small>
                                {roomKindLabel(room.kind)} · {roomAreaLabel(roomAreaM2(room))}
                              </small>
                              <i>
                                {t('homeOverview.sensorCount', { count: sensorCount })} ·{' '}
                                {t('homeOverview.cameraCount', { count: cameraCount })}
                              </i>
                            </span>
                            <ArrowRight />
                          </button>
                        );
                      })}
                </div>
                {showStairs && !stairs.length && (
                  <div className="home-overview-stairs-empty">
                    <Stairs aria-hidden="true" />
                    <p>{t('homeOverview.noStairsHaveBeenAdded')}</p>
                    {canManage && (
                      <button className="btn btn--primary" onClick={() => onManage()}>
                        <Plus /> {t('homeOverview.addStairsToThePlan')}
                      </button>
                    )}
                  </div>
                )}
              </section>
            </article>

            <div className="home-overview-side-column">
              <article className="home-overview-summary-card">
                <header>
                  <div>
                    <span className="eyebrow">{t('homeOverview.homeStatus')}</span>
                    <h3>{t('homeOverview.homeEquipment')}</h3>
                  </div>
                  <Wifi />
                </header>
                <div className="equipment-state-row">
                  <span>
                    <i className="online" />
                    {t('homeOverview.online')}
                  </span>
                  <strong>{metrics.online}</strong>
                </div>
                <div className="equipment-state-row">
                  <span>
                    <i className="degraded" />
                    {t('homeOverview.degraded')}
                  </span>
                  <strong>{metrics.degraded}</strong>
                </div>
                <div className="equipment-state-row">
                  <span>
                    <i className="offline" />
                    {t('homeOverview.offline')}
                  </span>
                  <strong>{metrics.offline}</strong>
                </div>
                <div className="equipment-state-row">
                  <span>
                    <Camera />
                    {t('homeOverview.availableCameras')}
                  </span>
                  <strong>{metrics.onlineCameras}</strong>
                </div>
                <div className="zigbee-state">
                  <Radio />
                  <div>
                    <strong>{t('homeOverview.zigbeeNetwork')}</strong>
                    <span>
                      {protocols.find(({ id }) => id === 'zigbee')?.available
                        ? t('homeOverview.available')
                        : t('homeOverview.toConfigure')}
                    </span>
                  </div>
                </div>
              </article>

              <button
                className="home-overview-summary-card coverage-card coverage-card-trigger"
                onClick={() => setCoverageOpen(true)}
              >
                <span className="coverage-card-title">
                  <span>
                    <span className="eyebrow">{t('homeOverview.understanding')}</span>
                    <strong>{t('homeOverview.whatEliseCovers')}</strong>
                  </span>
                  <ShieldCheck />
                </span>
                {coverageCards.map(({ label, text }) => (
                  <span className="coverage-row" key={label}>
                    <span>{label}</span>
                    <small>{text}</small>
                  </span>
                ))}
                <span className="coverage-card-hint">
                  {t('homeOverview.functionsRoomsAndProducts')}
                  <ArrowRight />
                </span>
              </button>

              <button
                className="home-overview-summary-card night-path-overview-card"
                onClick={() => setNightPathOpen(true)}
              >
                <span className="night-path-overview-title">
                  <span>
                    <span className="eyebrow">{t('nightPath.cardEyebrow')}</span>
                    <strong>{t('nightPath.title')}</strong>
                  </span>
                  <MoonStar aria-hidden="true" />
                </span>
                <p>
                  {nightPaths && nightPaths.paths.length > 0
                    ? t('nightPath.cardCount', {
                        count: nightPaths.paths.length,
                        enabled: nightPaths.paths.filter(({ enabled }) => enabled).length,
                      })
                    : t('nightPath.cardEmpty', {
                        resident: residentName || t('nightPath.theResident'),
                      })}
                </p>
                <span className="coverage-card-hint">
                  {canManage ? t('nightPath.cardManage') : t('nightPath.cardView')}
                  <ArrowRight />
                </span>
              </button>
            </div>
          </div>
        </>
      )}
      {coverageOpen && (
        <SensorCoverageRecommendations
          locale={locale}
          coverage={coverage}
          loading={coverageLoading}
          error={coverageError || (unavailable ? t('homeOverview.theAnalysisCouldNotBe') : '')}
          onRetry={() => void refresh(true)}
          onClose={() => setCoverageOpen(false)}
        />
      )}
      {nightPathOpen && (
        <NightPathDialog
          resident={residentName}
          canManage={canManage}
          onClose={() => setNightPathOpen(false)}
          onChanged={setNightPaths}
        />
      )}
      {sensorFlowOpen && plan && (
        <HomeSensorOnboardingDialog
          open
          locale={locale}
          plan={plan}
          devices={devices}
          initialCategory={sensorFlowCategory}
          onClose={() => {
            setSensorFlowOpen(false);
            setSensorFlowCategory(undefined);
          }}
          onInstalled={refresh}
        />
      )}
    </section>
  );
}
