import type { RemoteAccessStatus } from '@elise/contracts';
import * as Clipboard from 'expo-clipboard';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Info,
  Link2,
  LockKeyhole,
  type LucideIcon,
  Maximize2,
  Share as ShareIcon,
  Users,
  X,
  Zap,
} from 'lucide-react-native';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Modal,
  Platform,
  Pressable,
  Share,
  StyleSheet,
  View,
} from 'react-native';
import type { Locale } from './MobileSetup';
import { colors, radius } from '../theme';
import { textBlock } from '../i18n';
import { Text } from '../ui/Text';

const TAILSCALE_APP =
  Platform.OS === 'ios'
    ? 'https://apps.apple.com/app/tailscale/id1470499037'
    : 'https://play.google.com/store/apps/details?id=com.tailscale.ipn';

// Texts of this screen, kept as one block in the catalogs (remoteAccessStep.copy).
const copyText = () => textBlock('remoteAccessStep.copy');
const BENEFIT_ICONS: LucideIcon[] = [LockKeyhole, Globe, Users];

/** Which of the three visual steps is current: 0 link, 1 approve, 2 enable, 3 done. */
const progressOf = (status: RemoteAccessStatus | null) => {
  switch (status?.state) {
    case 'AUTHORIZING':
      return 1;
    case 'CONFIGURING':
      return 2;
    case 'READY':
      return 3;
    default:
      return 0;
  }
};

