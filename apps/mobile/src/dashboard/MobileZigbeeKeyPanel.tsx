import {
  ZIGBEE_NETWORK_SEARCH_SECONDS,
  parseZigbeeNetworkAddress,
  zigbeeCandidateTitle,
  zigbeeErrorKey,
  zigbeeHeadline,
  zigbeeInstallRequest,
  zigbeeKnownNotes,
  zigbeeNeedsChoice,
  zigbeeOtherKeys,
  zigbeeRecentResult,
  zigbeeSearch,
  zigbeeSearchNotice,
  zigbeeServiceState,
  zigbeeStatusSchema,
  type ZigbeeCandidate,
  type ZigbeeCurrent,
  type ZigbeeInstall,
  type ZigbeeNoteCode,
  type ZigbeeOption,
  type ZigbeeScanOutcome,
  type ZigbeeStatus,
} from '@elise/contracts';
import {
  Check,
  ChevronDown,
  ChevronUp,
  CircleAlert,
  Lightbulb,
  PlugZap,
  RefreshCw,
  RotateCcw,
  ScanSearch,
  Settings2,
  ShieldCheck,
  TriangleAlert,
  Usb,
  Wifi,
  X,
} from 'lucide-react-native';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, View } from 'react-native';
import { mobileApi } from '../api';
import type { SavedServer } from '../discovery/types';
import { t } from '../i18n';
import { ChecklistItem, PrimaryButton, Radar, SecondaryButton, SetupNotice } from '../sensors/ui';
import { ZigbeeKeyArt } from './ZigbeeKeyArt';
import { colors, radius } from '../theme';
import { Field } from '../ui/Field';
import { StateText } from '../ui/panel';
import { Text } from '../ui/Text';

const MONO = Platform.select({ ios: 'Menlo', default: 'monospace' });

type Kind = 'usb' | 'network';

/** A key on the home network is configured as `tcp://host:port`; everything else is on the box. */
const portKind = (port: string | null | undefined): Kind =>
  port?.startsWith('tcp://') ? 'network' : 'usb';

function technologyLabel(technology: string) {
  return (
    (
      {
        zstack: t('zigbeeKey.tech.zstack'),
        ember: t('zigbeeKey.tech.ember'),
        deconz: t('zigbeeKey.tech.deconz'),
        zigate: t('zigbeeKey.tech.zigate'),
        zboss: t('zigbeeKey.tech.zboss'),
      } as Record<string, string>
    )[technology] ?? technology
  );
}

