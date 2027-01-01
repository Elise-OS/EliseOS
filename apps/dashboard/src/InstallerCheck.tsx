import { BadgeCheck, ExternalLink } from 'lucide-react';
import { t } from './i18n';
import './installer-check.css';

/**
 * Tells a family that Élise is free, and where to check the professional they paid. Only a link:
 * the box sends nothing and never blocks an installation.
 */
export function InstallerCheck({ className }: { className: 'is-settings' | 'is-setup' }) {
  const Heading = className === 'is-setup' ? 'h2' : 'h3';
  return (
    <aside className={`installer-check ${className}`}>
      <BadgeCheck aria-hidden="true" />
      <div>
        <Heading>{t('installerCheck.title')}</Heading>
        <p>{t('installerCheck.detail')}</p>
        <a href={t('installerCheck.url')} target="_blank" rel="noopener noreferrer">
          {t('installerCheck.action')} <ExternalLink aria-hidden="true" />
        </a>
      </div>
    </aside>
  );
}
