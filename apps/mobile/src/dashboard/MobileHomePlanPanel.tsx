import {
  ROOM_SENSOR_CATEGORIES,
  deviceSupportsCategory,
  homeSetupFromPlan,
  isBedOccupancySensorModel,
  visibleRoomCategories,
  type HomePlan,
  type RoomSensorCategory,
  type SensorDevice,
} from '@elise/contracts';
import type { Home } from 'lucide-react-native';
import {
  Activity,
  ArrowLeft,
  BedDouble,
  Bell,
  Camera,
  ChartNoAxesCombined,
  ChevronRight,
  DoorOpen,
  Droplets,
  Flame,
  Lightbulb,
  ShieldAlert,
  Sun,
  Thermometer,
  UserRound,
  Wind,
} from 'lucide-react-native';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import image3RDS17BZ from '../../assets/sensor-products/3RDS17BZ.png';
import image3RMS16BZ from '../../assets/sensor-products/3RMS16BZ.png';
import image3RPL01084Z from '../../assets/sensor-products/3RPL01084Z.png';
import image3RSB22BZ from '../../assets/sensor-products/3RSB22BZ.png';
import image3RSPE01044BZ from '../../assets/sensor-products/3RSPE01044BZ.png';
import image3RTHS0224Z from '../../assets/sensor-products/3RTHS0224Z.png';
import image3RWS18BZ from '../../assets/sensor-products/3RWS18BZ.png';
import imageFL230C from '../../assets/sensor-products/FL_230_C.png';
import imageHS2FDE from '../../assets/sensor-products/HS2FD-E.png';
import imageHS1SAE from '../../assets/sensor-products/HS1SA-E.png';
import imageSDC4100 from '../../assets/sensor-products/SDC-4-1-00.png';
import imageSDO4100 from '../../assets/sensor-products/SDO-4-1-00.png';
import imageSEM4100 from '../../assets/sensor-products/SEM-4-1-00.png';
import imageSNZB02P from '../../assets/sensor-products/SNZB-02P.png';
import imageSTPH4100 from '../../assets/sensor-products/STPH-4-1-00.png';
import imageTuyaBedPressure from '../../assets/sensor-products/TS0601_bed_presence_sensor.png';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import type { ImageSourcePropType } from 'react-native';
import type { CameraItem } from '../api';
import { roomKindLabel, roomLinksText } from '../home/home-text';
import { roomIcon } from '../home/room-icons';
import { dateLocale, t } from '../i18n';
import { lightReading } from '../sensors/texts';
import { PrimaryButton, SecondaryButton } from '../sensors/ui';
import { colors, radius, shadows } from '../theme';
import { Text } from '../ui/Text';

type IconComponent = typeof Home;

const categoryIcons: Record<RoomSensorCategory, IconComponent> = {
  temperature: Thermometer,
  humidity: Droplets,
  shower: Droplets,
  motion: Activity,
  presence: UserRound,
  fall_detection: ShieldAlert,
  button: Bell,
  contact: DoorOpen,
  bed: BedDouble,
  water_leak: Droplets,
  smoke: Flame,
  carbon_monoxide: Wind,
  air_quality: Wind,
  illuminance: Sun,
  camera: Camera,
  light: Lightbulb,
};

const sensorPhotoModels = [
  {
    brand: 'THIRDREALITY',
    model: '3RPL01084Z',
    aliases: ['SMARTPRESENCESENSORR3', 'MULTIFUNCTIONSMARTPRESENCESENSORR3'],
  },
  { brand: 'THIRDREALITY', model: '3RDS17BZ', aliases: ['DOORSENSOR'] },
  { brand: 'THIRDREALITY', model: '3RMS16BZ', aliases: ['WIRELESSMOTIONSENSOR'] },
  { brand: 'THIRDREALITY', model: '3RTHS0224Z', aliases: ['TEMPERATUREANDHUMIDITYSENSORLITE'] },
  { brand: 'THIRDREALITY', model: '3RWS18BZ', aliases: [] },
  { brand: 'THIRDREALITY', model: '3RSPE01044BZ', aliases: [] },
  { brand: 'THIRDREALITY', model: '3RSB22BZ', aliases: [] },
  { brand: 'INNR', model: 'FL_230_C', aliases: [] },
  { brand: 'HEIMAN', model: 'HS2FD-EF1-3.0', aliases: [] },
  { brand: 'HEIMAN', model: 'HS1SA-E', aliases: [] },
  { brand: 'SONOFF', model: 'SNZB-02P', aliases: [] },
  { brand: 'NODON', model: 'SDO-4-1-00', aliases: [] },
  { brand: 'NODON', model: 'STPH-4-1-00', aliases: [] },
  { brand: 'NODON', model: 'SDC-4-1-00', aliases: [] },
  { brand: 'NODON', model: 'SEM-4-1-00', aliases: [] },
  {
    brand: 'TUYA',
    model: 'TS0601_bed_presence_sensor',
    aliases: ['PRESSURESENSINGSTRAPBEDOCCUPANCYSENSOR', 'TZE200SEQ9CM6U'],
  },
];

