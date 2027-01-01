import { StyleSheet, View } from 'react-native';
import { prizeProgressText, type PrizeProgress } from '@karaokebo/shared';
import { Text } from './Text';
import { colors, radius, spacing } from '../theme';

/** One line of "how far to the next prize": name, count and a bar. */
export function PrizeMeter({ prize, note }: { prize: PrizeProgress; note?: string }) {
  const done = prize.doneTonight;
  const text =
    note ??
    (prize.heldTonight
      ? 'El bar borró un canje. Lo que sumaste sigue contando desde mañana.'
      : done
        ? 'Ya ganaste el de hoy. Sigues sumando.'
        : prizeProgressText(prize));
  return (
    <View style={styles.meter}>
      <Text style={styles.name} numberOfLines={1}>🍺 {prize.name}</Text>
      <Text style={styles.count}>{text}</Text>
      <View
        style={styles.track}
        role="progressbar"
        aria-label={`${prize.name}: ${prizeProgressText(prize)}`}
        aria-valuemin={0}
        aria-valuemax={prize.goalValue}
        aria-valuenow={prize.current}
      >
        <View style={[styles.fill, { width: `${(prize.current / prize.goalValue) * 100}%` }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  meter: { gap: spacing.xs },
  name: { color: colors.ink, fontSize: 15, fontWeight: '700' },
  count: { color: colors.inkSoft, fontSize: 13 },
  track: { height: 8, borderRadius: radius.pill, backgroundColor: colors.line, overflow: 'hidden', marginTop: spacing.xs },
  fill: { height: '100%', backgroundColor: colors.gold },
});
