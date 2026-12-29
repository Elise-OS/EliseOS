import { Plus } from 'lucide-react-native';
import { Pressable, StyleSheet } from 'react-native';
import { colors } from '../theme';
import { Text } from '../ui/Text';

/** An action one may need, but not the one the page waits for. */
export function QuietButton({
  label,
  onPress,
  add = false,
  danger = false,
  expanded,
}: {
  label: string;
  onPress: () => void;
  add?: boolean;
  danger?: boolean;
  expanded?: boolean | undefined;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={expanded === undefined ? undefined : { expanded }}
      onPress={onPress}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}
    >
      {add ? <Plus size={18} strokeWidth={2} color={colors.blue} /> : null}
      <Text style={[styles.text, danger && styles.danger]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 46,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 12,
  },
  pressed: { backgroundColor: colors.fill },
  text: { color: colors.blue, fontSize: 16, fontWeight: '600', textAlign: 'center' },
  danger: { color: colors.alert },
});
