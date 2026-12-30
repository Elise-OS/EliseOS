import type { ActivitySequence, ActivitySummary, HomeSummary } from '@elise/contracts';
import {
  DoorOpen,
  MoonStar,
  Refrigerator,
  ShowerHead,
  Sunrise,
  Toilet,
  type LucideIcon,
} from 'lucide-react-native';
import { dateLocale, t } from '../i18n';
import { clockTime, durationText } from './activity-view';

/** One of the six moments and places that say how the day goes. */
export type Landmark = {
  id: string;
  title: string;
  value: string;
  detail: string;
  icon: LucideIcon;
  available: boolean | null;
  roomId: string | null;
};

// Room names with their article, as they read inside a sentence ("is in the kitchen").
const ROOM_KINDS_WITH_ARTICLE = [
  'LIVING_ROOM',
  'KITCHEN',
  'BEDROOM',
  'BATHROOM',
  'TOILET',
  'ENTRANCE',
  'HALLWAY',
  'DINING_ROOM',
  'OFFICE',
  'LAUNDRY',
  'GARAGE',
  'GARDEN',
  'TERRACE',
] as const;

export function roomLabel(room: Pick<HomeSummary['rooms'][number], 'kind' | 'name'>) {
  const kind = ROOM_KINDS_WITH_ARTICLE.find((candidate) => candidate === room.kind);
  return kind
    ? t(`mobileWelcomePanel.roomWithArticle.${kind}`)
    : t('mobileWelcomePanel.roomWithArticle.named', { name: room.name });
}

export function presenceText(data: HomeSummary) {
  const resident = data.residentName || t('mobileWelcomePanel.theResident');
  if (
    data.entrance?.state === 'EXIT_LIKELY' &&
    data.presence.trackingState !== 'AMBIGUOUS' &&
    !data.presence.trackingDegraded
  )
    return t('mobileWelcomePanel.aDepartureFromTheHome');
  const latest = data.latestPresence
    ? data.rooms.find(({ id }) => id === data.latestPresence?.roomId)
    : null;
  if (latest) return t('mobileWelcomePanel.isIn', { resident, roomLabel: roomLabel(latest) });
  const currentRoom = data.rooms.find(
    ({ id }) => id === (data.presence.confirmedRoomId ?? data.presence.roomId),
  );
  if (data.presence.trackingState === 'CONFIRMED' && !data.presence.trackingDegraded && currentRoom)
    return t('mobileWelcomePanel.isIn', { resident, roomLabel: roomLabel(currentRoom) });
  if (data.presence.trackingState === 'IN_TRANSIT')
    return t('mobileWelcomePanel.appearsToBeMovingThrough', { resident });
  if (data.presence.trackingState === 'AMBIGUOUS' || data.presence.trackingDegraded)
    return t('mobileWelcomePanel.theLatestObservationsDoNot');
  if (currentRoom && data.presence.lastConfirmedAt) {
    const at = clockTime(data.presence.lastConfirmedAt, data.timezone);
    return t('mobileWelcomePanel.probablyInLastDetectedAt', {
      resident,
      room: roomLabel(currentRoom),
      at,
    });
  }
  return t('mobileWelcomePanel.thereIsNotEnoughInformation', { resident });
}