export function RemoteAccessStep({
  status,
  checked,
  busy,
  error,
  previewMode,
  onConnect,
  onEnable,
  onError,
}: {
  locale: Locale;
  status: RemoteAccessStatus | null;
  checked: boolean;
  busy: boolean;
  error: string;
  previewMode?: boolean;
  onConnect: () => void;
  onEnable: () => void;
  onError: () => void;
}) {
  const t = copyText();
  const [addressOpen, setAddressOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const progress = progressOf(status);
  const unavailable =
    !previewMode &&
    checked &&
    (!status || status.state === 'UNAVAILABLE' || status.state === 'DEGRADED');

  const action = () => {
    if (previewMode || unavailable) return null;
    if (!status && !checked) {
      return (
        <View style={styles.waitingRow}>
          <ActivityIndicator color={colors.ink3} />
          <Text style={styles.waitingText}>{t.checking}</Text>
        </View>
      );
    }
    switch (status?.state) {
      case 'SIGNED_OUT':
        return (
          <Pressable style={styles.action} disabled={busy} onPress={onConnect}>
            {busy ? (
              <ActivityIndicator color={colors.onDark} />
            ) : (
              <Link2 strokeWidth={1.8} size={18} color={colors.onDark} />
            )}
            <Text style={styles.actionText}>{t.connect}</Text>
          </Pressable>
        );
      case 'AUTHORIZING':
        return status.authUrl ? (
          <View style={styles.actionGroup}>
            <Pressable
              style={styles.action}
              onPress={() => void Linking.openURL(status.authUrl!).catch(onError)}
            >
              <ExternalLink strokeWidth={1.8} size={18} color={colors.onDark} />
              <Text style={styles.actionText}>{t.approve}</Text>
            </Pressable>
            <View style={styles.waitingRow}>
              <ActivityIndicator color={colors.ink3} />
              <Text style={styles.waitingText}>{t.waiting}</Text>
            </View>
          </View>
        ) : (
          <View style={styles.waitingRow}>
            <ActivityIndicator color={colors.ink3} />
            <Text style={styles.waitingText}>{t.waiting}</Text>
          </View>
        );
      case 'CONFIGURING':
        return status.actionRequired === 'ENABLE_HTTPS' || status.actionRequired === 'RETRY' ? (
          <Pressable style={styles.action} disabled={busy} onPress={onEnable}>
            {busy ? (
              <ActivityIndicator color={colors.onDark} />
            ) : (
              <Zap strokeWidth={1.8} size={18} color={colors.onDark} />
            )}
            <Text style={styles.actionText}>{t.enable}</Text>
          </Pressable>
        ) : (
          <View style={styles.waitingRow}>
            <ActivityIndicator color={colors.ink3} />
            <Text style={styles.waitingText}>{t.configuring}</Text>
          </View>
        );
      default:
        return null;
    }
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.benefits}>
        {t.benefits.map((label, index) => {
          const Icon = BENEFIT_ICONS[index] ?? Check;
          return (
            <View key={label} style={[styles.benefit, index > 0 && styles.divided]}>
              <Icon size={22} strokeWidth={1.8} color={colors.ink2} />
              <Text style={styles.benefitText}>{label}</Text>
            </View>
          );
        })}
      </View>

      {progress === 3 && status ? (
        <View style={styles.readyCard}>
          <View style={styles.readyHeader}>
            <View style={styles.readyIcon}>
              <Check strokeWidth={2.4} size={22} color={colors.onDark} />
            </View>
            <Text style={styles.readyTitle}>{t.ready}</Text>
          </View>
          {status.remoteUrl ? (
            <Pressable
              style={styles.address}
              accessibilityRole="button"
              accessibilityHint={t.addressOpenHint}
              onPress={() => setAddressOpen(true)}
            >
              <View style={styles.addressText}>
                <Text style={styles.addressLabel}>{t.address}</Text>
                <Text style={styles.addressValue} numberOfLines={1}>
                  {status.remoteUrl}
                </Text>
              </View>
              <Maximize2 strokeWidth={1.8} size={20} color={colors.ink} />
            </Pressable>
          ) : null}
          <Text style={styles.readyHint}>{t.readyHint}</Text>
          <Pressable
            style={styles.secondary}
            onPress={() => void Linking.openURL(TAILSCALE_APP).catch(() => {})}
          >
            <Download strokeWidth={1.8} size={17} color={colors.ink} />
            <Text style={styles.secondaryText}>{t.installApp}</Text>
          </Pressable>
        </View>
      ) : unavailable ? (
        <View style={styles.notice}>
          <Info strokeWidth={1.8} size={22} color={colors.ink2} />
          <Text style={styles.noticeText}>
            {status?.state === 'DEGRADED' ? t.degraded : t.unavailable}
          </Text>
        </View>
      ) : (
        <View style={styles.card}>
          {t.steps.map(([title, hint], index) => {
            const done = index < progress;
            const current = index === progress;
            return (
              <View key={title} style={styles.step}>
                <View style={styles.rail}>
                  <View style={[styles.dot, done && styles.dotDone, current && styles.dotCurrent]}>
                    {done ? (
                      <Check strokeWidth={2.4} size={14} color={colors.onDark} />
                    ) : (
                      <Text style={[styles.dotNumber, current && styles.dotNumberCurrent]}>
                        {index + 1}
                      </Text>
                    )}
                  </View>
                  {index < t.steps.length - 1 ? (
                    <View style={[styles.line, done && styles.lineDone]} />
                  ) : null}
                </View>
                <View style={styles.stepBody}>
                  <Text style={[styles.stepTitle, !done && !current && styles.stepTitleMuted]}>
                    {title}
                  </Text>
                  <Text style={styles.stepHint}>{hint}</Text>
                  {current ? action() : null}
                </View>
              </View>
            );
          })}
        </View>
      )}

      {status?.remoteUrl ? (
        <AddressModal
          visible={addressOpen}
          url={status.remoteUrl}
          copied={copied}
          onCopy={() => {
            void Clipboard.setStringAsync(status.remoteUrl!).then(() => setCopied(true));
          }}
          onClose={() => {
            setAddressOpen(false);
            setCopied(false);
          }}
        />
      ) : null}

      {previewMode ? <Text style={styles.later}>{t.preview}</Text> : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {progress < 3 ? <Text style={styles.later}>{t.later}</Text> : null}
    </View>
  );
}

/** Full private address, large and selectable, with copy / save / open actions. */
function AddressModal({
  visible,
  url,
  copied,
  onCopy,
  onClose,
}: {
  visible: boolean;
  url: string;
  copied: boolean;
  onCopy: () => void;
  onClose: () => void;
}) {
  const t = copyText();
  const [shareFailed, setShareFailed] = useState(false);
  useEffect(() => {
    if (!visible) setShareFailed(false);
  }, [visible]);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel={t.addressClose}>
        <Pressable style={styles.sheet} onPress={() => {}}>
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle}>{t.address}</Text>
            <Pressable
              onPress={onClose}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel={t.addressClose}
              style={styles.sheetClose}
            >
              <X strokeWidth={1.8} size={24} color={colors.ink} />
            </Pressable>
          </View>
          <Text style={styles.sheetHint}>{t.addressHint}</Text>
          <View style={styles.urlBox}>
            <Text style={styles.urlText} selectable>
              {url}
            </Text>
          </View>
          <Pressable
            style={[styles.action, copied && styles.actionDone]}
            onPress={onCopy}
            accessibilityRole="button"
          >
            {copied ? (
              <Check size={18} strokeWidth={2.4} color={colors.onDark} />
            ) : (
              <Copy size={18} strokeWidth={1.8} color={colors.onDark} />
            )}
            <Text style={styles.actionText}>{copied ? t.addressCopied : t.addressCopy}</Text>
          </Pressable>
          <Pressable
            style={styles.secondary}
            accessibilityRole="button"
            onPress={() =>
              void Share.share(
                Platform.OS === 'ios'
                  ? { url, message: url }
                  : { message: `${t.address} : ${url}`, title: t.address },
              ).catch(() => setShareFailed(true))
            }
          >
            <ShareIcon strokeWidth={1.8} size={17} color={colors.ink} />
            <Text style={styles.secondaryText}>{t.addressSave}</Text>
          </Pressable>
          <Pressable
            style={styles.secondary}
            accessibilityRole="link"
            onPress={() => void Linking.openURL(url).catch(() => {})}
          >
            <ExternalLink strokeWidth={1.8} size={17} color={colors.ink} />
            <Text style={styles.secondaryText}>{t.addressOpen}</Text>
          </Pressable>
          {shareFailed ? <Text style={styles.error}>{t.addressSaveFailed}</Text> : null}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 16 },
  benefits: {
    paddingHorizontal: 18,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
  },
  benefit: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 14 },
  divided: { borderTopWidth: 1, borderTopColor: colors.line },
  benefitText: { flex: 1, color: colors.ink, fontSize: 16, lineHeight: 22 },
  card: {
    paddingHorizontal: 18,
    paddingTop: 20,
    paddingBottom: 4,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
  },
  step: { flexDirection: 'row', gap: 14 },
  rail: { alignItems: 'center', width: 28 },
  dot: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.fill2,
  },
  dotDone: { backgroundColor: colors.okMid },
  dotCurrent: { backgroundColor: colors.navy },
  dotNumber: { color: colors.ink3, fontWeight: '600', fontSize: 15 },
  dotNumberCurrent: { color: colors.onDark },
  line: { flex: 1, width: 2, minHeight: 16, backgroundColor: colors.line, marginVertical: 4 },
  lineDone: { backgroundColor: colors.okMid },
  stepBody: { flex: 1, paddingTop: 2, paddingBottom: 18, gap: 3 },
  stepTitle: { color: colors.ink, fontSize: 16, lineHeight: 23, fontWeight: '600' },
  stepTitleMuted: { color: colors.ink3 },
  stepHint: { color: colors.ink3, fontSize: 15, lineHeight: 22 },
  actionGroup: { gap: 10, marginTop: 8 },
  action: {
    marginTop: 8,
    minHeight: 50,
    borderRadius: radius.control,
    backgroundColor: colors.navy,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
  },
  actionDone: { backgroundColor: colors.ok },
  actionText: { color: colors.onDark, fontWeight: '600', fontSize: 16 },
  waitingRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
  waitingText: { flexShrink: 1, color: colors.ink2, fontSize: 15, lineHeight: 21 },
  readyCard: { padding: 18, borderRadius: radius.card, backgroundColor: colors.surface, gap: 14 },
  readyHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  readyIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.okMid,
    alignItems: 'center',
    justifyContent: 'center',
  },
  readyTitle: { flex: 1, color: colors.ink, fontSize: 18, lineHeight: 24, fontWeight: '600' },
  address: {
    minHeight: 60,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.line,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  addressText: { flex: 1, gap: 2 },
  addressLabel: { color: colors.ink3, fontSize: 14, lineHeight: 20 },
  addressValue: { color: colors.ink, fontSize: 16, lineHeight: 22, fontWeight: '600' },
  readyHint: { color: colors.ink2, fontSize: 15, lineHeight: 22 },
  secondary: {
    minHeight: 50,
    paddingHorizontal: 16,
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  secondaryText: { color: colors.ink, fontWeight: '600', fontSize: 16 },
  notice: {
    flexDirection: 'row',
    gap: 14,
    padding: 18,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
  },
  noticeText: { flex: 1, color: colors.ink, fontSize: 16, lineHeight: 24 },
  later: { color: colors.ink3, fontSize: 14, lineHeight: 20 },
  error: { color: colors.alert, fontSize: 15, lineHeight: 21 },
  backdrop: { flex: 1, backgroundColor: colors.scrim, justifyContent: 'flex-end' },
  sheet: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    padding: 20,
    paddingBottom: 32,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    backgroundColor: colors.surface,
    gap: 12,
  },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sheetClose: {
    width: 44,
    height: 44,
    marginRight: -10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetTitle: { color: colors.ink, fontSize: 22, lineHeight: 28, fontWeight: '600' },
  sheetHint: { color: colors.ink2, fontSize: 16, lineHeight: 24 },
  urlBox: { padding: 16, borderRadius: radius.control, backgroundColor: colors.fill },
  urlText: {
    color: colors.ink,
    fontSize: 18,
    lineHeight: 26,
    fontWeight: '600',
    fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace' }),
  },
});