const sensorPhotoAssets: Record<string, ImageSourcePropType> = {
  '3RPL01084Z': image3RPL01084Z,
  '3RDS17BZ': image3RDS17BZ,
  '3RMS16BZ': image3RMS16BZ,
  '3RTHS0224Z': image3RTHS0224Z,
  '3RWS18BZ': image3RWS18BZ,
  '3RSPE01044BZ': image3RSPE01044BZ,
  '3RSB22BZ': image3RSB22BZ,
  FL_230_C: imageFL230C,
  'HS2FD-EF1-3.0': imageHS2FDE,
  'HS1SA-E': imageHS1SAE,
  'SNZB-02P': imageSNZB02P,
  'SDO-4-1-00': imageSDO4100,
  'STPH-4-1-00': imageSTPH4100,
  'SDC-4-1-00': imageSDC4100,
  'SEM-4-1-00': imageSEM4100,
  TS0601_bed_presence_sensor: imageTuyaBedPressure,
};

function sensorDevicePhotoModel(device: SensorDevice) {
  const normalize = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const manufacturer = normalize(device.manufacturer ?? '');
  const model = device.model?.trim() ?? '';
  const normalizedModel = normalize(model);
  if (!normalizedModel) return null;
  if (isBedOccupancySensorModel(model)) return 'TS0601_bed_presence_sensor';
  const product = sensorPhotoModels.find((candidate) => {
    const candidateBrand = normalize(candidate.brand);
    const brandMatches =
      !manufacturer ||
      candidateBrand === manufacturer ||
      manufacturer.includes(candidateBrand) ||
      candidateBrand.includes(manufacturer);
    const expected = normalize(candidate.model);
    const modelMatches =
      normalizedModel === expected ||
      normalizedModel.includes(expected) ||
      expected.includes(normalizedModel);
    return (
      modelMatches ||
      (brandMatches && candidate.aliases.some((alias) => normalizedModel.includes(alias)))
    );
  });
  const sonoffTemperatureSensor =
    manufacturer === 'SONOFF' &&
    ['SNZB02P', 'TEMPERATUREANDHUMIDITYSENSOR'].includes(normalizedModel) &&
    device.capabilities.some(({ capability }) => capability === 'temperature') &&
    device.capabilities.some(({ capability }) => capability === 'humidity');
  const imageModel = product?.model ?? (sonoffTemperatureSensor ? 'SNZB-02P' : null);
  return imageModel;
}

function sensorDevicePhotoUrl(device: SensorDevice, imageBaseUrl: string) {
  const imageModel = sensorDevicePhotoModel(device);
  if (!imageModel) return null;
  try {
    return new URL(`/sensor-products/${imageModel}.png`, imageBaseUrl).toString();
  } catch {
    return null;
  }
}

function placementMatchesDevice(placement: HomePlan['placements'][number], device: SensorDevice) {
  return placement.equipmentRefKind === 'DEVICE'
    ? placement.equipmentId === device.id
    : device.capabilities.some(({ sensorId }) => sensorId === placement.equipmentId);
}

function roomDevices(plan: HomePlan, roomId: string, devices: SensorDevice[]) {
  const placements = plan.placements.filter(
    (placement) => placement.roomId === roomId && placement.kind === 'SENSOR',
  );
  const stairPlacements = plan.placements.filter(
    (placement) => placement.kind === 'SENSOR' && placement.targetType === 'STAIR',
  );
  return devices.filter(
    (device) =>
      !stairPlacements.some((placement) => placementMatchesDevice(placement, device)) &&
      (device.room?.id === roomId ||
        (!device.room &&
          placements.some((placement) => placementMatchesDevice(placement, device)))),
  );
}