export function MobileZigbeeKeyPanel({ server, token }: { server: SavedServer; token: string }) {
  const [status, setStatus] = useState<ZigbeeStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  // What the last search found on each channel, and whether the family asked for it themselves.
  const [lastScan, setLastScan] = useState<ZigbeeScanOutcome | undefined>(undefined);
  const [searched, setSearched] = useState(false);
  const [dismissedAt, setDismissedAt] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setStatus(zigbeeStatusSchema.parse(await mobileApi.zigbeeStatus(server, token)));
      setError(false);
    } catch {
      setError(true);
    }
  }, [server, token]);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), status?.state === 'INSTALLING' ? 1200 : 3000);
    return () => clearInterval(timer);
  }, [refresh, status?.state]);

  const runSearch = useCallback(async () => {
    const next = await zigbeeSearch(async (network) =>
      zigbeeStatusSchema.parse(await mobileApi.scanZigbee(server, token, network)),
    );
    setStatus(next);
    setLastScan(next.scan);
    setError(false);
  }, [server, token]);

  // One button looks for everything: keys plugged on the box and keys on the home network.
  const search = async () => {
    setBusy(true);
    setSearched(true);
    try {
      await runSearch();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  // The box is watched every few seconds; the home network is slower, so it is searched quietly
  // every half minute.
  const idle = busy || status?.state === 'INSTALLING';
  useEffect(() => {
    if (idle) return;
    const timer = setInterval(
      () => void runSearch().catch(() => undefined),
      ZIGBEE_NETWORK_SEARCH_SECONDS * 1000,
    );
    return () => clearInterval(timer);
  }, [runSearch, idle]);

  if (!status) {
    return (
      <View style={s.card}>
        {error ? (
          <View style={s.centered}>
            <CircleAlert size={32} strokeWidth={1.8} color={colors.warn} />
            <Text style={s.cardTitle}>{t('zigbeeKey.unavailableTitle')}</Text>
            <Text style={[s.body, s.textCenter]}>{t('zigbeeKey.unavailableText')}</Text>
            <SecondaryButton
              label={t('zigbeeKey.retry')}
              icon={<RefreshCw size={19} color={colors.ink} />}
              onPress={() => void refresh()}
            />
          </View>
        ) : (
          <View style={s.loading}>
            <ActivityIndicator color={colors.ink2} />
            <Text style={s.body}>{t('zigbeeKey.loading')}</Text>
          </View>
        )}
      </View>
    );
  }

  const otherKeys = zigbeeOtherKeys(status);
  const installing = status.state === 'INSTALLING';
  const searchNotice = lastScan ? zigbeeSearchNotice(lastScan, otherKeys) : null;
  const result = zigbeeRecentResult(status.install);
  const shownResult = result && result.finishedAt !== dismissedAt ? result : null;
  const working = Boolean(status.current?.present);
  const showEmpty =
    !installing &&
    !busy &&
    otherKeys.length === 0 &&
    ((searched && searchNotice === 'none') || status.state === 'NO_KEY');

  return (
    <View style={s.stack}>
      {installing ? (
        <InstallProgress
          install={status.install}
          onStop={() => void mobileApi.cancelZigbeeInstall(server, token).then(refresh)}
        />
      ) : shownResult ? (
        <InstallResult
          install={shownResult}
          current={status.current}
          onDismiss={() => setDismissedAt(shownResult.finishedAt)}
        />
      ) : (
        <KeyHero
          status={status}
          newKeys={status.state === 'NEW_KEY' ? otherKeys.length : 0}
          busy={busy}
          onSearch={() => void search()}
        />
      )}

      {!installing && !busy ? (
        <View style={s.watching}>
          <View style={s.watchingDot} />
          <Text style={s.watchingText}>{t('zigbeeKey.watching')}</Text>
        </View>
      ) : null}

      {busy ? <SearchProgress /> : null}

      {!installing && !busy && searchNotice && searchNotice !== 'none' ? (
        <SetupNotice tone="warning">{t(`zigbeeKey.searchNotice.${searchNotice}`)}</SetupNotice>
      ) : null}

      {showEmpty ? (
        <EmptyState
          title={
            status.state === 'NO_KEY' && !searched
              ? t('zigbeeKey.emptyNoKeyTitle')
              : t('zigbeeKey.searchNotice.none')
          }
          onSearch={status.state === 'NO_KEY' ? null : () => void search()}
        />
      ) : null}

      {!installing && otherKeys.length > 0 ? (
        <View style={s.found}>
          {working || otherKeys.length > 1 ? (
            <View style={s.foundHeader}>
              {working ? (
                <Text style={s.cardTitle} accessibilityRole="header">
                  {t('zigbeeKey.otherKeyTitle', { count: otherKeys.length })}
                </Text>
              ) : null}
              <Text style={s.body}>
                {working ? t('zigbeeKey.otherKeyHint') : t('zigbeeKey.multipleHint')}
              </Text>
            </View>
          ) : null}
          {otherKeys.map((candidate) => (
            <Candidate
              key={candidate.id}
              candidate={candidate}
              replacing={Boolean(status.current)}
              server={server}
              token={token}
              refresh={refresh}
            />
          ))}
        </View>
      ) : null}

      {!installing ? (
        <AdvancedNetwork status={status} server={server} token={token} refresh={refresh} />
      ) : null}
    </View>
  );
}

/** Drawing of the key in a soft tile, with a small round badge as on the sensor "found" page. */
function KeyPicture({
  kind,
  size = 'large',
  badge,
  muted,
}: {
  kind: Kind;
  size?: 'large' | 'small';
  badge?: 'ok' | 'warn' | 'new' | null;
  muted?: boolean;
}) {
  const tile = size === 'large' ? 92 : 64;
  return (
    <View
      style={{ width: tile + 8, height: tile + 8, justifyContent: 'center' }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <View
        style={[
          s.pictureTile,
          { width: tile, height: tile, borderRadius: size === 'large' ? 26 : 19 },
        ]}
      >
        <ZigbeeKeyArt kind={kind} size={tile * 0.84} muted={muted} />
      </View>
      {badge ? (
        <View
          style={[
            s.pictureBadge,
            badge === 'new' && { backgroundColor: colors.navy },
            badge === 'warn' && { backgroundColor: colors.amber },
          ]}
        >
          {badge === 'ok' ? (
            <Check size={16} color={colors.onDark} strokeWidth={3.4} />
          ) : badge === 'new' ? (
            <PlugZap size={15} color={colors.onDark} strokeWidth={2.6} />
          ) : (
            <CircleAlert size={16} color={colors.onDark} strokeWidth={2.6} />
          )}
        </View>
      ) : null}
    </View>
  );
}

function OriginTag({ kind, address }: { kind: Kind; address?: string | null }) {
  const Icon = kind === 'network' ? Wifi : Usb;
  return (
    <View style={s.origin}>
      <Icon size={18} color={colors.ink3} strokeWidth={1.8} />
      <Text style={s.originText}>
        {kind === 'network' ? t('zigbeeKey.onNetwork') : t('zigbeeKey.pluggedOn')}
      </Text>
      {address ? <Text style={s.address}>{address}</Text> : null}
    </View>
  );
}

function KeyHero({
  status,
  newKeys,
  busy,
  onSearch,
}: {
  status: ZigbeeStatus;
  newKeys: number;
  busy: boolean;
  onSearch: () => void;
}) {
  const [details, setDetails] = useState(false);
  const headline = zigbeeHeadline(status);
  const current = status.current;
  const kind = portKind(current?.port);
  const title =
    headline.title === 'newKey'
      ? t('zigbeeKey.newKeyTitle', { count: Math.max(1, newKeys) })
      : t(
          `zigbeeKey.${
            (
              {
                ready: 'readyTitle',
                attention: 'attentionTitle',
                keyMissing: 'keyMissingTitle',
                noKey: 'noKeyTitle',
                installing: 'installingTitle',
              } as const
            )[headline.title]
          }`,
        );
  const badge =
    headline.tone === 'ok' ? 'ok' : headline.tone === 'new' ? 'new' : current ? 'warn' : null;
  const service = current ? zigbeeServiceState(current) : null;
  const notes = zigbeeKnownNotes(current?.model?.notes ?? []);
  const primary = status.state === 'NEW_KEY' || status.state === 'NO_KEY';
  const searchLabel = busy ? t('zigbeeKey.searching') : t('zigbeeKey.search');
  const searchIcon = <ScanSearch size={20} color={primary ? colors.onDark : colors.ink} />;
  return (
    <View style={s.card}>
      <View style={s.heroTop}>
        <KeyPicture kind={current ? kind : 'usb'} badge={badge} muted={status.state === 'NO_KEY'} />
        <View style={s.flex}>
          {current ? <Text style={s.muted}>{t('zigbeeKey.currentKey')}</Text> : null}
          {service ? (
            <StateText
              tone={service === 'running' ? 'ok' : service === 'starting' ? 'warn' : 'neutral'}
              label={t(
                `zigbeeKey.${
                  (
                    {
                      running: 'serviceRunning',
                      starting: 'serviceStarting',
                      stopped: 'serviceStopped',
                      unknown: 'serviceUnknown',
                    } as const
                  )[service]
                }`,
              )}
            />
          ) : null}
        </View>
      </View>
      <View style={s.titles}>
        <Text style={s.heroTitle} accessibilityRole="header">
          {title}
        </Text>
        <Text style={s.body}>{t(`zigbeeKey.${headline.hint}`)}</Text>
      </View>

      {/* While searching the details fold away, so that the search shows right under the title. */}
      {current && !busy ? (
        <>
          <View style={s.facts}>
            <FactRow
              label={t('zigbeeKey.model')}
              value={current.model?.name ?? current.usb?.product ?? t('zigbeeKey.unknownModel')}
            />
            <FactRow
              label={t('zigbeeKey.devices')}
              value={
                current.deviceCount == null
                  ? '—'
                  : t('zigbeeKey.deviceCount', { count: current.deviceCount })
              }
            />
            <View style={[s.factRow, s.factRowLast]}>
              <Text style={s.factLabel}>{t('zigbeeKey.connection')}</Text>
              <OriginTag kind={kind} />
            </View>
          </View>
          {notes.length > 0 ? <Tips notes={notes} /> : null}
          <Disclosure
            label={t('zigbeeKey.technicalDetails')}
            open={details}
            onToggle={() => setDetails(!details)}
          />
          {details ? <TechnicalDetails current={current} /> : null}
        </>
      ) : null}

      {primary ? (
        <PrimaryButton label={searchLabel} busy={busy} icon={searchIcon} onPress={onSearch} />
      ) : (
        <SecondaryButton label={searchLabel} busy={busy} icon={searchIcon} onPress={onSearch} />
      )}
    </View>
  );
}

function FactRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.factRow} accessible accessibilityLabel={`${label} : ${value}`}>
      <Text style={s.factLabel}>{label}</Text>
      <Text style={s.factValue} numberOfLines={2}>
        {value}
      </Text>
    </View>
  );
}

