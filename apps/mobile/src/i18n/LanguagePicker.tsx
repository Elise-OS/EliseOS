import { FLAG_VIEWBOX, FLAGS } from '@elise/i18n';
import { Check, ChevronDown } from 'lucide-react-native';
import { useId, useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Svg, { ClipPath, Defs, G, Path, Rect } from 'react-native-svg';
import { LANGUAGES, type Language } from '.';
import { colors, radius, shadows } from '../theme';
import { Text } from '../ui/Text';

/** The flag of a language, the same drawing as on the web dashboard. */
export function FlagIcon({ language, width = 24 }: { language: Language; width?: number }) {
  const { width: boxWidth, height: boxHeight, radius } = FLAG_VIEWBOX;
  // One id per drawing: the menu shows the same flag twice.
  const clip = `flag-${language}-${useId().replace(/:/g, '')}`;
  return (
    <Svg
      width={width}
      height={(width * boxHeight) / boxWidth}
      viewBox={`0 0 ${boxWidth} ${boxHeight}`}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Defs>
        <ClipPath id={clip}>
          <Rect width={boxWidth} height={boxHeight} rx={radius} />
        </ClipPath>
      </Defs>
      <G clipPath={`url(#${clip})`}>
        {FLAGS[language].map(({ kind, ...shape }, index) =>
          kind === 'rect' ? (
            <Rect key={index} {...shape} />
          ) : (
            <Path key={index} fill={shape.fill ?? 'none'} {...shape} />
          ),
        )}
      </G>
      <Rect
        width={boxWidth}
        height={boxHeight}
        rx={radius}
        fill="none"
        stroke="rgba(0,0,0,0.15)"
        strokeWidth={20}
      />
    </Svg>
  );
}

function LanguageRow({
  language,
  selected,
  onPress,
  divided = false,
}: {
  language: (typeof LANGUAGES)[number];
  selected: boolean;
  onPress: () => void;
  /** A hairline above, for a row of a list. */
  divided?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={language.name}
      accessibilityState={{ selected }}
      style={({ pressed }) => [styles.row, divided && styles.divided, pressed && styles.pressed]}
    >
      <FlagIcon language={language.code} />
      <Text style={[styles.rowText, selected && styles.rowTextSelected]}>{language.name}</Text>
      {selected ? <Check size={20} color={colors.navy} strokeWidth={2.2} /> : null}
    </Pressable>
  );
}

/**
 * Compact choice for a header: the current flag and code; a tap opens the list of languages
 * just below the button.
 */
export function LanguageMenu({
  value,
  onChange,
  label,
}: {
  value: Language;
  onChange: (language: Language) => void;
  /** Spoken name of the control ("Langue", "Language"…). */
  label: string;
}) {
  const anchor = useRef<View>(null);
  const window = useWindowDimensions();
  const [menu, setMenu] = useState<{ top: number; right: number } | null>(null);
  const open = () =>
    anchor.current?.measureInWindow((x, y, width, height) =>
      setMenu({ top: y + height + 6, right: Math.max(12, window.width - x - width) }),
    );
  const choose = (language: Language) => {
    setMenu(null);
    if (language !== value) onChange(language);
  };
  return (
    <>
      <Pressable
        ref={anchor}
        testID="language-menu"
        onPress={open}
        accessibilityRole="button"
        accessibilityLabel={`${label} : ${LANGUAGES.find(({ code }) => code === value)?.name ?? value}`}
        accessibilityState={{ expanded: Boolean(menu) }}
        style={({ pressed }) => [styles.button, pressed && styles.pressed]}
      >
        <FlagIcon language={value} width={22} />
        <Text style={styles.buttonText}>{value.toUpperCase()}</Text>
        <ChevronDown size={16} color={colors.ink3} strokeWidth={1.8} />
      </Pressable>
      <Modal
        visible={Boolean(menu)}
        transparent
        animationType="fade"
        onRequestClose={() => setMenu(null)}
      >
        {/* Tapping outside closes the menu; screen readers close it with the escape gesture. */}
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => setMenu(null)}
          accessible={false}
        />
        {menu ? (
          <View
            style={[styles.menu, { top: menu.top, right: menu.right }]}
            accessibilityRole="menu"
            accessibilityLabel={label}
            accessibilityViewIsModal
            onAccessibilityEscape={() => setMenu(null)}
          >
            {LANGUAGES.map((language) => (
              <LanguageRow
                key={language.code}
                language={language}
                selected={language.code === value}
                onPress={() => choose(language.code)}
              />
            ))}
          </View>
        ) : null}
      </Modal>
    </>
  );
}

/** Every language as a row, for a settings page. */
export function LanguageList({
  value,
  onChange,
  label,
}: {
  value: Language;
  onChange: (language: Language) => void;
  label: string;
}) {
  return (
    <View style={styles.list} accessibilityLabel={label}>
      {LANGUAGES.map((language, index) => (
        <LanguageRow
          key={language.code}
          language={language}
          selected={language.code === value}
          onPress={() => {
            if (language.code !== value) onChange(language.code);
          }}
          divided={index > 0}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  buttonText: { color: colors.ink, fontSize: 15, fontWeight: '600' },
  pressed: { opacity: 0.7 },
  menu: {
    position: 'absolute',
    minWidth: 200,
    paddingVertical: 6,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
    ...shadows.floating,
  },
  list: { borderRadius: radius.card, backgroundColor: colors.surface, overflow: 'hidden' },
  row: {
    minHeight: 52,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  divided: { borderTopWidth: 1, borderTopColor: colors.line },
  rowText: { flex: 1, color: colors.ink2, fontSize: 16, fontWeight: '500' },
  rowTextSelected: { color: colors.ink, fontWeight: '600' },
});
