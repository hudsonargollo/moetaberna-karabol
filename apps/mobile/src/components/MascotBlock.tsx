import { useEffect, useRef, useState } from 'react';
import { Animated, Image, Pressable, StyleSheet, type ImageSourcePropType } from 'react-native';
import { Text } from './Text';
import { useReducedMotion } from '../lib/motion';
import { colors } from '../theme';

type Props = {
  label: string;
  accent: string;
  size?: number;
  source?: ImageSourcePropType;
  onTap?: () => void;
  style?: object;
  /**
   * `tile` (default) is a framed square avatar, good for small row icons.
   * `figure` drops the frame and follows the cutout's own proportions, so the
   * host reads as a person standing on the screen instead of a thumbnail in a box.
   */
  variant?: 'tile' | 'figure';
  /** width ÷ height of `source` — required for `figure` to reserve the right column. */
  aspect?: number;
  /** No idle bob, for a host standing on a floor. */
  still?: boolean;
};

// Moe's Motte mascot art (falls back to a lettered placeholder box if no
// `source` is given). Idle-bobs continuously; tapping fires a quick pop +
// the caller's onTap (used to cycle "poses").
export function MascotBlock({ label, accent, size = 96, source, onTap, style, variant = 'tile', aspect = 0.45, still = false }: Props) {
  const bob = useRef(new Animated.Value(0)).current;
  const pop = useRef(new Animated.Value(1)).current;

  const reduced = useReducedMotion();

  useEffect(() => {
    if (reduced || still) {
      bob.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(bob, { toValue: -10, duration: 1300, useNativeDriver: true }),
        Animated.timing(bob, { toValue: 0, duration: 1300, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [bob, reduced, still]);

  function handlePress() {
    Animated.sequence([
      Animated.timing(pop, { toValue: 0.85, duration: 80, useNativeDriver: true }),
      Animated.spring(pop, { toValue: 1, useNativeDriver: true }),
    ]).start();
    onTap?.();
  }

  // The cutout's real proportions come from `aspect`; the decode only refines them
  // for a caller that never passed one.
  const [ratio, setRatio] = useState(aspect);
  useEffect(() => setRatio(aspect || 0.45), [aspect]);
  const isFigure = variant === 'figure' && Boolean(source);

  const content = (
    <Animated.View
      style={[
        styles.box,
        isFigure
          ? {
              width: Math.round(size * ratio),
              height: size,
              backgroundColor: 'transparent',
              borderWidth: 0,
              overflow: 'visible',
            }
          : { width: size, height: size, borderColor: accent },
        { transform: [{ translateY: bob }, { scale: pop }] },
        style,
      ]}
    >
      {source ? (
        <Image
          source={source}
          style={styles.image}
          resizeMode="contain"
          onLoad={(e) => {
            // The typings stop at `source`, but both RNW and native hand the decoded
            // pixel size through here — that is the whole cutout's proportions.
            const { width, height } = (e.nativeEvent ?? {}) as { width?: number; height?: number };
            if (width && height) setRatio(width / height);
          }}
        />
      ) : (
        <Text style={[styles.label, { color: accent }]} numberOfLines={1}>
          {label}
        </Text>
      )}
    </Animated.View>
  );

  if (!onTap) return content;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={handlePress}>{content}</Pressable>;
}

const styles = StyleSheet.create({
  box: {
    backgroundColor: colors.surface2,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  image: { width: '100%', height: '100%' },
  label: { fontSize: 12, fontWeight: '800', letterSpacing: 0.5, textTransform: 'uppercase' },
});