function Tips({ notes }: { notes: ZigbeeNoteCode[] }) {
  return (
    <View style={s.tips} accessibilityLabel={t('zigbeeKey.tips')}>
      {notes.map((note) => (
        <View key={note} style={s.tipRow}>
          <Lightbulb size={20} color={colors.ink3} strokeWidth={1.8} />
          <Text style={s.tipText}>{t(`zigbeeKey.note.${note}`)}</Text>
        </View>
      ))}
    </View>
  );
}

function Disclosure({
  label,
  open,
  onToggle,
  icon,
}: {
  label: string;
  open: boolean;
  onToggle: () => void;
  icon?: ReactNode;
}) {
  const Chevron = open ? ChevronUp : ChevronDown;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      style={({ pressed }) => [s.disclosure, pressed && s.pressed]}
      onPress={onToggle}
    >
      {icon}
      <Text style={s.disclosureText}>{label}</Text>
      <Chevron size={20} color={colors.ink3} />
    </Pressable>
  );
}

function TechnicalDetails({ current }: { current: ZigbeeCurrent }) {
  const coordinator = current.coordinator;
  const rows: [string, string | null | undefined][] = [
    [t('zigbeeKey.technology'), technologyLabel(current.adapter)],
    [t('zigbeeKey.chip'), current.model?.chip],
    [t('zigbeeKey.port'), current.port],
    [t('zigbeeKey.firmware'), coordinator?.firmware],
    [t('zigbeeKey.channel'), coordinator?.channel != null ? String(coordinator.channel) : null],
    [t('zigbeeKey.panId'), coordinator?.panId],
    [t('zigbeeKey.ieee'), coordinator?.ieee],
  ];
  return (
    <View style={s.technical}>
      {rows
        .filter((row): row is [string, string] => Boolean(row[1]))
        .map(([label, value]) => (
          <View key={label} style={s.technicalRow}>
            <Text style={s.technicalLabel}>{label}</Text>
            <Text selectable style={s.technicalValue}>
              {value}
            </Text>
          </View>
        ))}
    </View>
  );
}