export function roomSensorCount(plan: HomePlan, roomId: string, devices: SensorDevice[]) {
  const placements = plan.placements.filter(
    (placement) =>
      placement.roomId === roomId &&
      placement.kind === 'SENSOR' &&
      placement.targetType !== 'STAIR',
  );
  const stairPlacements = plan.placements.filter(
    (placement) => placement.kind === 'SENSOR' && placement.targetType === 'STAIR',
  );
  return devices.filter(
    (device) =>
      !stairPlacements.some((placement) => placementMatchesDevice(placement, device)) &&
      (device.room?.id === roomId ||
        placements.some((placement) => placementMatchesDevice(placement, device))),
  ).length;
}

function devicesForCategory(
  plan: HomePlan,
  roomId: string,
  devices: SensorDevice[],
  category: RoomSensorCategory,
) {
  const assigned = roomDevices(plan, roomId, devices);
  return assigned.filter((device) => deviceSupportsCategory(device, category));
}

function sensorCountForStair(plan: HomePlan, stairId: string, devices: SensorDevice[]) {
  const placements = plan.placements.filter(
    (placement) =>
      placement.kind === 'SENSOR' &&
      placement.targetType === 'STAIR' &&
      placement.targetId === stairId,
  );
  return devices.filter((device) =>
    placements.some((placement) => placementMatchesDevice(placement, device)),
  ).length;
}

function mainEntranceDevices(plan: HomePlan, roomId: string, devices: SensorDevice[]) {
  const opening = plan.levels
    .flatMap(({ openings }) => openings)
    .find(({ isMainEntrance, roomIds }) => isMainEntrance && roomIds.includes(roomId));
  const placements = plan.placements.filter(
    (placement) =>
      placement.kind === 'SENSOR' &&
      placement.roomId === roomId &&
      ((opening && placement.targetType === 'OPENING' && placement.targetId === opening.id) ||
        (placement.capabilityBindings ?? []).some(({ role }) => role === 'MAIN_ENTRANCE')),
  );
  return devices.filter(
    (device) =>
      deviceSupportsCategory(device, 'contact') &&
      placements.some((placement) => placementMatchesDevice(placement, device)),
  );
}

function deviceStatus(device: SensorDevice) {
  const primary = device.capabilities.filter(({ primary }) => primary);
  const capabilities = primary.length ? primary : device.capabilities;
  const statuses = capabilities.map(({ status }) => status);
  if (!device.enabled || !statuses.length || statuses.every((status) => status === 'OFFLINE'))
    return t('mobileHomePlanPanel.offline');
  if (statuses.some((status) => ['DEGRADED', 'OFFLINE', 'UNKNOWN'].includes(status)))
    return t('mobileHomePlanPanel.needsChecking');
  return t('mobileHomePlanPanel.online');
}

function deviceReading(device: SensorDevice, category: RoomSensorCategory) {
  const matchesCategory = (capability: string) =>
    category === 'presence'
      ? ['person_presence', 'occupancy'].includes(capability)
      : category === 'motion'
        ? ['motion', 'occupancy'].includes(capability)
        : category === 'contact' || category === 'bed'
          ? category === 'bed'
            ? ['contact', 'dry_contact'].includes(capability) ||
              (capability === 'occupancy' && isBedOccupancySensorModel(device.model))
            : ['contact', 'dry_contact'].includes(capability)
          : category === 'air_quality'
            ? ['co2', 'pm25', 'voc', 'total_volatile_organic_compounds', 'air_quality'].includes(
                capability,
              )
            : category === 'shower'
              ? capability === 'humidity'
              : capability === category;
  const capability = device.capabilities.find(
    (item) => matchesCategory(item.capability) && item.value !== null,
  );
  if (!capability?.value) return deviceStatus(device);
  const value = capability.value;
  if (typeof value.value === 'number') {
    const number = new Intl.NumberFormat(dateLocale(), {
      maximumFractionDigits: 1,
    }).format(value.value);
    return `${number}${capability.unit ? ` ${capability.unit}` : ''}`;
  }
  const active =
    typeof value.open === 'boolean'
      ? value.open
      : typeof value.active === 'boolean'
        ? value.active
        : typeof value.value === 'boolean'
          ? value.value
          : undefined;
  if (active !== undefined) {
    if (category === 'contact')
      return active ? t('mobileHomePlanPanel.open') : t('mobileHomePlanPanel.closed');
    if (category === 'bed' && capability.capability === 'occupancy')
      return active ? t('mobileHomePlanPanel.occupied') : t('mobileHomePlanPanel.unoccupied');
    if (category === 'light') return lightReading(value) ?? deviceStatus(device);
    return active ? t('mobileHomePlanPanel.detected') : '—';
  }
  return deviceStatus(device);
}

