import { type Locale, t } from './i18n';
type DataLoadingScreenProps = {
  locale: Locale;
  message?: string;
  fullPage?: boolean;
};

export function DataLoadingScreen({ message, fullPage = false }: DataLoadingScreenProps) {
  const loadingMessage = message ?? t('dataLoadingScreen.loadingYourData');

  return (
    <section
      className={`data-loading-screen${fullPage ? ' data-loading-screen--full' : ''}`}
      role="status"
      aria-live="polite"
      aria-label={loadingMessage}
    >
      <div className="data-loading-content">
        <div className="gate-brand">
          <img src="/logo-transparent.png" alt="" />
          <span className="data-loading-wordmark">
            élise<span className="brand-os">OS</span>
          </span>
        </div>
        <svg className="data-loading-plan" viewBox="0 0 208 132" aria-hidden="true">
          <rect className="walls" x="2" y="2" width="204" height="128" rx="5" />
          <rect className="room" x="8" y="8" width="76" height="50" rx="2" />
          <rect className="room" x="94" y="8" width="106" height="50" rx="2" />
          <rect className="room" x="126" y="68" width="74" height="56" rx="2" />
          <rect className="room" x="8" y="68" width="108" height="56" rx="2" />
          <path
            className="partitions"
            d="M89 2v36M2 63h34M60 63h66M150 63h56M121 63v12M121 99v31"
          />
        </svg>
        <p className="data-loading-eyebrow">{t('dataLoadingScreen.justAMoment')}</p>
        <h1>{t('dataLoadingScreen.yourSpaceIsComingTo')}</h1>
        <p className="data-loading-message">{loadingMessage}</p>
        <span className="data-loading-progress" aria-hidden="true">
          <i />
        </span>
        <span className="data-loading-reassurance">
          {t('dataLoadingScreen.yourDataStaysInYour')}
        </span>
      </div>
    </section>
  );
}
