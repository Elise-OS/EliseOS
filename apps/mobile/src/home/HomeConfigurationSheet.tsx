import {
  applyHomeSetup,
  atHomeSetupStep,
  homeSetupFromPlan,
  homeSetupStep,
  normalizeHomePlan,
  removeSetupRoom,
  type HomePlan,
  type HomeSetup,
} from '@elise/contracts';
import { useState, type ReactNode } from 'react';
import { MobileApiError, isMobileApiNetworkError } from '../api';
import { t } from '../i18n';
import { SetupSheet, useSetupStep } from '../sensors/ui';
import { HomeManagement } from './HomeManagement';
import { HomeSetupFlow } from './HomeSetupFlow';
import { RoomSettings } from './RoomSettings';

/** What to open: the first setup, the list of rooms, or one room. */
export type HomeConfigurationTarget = 'SETUP' | 'MANAGE' | { roomId: string };

export interface HomeConfigurationApi {
  load: () => Promise<HomePlan>;
  save: (plan: HomePlan) => Promise<HomePlan>;
  /** Missing when the name of the home cannot be changed here. */
  rename?: ((name: string) => Promise<void>) | undefined;
}

/**
 * The home and its rooms: set up in three steps the first time, corrected room by room later.
 * The same questions as on the web dashboard, so either one can finish what the other started.
 */
export function HomeConfigurationSheet({
  plan: openedPlan,
  target,
  api,
  homeName,
  sensorCount,
  onChanged,
  afterSetup,
  onClose,
}: {
  plan: HomePlan;
  target: HomeConfigurationTarget;
  api: HomeConfigurationApi;
  homeName?: string | undefined;
  sensorCount: (roomId: string) => number;
  /** The plan now on the server. */
  onChanged: (plan: HomePlan) => void;
  /** What follows the first setup in the same sheet: adding the sensors. Without it, it closes. */
  afterSetup?: ((plan: HomePlan) => ReactNode) | undefined;
  onClose: () => void;
}) {
  const [plan, setPlan] = useState(() => normalizeHomePlan(openedPlan));
  const [name, setName] = useState(homeName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [finished, setFinished] = useState(false);
  /** Counts the plans reloaded after a change made elsewhere: the setup then starts from it. */
  const [reloads, setReloads] = useState(0);
  const openedRoomId = typeof target === 'object' ? target.roomId : null;
  const page = useSetupStep<{ roomId: string | null } | null>(
    openedRoomId ? { roomId: openedRoomId } : null,
  );

  const keep = (next: HomePlan) => {
    const known = normalizeHomePlan(next);
    setPlan(known);
    onChanged(known);
  };
  /** Resolves to true once the plan is on the server. Otherwise the reason is on the screen. */
  const save = async (next: HomePlan): Promise<boolean> => {
    setError('');
    setBusy(true);
    try {
      keep(await api.save(next));
      return true;
    } catch (cause) {
      if (cause instanceof MobileApiError && cause.status === 409) {
        try {
          keep(await api.load());
          setReloads((count) => count + 1);
          page.back(null);
          setError(t('homeConfig.errors.conflict'));
        } catch {
          setError(t('homeConfig.errors.offline'));
        }
      } else setError(reason(cause));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const rename = async (next: string) => {
    if (!api.rename) return;
    setError('');
    setName(next);
    try {
      await api.rename(next);
    } catch (cause) {
      setName(name);
      setError(reason(cause));
    }
  };

  if (finished && afterSetup) return <SetupSheet onClose={onClose}>{afterSetup(plan)}</SetupSheet>;
  if (target === 'SETUP')
    return (
      <SetupSheet onClose={onClose}>
        <HomeSetupFlow
          key={reloads}
          plan={plan}
          initialStep={homeSetupStep(plan)}
          busy={busy}
          error={error}
          onSave={(setup, step) => save(atHomeSetupStep(applyHomeSetup(plan, setup), step))}
          onFinish={(setup) =>
            void save({
              ...applyHomeSetup(plan, setup),
              configured: true,
              setupDraft: null,
            }).then((saved) => {
              if (!saved) return;
              if (afterSetup) setFinished(true);
              else onClose();
            })
          }
          onClose={onClose}
        />
      </SetupSheet>
    );

  const setup = homeSetupFromPlan(plan);
  const closeRoom = () => (openedRoomId ? onClose() : page.back(null));
  const saveRoom = (next: HomeSetup) =>
    void save(applyHomeSetup(plan, next)).then((saved) => saved && closeRoom());
  return (
    <SetupSheet onClose={onClose}>
      {page.step ? (
        <RoomSettings
          key={page.step.roomId ?? 'new'}
          plan={plan}
          roomId={page.step.roomId}
          busy={busy}
          error={error}
          onSave={saveRoom}
          onDelete={(id) => saveRoom(removeSetupRoom(setup, id))}
          onBack={
            openedRoomId
              ? undefined
              : () => {
                  setError('');
                  page.back(null);
                }
          }
        />
      ) : (
        <HomeManagement
          setup={setup}
          sensorCount={sensorCount}
          homeName={api.rename ? name : undefined}
          busy={busy}
          error={error}
          direction={page.direction}
          onRename={(next) => void rename(next)}
          onSave={(next) => void save(applyHomeSetup(plan, next))}
          onRoom={(roomId) => {
            setError('');
            page.go({ roomId });
          }}
          onAdd={() => {
            setError('');
            page.go({ roomId: null });
          }}
        />
      )}
    </SetupSheet>
  );
}

const reason = (cause: unknown) =>
  isMobileApiNetworkError(cause)
    ? t('homeConfig.errors.offline')
    : (cause instanceof MobileApiError && cause.message) || t('homeConfig.errors.save');