function deviceLastSeen(device: SensorDevice) {
  const lastSeenAt =
    device.capabilities.find(({ value }) => value !== null)?.lastSeenAt ??
    device.capabilities.find(({ lastSeenAt: seenAt }) => seenAt)?.lastSeenAt ??
    device.lastSeenAt;
  if (!lastSeenAt) return null;
  const date = new Date(lastSeenAt);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString(dateLocale(), {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function MobileHomePlanPanel({
  plan,
  sensorDevices,
  cameras,
  imageBaseUrl,
  loading,
  error,
  onRefresh,
  onRoomDetailChange,
  onAddSensor,
  onManageRooms,
  onEditRoom,
}: {
  plan?: HomePlan;
  sensorDevices?: SensorDevice[];
  cameras: CameraItem[];
  imageBaseUrl: string;
  loading: boolean;
  error: boolean;
  onRefresh: () => void;
  onRoomDetailChange: (isOpen: boolean) => void;
  /** Starts the guided add-a-sensor flow (for a room when given); absent when not allowed. */
  onAddSensor?: ((roomId?: string) => void) | undefined;
  /** Rooms, floors and what communicates with what; absent when not allowed. */
  onManageRooms?: (() => void) | undefined;
  onEditRoom?: ((roomId: string) => void) | undefined;
}) {
  const devices = sensorDevices ?? [];
  const sortedLevels = useMemo(
    () => [...(plan?.levels ?? [])].sort((a, b) => a.order - b.order),
    [plan?.levels],
  );
  const setup = useMemo(() => (plan ? homeSetupFromPlan(plan) : null), [plan]);
  const [levelId, setLevelId] = useState<string | null>(null);
  const [stairsChosen, setStairsChosen] = useState(false);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [category, setCategory] = useState<RoomSensorCategory | null>(null);
  const floor = sortedLevels.find(({ id }) => id === levelId) ?? sortedLevels[0];
  const selectedRoom = plan?.levels.flatMap(({ rooms }) => rooms).find(({ id }) => id === roomId);
  const roomFloor = plan?.levels.find(({ rooms }) => rooms.some(({ id }) => id === roomId));

  useEffect(() => {
    if (!sortedLevels.length) return;
    if (!sortedLevels.some(({ id }) => id === levelId)) setLevelId(sortedLevels[0].id);
    if (roomId && !plan?.levels.some(({ rooms }) => rooms.some(({ id }) => id === roomId))) {
      setRoomId(null);
      setCategory(null);
      onRoomDetailChange(false);
    }
  }, [levelId, onRoomDetailChange, plan, roomId, sortedLevels]);

  const openRoom = (nextRoomId: string) => {
    setRoomId(nextRoomId);
    setCategory(null);
    onRoomDetailChange(true);
  };
  const closeRoom = () => {
    setRoomId(null);
    setCategory(null);
    onRoomDetailChange(false);
  };

  if (loading && !plan) {
    return (
      <View style={styles.message}>
        <ActivityIndicator color={colors.navy} />
        <Text style={styles.messageText}>{t('mobileHomePlanPanel.loadingFloors')}</Text>
      </View>
    );
  }
  if (error && !plan) {
    return (
      <View style={styles.message}>
        <Text style={styles.messageText}>
          {t('mobileHomePlanPanel.homeInformationIsUnavailable')}
        </Text>
        <Pressable accessibilityRole="button" onPress={onRefresh} style={styles.retryButton}>
          <Text style={styles.retryText}>{t('mobileHomePlanPanel.tryAgain')}</Text>
        </Pressable>
      </View>
    );
  }
  if (!plan || !setup || !sortedLevels.length) {
    return (
      <View style={styles.message}>
        <Text style={styles.messageText}>{t('mobileHomePlanPanel.noFloorsHaveBeenAdded')}</Text>
      </View>
    );
  }

  if (selectedRoom && roomFloor) {
    const roomCameras = cameras.filter(({ room }) => room?.id === selectedRoom.id);
    const visibleCategories = visibleRoomCategories(
      selectedRoom.kind,
      selectedRoom.sensorPreferences,
      ROOM_SENSOR_CATEGORIES.filter(({ id }) =>
        id === 'camera'
          ? roomCameras.length > 0
          : devicesForCategory(plan, selectedRoom.id, devices, id).length > 0,
      ).map(({ id }) => id),
    );
    const entranceDevices = mainEntranceDevices(plan, selectedRoom.id, devices);
    const configuredCategories = visibleCategories.filter((id) =>
      id === 'camera'
        ? roomCameras.length > 0
        : devicesForCategory(plan, selectedRoom.id, devices, id).length > 0,
    );
    const selectedDefinition = category
      ? ROOM_SENSOR_CATEGORIES.find(({ id }) => id === category)
      : undefined;

    if (category && selectedDefinition) {
      const categoryDevices = devicesForCategory(plan, selectedRoom.id, devices, category);
      const categoryCameras = category === 'camera' ? roomCameras : [];
      return (
        <View style={styles.page}>
          <BackButton
            label={t('mobileHomePlanPanel.backToRoomSensors')}
            onPress={() => setCategory(null)}
          />
          <View style={styles.heading}>
            <Text accessibilityRole="header" style={styles.title}>
              {t(`sensorCategories.${selectedDefinition.id}.label`)}
            </Text>
            <Text style={styles.lead}>
              {selectedRoom.name} · {t(`sensorCategories.${selectedDefinition.id}.description`)}
            </Text>
          </View>
          {categoryCameras.length ? (
            <View style={styles.list}>
              {categoryCameras.map((camera, index) => {
                const online = camera.status === 'ONLINE';
                return (
                  <View key={camera.id} style={[styles.row, index > 0 && styles.divided]}>
                    <Camera size={22} color={colors.ink2} strokeWidth={1.8} />
                    <View style={styles.copy}>
                      <Text style={styles.name}>{camera.name}</Text>
                      <Text style={styles.detail}>{camera.provider}</Text>
                    </View>
                    <Status
                      color={online ? colors.okMid : colors.amber}
                      label={
                        online
                          ? t('mobileHomePlanPanel.online')
                          : t('mobileHomePlanPanel.needsChecking')
                      }
                    />
                  </View>
                );
              })}
            </View>
          ) : categoryDevices.length ? (
            categoryDevices.map((device) => (
              <DeviceCard
                key={device.id}
                device={device}
                category={category}
                imageBaseUrl={imageBaseUrl}
              />
            ))
          ) : (
            <View style={styles.message}>
              <Text style={styles.messageText}>
                {sensorDevices
                  ? t('mobileHomePlanPanel.noSensorIsAssignedTo')
                  : t('mobileHomePlanPanel.sensorsAreLoading')}
              </Text>
            </View>
          )}
        </View>
      );
    }

    const links = roomLinksText(setup, selectedRoom.id);
    const kind = roomKindLabel(selectedRoom.kind);
    const rows = [
      ...(entranceDevices.length
        ? [
            {
              id: 'main-entrance',
              label: t('mobileHomePlanPanel.mainEntrance'),
              detail: t('mobileHomePlanPanel.theDoorLeadingOutside'),
              count: entranceDevices.length,
              icon: DoorOpen,
              open: 'contact' as const,
            },
          ]
        : []),
      ...configuredCategories.map((id) => {
        const items = id === 'camera' ? roomCameras : [];
        const found =
          id === 'camera' ? items : devicesForCategory(plan, selectedRoom.id, devices, id);
        return {
          id,
          label: t(`sensorCategories.${id}.label`),
          detail:
            found.length === 1 && found[0]
              ? found[0].name
              : t(`sensorCategories.${id}.description`),
          count: found.length,
          icon: categoryIcons[id],
          open: id,
        };
      }),
    ];
    return (
      <View style={styles.page}>
        <BackButton label={t('mobileHomePlanPanel.backToHome')} onPress={closeRoom} />
        <View style={styles.heading}>
          <Text accessibilityRole="header" style={styles.title}>
            {selectedRoom.name}
          </Text>
          <Text style={styles.lead}>
            {[
              selectedRoom.name.startsWith(kind) ? '' : kind,
              sortedLevels.length > 1 ? roomFloor.name : '',
              sensorDevices
                ? t('mobileHomePlanPanel.sensorsAssigned', {
                    count: roomSensorCount(plan, selectedRoom.id, devices),
                  })
                : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>
          {links ? <Text style={styles.lead}>{links}</Text> : null}
        </View>
        {onAddSensor || onEditRoom ? (
          <View style={styles.actions}>
            {onAddSensor ? (
              <PrimaryButton
                label={t('mobileSensors.addToThisRoom')}
                onPress={() => onAddSensor(selectedRoom.id)}
              />
            ) : null}
            {onEditRoom ? (
              <SecondaryButton
                label={t('homeConfig.room.edit')}
                onPress={() => onEditRoom(selectedRoom.id)}
              />
            ) : null}
          </View>
        ) : null}
        <SectionHeading title={t('mobileHomePlanPanel.roomSensors')} />
        {rows.length ? (
          <View style={styles.list}>
            {rows.map((row, index) => (
              <Row
                key={row.id}
                icon={row.icon}
                name={row.label}
                detail={row.detail}
                side={sensorDevices ? String(row.count) : '—'}
                sideLabel={t('mobileHomePlanPanel.sensorCount', { count: row.count })}
                divided={index > 0}
                onPress={() => setCategory(row.open)}
              />
            ))}
          </View>
        ) : (
          <View style={styles.message}>
            {sensorDevices ? null : <ActivityIndicator color={colors.navy} />}
            <Text style={styles.messageText}>
              {sensorDevices
                ? t('mobileHomePlanPanel.noSensorsAreConfiguredFor')
                : t('mobileHomePlanPanel.loadingSensors')}
            </Text>
          </View>
        )}
      </View>
    );
  }

  const stairs = sortedLevels.flatMap((level) => level.stairs);
  const showStairs = stairsChosen && stairs.length > 0;
  const roomById = new Map(
    plan.levels.flatMap(({ rooms }) => rooms).map((room) => [room.id, room] as const),
  );
  const levelById = new Map(plan.levels.map((level) => [level.id, level] as const));
  const visibleRooms = floor?.rooms ?? [];
  const places = [
    ...sortedLevels.map((level) => ({
      id: level.id,
      label: level.name,
      selected: !showStairs && floor?.id === level.id,
      open: () => {
        setStairsChosen(false);
        setLevelId(level.id);
      },
    })),
    ...(stairs.length
      ? [
          {
            id: 'stairs',
            label: t('mobileHomePlanPanel.stairs'),
            selected: showStairs,
            open: () => setStairsChosen(true),
          },
        ]
      : []),
  ];

  return (
    <View style={styles.page}>
      {onAddSensor ? (
        <PrimaryButton label={t('mobileSensors.addASensor')} onPress={() => onAddSensor()} />
      ) : null}
      <SectionHeading
        title={
          showStairs
            ? t('mobileHomePlanPanel.stairsInThisHome')
            : t('mobileHomePlanPanel.roomByRoom')
        }
        action={
          onManageRooms ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('homeConfig.manage.open')}
              hitSlop={8}
              onPress={onManageRooms}
              style={({ pressed }) => [styles.headingAction, pressed && styles.dimmed]}
            >
              <Text style={styles.headingActionText}>{t('homeConfig.manage.open')}</Text>
            </Pressable>
          ) : (
            <Text style={styles.count}>
              {showStairs
                ? t('mobileHomePlanPanel.stairCount', { count: stairs.length })
                : t('mobileHomePlanPanel.roomCount', { count: visibleRooms.length })}
            </Text>
          )
        }
      />
      {places.length > 1 ? (
        <ScrollView
          horizontal
          accessibilityLabel={t('mobileHomePlanPanel.homeLevels')}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.places}
        >
          <View style={styles.track}>
            {places.map((place) => (
              <Pressable
                key={place.id}
                accessibilityRole="button"
                accessibilityState={{ selected: place.selected }}
                onPress={place.open}
                style={[styles.place, place.selected && styles.placeSelected]}
              >
                <Text style={[styles.placeText, place.selected && styles.placeTextSelected]}>
                  {place.label}
                </Text>
              </Pressable>
            ))}
          </View>
        </ScrollView>
      ) : null}
      {showStairs ? (
        <View style={styles.list}>
          {stairs.map((stair, index) => {
            const count = sensorDevices ? sensorCountForStair(plan, stair.id, devices) : null;
            return (
              <Row
                key={stair.id}
                icon={ChartNoAxesCombined}
                name={`${roomById.get(stair.fromRoomId)?.name ?? '—'} ↔ ${roomById.get(stair.toRoomId)?.name ?? '—'}`}
                detail={`${levelById.get(stair.fromFloorId)?.name ?? '—'} → ${levelById.get(stair.toFloorId)?.name ?? '—'}`}
                more={`${count ?? '—'} ${t('mobileHomePlanPanel.sensorsMotionAndPresence')}`}
                divided={index > 0}
              />
            );
          })}
        </View>
      ) : visibleRooms.length ? (
        <View style={styles.list}>
          {visibleRooms.map((room, index) => {
            const kind = roomKindLabel(room.kind);
            const sensors = sensorDevices
              ? t('mobileHomePlanPanel.sensorCount', {
                  count: roomSensorCount(plan, room.id, devices),
                })
              : `— ${t('mobileHomePlanPanel.sensors')}`;
            return (
              <Row
                key={room.id}
                icon={roomIcon(room)}
                name={room.name}
                detail={room.name.startsWith(kind) ? sensors : `${kind} · ${sensors}`}
                divided={index > 0}
                onPress={() => openRoom(room.id)}
              />
            );
          })}
        </View>
      ) : (
        <View style={styles.message}>
          <Text style={styles.messageText}>{t('mobileHomePlanPanel.noRoomsAreListedOn')}</Text>
        </View>
      )}
    </View>
  );
}

function BackButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.back, pressed && styles.dimmed]}
    >
      <ArrowLeft size={19} color={colors.blue} strokeWidth={2} />
      <Text style={styles.backText}>{label}</Text>
    </Pressable>
  );
}