function SearchProgress() {
  return (
    <View
      style={[s.card, s.centered]}
      accessibilityLiveRegion="polite"
      accessibilityLabel={t('zigbeeKey.searchingTitle')}
    >
      <View style={s.radar}>
        <Radar detected={false} ratio={0}>
          <ScanSearch size={38} color={colors.ink2} />
        </Radar>
      </View>
      <Text style={s.cardTitle}>{t('zigbeeKey.searchingTitle')}</Text>
      <Text style={[s.body, s.textCenter]}>{t('zigbeeKey.searchingText')}</Text>
      <View style={s.checklist}>
        <ChecklistItem state="active">{t('zigbeeKey.searchUsb')}</ChecklistItem>
        <ChecklistItem state="active">{t('zigbeeKey.searchNetwork')}</ChecklistItem>
      </View>
    </View>
  );
}

function EmptyState({ title, onSearch }: { title: string; onSearch: (() => void) | null }) {
  return (
    <View style={s.card}>
      <View style={s.titles}>
        <Text style={s.cardTitle} accessibilityRole="header">
          {title}
        </Text>
        <Text style={s.body}>{t('zigbeeKey.emptyText')}</Text>
      </View>
      {(['usb', 'network'] as const).map((kind) => (
        <View key={kind} style={s.way}>
          <KeyPicture kind={kind} size="small" />
          <View style={[s.flex, s.wayText]}>
            <OriginTag kind={kind} />
            <Text style={s.small}>
              {kind === 'usb' ? t('zigbeeKey.emptyUsb') : t('zigbeeKey.emptyNetwork')}
            </Text>
          </View>
        </View>
      ))}
      {onSearch ? (
        <SecondaryButton
          label={t('zigbeeKey.searchAgain')}
          icon={<RefreshCw size={19} color={colors.ink} />}
          onPress={onSearch}
        />
      ) : null}
    </View>
  );
}

