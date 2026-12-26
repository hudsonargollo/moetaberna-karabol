import { ActivityIndicator, Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { color } from '@karaokebo/shared';
import { Text } from './Text';
import { surface } from '../lib/webStyles';
import { colors, fonts, radius, spacing } from '../theme';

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
  const ink = variant === 'primary' ? color.onAccent : variant === 'ghost' ? colors.ink : tone ?? colors.inkSoft;
  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      {...(variant === 'primary' && !isDisabled ? surface('cut') : null)}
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
  // Amber for the one main action, a bone edge on dark for the rest.
  primary: { backgroundColor: color.gold },
  ghost: { backgroundColor: 'rgba(14,12,11,0.82)', borderWidth: 1.5, borderColor: colors.ink },
  textOnly: { minHeight: 44, paddingVertical: spacing.sm },
  disabled: { backgroundColor: colors.surface3, borderWidth: 1, borderColor: colors.lineStrong },
  pressed: { opacity: 0.85, transform: [{ translateY: 1 }] },
  label: { fontSize: 17, fontFamily: fonts.display, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.8, textAlign: 'center' },
  labelTextOnly: { fontSize: 14, fontFamily: fonts.body, fontWeight: '700', textTransform: 'none', textDecorationLine: 'underline' },
});