function SectionHeading({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <View style={styles.sectionHeading}>
      <Text accessibilityRole="header" style={styles.section}>
        {title}
      </Text>
      {action}
    </View>
  );
}

function Row({
  icon: Icon,
  name,
  detail,
  more,
  side,
  sideLabel,
  divided,
  onPress,
}: {
  icon: IconComponent;
  name: string;
  detail: string;
  more?: string;
  side?: string;
  /** What `side` means, for a screen reader. */
  sideLabel?: string;
  divided: boolean;
  onPress?: () => void;
}) {
  const content = (
    <>
      <Icon size={22} color={colors.ink2} strokeWidth={1.8} />
      <View style={styles.copy}>
        <Text style={styles.name}>{name}</Text>
        <Text style={styles.detail}>{detail}</Text>
        {more ? <Text style={styles.detail}>{more}</Text> : null}
      </View>
      {side ? <Text style={styles.side}>{side}</Text> : null}
      {onPress ? <ChevronRight size={18} color={colors.ink4} /> : null}
    </>
  );
  return onPress ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[name, detail, sideLabel].filter(Boolean).join('. ')}
      onPress={onPress}
      style={({ pressed }) => [styles.row, divided && styles.divided, pressed && styles.pressed]}
    >
      {content}
    </Pressable>
  ) : (
    <View style={[styles.row, divided && styles.divided]}>{content}</View>
  );
}

