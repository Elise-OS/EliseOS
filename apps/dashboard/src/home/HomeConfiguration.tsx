import {
  applyHomeSetup,
  atHomeSetupStep,
  homeSetupFromPlan,
  homeSetupStep,
  normalizeHomePlan,
  removeSetupRoom,
  roomSensorPlacements,
  shouldRunHomeSetup,
  type EquipmentCoverage,
  type HomePlan,
  type HomeSetup,
  type HomeSetupStep,
  type SensorDevice,
} from '@elise/contracts';
import { useCallback, useEffect, useState } from 'react';
import { DataLoadingScreen } from '../DataLoadingScreen';
import { t, type Locale } from '../i18n';
import { subscribeRealtime } from '../realtime';
import { RoomEquipmentPage } from '../RoomEquipmentPage';
import { sensorRequest } from '../sensor-ui';
import { SensorCoverageRecommendations } from '../SensorCoverageRecommendations';
import { StairEquipmentPage } from '../StairEquipmentPage';
import type { CameraItem } from '../app-types';
import './home-config.css';
import { HomeManagement } from './HomeManagement';
import { HomeSetupFlow } from './HomeSetupFlow';
import { emptyCoverage, migratePlanDevices, previewSetupPlan } from './plan-data';
import { RoomSettingsDialog } from './RoomSettingsDialog';

/**
 * The home and its rooms: set up in three steps the first time, corrected room by room later.
 * The guided tour runs the same setup on a home that is never saved.
 */
