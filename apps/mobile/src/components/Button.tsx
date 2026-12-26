import { ActivityIndicator, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { color } from '@karaokebo/shared';
import { Text } from './Text';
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
  const ink = variant === 'primary' ? color.onRust : variant === 'ghost' ? color.paperInk : tone ?? colors.inkSoft;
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
        variant === 'ghost' && [styles.ghost, tone ? { borderBottomColor: tone } : null],
        variant === 'text' && styles.textOnly,
        isDisabled && variant !== 'text' && styles.disabled,
        pressed && !isDisabled && styles.pressed,
        style,
      ]}
    >
      {variant === 'primary' && !isDisabled ? <View style={styles.stitch} pointerEvents="none" /> : null}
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
  // Rust plate with a stitched edge, and cardboard strips glued slightly askew for the rest.
  // The thick lower edge is the hard shadow.
  primary: { backgroundColor: color.rust, borderBottomWidth: 4, borderBottomColor: '#5e2413' },
  stitch: { position: 'absolute', top: 4, right: 4, bottom: 4, left: 4, borderWidth: 1, borderStyle: 'dashed', borderColor: '#ffe6b798', borderRadius: radius.sm },
  ghost: { backgroundColor: color.paper, borderBottomWidth: 4, borderBottomColor: '#8a6b48', transform: [{ rotate: '-0.6deg' }] },
  textOnly: { minHeight: 44, paddingVertical: spacing.sm },
  disabled: { backgroundColor: colors.surface3, borderWidth: 1, borderColor: colors.lineStrong },
  pressed: { opacity: 0.85, transform: [{ translateY: 2 }] },
  label: { fontSize: 17, fontFamily: fonts.display, letterSpacing: 0.8, textAlign: 'center' },
  labelTextOnly: { fontSize: 14, fontWeight: '700', textDecorationLine: 'underline' },
});
