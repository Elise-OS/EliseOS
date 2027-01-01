import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { InstallerCheck } from './InstallerCheck';
import { dashboardLanguages } from './i18n';
import { inLanguage } from './i18n/test-language';

describe('InstallerCheck', () => {
  it.each(dashboardLanguages.map(({ code }) => code))(
    'leads to the check page of the site in %s',
    (code) => {
      const html = inLanguage(code, () =>
        renderToStaticMarkup(<InstallerCheck className="is-settings" />),
      );
      const page = code === 'fr' ? 'verifier/' : `${code}/verify/`;
      expect(html).toContain(`href="https://eliseos.paulbreton.dev/${page}"`);
      expect(html).toContain('rel="noopener noreferrer"');
    },
  );
});