function InstallProgress({ install, onStop }: { install: ZigbeeInstall; onStop: () => void }) {
  const progress = install.progress ?? 0;
  const name = install.target?.modelName ?? install.target?.port ?? '';
  return (
    <View style={[s.card, s.centered]} accessibilityLabel={t('zigbeeKey.stepsTitle')}>
      <View style={s.radar}>
        <Radar detected={false} ratio={progress / 100}>
          <ZigbeeKeyArt kind={portKind(install.target?.port)} size={76} />
        </Radar>
      </View>
      <Text style={[s.muted, s.textCenter]}>
        {`${t('zigbeeKey.installingTitle')} · ${progress} %`}
      </Text>
      <Text style={[s.cardTitle, s.textCenter]}>{name}</Text>
      <Text style={[s.body, s.textCenter]}>{t('zigbeeKey.installingHint')}</Text>
      <View style={s.checklist}>
        {install.steps.map((step) => (
          <ChecklistItem
            key={step.id}
            state={step.state === 'done' ? 'done' : step.state === 'running' ? 'active' : 'waiting'}
          >
            {t(`zigbeeKey.step.${step.id}`)}
          </ChecklistItem>
        ))}
      </View>
      <View style={s.fullWidth}>
        <SecondaryButton
          label={t('zigbeeKey.stop')}
          icon={<X size={19} color={colors.ink} />}
          onPress={onStop}
        />
      </View>
    </View>
  );
}

function InstallResult({
  install,
  current,
  onDismiss,
}: {
  install: ZigbeeInstall;
  current: ZigbeeCurrent | null;
  onDismiss: () => void;
}) {
  const succeeded = install.state === 'SUCCEEDED';
  const cancelled = install.state === 'CANCELLED';
  const failed = install.state === 'FAILED';
  const name = install.target?.modelName ?? current?.model?.name ?? '';
  return (
    <View style={[s.card, s.centered]}>
      {succeeded ? (
        <KeyPicture kind={portKind(install.target?.port ?? current?.port)} badge="ok" />
      ) : cancelled ? (
        <RotateCcw size={32} strokeWidth={1.8} color={colors.ink2} />
      ) : (
        <TriangleAlert size={32} strokeWidth={1.8} color={colors.warn} />
      )}
      {succeeded ? (
        <Text style={[s.muted, s.textCenter]}>{t('zigbeeKey.successEyebrow')}</Text>
      ) : null}
      <Text style={[s.heroTitle, s.textCenter]} accessibilityRole="header">
        {succeeded
          ? t('zigbeeKey.successTitle')
          : cancelled
            ? t('zigbeeKey.cancelledTitle')
            : failed
              ? t('zigbeeKey.failedTitle')
              : t('zigbeeKey.rolledBackTitle')}
      </Text>
      <Text style={[s.body, s.textCenter]}>
        {succeeded
          ? t('zigbeeKey.successText', { name })
          : cancelled
            ? t('zigbeeKey.cancelledText')
            : failed
              ? t('zigbeeKey.failedText')
              : t('zigbeeKey.rolledBackText')}
      </Text>
      {!succeeded && install.errorCode ? (
        <SetupNotice tone="warning">
          {t(`zigbeeKey.error.${zigbeeErrorKey(install.errorCode)}`, {
            detail: install.detail ?? '',
          })}
        </SetupNotice>
      ) : null}
      <View style={s.fullWidth}>
        <PrimaryButton
          label={succeeded ? t('zigbeeKey.done') : t('zigbeeKey.dismiss')}
          icon={succeeded ? <Check size={20} color={colors.onDark} strokeWidth={2.8} /> : undefined}
          onPress={onDismiss}
        />
      </View>
    </View>
  );
}

