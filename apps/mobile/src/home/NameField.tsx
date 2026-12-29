import { useState } from 'react';
import { StyleSheet } from 'react-native';
import { colors, radius } from '../theme';
import { TextInput } from '../ui/Text';

/** Touch the field, type, leave it: the name is saved. Emptied, it comes back. */
export function NameField({
  label,
  value,
  onSave,
}: {
  label: string;
  value: string;
  onSave: (name: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <TextInput
      accessibilityLabel={label}
      maxLength={100}
      value={draft ?? value}
      autoCorrect={false}
      returnKeyType="done"
      onChangeText={setDraft}
      onBlur={() => {
        const name = draft?.trim();
        setDraft(null);
        if (name && name !== value) onSave(name);
      }}
      style={styles.input}
    />
  );
}

const styles = StyleSheet.create({
  input: {
    minHeight: 50,
    paddingHorizontal: 14,
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    backgroundColor: colors.surface,
    color: colors.ink,
    fontSize: 16,
  },
});