function Status({ color, label }: { color: string; label: string }) {
  return (
    <View style={styles.status}>
      <View style={[styles.statusDot, { backgroundColor: color }]} />
      <Text style={styles.statusText}>{label}</Text>
    </View>
  );
}

function DeviceCard({
  device,
  category,
  imageBaseUrl,
}: {
  device: SensorDevice;
  category: RoomSensorCategory;
  imageBaseUrl: string;
}) {
  const status = deviceStatus(device);
  const lastSeen = deviceLastSeen(device);
  const facts = [
    device.placementNote
      ? { label: t('mobileHomePlanPanel.placement'), value: device.placementNote }
      : null,
    device.batteryPercent !== null
      ? { label: t('mobileHomePlanPanel.battery'), value: `${device.batteryPercent} %` }
      : null,
    lastSeen ? { label: t('mobileHomePlanPanel.lastSignal'), value: lastSeen } : null,
  ].filter((fact) => fact !== null);
  return (
    <View style={styles.device}>
      <View style={styles.deviceHero}>
        <DevicePhoto device={device} imageBaseUrl={imageBaseUrl} />
        <View style={styles.copy}>
          <Text style={styles.name}>{device.name}</Text>
          <Text style={styles.detail}>
            {[device.manufacturer, device.model].filter(Boolean).join(' · ') ||
              t('mobileHomePlanPanel.modelNotReported')}
          </Text>
          <Status
            color={
              status === t('mobileHomePlanPanel.online')
                ? colors.okMid
                : status === t('mobileHomePlanPanel.needsChecking')
                  ? colors.amber
                  : colors.alert
            }
            label={status}
          />
        </View>
      </View>
      <View style={styles.reading}>
        <Text style={styles.factLabel}>{t(`sensorCategories.${category}.label`)}</Text>
        <Text style={styles.readingValue}>{deviceReading(device, category)}</Text>
      </View>
      {facts.map((fact) => (
        <View key={fact.label} style={styles.fact}>
          <Text style={styles.factLabel}>{fact.label}</Text>
          <Text style={styles.factValue}>{fact.value}</Text>
        </View>
      ))}
    </View>
  );
}