function Candidate({
  candidate,
  replacing,
  server,
  token,
  refresh,
}: {
  candidate: ZigbeeCandidate;
  replacing: boolean;
  server: SavedServer;
  token: string;
  refresh: () => Promise<void>;
}) {
  const [choice, setChoice] = useState<ZigbeeOption | null>(
    candidate.identity.options.length === 1 ? (candidate.identity.options[0] ?? null) : null,
  );
  const [probing, setProbing] = useState(false);
  const [answered, setAnswered] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [keepNetwork, setKeepNetwork] = useState(true);
  const [installing, setInstalling] = useState(false);
  const [tips, setTips] = useState(false);
  const identity = candidate.identity;
  const needsChoice = zigbeeNeedsChoice(candidate);
  const kind: Kind = candidate.kind === 'network' ? 'network' : 'usb';
  const notes = zigbeeKnownNotes(identity.notes);
  const confidence =
    identity.confidence === 'high' || identity.confidence === 'medium'
      ? 'ok'
      : identity.confidence === 'ambiguous'
        ? 'confirm'
        : 'unknown';
  const meta = [
    identity.confidence !== 'unknown' ? identity.chip : null,
    choice ? technologyLabel(choice.technology) : null,
  ].filter(Boolean);

  const identify = async () => {
    setProbing(true);
    try {
      const result = await mobileApi.probeZigbee(server, token, candidate.id);
      const only = result.candidate.identity.options[0];
      if (result.candidate.identity.options.length === 1 && only) {
        setChoice(only);
        setAnswered(result.answered);
      }
      await refresh();
    } finally {
      setProbing(false);
    }
  };
  const install = async () => {
    if (!choice) return;
    setInstalling(true);
    try {
      await mobileApi.installZigbee(
        server,
        token,
        zigbeeInstallRequest(candidate, choice, keepNetwork ? 'keep' : 'new'),
      );
      await refresh();
    } finally {
      setInstalling(false);
    }
  };
  return (
    <View style={s.card}>
      <View style={s.candidateTop}>
        <KeyPicture kind={kind} size="small" />
        <View style={s.flex}>
          <Text style={s.rowTitle}>
            {zigbeeCandidateTitle(candidate) ?? t('zigbeeKey.unknownModel')}
          </Text>
          <StateText
            tone={confidence === 'ok' ? 'ok' : confidence === 'confirm' ? 'warn' : 'neutral'}
            label={
              confidence === 'ok'
                ? t('zigbeeKey.recognized')
                : confidence === 'confirm'
                  ? t('zigbeeKey.toConfirm')
                  : t('zigbeeKey.unknownKey')
            }
          />
        </View>
      </View>
      <View style={s.candidateInfo}>
        <OriginTag
          kind={kind}
          address={candidate.network ? `${candidate.network.host}:${candidate.network.port}` : null}
        />
        {meta.length > 0 ? <Text style={s.muted}>{meta.join(' · ')}</Text> : null}
      </View>

      {needsChoice && !choice ? (
        <Text style={s.small}>{t('zigbeeKey.ambiguousExplain')}</Text>
      ) : null}
      {answered && choice ? (
        <SetupNotice tone="success">
          {choice.modelName
            ? t('zigbeeKey.identified', { name: choice.modelName })
            : t('zigbeeKey.identifiedGeneric', { technology: technologyLabel(choice.technology) })}
        </SetupNotice>
      ) : null}
      {identity.confidence === 'unknown' ? (
        <Text style={s.small}>
          {t('zigbeeKey.unknownExplain', {
            id: candidate.usb ? `${candidate.usb.vid}:${candidate.usb.pid}` : '—',
          })}
        </Text>
      ) : null}
      {candidate.busy ? (
        <SetupNotice tone="warning">{t('zigbeeKey.busyBy', { by: candidate.busy.by })}</SetupNotice>
      ) : null}
      {notes.length > 0 && !confirming ? (
        <>
          <Disclosure
            label={t('zigbeeKey.tipsCount', { count: notes.length })}
            open={tips}
            onToggle={() => setTips(!tips)}
            icon={<Lightbulb size={20} color={colors.ink3} strokeWidth={1.8} />}
          />
          {tips ? <Tips notes={notes} /> : null}
        </>
      ) : null}

      {needsChoice && !choice ? (
        <PrimaryButton
          label={probing ? t('zigbeeKey.identifying') : t('zigbeeKey.identify')}
          busy={probing}
          icon={<ScanSearch size={20} color={colors.onDark} />}
          onPress={() => void identify()}
        />
      ) : null}
      {choice && !confirming && !candidate.busy ? (
        <PrimaryButton
          label={replacing ? t('zigbeeKey.useKeyInstead') : t('zigbeeKey.useKey')}
          icon={<PlugZap size={20} color={colors.onDark} />}
          onPress={() => setConfirming(true)}
        />
      ) : null}
      {confirming && choice ? (
        <View style={s.confirm}>
          <View style={s.confirmTitle}>
            <ShieldCheck size={22} strokeWidth={1.8} color={colors.ok} />
            <Text style={[s.rowTitle, s.flex]}>
              {t('zigbeeKey.confirmTitle', {
                name: choice.modelName ?? zigbeeCandidateTitle(candidate) ?? '',
              })}
            </Text>
          </View>
          <Text style={s.small}>{t('zigbeeKey.confirmText')}</Text>
          {replacing ? (
            <View style={s.choices} accessibilityRole="radiogroup">
              <Text style={s.choicesLegend}>{t('zigbeeKey.sensorsTitle')}</Text>
              {[true, false].map((keep) => (
                <Pressable
                  key={String(keep)}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: keepNetwork === keep }}
                  style={[s.choice, keepNetwork === keep && s.choiceOn]}
                  onPress={() => setKeepNetwork(keep)}
                >
                  <View style={[s.radio, keepNetwork === keep && s.radioOn]}>
                    {keepNetwork === keep ? <View style={s.radioDot} /> : null}
                  </View>
                  <View style={s.flex}>
                    <Text style={s.rowTitle}>
                      {keep ? t('zigbeeKey.keepNetwork') : t('zigbeeKey.newNetwork')}
                    </Text>
                    <Text style={s.small}>
                      {keep ? t('zigbeeKey.keepNetworkHint') : t('zigbeeKey.newNetworkHint')}
                    </Text>
                  </View>
                </Pressable>
              ))}
            </View>
          ) : null}
          <PrimaryButton
            label={t('zigbeeKey.install')}
            busy={installing}
            icon={<ShieldCheck size={20} color={colors.onDark} />}
            onPress={() => void install()}
          />
          <SecondaryButton label={t('zigbeeKey.cancel')} onPress={() => setConfirming(false)} />
        </View>
      ) : null}
    </View>
  );
}

