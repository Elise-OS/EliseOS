import { setTimeout as delay } from 'node:timers/promises';
import { createApiWatchdog } from './api-watchdog.js';
import { pool } from './db.js';
import {
  evaluateInactivity,
  evaluateMedicationDoses,
  evaluateSensorRules,
  resolveClearedSecurityAlerts,
} from './evaluators.js';
import { beat, trackFailingTasks } from './heartbeat.js';
import { evaluateHeatwaveModes } from './heatwave.js';
import { notifyWeeklyDigests } from './weekly-digest.js';
import { listenForOutbox } from './outbox-listener.js';
import { OUTBOX_LANES, processNextMessage, requeueInterrupted, type OutboxLane } from './outbox.js';
import {
  calculatePresenceAggregates,
  evaluateBehavioralDwell,
  maintainPresenceSessions,
  maintainTopologicalPresence,
  scorePresenceSessionsInShadowMode,
  trainEligibleHomes,
} from './presence.js';
import { applyRetention } from './retention.js';
import { createScheduler, type PeriodicTask } from './scheduler.js';
import { createWakeSignal } from './wake-signal.js';

const MINUTE = 60_000;
const DAY = 86_400_000;
const startedAt = new Date();

const tasks: PeriodicTask[] = [
  { name: 'outbox-recovery', everyMs: MINUTE, run: () => requeueInterrupted(startedAt) },
  { name: 'sensor-rules', everyMs: MINUTE, run: evaluateSensorRules },
  { name: 'cleared-security-alerts', everyMs: MINUTE, run: resolveClearedSecurityAlerts },
  { name: 'inactivity', everyMs: MINUTE, run: evaluateInactivity },
  { name: 'medication-doses', everyMs: MINUTE, run: evaluateMedicationDoses },
  { name: 'heatwave', everyMs: MINUTE, run: evaluateHeatwaveModes },
  { name: 'api-watchdog', everyMs: MINUTE, run: createApiWatchdog() },
  {
    name: 'weekly-digest',
    everyMs: 5 * MINUTE,
    run: async () => {
      await notifyWeeklyDigests();
    },
  },
  {
    name: 'presence-sessions',
    everyMs: MINUTE,
    run: async () => {
      await maintainPresenceSessions();
      await evaluateBehavioralDwell();
      await scorePresenceSessionsInShadowMode();
    },
  },
  { name: 'topological-presence', everyMs: 5_000, run: maintainTopologicalPresence },
  { name: 'presence-aggregates', everyMs: DAY, run: calculatePresenceAggregates },
  { name: 'retention', everyMs: DAY, run: applyRetention },
  { name: 'training', everyMs: DAY, run: trainEligibleHomes },
];

let running = true;
const schedulerSignal = createWakeSignal();
const laneSignals = new Map(OUTBOX_LANES.map((lane) => [lane, createWakeSignal()]));
const wakeLanes = (): void => laneSignals.forEach((signal) => signal.notify());
const stop = (): void => {
  running = false;
  schedulerSignal.notify();
  wakeLanes();
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);

/** Sends the queued messages of one lane, whatever the periodic tasks and other lanes are doing. */
async function runLane(lane: OutboxLane): Promise<void> {
  const signal = laneSignals.get(lane)!;
  while (running) {
    try {
      if (!(await processNextMessage(lane))) await signal.wait(1_000);
    } catch (error) {
      console.error(`Worker outbox lane "${lane}" failed; retrying.`, error);
      // Not signal.wait: a burst of new messages must not turn into a burst of failures.
      await delay(5_000);
    }
  }
}

async function runPeriodicTasks(): Promise<void> {
  const taskNames = tasks.map((task) => task.name);
  const failing = trackFailingTasks();
  const heartbeat = (): Promise<void> =>
    beat(failing.persistent()).catch((error: unknown) =>
      console.error('Worker heartbeat could not be recorded.', error),
    );
  const scheduler = createScheduler(tasks, {
    onError: (task, error) =>
      console.error(`Worker task "${task}" failed; the other tasks keep running.`, error),
    // A long task (model training, daily aggregates) must not look like a stalled worker.
    afterEach: heartbeat,
  });
  while (running) {
    failing.record(await scheduler.runDue(), taskNames);
    await heartbeat();
    if (running) await schedulerSignal.wait(1_000);
  }
}

async function main(): Promise<void> {
  const listener = listenForOutbox(process.env.DATABASE_URL, wakeLanes);
  await Promise.all([...OUTBOX_LANES.map(runLane), runPeriodicTasks()]);
  await listener.close();
  await pool.end();
}

void main();
