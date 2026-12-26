import { useEffect, useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Text } from './Text';
import { api } from '../lib/api';
import { colors, radius, spacing, type } from '../theme';

const REFRESH_MS = 30_000;

/**
 * The hook and the card say so when the bar is not doing karaoke tonight, because a requested song
 * then waits instead of playing. Nothing shows on karaoke nights, or when the
 * answer is unknown. Staff can switch a night on, so it keeps asking.
 */
export function useNoKaraokeTonight(venue: string) {
  const [off, setOff] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = () =>
      api
        .getTonight(venue)
        .then((t) => alive && setOff(t.mode === 'billboard'))
        .catch(() => {});
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [venue]);

  return off;
}

export function TonightNotice({ off, style }: { off: boolean; style?: StyleProp<ViewStyle> }) {
  if (!off) return null;

  return (
    <View style={[styles.box, style]} accessibilityRole="alert">
      <Text style={styles.title}>Esta noche no hay karaoke</Text>
      <Text style={styles.body}>
        Hay karaoke miércoles y jueves. Tu canción queda en espera; si quieres cantar hoy, avisa en la barra.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.gold,
    backgroundColor: colors.surface2,
    padding: spacing.md,
    marginHorizontal: spacing.xl,
    marginTop: spacing.sm,
    gap: spacing.xs,
  },
  title: { color: colors.gold, fontSize: 16, ...type.heading },
  body: { color: colors.ink, fontSize: 14, lineHeight: 20 },
});
