import { syncAlert } from './alerts.js';
import { pool } from './db.js';

export const API_ALERT_RULE_KEY = 'system:api';
/** An update or a restart of the box makes the API silent for a short time: that is not a fault. */
export const API_SILENT_AFTER_MS = 5 * 60_000;
const PROBE_TIMEOUT_MS = 5_000;

async function apiAnswers(): Promise<boolean> {
  const url = `${process.env.API_BASE_URL ?? 'http://api:3000'}/api/v1/system/health`;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
    await response.body?.cancel();
    return response.ok;
  } catch {
    return false;
  }
}

async function reportApiState(silent: boolean): Promise<void> {
  const homes = await pool.query<{ id: string }>('SELECT id FROM "Home"');
  for (const { id } of homes.rows)
    await syncAlert({
      homeId: id,
      ruleKey: API_ALERT_RULE_KEY,
      type: 'SYSTEM',
      severity: 'URGENT',
      active: silent,
      title: 'Le boîtier Élise ne reçoit plus les capteurs',
      explanation:
        'Le service qui reçoit les capteurs et les appels à l’aide ne répond plus depuis plus de cinq minutes. Tant qu’il est arrêté, un appui sur le bouton d’appel ou une chute ne déclenche aucune alerte. Prenez des nouvelles de votre proche et redémarrez le boîtier Élise.',
    });
}

/**
 * The API receives the sensors and the SOS presses, and cannot report its own death. The worker
 * watches it, as the API watches the worker: silence must never be read as "everything is fine".
 */
export function createApiWatchdog({
  answers = apiAnswers,
  report = reportApiState,
  now = Date.now,
}: {
  answers?: () => Promise<boolean>;
  report?: (silent: boolean) => Promise<void>;
  now?: () => number;
} = {}): () => Promise<void> {
  let silentSince: number | null = null;
  return async () => {
    if (await answers()) silentSince = null;
    else silentSince ??= now();
    // A short silence changes nothing: it neither opens the alert nor closes one already open.
    if (silentSince !== null && now() - silentSince < API_SILENT_AFTER_MS) return;
    await report(silentSince !== null);
  };
}
