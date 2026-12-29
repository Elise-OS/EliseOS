// The “Maison Martin” scenario, ported from the mobile app demo (apps/mobile/src/demo/mock-api.ts)
// so the web demo shows the same home, people and day. Keep both in step when the scenario changes.
import { HOME_TIME_ZONE } from './clock';
import { demoHeatEpisode, HEAT_EPISODE_WEATHER } from './heat';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  defaultTvChannels,
  initialScreenState,
  type ActivitySummary,
  type AlertRuleSettings,
  type CalendarPage,
  type HomePlan,
  type HomeSummary,
  type LiaisonPage,
  type NightPath,
  type NightPathOverview,
  type ScreenSnapshot,
  type SensorDevice,
  type SensorOnboardingSession,
  type TvChannelChoices,
} from '@elise/contracts';
import type {
  ActivityItem,
  AlertDetail,
  AlertItem,
  CameraItem,
  CurrentUser,
  JournalItem,
  Overview,
  SimulationScenario,
  TrustedPerson,
} from './types';
import type { SavedServer } from './types';
import { currentLanguage, t } from '../i18n';

// The demo home speaks the visitor’s language: the page reloads when it changes.

export const DEMO_SERVER_ID = 'elise-demo';
export const DEMO_TOKEN = 'elise-demo-session';

export const isDemoServer = (server: SavedServer) => server.id === DEMO_SERVER_ID;

