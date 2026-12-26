import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from './Text';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { cleanSongTitle } from '@karaokebo/shared';
import type { RootStackParamList } from '../../App';
import { useBallot } from '../lib/ballotStore';
import { colors, radius, spacing } from '../theme';

type Props = {
  navigation: NativeStackNavigationProp<RootStackParamList>;
  venueId: string;
  tableId: string;
};

/**
 * The room has 60 seconds to score the song that just ended, and the window is
 * over before anyone scrolls to the Lista tab. This strip sits on every tab so
 * the ballot is visible wherever the patron happens to be.
 */
export function BallotBanner({ navigation, venueId, tableId }: Props) {
  const { open, secondsLeft } = useBallot();
  const entry = open?.entry;
  if (!entry || secondsLeft <= 0) return null;

  const seat = entry.table?.label || entry.tableLabel || 'Otra mesa';
  const singer = entry.singerName || entry.requestedBy?.displayName;
  const label = open?.isMine
    ? 'TU CANCIÓN · EL PÚBLICO VOTA'
    : open?.myVote != null
      ? 'TU VOTO YA ESTÁ DENTRO'
      : '★ VOTA LO QUE ACABAS DE OÍR';
  const accent = open?.isMine ? colors.cyan : open?.myVote != null ? colors.purple : colors.lime;

  return (
    <Pressable accessibilityRole="button"
      style={[styles.banner, { borderColor: accent, backgroundColor: `${accent}1f` }]}
      onPress={() => navigation.navigate('Vote', { venueId, tableId })}
    >
      <View style={{ flex: 1 }}>
        <Text style={[styles.label, { color: accent }]} numberOfLines={1}>
          {label}
        </Text>
        <Text style={styles.sub} numberOfLines={1}>
          {singer ? `${singer} · ` : ''}
          {seat} — &quot;{cleanSongTitle(entry.title)}&quot;
        </Text>
      </View>
      <Text style={[styles.clock, { color: accent }]}>{secondsLeft}s</Text>
      <Text style={[styles.chevron, { color: accent }]}>›</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  banner: {
    marginHorizontal: spacing.xl,
    marginTop: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  label: { fontSize: 12, fontWeight: '800', letterSpacing: 0.6 },
  sub: { color: colors.inkFaint, fontSize: 12, marginTop: 2 },
  clock: { fontSize: 17, fontWeight: '800' },
  chevron: { fontSize: 20, fontWeight: '800' },
});