function DevicePhoto({ device, imageBaseUrl }: { device: SensorDevice; imageBaseUrl: string }) {
  const photoModel = sensorDevicePhotoModel(device);
  const localPhoto = photoModel ? sensorPhotoAssets[photoModel] : undefined;
  const remotePhoto = sensorDevicePhotoUrl(device, imageBaseUrl);
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [photoModel, remotePhoto]);
  const photo = failed ? null : (localPhoto ?? (remotePhoto ? { uri: remotePhoto } : null));
  return (
    <View style={styles.photoFrame}>
      {photo ? (
        <Image
          accessibilityLabel={`${device.manufacturer ?? ''} ${device.model ?? device.name}`.trim()}
          source={photo}
          resizeMode="contain"
          onError={() => setFailed(true)}
          style={styles.photo}
        />
      ) : (
        <Text style={styles.photoFallback}>
          {(device.manufacturer?.slice(0, 2) ?? device.name.slice(0, 2)).toUpperCase()}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { gap: 16 },
  dimmed: { opacity: 0.6 },
  back: {
    alignSelf: 'flex-start',
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingRight: 8,
  },
  backText: { color: colors.blue, fontSize: 16, fontWeight: '600' },
  heading: { gap: 6 },
  title: { color: colors.ink, fontSize: 28, lineHeight: 34, fontWeight: '600' },
  lead: { color: colors.ink2, fontSize: 16, lineHeight: 23 },
  actions: { gap: 10 },
  sectionHeading: {
    minHeight: 44,
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  section: { flexShrink: 1, color: colors.ink, fontSize: 20, lineHeight: 26, fontWeight: '600' },
  headingAction: { minHeight: 44, justifyContent: 'center' },
  headingActionText: { color: colors.blue, fontSize: 16, fontWeight: '600' },
  count: { color: colors.ink3, fontSize: 15, fontWeight: '500' },
  places: { flexGrow: 1 },
  track: {
    flexGrow: 1,
    flexDirection: 'row',
    padding: 3,
    borderRadius: radius.control,
    backgroundColor: colors.fill2,
  },
  place: {
    flexGrow: 1,
    minHeight: 44,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.m,
  },
  placeSelected: { backgroundColor: colors.surface, ...shadows.card },
  placeText: { color: colors.ink3, fontSize: 15, fontWeight: '500' },
  placeTextSelected: { color: colors.ink, fontWeight: '600' },
  list: { borderRadius: radius.card, backgroundColor: colors.surface, overflow: 'hidden' },
  row: {
    minHeight: 68,
    paddingHorizontal: 16,
    paddingVertical: 13,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  divided: { borderTopWidth: 1, borderColor: colors.line },
  pressed: { backgroundColor: colors.fill },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  name: { color: colors.ink, fontSize: 16, lineHeight: 22, fontWeight: '600' },
  detail: { color: colors.ink3, fontSize: 14, lineHeight: 20 },
  side: { color: colors.ink3, fontSize: 15, fontWeight: '500' },
  status: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  statusText: { color: colors.ink2, fontSize: 14, lineHeight: 20, fontWeight: '500' },
  message: {
    minHeight: 92,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    padding: 20,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
  },
  messageText: { color: colors.ink2, fontSize: 16, lineHeight: 23, textAlign: 'center' },
  retryButton: {
    minHeight: 46,
    paddingHorizontal: 20,
    justifyContent: 'center',
    borderRadius: radius.control,
    backgroundColor: colors.navy,
  },
  retryText: { color: colors.onDark, fontSize: 16, fontWeight: '600' },
  device: {
    paddingHorizontal: 16,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
  },
  deviceHero: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingVertical: 16 },
  photoFrame: {
    width: 84,
    height: 84,
    padding: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.control,
    backgroundColor: colors.fill,
  },
  photo: { width: '100%', height: '100%' },
  photoFallback: { color: colors.ink3, fontSize: 16, fontWeight: '600' },
  reading: {
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    borderTopWidth: 1,
    borderColor: colors.line,
  },
  readingValue: {
    flexShrink: 1,
    color: colors.ink,
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '600',
    textAlign: 'right',
  },
  fact: {
    paddingVertical: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 16,
    borderTopWidth: 1,
    borderColor: colors.line,
  },
  factLabel: { color: colors.ink3, fontSize: 15, lineHeight: 21 },
  factValue: {
    flex: 1,
    color: colors.ink,
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '500',
    textAlign: 'right',
  },
});