export function createDemoServer(): SavedServer {
  const now = new Date().toISOString();
  return {
    id: DEMO_SERVER_ID,
    instanceId: DEMO_SERVER_ID,
    instanceName: t('scenario.eliseOsMartinHome'),
    version: '0.1.6-demo',
    apiVersion: 1,
    serverTime: now,
    supportsMobile: true,
    setupRequired: false,
    localUrl: null,
    remoteUrl: null,
    url: 'https://demo.eliseos.local',
    urls: ['https://demo.eliseos.local'],
    source: 'manual',
    lastConnectedAt: now,
  };
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const iso = (offsetMs = 0) => new Date(Date.now() + offsetMs).toISOString();
// Offsets to local clock times keep demo events at plausible hours whenever the demo is opened.
const untilClock = (days: number, hours: number, minutes = 0) => {
  const target = new Date();
  target.setDate(target.getDate() + days);
  target.setHours(hours, minutes, 0, 0);
  return target.getTime() - Date.now();
};
const untilNextClock = (hours: number, minutes = 0) => {
  const today = untilClock(0, hours, minutes);
  return today > 0 ? today : untilClock(1, hours, minutes);
};
// Evaluated when the demo state is built, so displayed times stay on the exact minute.
const careVisitStart = () => untilNextClock(11, 30);
const careVisitEnd = () => careVisitStart() + 1.5 * HOUR;
const doctorStart = () => untilClock(1, 10);
const doctorEnd = () => untilClock(1, 11);
const lastWakeUp = () => {
  const today = untilClock(0, 7, 40);
  return today < 0 ? today : untilClock(-1, 7, 40);
};
const lastBedtime = () => lastWakeUp() - 9 * HOUR - 25 * 60_000;

const DEMO_RADIOS = [
  {
    id: 'france-inter',
    name: 'France Inter',
    url: 'https://demo.invalid/radio/france-inter.mp3',
    country: 'France',
    codec: 'MP3',
    bitrate: 128,
  },
  {
    id: 'franceinfo',
    name: 'franceinfo',
    url: 'https://demo.invalid/radio/franceinfo.mp3',
    country: 'France',
    codec: 'MP3',
    bitrate: 128,
  },
  {
    id: 'france-culture',
    name: 'France Culture',
    url: 'https://demo.invalid/radio/france-culture.mp3',
    country: 'France',
    codec: 'MP3',
    bitrate: 128,
  },
  {
    id: 'france-musique',
    name: 'France Musique',
    url: 'https://demo.invalid/radio/france-musique.mp3',
    country: 'France',
    codec: 'MP3',
    bitrate: 128,
  },
  {
    id: 'fip',
    name: 'FIP',
    url: 'https://demo.invalid/radio/fip.mp3',
    country: 'France',
    codec: 'MP3',
    bitrate: 128,
  },
];

const DEMO_PODCASTS = [
  {
    id: '100001',
    title: 'Affaires sensibles',
    author: 'France Inter',
    episodeCount: 650,
    genre: t('scenario.history'),
    feedUrl: 'https://demo.invalid/podcasts/affaires-sensibles.xml',
  },
  {
    id: '100002',
    title: t('scenario.lesPiedsSurTerre'),
    author: 'France Culture',
    episodeCount: 4700,
    genre: t('scenario.society'),
    feedUrl: 'https://demo.invalid/podcasts/les-pieds-sur-terre.xml',
  },
];

const DEMO_PODCAST_EPISODES = {
  '100001': [
    {
      id: 'demo-affaires-giscard-chirac',
      title: t('scenario.giscardChiracTheWarOfChiefs'),
      description: t('scenario.anEpisodeOnThePolitical'),
      enclosureUrl: 'https://demo.invalid/podcasts/affaires-giscard-chirac.mp3',
      durationSeconds: 54 * 60,
      publishedAt: Date.parse('2023-07-06T13:00:00Z'),
    },
    {
      id: 'demo-affaires-mitterrand',
      title: t('scenario.francoisMitterrandAndTheObservatory'),
      description: t('scenario.theStoryOfTheObservatory'),
      enclosureUrl: 'https://demo.invalid/podcasts/affaires-mitterrand.mp3',
      durationSeconds: 54 * 60,
      publishedAt: Date.parse('2021-07-06T13:00:00Z'),
    },
  ],
  '100002': [
    {
      id: 'demo-pieds-profession-pecheur',
      title: t('scenario.fishermanByTrade'),
      description: t('scenario.threeFishermenFacingTheSea'),
      enclosureUrl: 'https://demo.invalid/podcasts/pieds-profession-pecheur.mp3',
      durationSeconds: 28 * 60,
      publishedAt: Date.parse('2021-08-16T13:00:00Z'),
    },
    {
      id: 'demo-pieds-oublier-pour-survivre',
      title: t('scenario.forgettingToSurvive'),
      description: t('scenario.twoStoriesAboutMemoryAfter'),
      enclosureUrl: 'https://demo.invalid/podcasts/pieds-oublier.mp3',
      durationSeconds: 28 * 60,
      publishedAt: Date.parse('2021-06-17T13:00:00Z'),
    },
  ],
};

const dateInParis = (offsetDays = 0) => {
  const date = new Date(Date.now() + offsetDays * DAY);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: HOME_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '00';
  return `${get('year')}-${get('month')}-${get('day')}`;
};

const ROOM_IDS = {
  entry: 'room-entry',
  living: 'room-living',
  kitchen: 'room-kitchen',
  bedroom: 'room-bedroom',
  bathroom: 'room-bathroom',
};

type DemoSession = ReturnType<typeof createDemoSession>;

function createDemoSession() {
  const homeSummary: HomeSummary = {
    from: iso(-DAY),
    to: iso(),
    timezone: HOME_TIME_ZONE,
    residentName: 'Jeanne Martin',
    presence: {
      sessionId: 'demo-presence-session',
      state: 'OPEN',
      since: iso(-92 * MINUTE),
      lastConfirmedAt: iso(-18 * MINUTE),
      durationSeconds: 92 * 60,
      roomId: ROOM_IDS.living,
      detectedAt: iso(-18 * MINUTE),
      confidence: 'HIGH',
      identifiedResidentId: 'resident-jeanne',
      source: 'SENSOR',
      plausibleTransition: true,
      ambiguousReason: null,
      trackingState: 'CONFIRMED',
      confirmedRoomId: ROOM_IDS.living,
      candidateRoomId: ROOM_IDS.living,
      pathRoomIds: [ROOM_IDS.entry, ROOM_IDS.living],
      confidenceScore: 0.94,
      reasonCodes: ['RECENT_MOTION', 'CONNECTED_ROOMS'],
      explanation: t('scenario.recentMovementWasNoticedIn'),
      lastEvidenceAt: iso(-18 * MINUTE),
      evidenceSummary: [
        {
          eventId: 'event-living-1',
          sensorId: 'sensor-living-motion',
          roomId: ROOM_IDS.living,
          capability: 'motion',
          occurredAt: iso(-18 * MINUTE),
          observed: true,
        },
      ],
      trackingDegraded: false,
    },
    rooms: [
      { id: ROOM_IDS.entry, name: t('scenario.entrance'), kind: 'ENTRANCE' },
      { id: ROOM_IDS.living, name: t('scenario.livingRoom'), kind: 'LIVING_ROOM' },
      { id: ROOM_IDS.kitchen, name: t('scenario.kitchen'), kind: 'KITCHEN' },
      { id: ROOM_IDS.bedroom, name: t('scenario.bedroom'), kind: 'BEDROOM' },
      { id: ROOM_IDS.bathroom, name: t('scenario.bathroom'), kind: 'BATHROOM' },
    ],
    roomSummaries: [
      {
        roomId: ROOM_IDS.entry,
        name: t('scenario.entrance'),
        kind: 'ENTRANCE',
        color: '#E8F0F3',
        sensors: [
          {
            capability: 'contact',
            value: t('scenario.entranceDoorClosed'),
            unit: null,
            state: 'INACTIVE',
            available: true,
            updatedAt: iso(-90 * MINUTE),
          },
          {
            capability: 'motion',
            value: t('scenario.noRecentMovement'),
            unit: null,
            state: 'INACTIVE',
            available: true,
            updatedAt: iso(-46 * MINUTE),
          },
        ],
      },
      {
        roomId: ROOM_IDS.living,
        name: t('scenario.livingRoom'),
        kind: 'LIVING_ROOM',
        color: '#F2E9D9',
        sensors: [
          {
            capability: 'motion',
            value: t('scenario.movementDetected'),
            unit: null,
            state: 'ACTIVE',
            available: true,
            updatedAt: iso(-18 * MINUTE),
          },
          {
            capability: 'temperature',
            value: 21.4,
            unit: '°C',
            state: 'INACTIVE',
            available: true,
            updatedAt: iso(-12 * MINUTE),
          },
        ],
      },
      {
        roomId: ROOM_IDS.kitchen,
        name: t('scenario.kitchen'),
        kind: 'KITCHEN',
        color: '#E4EDE5',
        sensors: [
          {
            capability: 'contact',
            value: t('scenario.fridgeOpen'),
            unit: null,
            state: 'ACTIVE',
            available: true,
            updatedAt: iso(-38 * MINUTE),
          },
          {
            capability: 'motion',
            value: t('scenario.movementDetected'),
            unit: null,
            state: 'ACTIVE',
            available: true,
            updatedAt: iso(-34 * MINUTE),
          },
        ],
      },
      {
        roomId: ROOM_IDS.bedroom,
        name: t('scenario.bedroom'),
        kind: 'BEDROOM',
        color: '#ECE8F3',
        sensors: [
          {
            capability: 'occupancy',
            value: t('scenario.restEndedAt0740'),
            unit: null,
            state: 'INACTIVE',
            available: true,
            updatedAt: iso(-3 * HOUR),
          },
        ],
      },
      {
        roomId: ROOM_IDS.bathroom,
        name: t('scenario.bathroom'),
        kind: 'BATHROOM',
        color: '#E3EFF0',
        shower: {
          state: 'COMPLETED',
          currentHumidity: 55,
          baselineHumidity: 43,
          risePercent: 28,
          // Inside the morning bathroom visit: Jeanne wakes up at 07:40, then takes the shower.
          startedAt: iso(-173 * MINUTE),
          endedAt: iso(-152 * MINUTE),
          durationMinutes: 21,
          updatedAt: iso(-152 * MINUTE),
        },
        sensors: [
          {
            capability: 'humidity',
            value: 55,
            unit: '%',
            state: 'INACTIVE',
            available: true,
            updatedAt: iso(-4 * HOUR),
          },
        ],
      },
    ],
    latestPresence: {
      roomId: ROOM_IDS.living,
      occurredAt: iso(-18 * MINUTE),
      capability: 'motion',
    },
    activityRooms: [
      t('scenario.kitchen'),
      t('scenario.livingRoom'),
      t('scenario.bathroom'),
      t('scenario.bedroom'),
    ],
    entrance: {
      state: 'INSIDE_ACTIVITY',
      reason: 'FOLLOWED_BY_MOVEMENT',
      openedAt: iso(-5 * HOUR),
      closedAt: iso(-4.95 * HOUR),
      evidenceAt: iso(-4.9 * HOUR),
      evaluateAfter: null,
      windowSeconds: 120,
      roomName: t('scenario.entrance'),
    },
    cards: [
      {
        id: 'opening-main',
        label: t('scenario.frontDoor'),
        kind: 'OPENING',
        available: true,
        observedToday: true,
        countToday: 2,
        lastObservedAt: iso(-5 * HOUR),
        state: 'INACTIVE',
        updatedAt: iso(-90 * MINUTE),
      },
      {
        id: 'fridge-kitchen',
        label: t('scenario.fridge'),
        kind: 'FRIDGE',
        available: true,
        observedToday: true,
        countToday: 5,
        lastObservedAt: iso(-38 * MINUTE),
        state: 'ACTIVE',
        updatedAt: iso(-38 * MINUTE),
      },
      {
        id: 'toilet-bathroom',
        label: t('scenario.bathroom'),
        kind: 'TOILET',
        available: true,
        observedToday: true,
        countToday: 3,
        lastObservedAt: iso(-4 * HOUR),
        state: 'INACTIVE',
        updatedAt: iso(-4 * HOUR),
      },
      {
        id: 'comfort-living',
        label: t('scenario.livingRoomTemperature'),
        kind: 'COMFORT',
        available: true,
        observedToday: true,
        countToday: 1,
        lastObservedAt: iso(-12 * MINUTE),
        state: 'INACTIVE',
        updatedAt: iso(-12 * MINUTE),
      },
      {
        id: 'appliance-kitchen',
        label: t('scenario.kettle'),
        kind: 'APPLIANCE',
        available: true,
        observedToday: true,
        countToday: 2,
        lastObservedAt: iso(-2.2 * HOUR),
        state: 'INACTIVE',
        updatedAt: iso(-2.2 * HOUR),
      },
    ],
    sleep: {
      roomId: ROOM_IDS.bedroom,
      configured: true,
      available: true,
      occupied: false,
      bedtimeAt: iso(lastBedtime()),
      wakeAt: iso(lastWakeUp()),
    },
    alert: {
      id: 'alert-door-open',
      title: t('scenario.frontDoorOpenLongerThan'),
      severity: 'ATTENTION',
      roomName: t('scenario.entrance'),
    },
  };

  const overview: Overview = {
    onboardingRequired: false,
    home: { id: 'home-martin', name: t('scenario.martinHome'), resident: 'Jeanne Martin' },
    reassurance: 'ATTENTION',
    learningDays: 42,
    openAlerts: 2,
    sensors: { total: 9, online: 8, degraded: 1, offline: 0 },
    nextSchedule: {
      id: 'visit-tomorrow',
      type: 'VISIT',
      title: t('scenario.claireSVisit'),
      startsAt: iso(untilClock(0, 15)),
    },
    lastActivity: {
      occurredAt: iso(-18 * MINUTE),
      capability: 'motion',
      room: t('scenario.livingRoom'),
    },
    rooms: [
      { id: ROOM_IDS.entry, name: t('scenario.entrance'), kind: 'ENTRANCE', sensors: 2 },
      { id: ROOM_IDS.living, name: t('scenario.livingRoom'), kind: 'LIVING_ROOM', sensors: 2 },
      { id: ROOM_IDS.kitchen, name: t('scenario.kitchen'), kind: 'KITCHEN', sensors: 2 },
      { id: ROOM_IDS.bedroom, name: t('scenario.bedroom'), kind: 'BEDROOM', sensors: 1 },
      {
        id: ROOM_IDS.bathroom,
        name: t('scenario.bathroom'),
        kind: 'BATHROOM',
        sensors: 2,
      },
    ],
  };

  const activityFeed: ActivityItem[] = [
    [-18, t('scenario.livingRoom'), 'motion', t('scenario.movementDetected')],
    [-34, t('scenario.kitchen'), 'motion', t('scenario.movementNoticed')],
    [-38, t('scenario.kitchen'), 'contact', t('scenario.fridgeOpened')],
    [-64, t('scenario.livingRoom'), 'motion', t('scenario.presenceInTheLivingRoom')],
    [-112, t('scenario.entrance'), 'contact', t('scenario.doorClosed')],
    [-116, t('scenario.entrance'), 'contact', t('scenario.doorOpened')],
    [-125, t('scenario.livingRoom'), 'motion', t('scenario.presenceInTheLivingRoom')],
    [-132, t('scenario.kitchen'), 'button', t('scenario.kettleUsed')],
    [-138, t('scenario.livingRoom'), 'temperature', t('scenario.temperatureSteadyAt214')],
    [-142, t('scenario.kitchen'), 'contact', t('scenario.fridgeOpened')],
    [-145, t('scenario.kitchen'), 'motion', t('scenario.firstMovementOfTheMorning')],
    [-150, t('scenario.bathroom'), 'humidity', t('scenario.humidityDroppingAfterTheShower')],
    [-175, t('scenario.bathroom'), 'occupancy', t('scenario.movementInTheBathroom')],
    [-180, t('scenario.bedroom'), 'occupancy', t('scenario.endOfTheRestPeriod')],
    [-750, t('scenario.livingRoom'), 'motion', t('scenario.movementNoticed')],
    [-762, t('scenario.kitchen'), 'motion', t('scenario.movementNoticed')],
    [-834, t('scenario.entrance'), 'contact', t('scenario.doorClosed')],
    [-838, t('scenario.entrance'), 'contact', t('scenario.doorOpened')],
  ].map(([minutes, room, capability, label], index) => ({
    id: `demo-event-${index + 1}`,
    capability: String(capability),
    quality: 'GOOD',
    payload: { label: String(label), state: 'observed' },
    occurredAt: iso(Number(minutes) * MINUTE),
    room: String(room),
    sensor: {
      entityId: `sensor-${String(room).toLowerCase().replaceAll(' ', '-')}`,
      room: { id: ROOM_IDS.living, name: String(room) },
    },
  }));

  const events = [
    {
      id: 'summary-event-1',
      occurredAt: iso(-18 * MINUTE),
      capability: 'motion' as const,
      quality: 'GOOD',
      payload: { state: 'on' },
      roomId: ROOM_IDS.living,
      roomName: t('scenario.livingRoom'),
      sensorId: 'sensor-living-motion',
      sensorName: t('scenario.motionDetector'),
      sensorStatus: 'ONLINE',
      unit: null,
      targetType: 'ROOM' as const,
      targetId: ROOM_IDS.living,
      passage: null,
    },
    {
      id: 'summary-event-2',
      occurredAt: iso(-34 * MINUTE),
      capability: 'motion' as const,
      quality: 'GOOD',
      payload: { state: 'on' },
      roomId: ROOM_IDS.kitchen,
      roomName: t('scenario.kitchen'),
      sensorId: 'sensor-kitchen-motion',
      sensorName: t('scenario.motionDetector'),
      sensorStatus: 'ONLINE',
      unit: null,
      targetType: 'ROOM' as const,
      targetId: ROOM_IDS.kitchen,
      passage: null,
    },
    {
      id: 'summary-event-3',
      occurredAt: iso(-38 * MINUTE),
      capability: 'contact' as const,
      quality: 'GOOD',
      payload: { state: 'open' },
      roomId: ROOM_IDS.kitchen,
      roomName: t('scenario.kitchen'),
      sensorId: 'sensor-fridge-contact',
      sensorName: t('scenario.fridgeContact'),
      sensorStatus: 'ONLINE',
      unit: null,
      targetType: 'ITEM' as const,
      targetId: 'fridge-kitchen',
      passage: null,
    },
  ];

  const activitySummary: ActivitySummary = {
    period: '24h',
    from: iso(-DAY),
    to: iso(),
    total: 31,
    buckets: Array.from({ length: 8 }, (_, index) => ({
      start: iso(-(7 - index) * 3 * HOUR),
      label: `${String(7 + index * 2).padStart(2, '0')} h`,
      count: [1, 3, 5, 2, 6, 4, 7, 3][index] ?? 0,
    })),
    byRoom: [
      { id: ROOM_IDS.kitchen, name: t('scenario.kitchen'), count: 11 },
      { id: ROOM_IDS.living, name: t('scenario.livingRoom'), count: 9 },
      { id: ROOM_IDS.entry, name: t('scenario.entrance'), count: 5 },
      { id: ROOM_IDS.bathroom, name: t('scenario.bathroom'), count: 4 },
      { id: ROOM_IDS.bedroom, name: t('scenario.bedroom'), count: 2 },
    ],
    byCapability: [
      { capability: 'motion', count: 17 },
      { capability: 'contact', count: 9 },
      { capability: 'occupancy', count: 3 },
      { capability: 'temperature', count: 2 },
    ],
    dwellByRoom: [
      {
        id: ROOM_IDS.living,
        name: t('scenario.livingRoom'),
        totalSeconds: 3 * 60 * 60,
        averageSeconds: 2700,
        medianSeconds: 2400,
        sessions: 4,
        reliableSessions: 4,
        ambiguousSeconds: 180,
        confidenceRate: 0.96,
      },
      {
        id: ROOM_IDS.kitchen,
        name: t('scenario.kitchen'),
        totalSeconds: 95 * 60,
        averageSeconds: 1425,
        medianSeconds: 1200,
        sessions: 4,
        reliableSessions: 4,
        ambiguousSeconds: 90,
        confidenceRate: 0.95,
      },
      {
        id: ROOM_IDS.bathroom,
        name: t('scenario.bathroom'),
        totalSeconds: 26 * 60,
        averageSeconds: 780,
        medianSeconds: 750,
        sessions: 2,
        reliableSessions: 2,
        ambiguousSeconds: 0,
        confidenceRate: 0.91,
      },
    ],
    unknownSeconds: 35 * 60,
    reliableBuckets: Array.from({ length: 8 }, (_, index) => ({
      start: iso(-(7 - index) * 3 * HOUR),
      label: `${String(7 + index * 2).padStart(2, '0')} h`,
      seconds: [0, 1800, 2700, 900, 3300, 1500, 4200, 1200][index] ?? 0,
      byRoom: {
        [ROOM_IDS.living]: [0, 900, 1200, 0, 1500, 900, 1800, 600][index] ?? 0,
        [ROOM_IDS.kitchen]: [0, 900, 900, 600, 900, 300, 1200, 300][index] ?? 0,
      },
    })),
    observedSeconds: (8 * HOUR) / 1000,
    unobservedSeconds: (15 * HOUR) / 1000,
    lastReliableActivity: events[0] ?? null,
    rooms: [
      {
        id: ROOM_IDS.living,
        name: t('scenario.livingRoom'),
        kind: 'LIVING_ROOM',
        floor: 0,
        state: 'OBSERVED',
        environmentState: 'OBSERVED',
        sensorCount: 2,
        lastActivity: events[0] ?? null,
        environment: [
          {
            capability: 'temperature',
            latestValue: '21,4 °C',
            numericValue: 21.4,
            unit: '°C',
            minimum: 20.8,
            maximum: 21.8,
            points: [
              { occurredAt: iso(-3 * HOUR), value: 20.8 },
              { occurredAt: iso(-2 * HOUR), value: 21.1 },
              { occurredAt: iso(-HOUR), value: 21.8 },
              { occurredAt: iso(-12 * MINUTE), value: 21.4 },
            ],
          },
        ],
        safety: [],
      },
      {
        id: ROOM_IDS.kitchen,
        name: t('scenario.kitchen'),
        kind: 'KITCHEN',
        floor: 0,
        state: 'OBSERVED',
        environmentState: 'LEARNING',
        sensorCount: 2,
        lastActivity: events[1] ?? null,
        environment: [],
        safety: [],
      },
      {
        id: ROOM_IDS.bedroom,
        name: t('scenario.bedroom'),
        kind: 'BEDROOM',
        floor: 0,
        state: 'OBSERVED',
        environmentState: 'NOT_EQUIPPED',
        sensorCount: 1,
        lastActivity: null,
        environment: [],
        safety: [],
      },
    ],
    sequences: [
      {
        id: 'sequence-1',
        startedAt: iso(-18 * MINUTE),
        endedAt: iso(-14 * MINUTE),
        durationSeconds: 240,
        roomIds: [ROOM_IDS.living],
        roomNames: [t('scenario.livingRoom')],
        passages: [],
        totalEventCount: 2,
        hiddenEventCount: 0,
        events: [events[0]!],
      },
      {
        id: 'sequence-2',
        startedAt: iso(-40 * MINUTE),
        endedAt: iso(-32 * MINUTE),
        durationSeconds: 480,
        roomIds: [ROOM_IDS.kitchen],
        roomNames: [t('scenario.kitchen')],
        passages: [],
        totalEventCount: 4,
        hiddenEventCount: 1,
        events: [events[1]!, events[2]!],
      },
      {
        id: 'sequence-3',
        startedAt: iso(-65 * MINUTE),
        endedAt: iso(-58 * MINUTE),
        durationSeconds: 420,
        roomIds: [ROOM_IDS.entry, ROOM_IDS.living],
        roomNames: [t('scenario.entrance'), t('scenario.livingRoom')],
        passages: [
          {
            fromLevelId: 'level-ground',
            fromLevelName: t('scenario.groundFloor'),
            toLevelId: 'level-ground',
            toLevelName: t('scenario.groundFloor'),
          },
        ],
        totalEventCount: 3,
        hiddenEventCount: 0,
        events: [events[0]!],
      },
      {
        id: 'sequence-4',
        // Starts with the morning wake-up, so the day summary and the markers tell the same story.
        startedAt: iso(lastWakeUp() + 5 * MINUTE),
        endedAt: iso(lastWakeUp() + 29 * MINUTE),
        durationSeconds: 1440,
        roomIds: [ROOM_IDS.bathroom],
        roomNames: [t('scenario.bathroom')],
        passages: [],
        totalEventCount: 5,
        hiddenEventCount: 2,
        events: [events[2]!],
      },
    ],
    hasMoreSequences: false,
  };

  const alerts: AlertItem[] = [
    {
      id: 'alert-door-open',
      type: 'DOOR_OPEN_LONG',
      severity: 'ATTENTION',
      status: 'OPEN',
      title: t('scenario.frontDoorOpenLongerThan'),
      explanation: t('scenario.theDoorStayedOpenFor'),
      confidence: 0.82,
      openedAt: iso(-52 * MINUTE),
      room: { id: ROOM_IDS.entry, name: t('scenario.entrance') },
      lastMovement: { occurredAt: iso(-48 * MINUTE), roomName: t('scenario.entrance') },
      transitions: [],
    },
    {
      id: 'alert-bedroom-cold',
      type: 'TEMPERATURE',
      severity: 'ATTENTION',
      status: 'OPEN',
      title: t('scenario.bedroomCoolerThanUsual'),
      explanation: t('scenario.theBedroomDroppedTo16'),
      confidence: 0.9,
      openedAt: iso(-5 * HOUR),
      room: { id: ROOM_IDS.bedroom, name: t('scenario.bedroom') },
      transitions: [],
    },
    {
      id: 'alert-sensor-low-battery',
      type: 'LOW_BATTERY',
      severity: 'INFO',
      status: 'ACKNOWLEDGED',
      title: t('scenario.batteryToReplaceSoon'),
      explanation: t('scenario.theBedroomDetectorReportsA'),
      confidence: 1,
      openedAt: iso(-4 * HOUR),
      room: { id: ROOM_IDS.bedroom, name: t('scenario.bedroom') },
      transitions: [
        {
          id: 'transition-battery-1',
          from: 'OPEN',
          to: 'ACKNOWLEDGED',
          note: t('scenario.claireIsBringingACr2032'),
          createdAt: iso(-3.5 * HOUR),
        },
      ],
    },
    {
      id: 'alert-living-heat',
      type: 'TEMPERATURE',
      severity: 'INFO',
      status: 'RESOLVED',
      title: t('scenario.livingRoomVeryWarmIn'),
      explanation: t('scenario.theLivingRoomReached27'),
      confidence: 0.95,
      openedAt: iso(-2 * DAY),
      resolvedAt: iso(-2 * DAY + 90 * MINUTE),
      room: { id: ROOM_IDS.living, name: t('scenario.livingRoom') },
      transitions: [],
    },
    {
      id: 'alert-water-offline',
      type: 'SENSOR_OFFLINE',
      severity: 'INFO',
      status: 'RESOLVED',
      title: t('scenario.waterLeakDetectorNotResponding'),
      explanation: t('scenario.theDetectorUnderTheSink'),
      confidence: 1,
      openedAt: iso(-3 * DAY),
      resolvedAt: iso(-3 * DAY + 6 * HOUR),
      room: { id: ROOM_IDS.kitchen, name: t('scenario.kitchen') },
      transitions: [],
    },
    {
      id: 'alert-medication',
      type: 'MEDICATION_MISSED',
      severity: 'ATTENTION',
      status: 'RESOLVED',
      title: t('scenario.morningDoseNotConfirmed'),
      explanation: t('scenario.the8AmLevothyroxHad'),
      confidence: 1,
      openedAt: iso(-4 * DAY),
      resolvedAt: iso(-4 * DAY + 40 * MINUTE),
      room: null,
      transitions: [],
    },
    {
      id: 'alert-smoke',
      type: 'SMOKE',
      severity: 'URGENT',
      status: 'RESOLVED',
      title: t('scenario.smokeDetected'),
      explanation: t('scenario.theLivingRoomDetectorSounded'),
      confidence: 1,
      openedAt: iso(-5 * DAY),
      resolvedAt: iso(-5 * DAY + 6 * MINUTE),
      room: { id: ROOM_IDS.living, name: t('scenario.livingRoom') },
      transitions: [],
    },
    {
      id: 'alert-inactivity',
      type: 'INACTIVITY',
      severity: 'ATTENTION',
      status: 'RESOLVED',
      title: t('scenario.noMovementThisMorning'),
      explanation: t('scenario.noMovementHadBeenSeen'),
      confidence: 0.78,
      openedAt: iso(-6 * DAY),
      resolvedAt: iso(-6 * DAY + 25 * MINUTE),
      room: { id: ROOM_IDS.bedroom, name: t('scenario.bedroom') },
      lastMovement: { occurredAt: iso(-6 * DAY - 9 * HOUR), roomName: t('scenario.bedroom') },
      transitions: [],
    },
    {
      id: 'alert-sos',
      type: 'SOS',
      severity: 'URGENT',
      status: 'RESOLVED',
      title: t('scenario.assistanceButtonPressed'),
      explanation: t('scenario.jeannePressedTheButtonIn'),
      confidence: 1,
      openedAt: iso(-8 * DAY),
      resolvedAt: iso(-8 * DAY + 4 * MINUTE),
      room: { id: ROOM_IDS.entry, name: t('scenario.entrance') },
      transitions: [],
    },
    {
      id: 'alert-fall',
      type: 'FALL_DETECTION',
      severity: 'URGENT',
      status: 'DISMISSED',
      title: t('scenario.fallAlert'),
      explanation: t('scenario.theBathroomDetectorReportedA'),
      confidence: 0.64,
      openedAt: iso(-11 * DAY),
      resolvedAt: iso(-11 * DAY + 7 * MINUTE),
      room: { id: ROOM_IDS.bathroom, name: t('scenario.bathroom') },
      transitions: [],
    },
  ];

  const cameras: CameraItem[] = [
    {
      id: 'camera-entry',
      name: t('scenario.entrance'),
      provider: 'onvif',
      status: 'ONLINE',
      compatibility: 'VALIDATED',
      room: { id: ROOM_IDS.entry, name: t('scenario.entrance'), kind: 'ENTRANCE' },
      capabilities: { live: true, talk: true, ptz: false, privacy: true, snapshot: true },
      privacyMode: true,
      consentedAt: iso(-30 * DAY),
      lastSeenAt: iso(-2 * MINUTE),
      lastPersonSeenAt: iso(-90 * MINUTE),
    },
    {
      id: 'camera-living',
      name: t('scenario.livingRoom'),
      provider: 'onvif',
      status: 'ONLINE',
      compatibility: 'RECOGNIZED',
      room: { id: ROOM_IDS.living, name: t('scenario.livingRoom'), kind: 'LIVING_ROOM' },
      capabilities: { live: true, talk: false, ptz: true, privacy: true, snapshot: true },
      privacyMode: true,
      consentedAt: iso(-30 * DAY),
      lastSeenAt: iso(-3 * MINUTE),
      lastPersonSeenAt: iso(-18 * MINUTE),
    },
  ];

  const sensorDevices: SensorDevice[] = [
    sensor(
      'sensor-entry-door',
      t('scenario.frontDoor'),
      t('scenario.entrance'),
      'contact',
      'INACTIVE',
      86,
      -90,
      '3RDS17BZ',
      'Third Reality',
    ),
    sensor(
      'sensor-entry-button',
      t('scenario.assistanceButton'),
      t('scenario.entrance'),
      'button',
      'ONLINE',
      88,
      -95,
      '3RSB22BZ',
      'Third Reality',
    ),
    sensor(
      'sensor-entry-motion',
      t('scenario.entranceMotion'),
      t('scenario.entrance'),
      'motion',
      'ONLINE',
      78,
      -46,
      '3RMS16BZ',
      'Third Reality',
    ),
    sensor(
      'sensor-living-motion',
      t('scenario.livingRoomMotion'),
      t('scenario.livingRoom'),
      'motion',
      'ONLINE',
      64,
      -18,
      '3RMS16BZ',
      'Third Reality',
    ),
    sensor(
      'sensor-living-climate',
      t('scenario.livingRoomTemperature2'),
      t('scenario.livingRoom'),
      'temperature',
      'ONLINE',
      91,
      -12,
      'SNZB-02P',
    ),
    sensor(
      'sensor-fridge-contact',
      t('scenario.fridgeContact2'),
      t('scenario.kitchen'),
      'contact',
      'ONLINE',
      73,
      -38,
      '3RDS17BZ',
      'Third Reality',
    ),
    sensor(
      'sensor-kitchen-motion',
      t('scenario.kitchenMotion'),
      t('scenario.kitchen'),
      'motion',
      'ONLINE',
      58,
      -34,
      '3RMS16BZ',
      'Third Reality',
    ),
    sensor(
      'sensor-bedroom-climate',
      t('scenario.bedroomTemperature'),
      t('scenario.bedroom'),
      'temperature',
      'ATTENTION',
      18,
      -7 * 60,
      'SNZB-02P',
    ),
    sensor(
      'sensor-bathroom-climate',
      t('scenario.bathroomHumidity'),
      t('scenario.bathroom'),
      'humidity',
      'ONLINE',
      82,
      -4 * 60,
      'SNZB-02P',
    ),
    sensor(
      'sensor-kettle-plug',
      t('scenario.kettle'),
      t('scenario.kitchen'),
      'power',
      'ONLINE',
      67,
      -132,
      '3RSPE01044BZ',
      'Third Reality',
    ),
    sensor(
      'sensor-bathroom-fall',
      t('scenario.fallDetector'),
      t('scenario.bathroom'),
      'fall_detection',
      'ONLINE',
      96,
      -8,
      'HS2FD-EF1-3.0',
      'Heiman',
    ),
    sensor(
      'sensor-living-smoke',
      t('scenario.smokeDetector'),
      t('scenario.livingRoom'),
      'smoke',
      'ONLINE',
      94,
      -14,
      'HS1SA-E',
      'Heiman',
    ),
    sensor(
      'sensor-kitchen-water',
      t('scenario.waterLeakDetector'),
      t('scenario.kitchen'),
      'water_leak',
      'ONLINE',
      91,
      -11,
      '3RWS18BZ',
      'Third Reality',
    ),
    // Night path: a motion sensor by the bed starts it; Innr strips light the way to the
    // bathroom, which has no motion sensor of its own.
    sensor(
      'sensor-bedroom-motion',
      t('scenario.bedroomMotion'),
      t('scenario.bedroom'),
      'motion',
      'ONLINE',
      83,
      -9 * 60,
      '3RMS16BZ',
      'Third Reality',
    ),
    sensor(
      'sensor-bedroom-strip',
      t('scenario.bedroomStrip'),
      t('scenario.bedroom'),
      'light',
      'ONLINE',
      null,
      -9 * 60,
      'FL 230 C',
      'Innr',
    ),
    sensor(
      'sensor-living-strip',
      t('scenario.livingRoomStrip'),
      t('scenario.livingRoom'),
      'light',
      'ONLINE',
      null,
      -9 * 60,
      'FL 230 C',
      'Innr',
    ),
    sensor(
      'sensor-bathroom-strip',
      t('scenario.bathroomStrip'),
      t('scenario.bathroom'),
      'light',
      'ONLINE',
      null,
      -9 * 60,
      'FL 230 C',
      'Innr',
    ),
  ];

  const nightPaths = createNightPaths(sensorDevices);

  const homePlan: HomePlan = {
    schemaVersion: 4,
    revision: 3,
    configured: true,
    setupDraft: null,
    levels: [
      {
        id: 'level-ground',
        name: t('scenario.groundFloor'),
        floor: 0,
        order: 0,
        width: 760,
        height: 640,
        scaleCmPerUnit: 5,
        rooms: [
          room(ROOM_IDS.entry, t('scenario.entrance'), 'ENTRANCE', 0, 0, 150, 170),
          room(ROOM_IDS.living, t('scenario.livingRoom'), 'LIVING_ROOM', 170, 0, 340, 300),
          room(ROOM_IDS.kitchen, t('scenario.kitchen'), 'KITCHEN', 530, 0, 210, 250),
          room(ROOM_IDS.bedroom, t('scenario.bedroom'), 'BEDROOM', 0, 320, 245, 300),
          room(ROOM_IDS.bathroom, t('scenario.bathroom'), 'BATHROOM', 265, 320, 180, 160),
        ],
        openings: [
          {
            id: 'door-main',
            kind: 'DOOR',
            roomIds: [ROOM_IDS.entry],
            x: 70,
            y: 0,
            width: 90,
            rotation: 0,
            isMainEntrance: true,
          },
          {
            id: 'passage-entry-living',
            kind: 'PASSAGE',
            roomIds: [ROOM_IDS.entry, ROOM_IDS.living],
            x: 155,
            y: 90,
            width: 70,
            rotation: 0,
          },
          {
            id: 'passage-living-kitchen',
            kind: 'PASSAGE',
            roomIds: [ROOM_IDS.living, ROOM_IDS.kitchen],
            x: 510,
            y: 90,
            width: 70,
            rotation: 0,
          },
          {
            id: 'passage-living-bedroom',
            kind: 'PASSAGE',
            roomIds: [ROOM_IDS.living, ROOM_IDS.bedroom],
            x: 205,
            y: 310,
            width: 70,
            rotation: 0,
          },
          {
            id: 'door-bathroom',
            kind: 'DOOR',
            roomIds: [ROOM_IDS.living, ROOM_IDS.bathroom],
            x: 300,
            y: 310,
            width: 65,
            rotation: 0,
          },
        ],
        stairs: [],
        items: [
          {
            id: 'item-armchair',
            kind: 'ARMCHAIR',
            roomId: ROOM_IDS.living,
            x: 250,
            y: 80,
            width: 65,
            height: 70,
            rotation: 0,
          },
          {
            id: 'item-sofa',
            kind: 'SOFA',
            roomId: ROOM_IDS.living,
            x: 350,
            y: 70,
            width: 125,
            height: 50,
            rotation: 0,
          },
          {
            id: 'item-tv',
            kind: 'TV_STAND',
            roomId: ROOM_IDS.living,
            x: 445,
            y: 205,
            width: 65,
            height: 35,
            rotation: 0,
          },
          {
            id: 'item-fridge',
            kind: 'FRIDGE',
            roomId: ROOM_IDS.kitchen,
            x: 550,
            y: 25,
            width: 48,
            height: 68,
            rotation: 0,
          },
          {
            id: 'item-table',
            kind: 'TABLE',
            roomId: ROOM_IDS.kitchen,
            x: 610,
            y: 120,
            width: 90,
            height: 68,
            rotation: 0,
          },
          {
            id: 'item-bed',
            kind: 'BED',
            roomId: ROOM_IDS.bedroom,
            x: 60,
            y: 390,
            width: 135,
            height: 95,
            rotation: 0,
          },
          {
            id: 'item-toilet',
            kind: 'TOILET',
            roomId: ROOM_IDS.bathroom,
            x: 365,
            y: 360,
            width: 35,
            height: 45,
            rotation: 0,
          },
        ],
      },
    ],
    placements: sensorDevices
      .filter((device) => device.id !== 'sensor-kettle-plug')
      .map((device) => ({
        id: `placement-${device.id}`,
        kind: 'SENSOR' as const,
        equipmentId: device.id,
        equipmentRefKind: 'DEVICE' as const,
        roomId: device.room?.id ?? ROOM_IDS.living,
        floorId: 'level-ground',
        openingId: device.id.includes('door') ? 'door-main' : null,
        targetType: device.id.includes('door') ? ('OPENING' as const) : ('ROOM' as const),
        targetId: device.id.includes('door') ? 'door-main' : (device.room?.id ?? ROOM_IDS.living),
        placementNote: t('scenario.fictionalPositionForTheDemo'),
        capabilityBindings: device.capabilities.map((capability) => ({
          sensorId: capability.sensorId,
          capability: capability.capability,
          role:
            capability.capability === 'contact'
              ? device.id.includes('door')
                ? 'MAIN_ENTRANCE'
                : 'FRIDGE'
              : capability.label,
        })),
        x:
          60 +
          (device.room?.id === ROOM_IDS.kitchen
            ? 540
            : device.room?.id === ROOM_IDS.bedroom
              ? 70
              : 250),
        y: 35 + (device.room?.id === ROOM_IDS.bedroom ? 340 : 40),
        rotation: 0,
      })),
    connections: [
      {
        id: 'connection-entry-living',
        kind: 'DOOR',
        fromRoomId: ROOM_IDS.entry,
        toRoomId: ROOM_IDS.living,
      },
      {
        id: 'connection-living-kitchen',
        kind: 'PASSAGE',
        fromRoomId: ROOM_IDS.living,
        toRoomId: ROOM_IDS.kitchen,
      },
      {
        id: 'connection-living-bedroom',
        kind: 'PASSAGE',
        fromRoomId: ROOM_IDS.living,
        toRoomId: ROOM_IDS.bedroom,
      },
      {
        id: 'connection-living-bathroom',
        kind: 'DOOR',
        fromRoomId: ROOM_IDS.living,
        toRoomId: ROOM_IDS.bathroom,
      },
    ],
    adjacencies: [],
    understanding: {
      levels: [{ floorId: 'level-ground', roomCount: 5, areaM2: 0, approximate: true }],
      isolatedRoomIds: [],
      adjacentWithoutPassage: [],
      nearAdjacencyIds: [],
      floorsWithoutStairs: [],
      incompleteStairIds: [],
      mainEntranceOpeningId: 'door-main',
    },
  };

  const screen = createScreenSnapshot();
  const schedule = [
    scheduleItem(
      'visit-today',
      'VISIT',
      t('scenario.visitFromSophieHomeHelp'),
      careVisitStart(),
      t('scenario.helpWithMeals'),
    ),
    scheduleItem(
      'appointment-tomorrow',
      'APPOINTMENT',
      t('scenario.doctorSAppointment'),
      doctorStart(),
      t('scenario.drBernardSPractice'),
    ),
    scheduleItem(
      'visit-weekend',
      'VISIT',
      t('scenario.lunchWithClaire'),
      3 * DAY,
      t('scenario.familyVisit'),
    ),
  ];
  const journal: JournalItem[] = [
    journalEntry(
      'journal-1',
      'NOTE',
      t('scenario.aWellPacedMorning'),
      t('scenario.jeanneHadBreakfastThenSettled'),
      lastWakeUp() + 2 * HOUR,
    ),
    journalEntry(
      'journal-2',
      'VISIT',
      t('scenario.claireSVisit'),
      t('scenario.aMomentSharedOverCoffee'),
      -DAY,
    ),
    journalEntry(
      'journal-3',
      'ALERT',
      t('scenario.frontDoor'),
      t('scenario.claireCheckedTheDoorwayAnd'),
      -2 * DAY,
    ),
    journalEntry(
      'journal-4',
      'APPOINTMENT',
      t('scenario.medicalAppointment'),
      t('scenario.followUpConsultationWithDr'),
      -3 * DAY,
    ),
    journalEntry(
      'journal-5',
      'NOTE',
      t('scenario.sundayMeal'),
      t('scenario.familyLunchAtJeanneS'),
      -4 * DAY,
    ),
    journalEntry(
      'journal-6',
      'MOOD',
      t('scenario.moodOfTheDay'),
      t('scenario.jeanneSaidSheWasIn'),
      -5 * DAY,
    ),
    journalEntry(
      'journal-7',
      'VISIT',
      t('scenario.sophieSVisit'),
      t('scenario.homeHelpInTheMorning'),
      -6 * DAY,
    ),
    journalEntry(
      'journal-8',
      'NOTE',
      t('scenario.theRadioWasOn'),
      t('scenario.franceInterInTheLiving'),
      -7 * DAY,
    ),
  ];

  const today = dateInParis();
  const tomorrow = dateInParis(1);
  const liaison: LiaisonPage = {
    items: [
      {
        id: 'liaison-task-meds',
        kind: 'TASK',
        body: t('scenario.callThePharmacyToRenew'),
        tags: ['TREATMENT'],
        createdAt: iso(-2 * HOUR),
        author: { id: 'person-claire', displayName: 'Claire Martin' },
        assignee: { id: 'person-claire', displayName: 'Claire Martin' },
        dueOn: today,
        completedAt: null,
        completedBy: null,
      },
      {
        id: 'liaison-note-breakfast',
        kind: 'NOTE',
        body: t('scenario.jeanneEnjoyedHerBreakfastAnd'),
        tags: ['MEAL', 'MOOD'],
        createdAt: iso(lastWakeUp() + 90 * MINUTE),
        author: { id: 'person-sophie', displayName: 'Sophie Bernard' },
        assignee: null,
        dueOn: null,
        completedAt: null,
        completedBy: null,
      },
      {
        id: 'liaison-task-flowers',
        kind: 'TASK',
        body: t('scenario.rememberToWaterTheBalcony'),
        tags: [],
        createdAt: iso(-DAY),
        author: { id: 'person-claire', displayName: 'Claire Martin' },
        assignee: { id: 'person-luc', displayName: 'Luc Martin' },
        dueOn: tomorrow,
        completedAt: null,
        completedBy: null,
      },
      {
        id: 'liaison-note-weekend',
        kind: 'NOTE',
        body: t('scenario.sundayLunchIsConfirmedClaire'),
        tags: ['MEAL'],
        createdAt: iso(-DAY),
        author: { id: 'person-luc', displayName: 'Luc Martin' },
        assignee: null,
        dueOn: null,
        completedAt: iso(-20 * HOUR),
        completedBy: { id: 'person-claire', displayName: 'Claire Martin' },
      },
    ],
    nextCursor: null,
    openTasks: [],
    members: [
      { id: 'person-claire', displayName: 'Claire Martin' },
      { id: 'person-luc', displayName: 'Luc Martin' },
      { id: 'person-sophie', displayName: 'Sophie Bernard' },
    ],
    currentUser: { id: 'person-claire', displayName: 'Claire Martin' },
    visits: [
      {
        id: 'visit-today',
        visitorName: 'Sophie Bernard',
        startsAt: iso(careVisitStart()),
        endsAt: iso(careVisitEnd()),
        notes: t('scenario.helpWithMeals'),
        completedAt: null,
        completedBy: null,
      },
      {
        id: 'visit-weekend',
        visitorName: 'Claire Martin',
        startsAt: iso(3 * DAY),
        endsAt: iso(3 * DAY + 2 * HOUR),
        notes: t('scenario.familyLunch'),
        completedAt: null,
        completedBy: null,
      },
      {
        id: 'visit-past',
        visitorName: 'Luc Martin',
        startsAt: iso(-DAY),
        endsAt: iso(-DAY + 2 * HOUR),
        notes: t('scenario.shoppingAndAWalk'),
        completedAt: iso(-DAY + 2 * HOUR),
        completedBy: { id: 'person-luc', displayName: 'Luc Martin' },
      },
    ],
    appointments: [
      {
        id: 'appointment-tomorrow',
        title: t('scenario.doctorSAppointment'),
        startsAt: iso(doctorStart()),
        endsAt: iso(doctorEnd()),
        location: t('scenario.drBernardSPractice'),
        notes: t('scenario.bringTheLatestResults'),
      },
      {
        id: 'appointment-past',
        title: t('scenario.homeHairdresser'),
        startsAt: iso(-4 * DAY),
        endsAt: iso(-4 * DAY + HOUR),
        location: t('scenario.home'),
        notes: null,
      },
    ],
    canWrite: true,
    timezone: HOME_TIME_ZONE,
    today,
    residentName: 'Jeanne Martin',
  };
  liaison.openTasks = liaison.items.filter((item) => item.kind === 'TASK' && !item.completedAt);

  const people: TrustedPerson[] = [
    person(
      'person-claire',
      'Claire',
      'Martin',
      t('scenario.daughter'),
      'OWNER',
      true,
      0,
      true,
      true,
    ),
    person('person-luc', 'Luc', 'Martin', t('scenario.son'), 'CAREGIVER', true, 1, true, false),
    person(
      'person-sophie',
      'Sophie',
      'Bernard',
      t('scenario.homeHelp'),
      'VIEWER',
      false,
      2,
      true,
      false,
    ),
    person(
      'person-marie',
      'Marie',
      'Martin',
      t('scenario.granddaughter'),
      null,
      false,
      3,
      false,
      false,
    ),
  ];

  const rules: AlertRuleSettings = {
    inactivity: { enabled: true, minutes: 180 },
    doorOpen: { enabled: true, minutes: 8 },
    lowTemperature: { enabled: true, celsius: 17, minutes: 15 },
    highTemperature: { enabled: true, celsius: 30, minutes: 15 },
    nightActivity: { enabled: true, startMinute: 1320, endMinute: 360, minimumEvents: 3 },
    sensorOffline: { enabled: true, minutes: 120 },
    lowBattery: { enabled: true, percent: 20 },
    behavioral: { enabled: false },
  };

  const calendar: CalendarPage = {
    timezone: HOME_TIME_ZONE,
    canWrite: true,
    items: [
      {
        id: 'calendar-visit-today',
        type: 'VISIT',
        title: t('scenario.sophieHomeHelp'),
        startsAt: iso(careVisitStart()),
        endsAt: iso(careVisitEnd()),
        detail: t('scenario.visit'),
        notes: t('scenario.helpWithMeals'),
        seriesId: 'series-care',
        recurrence: 'WEEKLY',
        recurrenceUntil: iso(30 * DAY),
      },
      {
        id: 'calendar-doctor',
        type: 'APPOINTMENT',
        title: t('scenario.doctorSAppointment'),
        startsAt: iso(doctorStart()),
        endsAt: iso(doctorEnd()),
        detail: t('scenario.drBernardSPractice'),
        notes: t('scenario.bringTheLatestResults'),
        seriesId: null,
        recurrence: 'NONE',
        recurrenceUntil: null,
      },
      {
        id: 'calendar-claire',
        type: 'VISIT',
        title: t('scenario.lunchWithClaire'),
        startsAt: iso(3 * DAY),
        endsAt: iso(3 * DAY + 2 * HOUR),
        detail: t('scenario.visit'),
        notes: t('scenario.familyLunch'),
        seriesId: null,
        recurrence: 'NONE',
        recurrenceUntil: null,
      },
      {
        id: 'calendar-past',
        type: 'APPOINTMENT',
        title: t('scenario.homeHairdresser'),
        startsAt: iso(-4 * DAY),
        endsAt: iso(-4 * DAY + HOUR),
        detail: t('scenario.home'),
        notes: null,
        seriesId: null,
        recurrence: 'NONE',
        recurrenceUntil: null,
      },
    ],
  };

  return {
    overview,
    homeSummary,
    activityFeed,
    activitySummary,
    alerts,
    cameras,
    sensorDevices,
    homePlan,
    schedule,
    journal,
    liaison,
    people,
    rules,
    calendar,
    screen,
    nightPaths,
    onboardingSession: null as SensorOnboardingSession | null,
  };
}

/** One night path, bedroom → living room → bathroom, as a family would set it up. */
function createNightPaths(devices: SensorDevice[]): NightPathOverview {
  const count = (roomId: string, test: (capability: string) => boolean) =>
    devices.filter(
      (device) =>
        device.room?.id === roomId &&
        device.capabilities.some(({ capability }) => test(capability)),
    ).length;
  const rooms = [
    { id: ROOM_IDS.bedroom, name: t('scenario.bedroom'), kind: 'BEDROOM' },
    { id: ROOM_IDS.living, name: t('scenario.livingRoom'), kind: 'LIVING_ROOM' },
    { id: ROOM_IDS.bathroom, name: t('scenario.bathroom'), kind: 'BATHROOM' },
    { id: ROOM_IDS.entry, name: t('scenario.entrance'), kind: 'ENTRANCE' },
    { id: ROOM_IDS.kitchen, name: t('scenario.kitchen'), kind: 'KITCHEN' },
  ].map((room) => ({
    ...room,
    floorName: t('scenario.groundFloor'),
    presenceSensors: count(room.id, (capability) =>
      ['motion', 'occupancy', 'person_presence'].includes(capability),
    ),
    bedSensors: 0,
    lights: count(room.id, (capability) => capability === 'light'),
  }));
  return {
    timezone: HOME_TIME_ZONE,
    rooms,
    paths: [
      {
        id: 'night-path-bedroom-bathroom',
        name: t('scenario.nightPathName'),
        enabled: true,
        triggerRoomIds: [ROOM_IDS.bedroom],
        includeBedExit: true,
        lightRoomIds: [ROOM_IDS.bedroom, ROOM_IDS.living, ROOM_IDS.bathroom],
        startMinute: 22 * 60,
        endMinute: 7 * 60,
        brightnessPercent: 25,
        colorTemperatureKelvin: 2_200,
        offDelayMinutes: 3,
        createdAt: iso(-12 * DAY),
        updatedAt: iso(-12 * DAY),
        activeUntil: null,
      },
    ],
  };
}

function room(
  id: string,
  name: string,
  kind: string,
  x: number,
  y: number,
  width: number,
  height: number,
) {
  return {
    id,
    name,
    kind,
    geometry: {
      color: '#E8F0F3',
      points: [
        { x, y },
        { x: x + width, y },
        { x: x + width, y: y + height },
        { x, y: y + height },
      ],
    },
  };
}

function sensor(
  id: string,
  name: string,
  roomName: string,
  capability: string,
  state: string,
  batteryPercent: number | null,
  minutesAgo: number,
  model: string,
  manufacturer = 'SONOFF',
): SensorDevice {
  const roomId =
    Object.entries(ROOM_IDS).find(([key]) => {
      const names: Record<string, string> = {
        entry: t('scenario.entrance'),
        living: t('scenario.livingRoom'),
        kitchen: t('scenario.kitchen'),
        bedroom: t('scenario.bedroom'),
        bathroom: t('scenario.bathroom'),
      };
      return names[key] === roomName;
    })?.[1] ?? ROOM_IDS.living;
  const status: SensorDevice['capabilities'][number]['status'] =
    state === 'ATTENTION' ? 'DEGRADED' : 'ONLINE';
  return {
    id,
    physicalDeviceId: `physical-${id}`,
    name,
    manufacturer,
    model,
    protocol: 'zigbee',
    integration: 'zigbee2mqtt',
    room: { id: roomId, name: roomName, kind: roomName.toUpperCase().replaceAll(' ', '_') },
    installationStatus: state === 'ATTENTION' ? 'ATTENTION' : 'OPERATIONAL',
    enabled: true,
    placementConfirmedAt: iso(-30 * DAY),
    placementNote: t('scenario.installedAndCheckedInThis'),
    lastSeenAt: iso(minutesAgo * MINUTE),
    batteryPercent,
    capabilities: [
      {
        sensorId: `${id}-capability`,
        entityId: `binary_sensor.${id}`,
        capability,
        label: capabilityLabel(capability),
        primary: true,
        status,
        value:
          capability === 'temperature'
            ? { value: 21.4 }
            : capability === 'light'
              ? { active: false }
              : { state: 'on' },
        unit: capability === 'temperature' ? '°C' : null,
        lastSeenAt: iso(minutesAgo * MINUTE),
        classification: {
          source: 'USER',
          confidence: 0.98,
          reason: t('scenario.confirmedForTheDemo'),
          confirmedAt: iso(-30 * DAY),
        },
      },
      ...(capability === 'temperature'
        ? [
            {
              sensorId: `${id}-humidity`,
              entityId: `sensor.${id}_humidity`,
              capability: 'humidity',
              label: t('scenario.humidity'),
              primary: false,
              status,
              value: { value: 48 },
              unit: '%',
              lastSeenAt: iso(minutesAgo * MINUTE),
              classification: {
                source: 'METADATA' as const,
                confidence: 0.96,
                reason: null,
                confirmedAt: null,
              },
            },
          ]
        : []),
    ],
    action: 'NONE',
  };
}

type AlertEvidence = Pick<AlertDetail, 'sensor' | 'observations'>;

/** What each demo alert was built from, newest first as the API returns it. */
function alertEvidence(alert: AlertItem): AlertEvidence {
  const evidence = alertEvidenceInOrder(alert);
  return {
    ...evidence,
    observations: [...evidence.observations].sort((a, b) =>
      b.occurredAt.localeCompare(a.occurredAt),
    ),
  };
}

function alertEvidenceInOrder(alert: AlertItem): AlertEvidence {
  const observation = (
    id: string,
    occurredAt: string,
    capability: string,
    payload: unknown,
  ): AlertEvidence['observations'][number] => ({
    id,
    occurredAt,
    capability,
    quality: 'GOOD',
    payload,
  });
  const opened = Date.parse(alert.openedAt) - Date.now();
  // Like the API: readings from half an hour before the alert until it closed (or until now).
  const temperatures = (sensorId: string, sourceName: string, values: number[]): AlertEvidence => {
    const from = opened - 30 * MINUTE;
    const to = alert.resolvedAt ? Date.parse(alert.resolvedAt) - Date.now() : -15 * MINUTE;
    const step = (to - from) / Math.max(1, values.length - 1);
    return {
      sensor: { id: sensorId, sourceName, capability: 'temperature', unit: '°C' },
      observations: values.map((value, index) =>
        observation(`${alert.id}-temperature-${index}`, iso(from + index * step), 'temperature', {
          value,
        }),
      ),
    };
  };
  switch (alert.id) {
    case 'alert-door-open':
      return {
        sensor: {
          id: 'sensor-entry-door',
          sourceName: t('scenario.frontDoor'),
          capability: 'contact',
          unit: null,
        },
        observations: [
          observation('observation-open', alert.openedAt, 'contact', { open: true }),
          observation('observation-close', iso(-44 * MINUTE), 'contact', { open: false }),
        ],
      };
    case 'alert-bedroom-cold':
      return temperatures(
        'sensor-bedroom-climate',
        t('scenario.bedroomTemperature'),
        [17.4, 16.9, 16.8, 16.9, 17.1, 17.2],
      );
    case 'alert-living-heat':
      return temperatures(
        'sensor-living-climate',
        t('scenario.livingRoomTemperature2'),
        [26.4, 27.8, 27.1, 25.0, 23.2, 21.4],
      );
    case 'alert-smoke':
      return {
        sensor: {
          id: 'sensor-living-smoke',
          sourceName: t('scenario.smokeDetector'),
          capability: 'smoke',
          unit: null,
        },
        observations: [
          observation('observation-smoke-on', alert.openedAt, 'smoke', { active: true }),
          observation('observation-smoke-off', iso(opened + 2 * MINUTE), 'smoke', {
            active: false,
          }),
        ],
      };
    case 'alert-fall':
      return {
        sensor: {
          id: 'sensor-bathroom-fall',
          sourceName: t('scenario.fallDetector'),
          capability: 'fall_detection',
          unit: null,
        },
        observations: [
          observation('observation-fall', alert.openedAt, 'fall_detection', {
            fallStatus: 'fall_warning',
          }),
          observation('observation-fall-normal', iso(opened + 3 * MINUTE), 'fall_detection', {
            fallStatus: 'normal',
          }),
        ],
      };
    case 'alert-sos':
      return {
        sensor: {
          id: 'sensor-entry-button',
          sourceName: t('scenario.assistanceButton'),
          capability: 'button',
          unit: null,
        },
        observations: [observation('observation-sos', alert.openedAt, 'button', { active: true })],
      };
    default:
      return { sensor: null, observations: [] };
  }
}

function capabilityLabel(capability: string) {
  return (
    (
      {
        motion: t('scenario.motion'),
        contact: t('scenario.opening'),
        temperature: t('scenario.temperature'),
        humidity: t('scenario.humidity'),
        power: t('scenario.power'),
        occupancy: t('scenario.presence'),
        button: t('scenario.callForHelp'),
        light: t('scenario.lighting'),
      } as Record<string, string>
    )[capability] ?? capability
  );
}

function createScreenSnapshot(): ScreenSnapshot {
  const state = initialScreenState();
  const mediaId = 'c17b5f20-08c0-4da0-b0bc-3e78b0f6a351';
  state.settings = {
    consent: true,
    volume: 32,
    weatherCity: 'Lyon',
    slideshowSeconds: 18,
    quietStart: '21:30',
    quietEnd: '08:00',
    grants: {
      'person-claire': {
        call: true,
        autoAnswer: false,
        message: true,
        control: true,
        administer: true,
      },
      'person-luc': {
        call: true,
        autoAnswer: false,
        message: true,
        control: false,
        administer: false,
      },
      'person-sophie': {
        call: false,
        autoAnswer: false,
        message: false,
        control: false,
        administer: false,
      },
    },
    schedule: [],
  };
  state.message = t('scenario.helloJeanneThinkingOfYou');
  state.messages = [state.message, t('scenario.theAppointmentIsTomorrowAt')];
  state.messageIntervalSeconds = 30;
  state.messageAuthor = 'Claire Martin';
  state.messageUpdatedAt = Date.now() - 20 * MINUTE;
  state.media = [
    {
      id: mediaId,
      kind: 'photo',
      title: t('scenario.coffeeWithClaire'),
      url: '/welcome-home.jpg',
    },
    // The channel of the demo language that the family watches most.
    ...defaultTvChannels(currentLanguage(), HOME_TIME_ZONE)
      .slice(0, 1)
      .map((channel) => ({
        id: 'dd421624-87ef-4afe-ab68-2cc26ec72918',
        kind: 'tv' as const,
        title: t('screenPanel.channelLive', { name: channel.name }),
        url: channel.url,
      })),
    {
      id: 'da9f6cc0-ff07-49c6-b2bb-fd4be8e6a015',
      kind: 'audio',
      title: 'France Inter',
      url: 'https://demo.invalid/france-inter.mp3',
    },
    ...DEMO_RADIOS.map((station, index) => ({
      id: [
        'a520632a-74d7-4d1a-9adf-381acd6af201',
        'a520632a-74d7-4d1a-9adf-381acd6af202',
        'a520632a-74d7-4d1a-9adf-381acd6af203',
        'a520632a-74d7-4d1a-9adf-381acd6af204',
        'a520632a-74d7-4d1a-9adf-381acd6af205',
      ][index]!,
      kind: 'stream' as const,
      title: station.name,
      url: station.url,
    })),
  ];
  state.playback = { mediaId, paused: false, asleep: false, volume: 32, revision: 12 };
  // Radio and TV the TV turns on for by itself, then goes back home.
  state.programs = [
    {
      id: 'b7c1f0e2-5d1a-4c3e-9a51-6f0d2c8e7a01',
      repeat: 'weekly',
      days: [1, 2, 3, 4, 5],
      start: '09:00',
      end: '10:00',
      mediaId: 'a520632a-74d7-4d1a-9adf-381acd6af201',
      title: DEMO_RADIOS[0]!.name,
      createdAt: Date.now() - 6 * DAY,
      actor: 'Claire Martin',
    },
    ...state.media
      .filter((media) => media.kind === 'tv')
      .slice(0, 1)
      .map((media) => ({
        id: 'b7c1f0e2-5d1a-4c3e-9a51-6f0d2c8e7a02',
        repeat: 'weekly' as const,
        days: [0, 1, 2, 3, 4, 5, 6],
        start: '13:00',
        end: '13:45',
        mediaId: media.id,
        title: media.title,
        createdAt: Date.now() - 3 * DAY,
        actor: 'Claire Martin',
      })),
  ];
  state.podcasts = DEMO_PODCASTS.map(({ id, title, author, episodeCount, genre, feedUrl }) => ({
    id,
    title,
    author,
    episodeCount,
    genre,
    feedUrl,
  }));
  state.call = null;
  state.tvControl = {
    id: 'tv-living-room',
    name: t('scenario.livingRoomTv'),
    manufacturer: 'Samsung',
    model: 'The Frame',
    protocols: ['cec', 'network'],
    homeAssistantEntityId: 'media_player.sejour',
    homeAssistantName: t('scenario.livingRoomTv'),
  };
  state.activity = [
    {
      id: 'screen-activity-1',
      kind: 'message',
      title: t('scenario.messageSent'),
      detail: t('scenario.helloJeanneThinkingOfYou2'),
      actor: 'Claire Martin',
      createdAt: Date.now() - 20 * MINUTE,
      status: 'applied',
    },
    {
      id: 'screen-activity-2',
      kind: 'content',
      title: t('scenario.photoShown'),
      detail: t('scenario.coffeeWithClaire'),
      actor: 'Claire Martin',
      createdAt: Date.now() - 2 * HOUR,
      status: 'applied',
    },
    {
      id: 'screen-activity-3',
      kind: 'appointment',
      title: t('scenario.appointmentAdded'),
      detail: t('scenario.tomorrowAt10AmDr'),
      actor: 'Claire Martin',
      createdAt: Date.now() - DAY,
      status: 'applied',
    },
  ];
  return {
    state,
    paired: true,
    online: true,
    lastSeen: iso(-2 * MINUTE),
    capabilities: { media: true, messages: true, calls: true, weather: true, calendar: true },
    grant: { call: true, autoAnswer: false, message: true, control: true, administer: true },
    userId: 'person-claire',
    jitsiUrl: null,
    resident: 'Jeanne Martin',
    timezone: HOME_TIME_ZONE,
    // The TV shows the demo language: its channels follow it.
    language: currentLanguage(),
    visit: null,
    // The TV shows the resident's own day: Sophie this morning, then Claire's visit.
    agenda: [
      {
        id: 'care-visit-today',
        type: 'visit',
        pictogram: 'activity',
        title: t('scenario.sophieHomeHelp'),
        startsAt: iso(careVisitStart()),
      },
      {
        id: 'visit-claire-today',
        type: 'visit',
        pictogram: 'family',
        title: t('scenario.claireSVisit'),
        startsAt: iso(untilClock(0, 15)),
      },
    ],
    weather: {
      city: 'Lyon',
      temperature: 19,
      minimum: 13,
      maximum: 22,
      weatherCode: 2,
      // The heat episode of the demo (?canicule=on) shows the hot day of the heatwave card.
      ...(demoHeatEpisode() ? HEAT_EPISODE_WEATHER : {}),
      observedAt: iso(-10 * MINUTE),
    },
    members: [
      { id: 'person-claire', name: 'Claire Martin' },
      { id: 'person-luc', name: 'Luc Martin' },
    ],
  };
}

function scheduleItem(
  id: string,
  type: 'VISIT' | 'APPOINTMENT',
  title: string,
  offset: number,
  detail: string,
) {
  return {
    id,
    type,
    title,
    startsAt: iso(offset),
    endsAt: iso(offset + HOUR),
    detail,
    notes: null,
    seriesId: null,
    recurrence: 'NONE' as const,
    recurrenceUntil: null,
  };
}

function journalEntry(
  id: string,
  kind: string,
  title: string,
  body: string,
  offset: number,
): JournalItem {
  return { id, kind, title, body, occurredAt: iso(offset) };
}

function person(
  id: string,
  firstName: string,
  lastName: string,
  relation: string,
  role: TrustedPerson['role'],
  isEmergency: boolean,
  priority: number,
  hasAccount: boolean,
  isCurrentUser: boolean,
): TrustedPerson {
  return {
    id,
    firstName,
    lastName,
    phone: id === 'person-claire' ? '+33 6 12 34 56 78' : '+33 6 98 76 54 32',
    email: `${firstName.toLowerCase()}@exemple.fr`,
    relation,
    role,
    isEmergency,
    priority,
    hasAccount,
    accessDisabled: false,
    archived: false,
    isCurrentUser,
    username: hasAccount ? firstName.toLowerCase() : null,
  };
}

let demoSession: DemoSession = createDemoSession();
let demoNotificationPreferences = { ...DEFAULT_NOTIFICATION_PREFERENCES };

export class DemoRouteNotFound extends Error {
  public constructor(
    public readonly method: string,
    public readonly pathname: string,
  ) {
    super(`No demo answer for ${method} ${pathname}`);
  }
}

/** The live demo state, shared with the web-only routes in router.ts. */
export function demoState() {
  return demoSession;
}

export function resetDemoSession() {
  demoSession = createDemoSession();
  demoNotificationPreferences = { ...DEFAULT_NOTIFICATION_PREFERENCES };
}

const mockTvStatus = () => ({
  installed: true,
  display: {
    connected: ['HDMI-1'],
    selected: 'HDMI-1',
    mode: '1920x1080@60Hz',
    updatedAt: Date.now() / 1000,
  },
  cec: {
    detected: true,
    tvAcknowledged: true,
    activeSourceSent: true,
    asleepRequested: false,
    updatedAt: Date.now() / 1000,
  },
  networkTv: {
    id: 'tv-living-room',
    name: 'Samsung The Frame',
    mac: '00:00:00:00:00:00',
    homeAssistantEntityId: 'media_player.sejour',
  },
  networkTvStatus: { reachable: true, updatedAt: Date.now() / 1000 },
  homeAssistantTv: { available: true },
});

export function mockDemoRequest<T>(path: string, init?: RequestInit): T {
  const [pathname = '', search = ''] = path.split('?');
  const params = new URLSearchParams(search);
  const method = init?.method?.toUpperCase() ?? 'GET';
  const body =
    typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {};
  const state = demoSession;

  if (pathname === '/auth/me') return DEMO_USER as T;
  if (pathname === '/notifications/preferences') {
    if (method === 'PUT') demoNotificationPreferences = body as typeof demoNotificationPreferences;
    return { ...demoNotificationPreferences } as T;
  }
  if (pathname === '/auth/logout' || pathname === '/notifications/subscriptions')
    return { id: 'demo-ok' } as T;
  if (pathname === '/overview') return state.overview as T;
  if (pathname === '/home-summary') return state.homeSummary as T;
  if (pathname === '/schedule') return state.schedule as T;
  if (pathname === '/screen') return state.screen as T;
  if (pathname === '/screen/tv') return mockTvStatus() as T;
  if (pathname === '/screen/tv/reclaim') return { reclaimed: true } as T;
  if (pathname === '/screen/calls') return { accepted: true } as T;
  if (pathname === '/screen/commands') {
    const command = body as { action?: string; mediaId?: string; volume?: number };
    if (command.action === 'play' || command.action === 'resume' || command.action === 'wake') {
      state.screen.state.playback = {
        ...state.screen.state.playback,
        mediaId: command.mediaId ?? state.screen.state.playback.mediaId,
        paused: false,
        asleep: false,
        revision: state.screen.state.playback.revision + 1,
      };
    } else if (command.action === 'pause') {
      state.screen.state.playback = {
        ...state.screen.state.playback,
        paused: true,
        revision: state.screen.state.playback.revision + 1,
      };
    } else if (command.action === 'sleep' || command.action === 'stop') {
      state.screen.state.playback = {
        ...state.screen.state.playback,
        asleep: true,
        revision: state.screen.state.playback.revision + 1,
      };
    } else if (command.action === 'volume' && typeof command.volume === 'number') {
      state.screen.state.playback = {
        ...state.screen.state.playback,
        volume: command.volume,
        revision: state.screen.state.playback.revision + 1,
      };
    }
    return { accepted: true } as T;
  }
  if (pathname === '/screen/message' && method === 'PATCH') {
    if (typeof body.message === 'string') state.screen.state.message = body.message;
    if (Array.isArray(body.messages)) state.screen.state.messages = body.messages as string[];
    if (typeof body.messageIntervalSeconds === 'number')
      state.screen.state.messageIntervalSeconds = body.messageIntervalSeconds;
    state.screen.state.messageUpdatedAt = Date.now();
    return state.screen as T;
  }
  if (pathname === '/screen/tv-channels' && method === 'PUT') {
    state.screen.state.tvChannels = body as unknown as TvChannelChoices;
    return state.screen as T;
  }
  if (pathname === '/screen/settings' && method === 'PATCH') {
    state.screen.state.settings = {
      ...state.screen.state.settings,
      ...body,
    };
    return state.screen as T;
  }
  if (pathname === '/screen/scheduled-content' && method === 'POST') {
    state.screen.state.scheduledContent = [
      ...(state.screen.state.scheduledContent ?? []),
      {
        id: `demo-screen-scheduled-${Date.now()}`,
        kind: String(body.kind) === 'photo' ? 'photo' : 'message',
        scheduledAt: Date.now() + HOUR,
        createdAt: Date.now(),
        actor: 'Claire Martin',
        title: t('scenario.scheduledContent'),
      },
    ];
    return state.screen as T;
  }
  if (pathname.startsWith('/screen/scheduled-content/') && method === 'DELETE') {
    const id = pathname.split('/').at(-1);
    state.screen.state.scheduledContent = (state.screen.state.scheduledContent ?? []).filter(
      (item) => item.id !== id,
    );
    return state.screen as T;
  }
  if (pathname === '/screen/programs' && method === 'POST') {
    const media = state.screen.state.media.find((item) => item.id === body.mediaId);
    state.screen.state.programs = [
      ...(state.screen.state.programs ?? []),
      {
        id: `demo-screen-program-${Date.now()}`,
        repeat: body.repeat === 'once' ? 'once' : 'weekly',
        ...(body.repeat === 'once'
          ? { date: String(body.date) }
          : { days: (body.days as number[] | undefined) ?? [] }),
        start: String(body.start),
        end: String(body.end),
        mediaId: String(body.mediaId),
        title: media?.title ?? '',
        createdAt: Date.now(),
        actor: 'Claire Martin',
      },
    ];
    return state.screen as T;
  }
  if (pathname.startsWith('/screen/programs/') && method === 'DELETE') {
    const id = pathname.split('/').at(-1);
    state.screen.state.programs = (state.screen.state.programs ?? []).filter(
      (item) => item.id !== id,
    );
    if (state.screen.state.programRun?.programId === id) state.screen.state.programRun = null;
    return state.screen as T;
  }
  if (pathname === '/screen/media' && method === 'POST') {
    state.screen.state.media = [
      ...state.screen.state.media,
      body as unknown as (typeof state.screen.state.media)[number],
    ];
    return { accepted: true } as T;
  }
  if (pathname.startsWith('/screen/media/') && method === 'DELETE') {
    const id = pathname.split('/').at(-1);
    state.screen.state.media = state.screen.state.media.filter((item) => item.id !== id);
    return { accepted: true } as T;
  }
  if (pathname === '/screen/radio/search') {
    const query = params.get('q')?.trim().toLocaleLowerCase('fr') ?? '';
    return DEMO_RADIOS.filter(
      (station) => !query || station.name.toLocaleLowerCase('fr').includes(query),
    ) as T;
  }
  if (pathname === '/screen/podcasts/search') {
    const query = params.get('q')?.trim().toLocaleLowerCase('fr') ?? '';
    return DEMO_PODCASTS.filter(
      (podcast) =>
        !query ||
        `${podcast.title} ${podcast.author} ${podcast.genre}`
          .toLocaleLowerCase('fr')
          .includes(query),
    ).map(({ id, title, author, episodeCount, genre }) => ({
      id,
      title,
      author,
      episodeCount,
      genre,
    })) as T;
  }
  if (/^\/screen\/podcasts\/[^/]+\/episodes$/.test(pathname)) {
    const podcastId = pathname.split('/')[3] ?? '100001';
    return (DEMO_PODCAST_EPISODES[podcastId as keyof typeof DEMO_PODCAST_EPISODES] ??
      DEMO_PODCAST_EPISODES['100001']) as T;
  }
  if (/^\/screen\/podcasts\/[^/]+\/play$/.test(pathname)) {
    const podcastId = pathname.split('/')[3] ?? '100001';
    const podcast = DEMO_PODCASTS.find((item) => item.id === podcastId) ?? DEMO_PODCASTS[0]!;
    const episodes =
      DEMO_PODCAST_EPISODES[podcast.id as keyof typeof DEMO_PODCAST_EPISODES] ??
      DEMO_PODCAST_EPISODES['100001'];
    const requestedEpisodeId = typeof body.episodeId === 'string' ? body.episodeId : '';
    const episode = episodes.find((item) => item.id === requestedEpisodeId) ?? episodes[0]!;
    const mediaId =
      podcast.id === '100002'
        ? '98fd6b5e-390c-4ff6-9935-6fd5e7fa34f5'
        : '98fd6b5e-390c-4ff6-9935-6fd5e7fa34f4';
    if (!state.screen.state.podcasts?.some((item) => item.id === podcast.id)) {
      state.screen.state.podcasts = [...(state.screen.state.podcasts ?? []), podcast];
    }
    const savedEpisode = state.screen.state.media.find((item) => item.id === mediaId);
    if (savedEpisode) {
      savedEpisode.title = episode.title;
      savedEpisode.url = episode.enclosureUrl;
      savedEpisode.podcastEpisodeId = episode.id;
      savedEpisode.podcastPublishedAt = episode.publishedAt ?? undefined;
      savedEpisode.podcastDurationSeconds = episode.durationSeconds ?? undefined;
    } else {
      state.screen.state.media.push({
        id: mediaId,
        kind: 'podcast',
        title: episode.title,
        url: episode.enclosureUrl,
        podcastFeedId: podcast.id,
        podcastEpisodeId: episode.id,
        podcastShowTitle: podcast.title,
        ...(episode.publishedAt ? { podcastPublishedAt: episode.publishedAt } : {}),
        ...(episode.durationSeconds ? { podcastDurationSeconds: episode.durationSeconds } : {}),
      });
    }
    state.screen.state.playback = {
      ...state.screen.state.playback,
      mediaId,
      paused: false,
      asleep: false,
      revision: state.screen.state.playback.revision + 1,
    };
    return state.screen as T;
  }
  if (/^\/screen\/podcasts\/[^/]+\/follow$/.test(pathname)) {
    const podcastId = pathname.split('/')[3] ?? '100001';
    const podcasts = state.screen.state.podcasts ?? [];
    if (!podcasts.some((item) => item.id === podcastId)) {
      const podcast = DEMO_PODCASTS.find((item) => item.id === podcastId);
      if (podcast) state.screen.state.podcasts = [...podcasts, podcast];
    }
    return { accepted: true } as T;
  }
  if (pathname.includes('/screen/podcasts/')) return { accepted: true } as T;
  if (pathname === '/screen/upload') return state.screen as T;

  if (pathname === '/activity/feed') {
    const pageSize = 30;
    return { items: state.activityFeed.slice(0, pageSize), nextCursor: null } as T;
  }
  if (pathname === '/journal/feed') return { items: state.journal, nextCursor: null } as T;
  if (pathname === '/analytics/activity') return state.activitySummary as T;
  if (pathname === '/alerts/feed') return { items: state.alerts, nextCursor: null } as T;
  if (pathname === '/alerts/summary')
    return {
      urgentCount: state.alerts.filter(
        (alert) => alert.status === 'OPEN' && alert.severity === 'URGENT',
      ).length,
    } as T;
  if (/^\/alerts\/[^/]+\/detail$/.test(pathname)) {
    const id = pathname.split('/')[2];
    const alert = state.alerts.find((item) => item.id === id) ?? state.alerts[0]!;
    const detail: AlertDetail = { ...alert, ...alertEvidence(alert) };
    return detail as T;
  }
  if (/^\/alerts\/[^/]+$/.test(pathname) && pathname !== '/alerts/rules' && method === 'PATCH') {
    const id = pathname.split('/')[2];
    const alert = state.alerts.find((item) => item.id === id);
    if (alert) {
      alert.status = body.status as AlertItem['status'];
      alert.transitions = [
        ...(alert.transitions ?? []),
        {
          id: `transition-${Date.now()}`,
          from: 'OPEN',
          to: alert.status,
          note: typeof body.note === 'string' ? body.note : null,
          createdAt: iso(),
        },
      ];
      if (alert.status === 'RESOLVED' || alert.status === 'DISMISSED') alert.resolvedAt = iso();
      return alert as T;
    }
    return {} as T;
  }

  if (pathname === '/cameras') return state.cameras as T;
  if (pathname === '/sensor-devices') return state.sensorDevices as T;
  if (pathname === '/sensor-devices/protocols')
    return [
      { id: 'zigbee', available: true, native: true },
      { id: 'matter', available: false, native: true },
      { id: 'wifi', available: true, native: false },
    ] as T;
  if (pathname === '/household/plan') {
    if (method === 'PUT') {
      const saved = body as unknown as HomePlan;
      state.homePlan = { ...saved, revision: saved.revision + 1 };
    }
    return state.homePlan as T;
  }
  if (pathname === '/household/people' && method === 'POST') {
    const created: TrustedPerson = {
      ...person(
        `person-demo-${Date.now()}`,
        typeof body.firstName === 'string' ? body.firstName : 'Alex',
        typeof body.lastName === 'string' ? body.lastName : 'Martin',
        typeof body.relation === 'string' ? body.relation : t('scenario.relative'),
        null,
        Boolean(body.isEmergency),
        state.people.length,
        false,
        false,
      ),
      phone: typeof body.phone === 'string' ? body.phone : null,
      email: typeof body.email === 'string' ? body.email : null,
    };
    state.people.push(created);
    return created as T;
  }
  if (pathname === '/household/people') return state.people as T;
  if (pathname.startsWith('/household/people/') && method === 'DELETE') return undefined as T;
  if (pathname.startsWith('/household/people/') && method === 'PATCH') {
    const id = pathname.split('/')[3];
    const existing = state.people.find((item) => item.id === id);
    if (existing) Object.assign(existing, body);
    return (existing ?? state.people[0]) as T;
  }
  if (pathname === '/liaison' && method === 'POST') {
    const item = {
      id: `liaison-demo-${Date.now()}`,
      kind: String(body.kind) === 'TASK' ? ('TASK' as const) : ('NOTE' as const),
      body: typeof body.body === 'string' ? body.body : '',
      tags: Array.isArray(body.tags) ? (body.tags as LiaisonPage['items'][number]['tags']) : [],
      createdAt: iso(),
      author: { id: 'person-claire', displayName: 'Claire Martin' },
      assignee: null,
      dueOn: null,
      completedAt: null,
      completedBy: null,
    };
    state.liaison.items.unshift(item);
    state.liaison.openTasks = state.liaison.items.filter(
      (entry) => entry.kind === 'TASK' && !entry.completedAt,
    );
    return item as T;
  }
  if (pathname.startsWith('/liaison/') && pathname.endsWith('/completion') && method === 'PATCH') {
    const id = pathname.split('/').at(-2);
    if (pathname.includes('/visits/')) {
      const visit = state.liaison.visits.find((entry) => entry.id === id);
      if (visit) visit.completedAt = body.completed ? iso() : null;
      return visit as T;
    }
    const item = state.liaison.items.find((entry) => entry.id === id);
    if (item) item.completedAt = body.completed ? iso() : null;
    state.liaison.openTasks = state.liaison.items.filter(
      (entry) => entry.kind === 'TASK' && !entry.completedAt,
    );
    return item as T;
  }
  if (pathname === '/liaison') {
    const filtered = state.liaison.items
      .filter(
        (item) => params.get('filter') !== 'OPEN' || (item.kind === 'TASK' && !item.completedAt),
      )
      .filter((item) => params.get('filter') !== 'DONE' || Boolean(item.completedAt));
    return { ...state.liaison, items: filtered, nextCursor: null } as T;
  }
  if (pathname === '/calendar' || pathname.startsWith('/calendar/')) {
    if (method === 'POST') {
      const item = {
        id: `calendar-demo-${Date.now()}`,
        type: body.type === 'VISIT' ? ('VISIT' as const) : ('APPOINTMENT' as const),
        title:
          typeof body.title === 'string'
            ? body.title
            : typeof body.visitorName === 'string'
              ? body.visitorName
              : t('scenario.visit'),
        startsAt: typeof body.startsAt === 'string' ? body.startsAt : iso(HOUR),
        endsAt: typeof body.endsAt === 'string' ? body.endsAt : null,
        detail:
          body.type === 'VISIT'
            ? t('scenario.visit')
            : typeof body.location === 'string'
              ? body.location
              : null,
        notes: typeof body.notes === 'string' ? body.notes : null,
        seriesId: null,
        recurrence: (body.recurrence ?? 'NONE') as 'NONE' | 'DAILY' | 'WEEKLY' | 'MONTHLY',
        recurrenceUntil: typeof body.recurrenceUntil === 'string' ? body.recurrenceUntil : null,
      };
      state.calendar.items.unshift(item);
      return item as T;
    }
    if (method === 'DELETE') {
      const id = pathname.split('/')[2];
      state.calendar.items = state.calendar.items.filter((item) => item.id !== id);
      return undefined as T;
    }
    if (method === 'PATCH') {
      const id = pathname.split('/')[2];
      const existing = state.calendar.items.find((item) => item.id === id);
      if (existing) Object.assign(existing, body);
      return existing as T;
    }
    return state.calendar as T;
  }

  if (pathname === '/alerts/rules') {
    if (method === 'PATCH') Object.assign(state.rules, body);
    return state.rules as T;
  }
  if (pathname === '/night-paths' && method === 'POST') {
    const now = iso();
    const path = {
      ...(body as Omit<NightPath, 'id' | 'createdAt' | 'updatedAt' | 'activeUntil'>),
      id: `night-path-${state.nightPaths.paths.length + 1}-${Date.now()}`,
      createdAt: now,
      updatedAt: now,
      activeUntil: null,
    };
    state.nightPaths.paths.push(path);
    return path as T;
  }
  if (pathname === '/night-paths') return state.nightPaths as T;
  if (pathname === '/night-paths/test' && method === 'POST') {
    const roomIds = (body as { lightRoomIds?: string[] } | undefined)?.lightRoomIds ?? [];
    const lights = state.nightPaths.rooms
      .filter(({ id }) => roomIds.includes(id))
      .reduce((total, room) => total + room.lights, 0);
    return { lights, seconds: 20 } as T;
  }
  if (pathname.startsWith('/night-paths/')) {
    const id = pathname.split('/')[2];
    const index = state.nightPaths.paths.findIndex((path) => path.id === id);
    if (index < 0) throw new DemoRouteNotFound(method, pathname);
    if (method === 'DELETE') {
      state.nightPaths.paths.splice(index, 1);
      return { deleted: true, id } as T;
    }
    if (method === 'PATCH') {
      const path = state.nightPaths.paths[index]!;
      Object.assign(path, body, { updatedAt: iso() });
      return path as T;
    }
  }
  if (pathname === '/simulation/scenarios') return DEMO_SCENARIOS as T;
  if (pathname.startsWith('/simulation/scenarios/')) {
    state.activityFeed.unshift(
      {
        id: `demo-simulation-${Date.now()}-1`,
        capability: 'motion',
        quality: 'GOOD',
        payload: {
          label: t('scenario.simulatedMovementInTheLiving'),
          state: 'observed',
        },
        occurredAt: iso(),
        room: t('scenario.livingRoom'),
        sensor: {
          entityId: 'sensor-demo-simulation',
          room: { id: ROOM_IDS.living, name: t('scenario.livingRoom') },
        },
      },
      {
        id: `demo-simulation-${Date.now()}-2`,
        capability: 'contact',
        quality: 'GOOD',
        payload: { label: t('scenario.demoEvent'), state: 'observed' },
        occurredAt: iso(-MINUTE),
        room: t('scenario.entrance'),
        sensor: {
          entityId: 'sensor-demo-door',
          room: { id: ROOM_IDS.entry, name: t('scenario.entrance') },
        },
      },
    );
    return { accepted: 2, duplicates: 0 } as T;
  }
  if (pathname === '/remote-access/status') return DEMO_REMOTE_STATUS as T;
  if (pathname.startsWith('/remote-access/')) return DEMO_REMOTE_STATUS as T;

  if (pathname === '/sensor-devices/onboarding-sessions/current')
    return state.onboardingSession as T;
  if (pathname === '/sensor-devices/onboarding-sessions' && method === 'POST') {
    state.onboardingSession = {
      id: 'demo-onboarding-session',
      protocol: 'zigbee',
      status: 'DEVICE_FOUND',
      step: 'DEVICE_FOUND',
      deviceId: 'sensor-new-demo',
      errorCode: null,
      errorMessage: null,
      expiresAt: iso(5 * MINUTE),
      connection: { online: true, pairingOpen: true, deviceDetected: true, updatedAt: iso() },
      detectedDevice: {
        ...sensor(
          'sensor-new-demo',
          t('scenario.newDetector'),
          t('scenario.livingRoom'),
          'motion',
          'ONLINE',
          100,
          0,
          'SNZB-03',
        ),
        // A sensor that has just joined has no room yet.
        room: null,
        installationStatus: 'NEEDS_PLACEMENT',
        placementConfirmedAt: null,
        detectedType: 'MOTION',
      },
    };
    return state.onboardingSession as T;
  }
  if (
    /^\/sensor-devices\/onboarding-sessions\/[^/]+\/complete$/.test(pathname) &&
    method === 'POST'
  ) {
    const session = state.onboardingSession;
    const device = session?.detectedDevice;
    if (!session || !device) return { sessionId: 'demo-onboarding-session', device: null } as T;
    device.name = typeof body.name === 'string' ? body.name : device.name;
    if (body.roomId === null) device.room = null;
    else if (typeof body.roomId === 'string') {
      const name =
        state.homeSummary.rooms.find((item) => item.id === body.roomId)?.name ??
        t('scenario.livingRoom');
      device.room = { id: body.roomId, name, kind: name.toUpperCase().replaceAll(' ', '_') };
    }
    state.sensorDevices.push(device);
    session.status = 'COMPLETED';
    return { sessionId: 'demo-onboarding-session', device } as T;
  }
  if (/^\/sensor-devices\/onboarding-sessions\/[^/]+$/.test(pathname)) {
    if (method === 'DELETE' && state.onboardingSession)
      state.onboardingSession.status = 'CANCELLED';
    return state.onboardingSession as T;
  }
  if (pathname.startsWith('/sensor-devices/') && pathname.includes('/placement-guide'))
    return {
      title: t('scenario.positionTheSensor'),
      summary: t('scenario.chooseAClearSpotSuited'),
      steps: [
        t('scenario.placeTheSensorInThe'),
        t('scenario.avoidHeatSourcesAndMetal'),
        t('scenario.checkTheSignalFromThe'),
      ],
      avoid: [t('scenario.behindMetalFurniture'), t('scenario.rightNextToARadiator')],
      testInstruction: t('scenario.triggerTheSensorToCheck'),
      safetyNote: t('scenario.aSensorGivesACue'),
    } as T;
  if (pathname.includes('/verification-sessions'))
    return {
      id: 'demo-verification',
      deviceId: 'sensor-living-motion',
      sensorId: 'sensor-living-motion',
      status: 'COMPLETED',
      startedAt: iso(-MINUTE),
      expiresAt: iso(4 * MINUTE),
      observedAt: iso(),
    } as T;
  if (pathname.startsWith('/sensor-devices/') && method === 'PATCH') {
    const device = state.sensorDevices.find((item) => item.id === pathname.split('/')[2]);
    if (device) Object.assign(device, body);
    return { id: device?.id ?? pathname.split('/')[2] } as T;
  }
  if (pathname.startsWith('/sensor-devices/')) return { id: pathname.split('/')[2] } as T;

  if (pathname === '/screen/google')
    return {
      configured: false,
      clientId: '',
      redirectUri: null,
      youtubeEnabled: false,
      calendarEnabled: false,
      youtubeConnected: false,
    } as T;
  if (pathname === '/screen/weather/cities')
    return [{ name: 'Lyon', label: 'Lyon, France', latitude: 45.764, longitude: 4.8357 }] as T;

  throw new DemoRouteNotFound(method, pathname);
}

const DEMO_USER: CurrentUser = {
  id: 'person-claire',
  displayName: 'Claire Martin',
  username: 'claire',
  email: 'claire@exemple.fr',
  phone: '+33 6 12 34 56 78',
  mustChangePassword: false,
  role: 'OWNER',
  capabilities: [
    'people:read',
    'people:manage',
    'administrators:manage',
    'configuration:read',
    'configuration:manage',
    'alerts:manage',
    'medications:manage',
    'screen:control',
    'screen:administer',
  ],
};

const DEMO_SCENARIOS: SimulationScenario[] = [
  {
    id: 'morning-routine',
    title: t('scenario.usualMorning'),
    description: t('scenario.aFewMovementsInThe'),
  },
  {
    id: 'door-open',
    title: t('scenario.doorOpenLonger'),
    description: t('scenario.anOpeningFollowedByNearby'),
  },
  {
    id: 'quiet-morning',
    title: t('scenario.quieterMorning'),
    description: t('scenario.littleMovementObservedAtThe'),
  },
];

const DEMO_REMOTE_STATUS = {
  state: 'READY',
  installed: true,
  remoteUrl: 'https://demo.eliseos.local',
  hostname: 'maison-martin',
  servePort: 8443,
  keyExpiresAt: iso(30 * DAY),
  httpsAvailable: true,
  webrtcAvailable: true,
  authUrl: null,
  actionRequired: 'NONE',
} as const;