export function HomeConfiguration({
  locale,
  home,
  cameras,
  onSaved,
  initialRoomId = null,
  initialStairId = null,
  onBack,
  setupPreview = false,
  onSetupPreviewClose,
}: {
  locale: Locale;
  home:
    | {
        name: string;
        type: string;
        address: string | null;
        timezone: string;
        installationStatus: string;
      }
    | undefined;
  cameras: CameraItem[];
  onSaved: () => void;
  initialRoomId?: string | null;
  initialStairId?: string | null;
  onBack?: (() => void) | undefined;
  setupPreview?: boolean;
  onSetupPreviewClose?: () => void;
}) {
  const [plan, setPlan] = useState<HomePlan | null>(null);
  const [devices, setDevices] = useState<SensorDevice[]>([]);
  const [coverage, setCoverage] = useState<EquipmentCoverage>(emptyCoverage);
  const [coverageLoading, setCoverageLoading] = useState(!setupPreview);
  const [coverageError, setCoverageError] = useState('');
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  /** Counts the plans reloaded after a change made elsewhere: the setup then starts from it. */
  const [reloads, setReloads] = useState(0);
  const [roomId, setRoomId] = useState(initialRoomId);
  const [editing, setEditing] = useState<{ roomId: string | null } | null>(null);

  const readDevices = useCallback(async () => {
    const [devicesResponse, coverageResponse] = await Promise.all([
      fetch('/api/v1/sensor-devices', { cache: 'no-store' }),
      fetch('/api/v1/household/plan/equipment-coverage', { cache: 'no-store' }),
    ]);
    const found = devicesResponse.ok ? ((await devicesResponse.json()) as SensorDevice[]) : null;
    if (found) setDevices(found);
    if (coverageResponse.ok) setCoverage((await coverageResponse.json()) as EquipmentCoverage);
    setCoverageError(coverageResponse.ok ? '' : t('homeConfig.errors.sensors'));
    setCoverageLoading(false);
    return found ?? [];
  }, []);
  const refreshDevices = useCallback(async () => {
    if (setupPreview) return;
    setCoverageLoading(true);
    try {
      await readDevices();
    } catch {
      setCoverageError(t('homeConfig.errors.sensors'));
      setCoverageLoading(false);
    }
  }, [readDevices, setupPreview]);

  const load = useCallback(async () => {
    setFailed(false);
    if (setupPreview) return setPlan(previewSetupPlan());
    try {
      const [response, found] = await Promise.all([
        fetch('/api/v1/household/plan', { cache: 'no-store' }),
        readDevices(),
      ]);
      if (!response.ok) throw new Error();
      setPlan(migratePlanDevices(normalizeHomePlan((await response.json()) as HomePlan), found));
    } catch {
      setCoverageLoading(false);
      setFailed(true);
    }
  }, [readDevices, setupPreview]);
  useEffect(() => void load(), [load]);
  useEffect(() => {
    if (setupPreview) return;
    return subscribeRealtime(() => void refreshDevices());
  }, [refreshDevices, setupPreview]);

  /** Resolves to true once the plan is on the server. Otherwise the reason is on the screen. */
  const save = async (next: HomePlan): Promise<boolean> => {
    setError('');
    if (setupPreview) {
      setPlan({ ...next, revision: next.revision + 1 });
      return true;
    }
    setBusy(true);
    try {
      const response = await fetch('/api/v1/household/plan', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(next),
      });
      if (response.status === 409) {
        await load();
        setEditing(null);
        setReloads((count) => count + 1);
        setError(t('homeConfig.errors.conflict'));
        return false;
      }
      const result = (await response.json().catch(() => null)) as
        HomePlan | { message?: string } | null;
      if (!response.ok || !result || !('levels' in result)) {
        const reason = result && 'message' in result ? result.message : undefined;
        setError(typeof reason === 'string' ? reason : t('homeConfig.errors.save'));
        return false;
      }
      setPlan(normalizeHomePlan(result));
      onSaved();
      void refreshDevices();
      return true;
    } catch {
      setError(t('homeConfig.errors.offline'));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const renameHome = async (name: string) => {
    if (!home) return;
    setError('');
    try {
      const response = await fetch('/api/v1/household/home', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name,
          type: home.type,
          address: home.address ?? '',
          timezone: home.timezone,
        }),
      });
      if (!response.ok) return setError(t('homeConfig.errors.save'));
      onSaved();
    } catch {
      setError(t('homeConfig.errors.offline'));
    }
  };

  if (!plan) {
    if (!failed) return <DataLoadingScreen locale={locale} message={t('homeConfig.loading')} />;
    return (
      <section className="home-config-failed">
        <p role="alert">{t('homeConfig.errors.load')}</p>
        <button type="button" className="btn" onClick={() => void load()}>
          {t('homeConfig.retry')}
        </button>
      </section>
    );
  }

  if (
    shouldRunHomeSetup({
      plan,
      installationStatus: home?.installationStatus,
      preview: setupPreview,
    })
  ) {
    const step = homeSetupStep(plan);
    if (step === 'RECOMMENDATIONS')
      return (
        <>
          <SensorCoverageRecommendations
            locale={locale}
            coverage={coverage}
            loading={coverageLoading}
            error={coverageError}
            onRetry={() => void refreshDevices()}
            onBack={() => void save(atHomeSetupStep(plan, 'REVIEW'))}
            onContinue={() => {
              if (setupPreview) return onSetupPreviewClose?.();
              void save({ ...plan, configured: true, setupDraft: null }).then(
                (saved) => saved && onBack?.(),
              );
            }}
            onClose={setupPreview ? onSetupPreviewClose : undefined}
          />
          {error && (
            <p className="form-error home-config-error" role="alert">
              {error}
            </p>
          )}
        </>
      );
    return (
      <HomeSetupFlow
        key={reloads}
        plan={plan}
        initialStep={step}
        busy={busy}
        error={error}
        onSave={(setup: HomeSetup, next: HomeSetupStep) =>
          save(atHomeSetupStep(applyHomeSetup(plan, setup), next))
        }
        onClose={setupPreview ? onSetupPreviewClose : undefined}
      />
    );
  }

  if (initialStairId)
    return (
      <StairEquipmentPage
        stairId={initialStairId}
        plan={plan}
        devices={devices}
        locale={locale}
        onBack={() => onBack?.()}
        onRefresh={load}
      />
    );

  const saveSetup = (setup: HomeSetup) => save(applyHomeSetup(plan, setup));
  const knownRoom = (id: string | null) =>
    plan.levels.some(({ rooms }) => rooms.some((room) => room.id === id));
  const closeRoom = () => (initialRoomId && onBack ? onBack() : setRoomId(null));
  const settings = editing && (editing.roomId === null || knownRoom(editing.roomId)) && (
    <RoomSettingsDialog
      key={editing.roomId ?? 'new'}
      plan={plan}
      roomId={editing.roomId}
      busy={busy}
      error={error}
      onSave={(setup) => void saveSetup(setup).then((saved) => saved && setEditing(null))}
      onDelete={(id) =>
        void saveSetup(removeSetupRoom(homeSetupFromPlan(plan), id)).then((saved) => {
          if (!saved) return;
          setEditing(null);
          if (roomId === id) closeRoom();
        })
      }
      onSensors={
        roomId
          ? undefined
          : (id) => {
              setEditing(null);
              setRoomId(id);
            }
      }
      onClose={() => {
        setError('');
        setEditing(null);
      }}
    />
  );

  if (roomId && knownRoom(roomId))
    return (
      <>
        {error && !editing && (
          <p className="form-error home-config-error" role="alert">
            {error}
          </p>
        )}
        <RoomEquipmentPage
          key={roomId}
          roomId={roomId}
          plan={plan}
          devices={devices}
          cameras={cameras}
          locale={locale}
          onBack={closeRoom}
          onEditRoom={() => setEditing({ roomId })}
          onPlanSaved={(saved) => {
            setPlan(normalizeHomePlan(saved));
            onSaved();
          }}
          onCameraAdded={onSaved}
          onRefresh={async () => {
            const [fresh, freshDevices] = await Promise.all([
              sensorRequest<HomePlan>('/api/v1/household/plan'),
              sensorRequest<SensorDevice[]>('/api/v1/sensor-devices'),
            ]);
            setPlan((current) =>
              current && current.revision > fresh.revision ? current : normalizeHomePlan(fresh),
            );
            setDevices(freshDevices);
            onSaved();
            void refreshDevices();
          }}
        />
        {settings}
      </>
    );

  return (
    <>
      <HomeManagement
        plan={plan}
        sensorCount={(id) => {
          const placed = new Set(roomSensorPlacements(plan, id).map((item) => item.equipmentId));
          return devices.filter((device) => device.room?.id === id || placed.has(device.id)).length;
        }}
        homeName={home?.name}
        error={editing ? '' : error}
        onRename={(name) => void renameHome(name)}
        onSave={(setup) => void saveSetup(setup)}
        onRoom={(id) => setEditing({ roomId: id })}
        onAdd={() => setEditing({ roomId: null })}
        onBack={onBack}
      />
      {settings}
    </>
  );
}
