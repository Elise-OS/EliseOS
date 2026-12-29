import { homeSetupFromPlan, type HomePlan, type HomeSetup } from '@elise/contracts';
import { ArrowLeft, Plus } from 'lucide-react';
import { useState } from 'react';
import { t } from '../i18n';
import { RoomList } from './RoomList';

/** Touch the field, type, leave it: the name is saved. Emptied, it comes back. */
function NameField({
  label,
  value,
  onSave,
}: {
  label: string;
  value: string;
  onSave: (name: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      className="field-input"
      aria-label={label}
      maxLength={100}
      value={draft ?? value}
      onChange={(event) => setDraft(event.target.value)}
      onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
      onBlur={() => {
        const name = draft?.trim();
        setDraft(null);
        if (name && name !== value) onSave(name);
      }}
    />
  );
}

/** « Gérer mon logement »: the rooms of a home already set up, and the rooms they lead to. */
export function HomeManagement({
  plan,
  sensorCount,
  homeName,
  error,
  onRename,
  onSave,
  onRoom,
  onAdd,
  onBack,
}: {
  plan: HomePlan;
  sensorCount: (roomId: string) => number;
  homeName: string | undefined;
  error: string;
  onRename: (name: string) => void;
  onSave: (setup: HomeSetup) => void;
  onRoom: (roomId: string) => void;
  onAdd: () => void;
  onBack?: (() => void) | undefined;
}) {
  const setup = homeSetupFromPlan(plan);
  return (
    <section className="home-manage">
      {onBack && (
        <button type="button" className="btn btn--quiet home-manage-back" onClick={onBack}>
          <ArrowLeft /> {t('homeConfig.manage.backToHome')}
        </button>
      )}
      <header className="page-hero">
        <div className="page-hero__copy">
          <h1 className="page-hero__title">{t('homeConfig.manage.title')}</h1>
          <p className="page-hero__text">{t('homeConfig.manage.text')}</p>
        </div>
        <div className="page-hero__actions">
          <button type="button" className="btn btn--primary" onClick={onAdd}>
            <Plus /> {t('homeConfig.manage.addRoom')}
          </button>
        </div>
      </header>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {homeName !== undefined && (
        <div className="home-manage-name">
          <span aria-hidden="true">{t('homeConfig.manage.homeName')}</span>
          <NameField label={t('homeConfig.manage.homeName')} value={homeName} onSave={onRename} />
        </div>
      )}
      {setup.rooms.length ? (
        <RoomList
          setup={setup}
          onSelect={onRoom}
          floorHeading={(floor) => (
            <div className="home-manage-floor">
              <NameField
                label={t('homeConfig.manage.floorName', { name: floor.name })}
                value={floor.name}
                onSave={(name) =>
                  onSave({
                    ...setup,
                    floors: setup.floors.map((item) =>
                      item.id === floor.id ? { ...item, name } : item,
                    ),
                  })
                }
              />
            </div>
          )}
          details={(roomId) => {
            const count = sensorCount(roomId);
            return count ? t('homeConfig.manage.sensors', { count }) : '';
          }}
        />
      ) : (
        <p className="home-manage-empty">{t('homeConfig.manage.empty')}</p>
      )}
    </section>
  );
}