function roomIn(sequence: ActivitySequence, room: HomeSummary['rooms'][number]) {
  return sequence.roomIds.includes(room.id) || sequence.roomNames.includes(room.name);
}
export function dayNarrative(
  data: HomeSummary,
  current: ActivitySummary | undefined,
  previous: ActivitySummary | undefined,
) {
  const resident = data.residentName || t('mobileWelcomePanel.theResident');
  const sequences = [...(current?.sequences ?? [])].sort(
    (left, right) => Date.parse(left.startedAt) - Date.parse(right.startedAt),
  );
  const previousSequences = [...(previous?.sequences ?? [])].sort(
    (left, right) => Date.parse(left.startedAt) - Date.parse(right.startedAt),
  );
  const bedroom = data.rooms.find(({ kind }) => kind === 'BEDROOM');
  const living = data.rooms.find(({ kind }) => kind === 'LIVING_ROOM');
  const kitchen = data.rooms.find(
    ({ kind, name }) =>
      kind === 'KITCHEN' ||
      name.toLocaleLowerCase(dateLocale()).includes(t('mobileWelcomePanel.kitchen')),
  );
  const hour = (value: string) =>
    Number(
      new Intl.DateTimeFormat('en-GB', {
        hour: '2-digit',
        hourCycle: 'h23',
        timeZone: data.timezone,
      }).format(new Date(value)),
    );
  const natural = (value: string) => clockTime(value, data.timezone);
  const sentences: string[] = [];
  const lastPrevious = previousSequences.at(-1);
  const bedtime =
    bedroom &&
    lastPrevious &&
    roomIn(lastPrevious, bedroom) &&
    lastPrevious.roomNames.at(-1) === bedroom.name
      ? lastPrevious.endedAt
      : null;
  const wakeUp = sequences.find(
    ({ startedAt }) => hour(startedAt) >= 4 && hour(startedAt) < 12,
  )?.startedAt;
  if (bedtime && hour(bedtime) >= 18 && wakeUp)
    sentences.push(
      t('mobileWelcomePanel.bedtimeAndWakeUp', {
        resident,
        bedtime: natural(bedtime),
        wakeUp: natural(wakeUp),
      }),
    );
  else if (wakeUp)
    sentences.push(t('mobileWelcomePanel.wakeUp', { resident, wakeUp: natural(wakeUp) }));
  const livingSeconds = living
    ? (current?.dwellByRoom.find((item) => item.id === living.id || item.name === living.name)
        ?.totalSeconds ??
      sequences
        .filter((item) => roomIn(item, living))
        .reduce((sum, item) => sum + item.durationSeconds, 0))
    : 0;
  if (livingSeconds >= 120)
    sentences.push(
      t('mobileWelcomePanel.theySpentAboutInThe', { duration: durationText(livingSeconds) }),
    );
  const lunch = kitchen
    ? sequences.find(
        (sequence) =>
          hour(sequence.startedAt) >= 11 &&
          hour(sequence.startedAt) < 14 &&
          roomIn(sequence, kitchen),
      )
    : null;
  const afternoon = Boolean(
    living &&
    sequences.some(
      (sequence) =>
        hour(sequence.startedAt) >= 12 && hour(sequence.startedAt) < 20 && roomIn(sequence, living),
    ),
  );
  const fridge = data.cards.find(
    (card) =>
      card.kind === 'FRIDGE' &&
      card.observedToday &&
      card.lastObservedAt &&
      hour(card.lastObservedAt) >= 11 &&
      hour(card.lastObservedAt) < 14,
  );
  const lunchAt = lunch?.endedAt ?? fridge?.lastObservedAt;
  if (lunchAt)
    sentences.push(
      afternoon
        ? t('mobileWelcomePanel.lunchThenAfternoon', { at: natural(lunchAt) })
        : t('mobileWelcomePanel.lunch', { at: natural(lunchAt) }),
    );
  else if (afternoon) sentences.push(t('mobileWelcomePanel.theyThenSpentTheAfternoon'));
  if (!sentences.length) return t('mobileWelcomePanel.sDayIsStartingQuietly', { resident });
  return sentences.slice(0, 3).join(' ');
}

