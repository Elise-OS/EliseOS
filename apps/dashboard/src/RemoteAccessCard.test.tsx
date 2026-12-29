import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RemoteAccessActivation, RemoteAccessCard } from './RemoteAccessCard';
import { inLanguage } from './i18n/test-language';

describe('RemoteAccessCard', () => {
  it('starts closed in settings while keeping its heading and status visible', () => {
    const html = renderToStaticMarkup(<RemoteAccessCard locale="fr" />);

    expect(html).toContain('<details class="remote-access-card settings-disclosure"');
    expect(html).not.toContain('<details class="remote-access-card settings-disclosure" open=""');
    expect(html).toContain('settings-chevron');
    expect(html).toContain('Accès à distance');
    expect(html).toContain('Vérification…');
  });

  it('keeps the onboarding version open', () => {
    const html = inLanguage('en', () =>
      renderToStaticMarkup(<RemoteAccessCard locale="en" compact />),
    );

    expect(html).toContain('<section class="remote-access-card is-compact"');
    expect(html).toContain('Remote access');
  });

  it('sends a new Tailscale account to the page that allows private HTTPS', () => {
    const waiting = renderToStaticMarkup(
      <RemoteAccessActivation
        authUrl="https://login.tailscale.com/f/serve?node=abc"
        busy={false}
        onFinish={() => undefined}
      />,
    );
    expect(waiting).toContain('Ouvrir Tailscale');
    expect(waiting).not.toContain('Terminer l’activation');

    const ready = renderToStaticMarkup(
      <RemoteAccessActivation authUrl={null} busy={false} onFinish={() => undefined} />,
    );
    expect(ready).toContain('Terminer l’activation');
  });
});
