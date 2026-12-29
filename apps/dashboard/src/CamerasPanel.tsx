import './cameras-page.css';
import { ChevronRight, DoorOpen, Maximize2, Play, Video, VideoOff, X } from 'lucide-react';
import { dateLocale, type Locale, t as i18nT } from './i18n';
import type { CameraItem, CameraSession, CameraRecording } from './app-types';

export function CamerasPanel({
  cameras,
  recordings,
  session,
  notice,
  onOpen,
  onClose,
}: {
  locale: Locale;
  cameras: CameraItem[];
  recordings: CameraRecording[];
  session: CameraSession | null;
  notice: string;
  onOpen: (cameraId: string) => void;
  onClose: () => void;
}) {
  const selectedCamera = cameras.find((camera) => camera.id === session?.cameraId) ?? null;
  const onlineCameras = cameras.filter(
    (camera) => camera.status === 'ONLINE' && !camera.privacyMode,
  ).length;
  const formatDate = (value: string) =>
    new Intl.DateTimeFormat(dateLocale(), {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(value));
  const formatDuration = (seconds: number) => {
    const minutes = Math.floor(seconds / 60);
    return `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
  };

  return (
    <section className="section-view camera-page">
      <header className="page-hero camera-hero">
        <div className="page-hero__copy">
          <span className="page-hero__eyebrow">{i18nT('app.homeCameras')}</span>
          <h1 className="page-hero__title">
            <Video aria-hidden="true" />
            {i18nT('app.cameras')}
          </h1>
          <p className="page-hero__text">{i18nT('app.liveStreamsAndClipsTriggered')}</p>
        </div>
        <div className="page-hero__actions">
          <span className={`camera-online-count ${onlineCameras ? 'is-online' : ''}`}>
            {onlineCameras} {i18nT('app.online')}
          </span>
          <button
            type="button"
            className="btn"
            onClick={() => {
              const page = document.querySelector<HTMLElement>('.camera-page');
              if (page?.requestFullscreen) void page.requestFullscreen().catch(() => undefined);
            }}
          >
            <Maximize2 aria-hidden="true" />
            {i18nT('app.fullScreen')}
          </button>
        </div>
      </header>

      {notice && (
        <p className="camera-notice" role="status">
          {notice}
        </p>
      )}

      <section className="camera-section">
        <h2>{i18nT('app.liveStreams')}</h2>
        <p>{i18nT('app.selectACameraToOpen')}</p>
        {cameras.length ? (
          <div className="camera-live-grid">
            {cameras.map((camera) => {
              const unavailable =
                camera.privacyMode || camera.status === 'OFFLINE' || !camera.capabilities.live;
              return (
                <article className="camera-live-card" key={camera.id}>
                  <div className="camera-live-card-heading">
                    <h3>{camera.room?.name ?? i18nT('app.noRoom')}</h3>
                    <span
                      className={`camera-live-status ${camera.privacyMode ? '' : camera.status === 'ONLINE' ? 'is-online' : 'is-attention'}`}
                    >
                      {camera.privacyMode
                        ? i18nT('app.privacy')
                        : camera.status === 'ONLINE'
                          ? i18nT('app.online2')
                          : camera.status === 'OFFLINE'
                            ? i18nT('app.cameraOffline')
                            : i18nT('app.cameraNeedsChecking')}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="camera-preview-main"
                    disabled={unavailable}
                    onClick={() => onOpen(camera.id)}
                    aria-label={`${i18nT('app.openLiveStreamFor')} ${camera.name}`}
                  >
                    <span>
                      {unavailable ? <VideoOff aria-hidden="true" /> : <Play aria-hidden="true" />}
                    </span>
                    <span>
                      {camera.privacyMode
                        ? i18nT('app.privacyModeEnabled')
                        : unavailable
                          ? i18nT('app.streamUnavailable')
                          : i18nT('app.openLiveStream')}
                    </span>
                  </button>
                  <div className="camera-live-card-footer">
                    <strong>{camera.name}</strong>
                    <button
                      className="btn btn--quiet"
                      type="button"
                      disabled={unavailable}
                      onClick={() => onOpen(camera.id)}
                    >
                      {i18nT('app.openLive')} <ChevronRight aria-hidden="true" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="camera-empty">
            <Video aria-hidden="true" />
            <div>
              <h3>{i18nT('app.noCamerasConnected')}</h3>
              <p>{i18nT('app.addItUnderMyHome')}</p>
            </div>
          </div>
        )}
      </section>

      <section className="camera-section">
        <h2>{i18nT('app.recordings')}</h2>
        <p>{i18nT('app.n30SecondSilentVideoClips')}</p>
        <div className="camera-recordings-grid">
          {recordings.map((recording) => (
            <article className="camera-recording-item" key={recording.id}>
              <video
                className="camera-recording-video"
                controls
                preload="metadata"
                src={`/api/v1/cameras/recordings/${encodeURIComponent(recording.id)}/video`}
                aria-label={`${i18nT('app.recording')} ${recording.cameraName}`}
              />
              <div className="camera-recording-copy">
                <strong>
                  {recording.cameraName} · {recording.roomName ?? i18nT('app.noRoom')}
                </strong>
                <span className="camera-recording-tag">
                  <DoorOpen aria-hidden="true" />
                  {i18nT('app.mainEntranceOpened')}
                </span>
                <small>
                  {formatDate(recording.capturedAt)} · {formatDuration(recording.durationSeconds)}
                </small>
              </div>
            </article>
          ))}
        </div>
        {!recordings.length && (
          <div className="camera-empty">
            <Play aria-hidden="true" />
            <p>{i18nT('app.clipsWillAppearHereAfter')}</p>
          </div>
        )}
      </section>

      {session && selectedCamera && (
        <section className="camera-section camera-viewer-card">
          <div className="camera-viewer-heading">
            <div>
              <span className="camera-viewer-live">{i18nT('app.live')}</span>
              <h2>{selectedCamera.name}</h2>
              <p>{selectedCamera.room?.name}</p>
            </div>
            <button
              type="button"
              className="icon-btn"
              onClick={onClose}
              aria-label={i18nT('app.closeLiveStream')}
            >
              <X aria-hidden="true" />
            </button>
          </div>
          <div className="camera-frame">
            <iframe
              key={session.mediaUrl}
              src={session.mediaUrl}
              title={selectedCamera.name}
              allow="autoplay; fullscreen"
              referrerPolicy="no-referrer"
            />
          </div>
          <small>{i18nT('app.recordingsContainVideoOnly')}</small>
        </section>
      )}
    </section>
  );
}