export function landmarks(data: HomeSummary): Landmark[] {
  const cards: Landmark[] = [];
  // The six daily landmarks always show, even before their sensor is set up,
  // so the caregiver sees what is still to configure.
  const unconfigured = (
    id: string,
    title: string,
    detail: string,
    icon: Landmark['icon'],
  ): Landmark => ({
    id,
    title,
    value: t('mobileWelcomePanel.setupRequired'),
    detail,
    icon,
    available: null,
    roomId: null,
  });
  const entranceRoom = data.roomSummaries.find(
    (candidate) => candidate.name === data.entrance?.roomName || candidate.kind === 'ENTRANCE',
  );
  const entry = entranceRoom?.sensors.find(({ capability }) => capability === 'contact');
  if (data.entrance)
    cards.push({
      id: 'main-entry',
      title: t('mobileWelcomePanel.frontDoor'),
      value: !entry?.available
        ? t('mobileWelcomePanel.unavailable')
        : entry.state === 'ACTIVE'
          ? t('mobileWelcomePanel.open')
          : entry.state === 'INACTIVE'
            ? t('mobileWelcomePanel.closed')
            : t('mobileWelcomePanel.unknownState'),
      detail: t('mobileWelcomePanel.currentState'),
      icon: DoorOpen,
      available: Boolean(entry?.available),
      roomId: entranceRoom?.roomId ?? null,
    });
  else
    cards.push(
      unconfigured(
        'main-entry',
        t('mobileWelcomePanel.frontDoor'),
        t('mobileWelcomePanel.assignTheEntranceContact'),
        DoorOpen,
      ),
    );
  const fridge = data.cards.find(({ kind }) => kind === 'FRIDGE');
  if (fridge) {
    const room = data.roomSummaries.find(({ name }) => name === fridge.label);
    cards.push({
      id: fridge.id,
      title: t('mobileWelcomePanel.refrigerator'),
      value: !fridge.available
        ? t('mobileWelcomePanel.unavailable')
        : fridge.state === 'ACTIVE'
          ? t('mobileWelcomePanel.open2')
          : fridge.state === 'INACTIVE'
            ? t('mobileWelcomePanel.closed2')
            : t('mobileWelcomePanel.unknownState'),
      detail: t('mobileWelcomePanel.openingsToday', { count: fridge.countToday }),
      icon: Refrigerator,
      available: fridge.available,
      roomId: room?.roomId ?? null,
    });
  } else {
    cards.push(
      unconfigured(
        'fridge',
        t('mobileWelcomePanel.refrigerator'),
        t('mobileWelcomePanel.assignTheFridgeContact'),
        Refrigerator,
      ),
    );
  }
  const toilet = data.cards.find(({ kind }) => kind === 'TOILET');
  if (toilet) {
    const room = data.roomSummaries.find(({ name }) => name === toilet.label);
    cards.push({
      id: toilet.id,
      title: t('mobileWelcomePanel.toilet'),
      value: !toilet.available
        ? t('mobileWelcomePanel.unavailable')
        : toilet.countToday
          ? t('mobileWelcomePanel.visitDetected')
          : t('mobileWelcomePanel.noVisit'),
      detail: t('mobileWelcomePanel.visitsToday', { count: toilet.countToday }),
      icon: Toilet,
      available: toilet.available,
      roomId: room?.roomId ?? null,
    });
  } else {
    cards.push(
      unconfigured(
        'toilet',
        t('mobileWelcomePanel.toilet'),
        t('mobileWelcomePanel.assignAToiletMotionSensor'),
        Toilet,
      ),
    );
  }
  const bathroom = data.roomSummaries.find(({ kind }) => kind === 'BATHROOM');
  if (bathroom) {
    const humidity = bathroom.sensors.find(({ capability }) => capability === 'humidity');
    const shower = bathroom.shower;
    const configured = Boolean(humidity);
    const unavailable = !humidity?.available || shower?.state === 'UNAVAILABLE';
    const status =
      shower?.state === 'IN_PROGRESS'
        ? t('mobileWelcomePanel.showerInProgress')
        : shower?.state === 'RISING'
          ? t('mobileWelcomePanel.humidityRising')
          : shower?.state === 'COMPLETED'
            ? t('mobileWelcomePanel.showerCompleted')
            : shower?.state === 'IDLE'
              ? t('mobileWelcomePanel.noShowerDetected')
              : t('mobileWelcomePanel.unavailable');
    const extra =
      shower?.durationMinutes != null
        ? `${shower.durationMinutes} min`
        : shower?.currentHumidity != null
          ? `${Math.round(shower.currentHumidity)} %`
          : t('mobileWelcomePanel.noRecentObservation');
    cards.push({
      id: `shower:${bathroom.roomId}`,
      title: t('mobileWelcomePanel.shower'),
      value: !configured
        ? t('mobileWelcomePanel.setupRequired')
        : unavailable
          ? t('mobileWelcomePanel.unavailable')
          : status,
      detail: !configured
        ? t('mobileWelcomePanel.assignAHumiditySensor')
        : `${extra}${shower?.updatedAt ? ` · ${clockTime(shower.updatedAt, data.timezone)}` : ''}`,
      icon: ShowerHead,
      available: configured ? !unavailable : null,
      roomId: bathroom.roomId,
    });
  } else {
    cards.push(
      unconfigured(
        'shower',
        t('mobileWelcomePanel.shower'),
        t('mobileWelcomePanel.assignAHumiditySensor'),
        ShowerHead,
      ),
    );
  }
  const bedroom = data.rooms.find(({ kind }) => kind === 'BEDROOM');
  const sleep = data.sleep;
  const roomId = sleep?.roomId ?? bedroom?.id ?? null;
  for (const kind of ['bedtime', 'wake-up'] as const) {
    const configured = Boolean(sleep?.configured);
    const value = kind === 'bedtime' ? sleep?.bedtimeAt : sleep?.wakeAt;
    cards.push({
      id: kind,
      title:
        kind === 'bedtime'
          ? t('mobileWelcomePanel.yesterdaySBedtime')
          : t('mobileWelcomePanel.todaySWakeUp'),
      value: !configured
        ? t('mobileWelcomePanel.setupRequired')
        : value
          ? clockTime(value, data.timezone)
          : t('mobileWelcomePanel.awaitingObservation'),
      detail: !configured
        ? t('mobileWelcomePanel.assignTheBedContact')
        : !sleep?.available
          ? t('mobileWelcomePanel.sensorUnavailable')
          : value
            ? kind === 'bedtime'
              ? t('mobileWelcomePanel.bedtimeObservedLastNight')
              : t('mobileWelcomePanel.wakeUpObservedToday')
            : kind === 'bedtime'
              ? t('mobileWelcomePanel.noBedtimeNoticedLastNight')
              : t('mobileWelcomePanel.noWakeUpNoticedToday'),
      icon: kind === 'bedtime' ? MoonStar : Sunrise,
      available: configured ? Boolean(sleep?.available) : null,
      roomId,
    });
  }
  return cards;
}
