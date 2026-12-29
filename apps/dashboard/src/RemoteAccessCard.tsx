import './settings-page.css';
import type { RemoteAccessStatus } from '@elise/contracts';
import {
  Check,
  ChevronRight,
  CircleAlert,
  Copy,
  ExternalLink,
  Link2,
  LoaderCircle,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import QRCode from 'qrcode';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { type Locale, t } from './i18n';

interface RemoteAccessCardProps {
  locale: Locale;
  compact?: boolean;
}

async function copyText(value: string): Promise<boolean> {
  try {
    if (typeof navigator.clipboard?.writeText === 'function') {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // The Clipboard API may exist but reject calls from an HTTP local-network origin.
  }

  const field = document.createElement('textarea');
  field.value = value;
  field.setAttribute('readonly', '');
  field.style.position = 'fixed';
  field.style.opacity = '0';
  document.body.append(field);
  field.select();
  try {
    return typeof document.execCommand === 'function' && document.execCommand('copy');
  } catch {
    return false;
  } finally {
    field.remove();
  }
}

/** Last step. A new Tailscale account must first allow private HTTPS on its own page. */
export function RemoteAccessActivation({
  authUrl,
  busy,
  onFinish,
}: {
  authUrl: string | null;
  busy: boolean;
  onFinish?: () => void;
}) {
  return (
    <div className="remote-access-action">
      <div>
        <ShieldCheck />
        <span>
          <strong>
            {authUrl
              ? t('remoteAccessCard.approveTheTailscaleConnection')
              : t('remoteAccessCard.n2OpenThePrivateLink')}
          </strong>
          <small>
            {authUrl
              ? t('remoteAccessCard.approvalWillBeDetectedAutomatically')
              : t('remoteAccessCard.eliseWillUseDedicatedPort')}
          </small>
        </span>
      </div>
      {authUrl ? (
        <button
          type="button"
          className="btn btn--primary"
          onClick={() => window.open(authUrl, '_blank', 'noopener,noreferrer')}
        >
          {t('remoteAccessCard.openTailscale')} <ExternalLink />
        </button>
      ) : (
        onFinish && (
          <button type="button" className="btn btn--primary" onClick={onFinish} disabled={busy}>
            {t('remoteAccessCard.finishActivation')}
          </button>
        )
      )}
    </div>
  );
}

export function RemoteAccessCard({ locale, compact = false }: RemoteAccessCardProps) {
  const [status, setStatus] = useState<RemoteAccessStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [qrCode, setQrCode] = useState('');
  const localGateway = typeof window !== 'undefined' && window.location.protocol === 'http:';

  const refresh = useCallback(async () => {
    try {
      const response = await fetch('/api/v1/remote-access/status');
      if (!response.ok) throw new Error('status unavailable');
      setStatus((await response.json()) as RemoteAccessStatus);
    } catch {
      setStatus({
        state: 'UNAVAILABLE',
        installed: false,
        remoteUrl: null,
        hostname: null,
        servePort: 8443,
        keyExpiresAt: null,
        httpsAvailable: false,
        webrtcAvailable: false,
        authUrl: null,
        actionRequired: 'RETRY',
      });
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!status || !['AUTHORIZING', 'CONFIGURING'].includes(status.state)) return;
    const timer = window.setInterval(() => void refresh(), 2500);
    return () => window.clearInterval(timer);
  }, [refresh, status]);

  const deepLink = useMemo(
    () => (status?.remoteUrl ? `elise://connect?url=${encodeURIComponent(status.remoteUrl)}` : ''),
    [status?.remoteUrl],
  );

  useEffect(() => {
    if (!deepLink) return setQrCode('');
    void QRCode.toDataURL(deepLink, {
      width: 220,
      margin: 1,
      color: { dark: '#07182b', light: '#ffffff' },
    }).then(setQrCode);
  }, [deepLink]);

  const action = async (path: 'connect' | 'enable' | 'disable') => {
    setBusy(true);
    setNotice('');
    try {
      const response = await fetch(`/api/v1/remote-access/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: path === 'connect' ? JSON.stringify({ hostname: 'elise' }) : '{}',
      });
      const body = (await response.json().catch(() => null)) as
        (RemoteAccessStatus & { message?: string }) | null;
      if (!response.ok) throw new Error(body?.message || t('remoteAccessCard.actionFailed'));
      setStatus(body);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : t('remoteAccessCard.actionFailed'));
    } finally {
      setBusy(false);
    }
  };

  const copyValue = async (value: string, label: string) => {
    setNotice((await copyText(value)) ? label : t('remoteAccessCard.copyUnavailable'));
  };

  const stateLabel = !status
    ? t('remoteAccessCard.checking')
    : {
        UNAVAILABLE: t('remoteAccessCard.unavailable'),
        SIGNED_OUT: t('remoteAccessCard.notConnected'),
        AUTHORIZING: t('remoteAccessCard.connecting'),
        CONFIGURING: t('remoteAccessCard.readyToSecure'),
        READY: t('remoteAccessCard.activeAndPrivate'),
        DEGRADED: t('remoteAccessCard.needsAttention'),
      }[status.state];

  const tone =
    !status || ['AUTHORIZING', 'CONFIGURING'].includes(status.state)
      ? 'busy'
      : status.state === 'READY'
        ? 'ok'
        : status.state === 'SIGNED_OUT'
          ? ''
          : 'attention';
  const Container = compact ? 'section' : 'details';
  const Heading = compact ? 'header' : 'summary';

  return (
    <Container className={`remote-access-card ${compact ? 'is-compact' : 'settings-disclosure'}`}>
      <Heading className="settings-heading">
        <ShieldCheck />
        <div>
          <span className="eyebrow">{t('remoteAccessCard.privateConnection')}</span>
          <h2>{t('remoteAccessCard.remoteAccess')}</h2>
          <p>{t('remoteAccessCard.useEliseAwayFromHome')}</p>
        </div>
        <span className={`settings-state${tone && ` is-${tone}`}`}>
          {tone === 'ok' ? (
            <Check />
          ) : tone === 'attention' ? (
            <CircleAlert />
          ) : (
            tone === 'busy' && <LoaderCircle className="is-spinning" />
          )}
          {stateLabel}
        </span>
        {!compact && <ChevronRight className="settings-chevron" />}
      </Heading>

      <div className="remote-access-body">
        {status?.state === 'UNAVAILABLE' && (
          <p className="remote-access-message is-attention">
            <CircleAlert />
            {t('remoteAccessCard.thePrivateAccessServiceIs')}
          </p>
        )}

        {status?.state === 'SIGNED_OUT' && (
          <div className="remote-access-action">
            <div>
              <Link2 />
              <span>
                <strong>{t('remoteAccessCard.n1LinkEliseToYour')}</strong>
                <small>{t('remoteAccessCard.yourTailscaleKeyIsNever')}</small>
              </span>
            </div>
            {localGateway && (
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => void action('connect')}
                disabled={busy}
              >
                {t('remoteAccessCard.enablePrivateAccess')}
              </button>
            )}
          </div>
        )}

        {status?.state === 'AUTHORIZING' && (
          <div className="remote-access-action">
            <div>
              <LoaderCircle className="is-spinning" />
              <span>
                <strong>{t('remoteAccessCard.approveTheTailscaleConnection')}</strong>
                <small>{t('remoteAccessCard.approvalWillBeDetectedAutomatically')}</small>
              </span>
            </div>
            {status.authUrl && (
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => window.open(status.authUrl!, '_blank', 'noopener,noreferrer')}
              >
                {t('remoteAccessCard.openTailscale')} <ExternalLink />
              </button>
            )}
          </div>
        )}

        {status?.state === 'CONFIGURING' && (
          <RemoteAccessActivation
            authUrl={status.authUrl}
            busy={busy}
            {...(localGateway ? { onFinish: () => void action('enable') } : {})}
          />
        )}

        {status?.remoteUrl && (
          <div className="remote-access-ready">
            <div className="remote-access-link">
              <Link2 />
              <span>
                <small>{t('remoteAccessCard.privateAddress')}</small>
                <strong>{status.remoteUrl}</strong>
              </span>
              <button
                type="button"
                className="icon-btn"
                onClick={() => void copyValue(status.remoteUrl!, t('remoteAccessCard.linkCopied'))}
                aria-label={t('remoteAccessCard.copyLink')}
              >
                <Copy />
              </button>
            </div>
            <div className="remote-access-capabilities">
              <span className={status.httpsAvailable ? 'ok' : ''}>
                <Check /> Dashboard HTTPS · 8443
              </span>
              <span className={status.webrtcAvailable ? 'ok' : ''}>
                <Check /> {t('remoteAccessCard.cameraAndIntercom')} · 8555
              </span>
              {status.keyExpiresAt && (
                <span>
                  {t('remoteAccessCard.keyValidUntil')}{' '}
                  {new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(
                    new Date(status.keyExpiresAt),
                  )}
                </span>
              )}
            </div>
            <div className="remote-access-controls">
              <button
                type="button"
                className="btn"
                onClick={() => window.open(status.remoteUrl!, '_blank', 'noopener,noreferrer')}
              >
                <ExternalLink /> {t('remoteAccessCard.testConnection')}
              </button>
              {localGateway && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => void action('disable')}
                  disabled={busy}
                >
                  {t('remoteAccessCard.disableEliseAccess')}
                </button>
              )}
            </div>
            <div className="remote-access-share">
              {qrCode && <img src={qrCode} alt={t('remoteAccessCard.eliseConnectionQrCode')} />}
              <div>
                <strong>{t('remoteAccessCard.addEliseToTheApp')}</strong>
                <p>{t('remoteAccessCard.scanThisCodeFromThe')}</p>
                <button
                  type="button"
                  className="btn"
                  onClick={() => void copyValue(deepLink, t('remoteAccessCard.appLinkCopied'))}
                >
                  <Smartphone /> {t('remoteAccessCard.copyAppLink')}
                </button>
              </div>
            </div>
          </div>
        )}

        <details className="remote-access-guide">
          <summary>
            {t('remoteAccessCard.howDoIInviteSomeone')}
            <ChevronRight className="settings-chevron" />
          </summary>
          <ol>
            <li>{t('remoteAccessCard.createTheirAccountAndChoose')}</li>
            <li>{t('remoteAccessCard.inTailscaleShareOnlyThe')}</li>
            <li>{t('remoteAccessCard.sendTheInvitationAndHave')}</li>
            <li>{t('remoteAccessCard.openEliseWithTheWeb')}</li>
          </ol>
          <p>{t('remoteAccessCard.forAPermanentServerDisable')}</p>
        </details>
        {!localGateway && status?.state !== 'READY' && (
          <p className="remote-access-message">{t('remoteAccessCard.toChangeThisAccessOpen')}</p>
        )}
        {notice && <p className="remote-access-message">{notice}</p>}
      </div>
    </Container>
  );
}
