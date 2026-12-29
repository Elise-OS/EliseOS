import { describe, expect, it, vi } from 'vitest';
import { API_SILENT_AFTER_MS, createApiWatchdog } from './api-watchdog.js';

const setup = () => {
  const box = { answers: true, now: 1_000_000 };
  const report = vi.fn().mockResolvedValue(undefined);
  const check = createApiWatchdog({
    answers: () => Promise.resolve(box.answers),
    report,
    now: () => box.now,
  });
  return { box, report, check };
};

describe('API watchdog', () => {
  it('reports an API that stays silent, then its return', async () => {
    const { box, report, check } = setup();
    await check();
    expect(report).toHaveBeenLastCalledWith(false);
    report.mockClear();

    box.answers = false;
    await check();
    box.now += API_SILENT_AFTER_MS - 1;
    await check();
    expect(report).not.toHaveBeenCalled();
    box.now += 1;
    await check();
    expect(report).toHaveBeenLastCalledWith(true);

    box.answers = true;
    await check();
    expect(report).toHaveBeenLastCalledWith(false);
  });

  it('does not add up separate short silences, such as two updates', async () => {
    const { box, report, check } = setup();
    for (const answers of [false, true, false, true]) {
      box.answers = answers;
      await check();
      box.now += API_SILENT_AFTER_MS - 1;
    }
    expect(report).not.toHaveBeenCalledWith(true);
  });
});
