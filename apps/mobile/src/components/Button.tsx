import { ActivityIndicator, Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { Text } from './Text';
import { colors, radius, spacing } from '../theme';

type Props = {
  title: string;
  onPress: () => void;
  /** primary: the one gold action of a screen. ghost: every other action. text: the quiet way out. */
  variant?: 'primary' | 'ghost' | 'text';
  /** Accent for a ghost or text button that belongs to something coloured (a contestant, a warning). */
  tone?: string;
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
};

export function Button({ title, onPress, variant = 'primary', tone, disabled, loading, style, accessibilityLabel }: Props) {
  const isDisabled = disabled || loading;
  const ink = variant === 'primary' ? colors.limeInk : tone ?? (variant === 'text' ? colors.inkSoft : colors.ink);
  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      style={({ pressed }) => [
        styles.base,
        variant === 'primary' && styles.primary,
        variant === 'ghost' && [styles.ghost, tone ? { borderColor: tone } : null],
        variant === 'text' && styles.textOnly,
        isDisabled && variant !== 'text' && styles.disabled,
        pressed && !isDisabled && styles.pressed,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={ink} />
      ) : (
        <Text
          style={[
            styles.label,
            { color: isDisabled ? colors.inkFaint : ink },
            variant === 'text' && styles.labelTextOnly,
          ]}
        >
          {title}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    borderRadius: radius.md,
    minHeight: 48,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primary: { backgroundColor: colors.lime },
  ghost: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.controlBorder },
  textOnly: { minHeight: 44, paddingVertical: spacing.sm },
  disabled: { backgroundColor: colors.surface3, borderWidth: 1, borderColor: colors.lineStrong },
  pressed: { opacity: 0.85 },
  label: { fontSize: 15, fontWeight: '800', textAlign: 'center' },
  labelTextOnly: { fontSize: 14, fontWeight: '700', textDecorationLine: 'underline' },
});
