import type { ComponentProps } from 'react';
import { StyleSheet, View } from 'react-native';
import { colors, radius } from '../theme';
import { Text, TextInput } from './Text';

/** A question of a form: its label above, the answer in one plain field. */
export function Field({
  label,
  hint,
  half = false,
  ...input
}: { label: string; hint?: string; half?: boolean } & Omit<
  ComponentProps<typeof TextInput>,
  'style'
>) {
  return (
    <View style={[styles.field, half && styles.half]}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.ink4}
        selectionColor={colors.blue}
        autoCorrect={false}
        {...input}
        style={fieldInput}
      />
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 8 },
  half: { flex: 1, minWidth: 0 },
  label: { color: colors.ink, fontSize: 15, lineHeight: 20, fontWeight: '600' },
  input: {
    minHeight: 50,
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    backgroundColor: colors.surface,
    color: colors.ink,
    paddingHorizontal: 14,
    fontSize: 16,
  },
  hint: { color: colors.ink3, fontSize: 14, lineHeight: 20 },
});

/** The look of a field, for the ones placed next to a button. */
export const fieldInput = styles.input;
