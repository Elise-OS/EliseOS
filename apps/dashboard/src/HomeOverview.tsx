import type {
  EquipmentCoverage,
  HomePlan,
  NightPathOverview,
  PresenceEstimate,
  RoomSensorCategory,
  SensorDevice,
} from '@elise/contracts';
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  ChartNoAxesCombined as Stairs,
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
import { roomIcon } from './home-visuals';
import { planRoomLinksText } from './home/home-text';
import './home-overview.css';
import { type Locale, t, textBlock } from './i18n';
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
  const states = devices.map(deviceState);
  const online = states.filter((state) => state === 'ONLINE').length;
  const degraded = states.filter((state) => state === 'DEGRADED').length;
  const offline = states.filter((state) => state === 'OFFLINE').length;
  const onlineCameras = cameras.filter(({ status }) => status === 'ONLINE').length;
  return {
    levels: plan.levels.length,
    rooms: rooms.length,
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

  const floor = plan?.levels.find(({ id }) => id === floorId) ?? plan?.levels[0] ?? null;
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
  const severalLevels = (plan?.levels.length ?? 0) > 1;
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
            <h3>{t('homeOverview.roomsAreTemporarilyUnavailable')}</h3>
            <p>{t('homeOverview.otherHomeInformationRemainsAvailable')}</p>
          </div>
          <button className="btn" onClick={() => void refresh(true)}>
            {t('homeOverview.tryAgain')}
          </button>
        </div>
      ) : (
        <>
          <div className="home-overview-main-grid">
            <article className="home-overview-home">
              {severalLevels && (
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
              )}
              {!showStairs && (
                <div className="home-overview-legend">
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
                </div>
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
                        : severalLevels
                          ? t('homeOverview.detailsForThisLevel')
                          : t('homeOverview.theRooms')}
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
                        const links = planRoomLinksText(plan, room.id);
                        return (
                          <button key={room.id} onClick={() => onManage(room.id)}>
                            <RoomIcon aria-hidden="true" />
                            <span className="room-card-copy">
                              <strong>{room.name}</strong>
                              {room.id === presence?.roomId && (
                                <em>
                                  <CircleDot aria-hidden="true" />
                                  {t('homeOverview.probablePresence')}
                                </em>
                              )}
                              {links && <small>{links}</small>}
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
                        <Plus /> {t('homeOverview.linkTwoFloors')}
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