function AdvancedNetwork({
  status,
  server,
  token,
  refresh,
}: {
  status: ZigbeeStatus;
  server: SavedServer;
  token: string;
  refresh: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [address, setAddress] = useState('');
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<'ok' | 'fail' | null>(null);
  const parsed = parseZigbeeNetworkAddress(address);
  const networkKeys = status.candidates.filter((candidate) => candidate.kind === 'network');
  const test = async () => {
    if (!parsed) return;
    setTesting(true);
    setResult(null);
    try {
      await mobileApi.testZigbeeNetwork(server, token, parsed.host, parsed.port);
      setResult('ok');
      await refresh();
    } catch {
      setResult('fail');
    } finally {
      setTesting(false);
    }
  };
  return (
    <View style={s.card}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        style={({ pressed }) => [s.advancedSummary, pressed && s.pressed]}
        onPress={() => setOpen(!open)}
      >
        <Settings2 size={22} strokeWidth={1.8} color={colors.ink2} />
        <View style={s.flex}>
          <Text style={s.rowTitle}>{t('zigbeeKey.advanced')}</Text>
          <Text style={s.small}>{t('zigbeeKey.advancedHint')}</Text>
        </View>
        {open ? (
          <ChevronUp size={20} color={colors.ink3} />
        ) : (
          <ChevronDown size={20} color={colors.ink3} />
        )}
      </Pressable>
      {open ? (
        <View style={s.advancedGroup}>
          <View style={s.advancedTitle}>
            <Wifi size={20} strokeWidth={1.8} color={colors.ink2} />
            <Text style={s.rowTitle}>{t('zigbeeKey.networkSection')}</Text>
          </View>
          <Text style={s.small}>{t('zigbeeKey.networkSectionHint')}</Text>
          <Field
            testID="zigbee-address"
            label={t('zigbeeKey.networkAddress')}
            value={address}
            onChangeText={setAddress}
            placeholder={t('zigbeeKey.networkPlaceholder')}
            autoCapitalize="none"
            keyboardType="url"
          />
          <SecondaryButton
            label={testing ? t('zigbeeKey.testing') : t('zigbeeKey.testAddress')}
            disabled={!parsed}
            busy={testing}
            icon={<Wifi size={18} color={colors.ink} />}
            onPress={() => void test()}
          />
          {result ? (
            <SetupNotice tone={result === 'ok' ? 'success' : 'danger'}>
              {result === 'ok' ? t('zigbeeKey.addressOk') : t('zigbeeKey.addressFail')}
            </SetupNotice>
          ) : null}
          {networkKeys.map((candidate) => (
            <View key={candidate.id} style={s.remembered}>
              <Wifi size={18} strokeWidth={1.8} color={colors.ink3} />
              <Text style={[s.technicalValue, s.flex]}>{candidate.port}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  stack: { gap: 16 },
  flex: { flex: 1, minWidth: 0 },
  fullWidth: { alignSelf: 'stretch' },
  pressed: { opacity: 0.55 },
  textCenter: { textAlign: 'center' },
  card: { padding: 18, borderRadius: radius.card, backgroundColor: colors.surface, gap: 16 },
  centered: { alignItems: 'center' },
  // The sensor radar, a little smaller inside a card.
  radar: { marginVertical: -34, transform: [{ scale: 0.72 }] },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  titles: { gap: 6 },
  heroTitle: { color: colors.ink, fontSize: 22, lineHeight: 28, fontWeight: '600' },
  cardTitle: { color: colors.ink, fontSize: 18, lineHeight: 24, fontWeight: '600' },
  rowTitle: { color: colors.ink, fontSize: 16, lineHeight: 22, fontWeight: '600' },
  body: { color: colors.ink2, fontSize: 16, lineHeight: 23 },
  small: { color: colors.ink3, fontSize: 14, lineHeight: 20 },
  muted: { color: colors.ink3, fontSize: 14, lineHeight: 20 },
  loading: { minHeight: 130, alignItems: 'center', justifyContent: 'center', gap: 12 },
  pictureTile: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.fill },
  pictureBadge: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.okMid,
    borderWidth: 3,
    borderColor: colors.surface,
  },
  origin: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  originText: { color: colors.ink, fontSize: 15, lineHeight: 21, fontWeight: '500' },
  address: { color: colors.ink3, fontFamily: MONO, fontSize: 13, lineHeight: 18 },
  facts: { borderTopWidth: 1, borderTopColor: colors.line },
  factRow: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  factRowLast: { borderBottomWidth: 0 },
  factLabel: { color: colors.ink3, fontSize: 15, lineHeight: 21 },
  factValue: {
    flexShrink: 1,
    color: colors.ink,
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '500',
    textAlign: 'right',
  },
  tips: { gap: 10 },
  tipRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  tipText: { flex: 1, color: colors.ink2, fontSize: 15, lineHeight: 21 },
  disclosure: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12 },
  disclosureText: {
    flex: 1,
    color: colors.ink,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '600',
  },
  technical: { marginTop: -10 },
  technicalRow: { paddingVertical: 10, gap: 2, borderTopWidth: 1, borderTopColor: colors.line },
  technicalLabel: { color: colors.ink3, fontSize: 14, lineHeight: 20 },
  technicalValue: { color: colors.ink, fontFamily: MONO, fontSize: 13, lineHeight: 18 },
  watching: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 4 },
  watchingDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.okMid },
  watchingText: { flex: 1, color: colors.ink3, fontSize: 14, lineHeight: 20 },
  checklist: { alignSelf: 'stretch' },
  way: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  wayText: { gap: 4 },
  found: { gap: 12 },
  foundHeader: { gap: 4, paddingTop: 6 },
  candidateTop: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  candidateInfo: { gap: 4 },
  confirm: { gap: 14, paddingTop: 16, borderTopWidth: 1, borderTopColor: colors.line },
  confirmTitle: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  choices: { gap: 10 },
  choicesLegend: { color: colors.ink, fontSize: 15, lineHeight: 21, fontWeight: '600' },
  choice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    borderRadius: radius.control,
    backgroundColor: colors.surface,
  },
  choiceOn: { borderColor: colors.navy },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: colors.lineStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOn: { borderColor: colors.navy },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.navy },
  advancedSummary: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 14 },
  advancedGroup: { gap: 12, paddingTop: 16, borderTopWidth: 1, borderTopColor: colors.line },
  advancedTitle: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  remembered: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 12 },
});
