import { surface } from '../lib/webStyles';
import { useEffect, useState } from 'react';
import { FlatList, Image, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../components/Text';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../../App';
import { api, type LeaderboardRow } from '../lib/api';
import { MascotBlock } from '../components/MascotBlock';
import { TypedBubble } from '../components/TypedBubble';
import { momentPose, pickDuo } from '../lib/crew';
import { colors, spacing, type, radius } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Leaderboard'>;

type Scope = 'tonight' | 'all';

// 07 Leaderboard — real ranking from GET /venues/:id/leaderboard. `points` is the
// weighted score the api computes (crowd turnout x song variety), so the meta line
// can say honestly how many songs and how many votes a row is built from. No
// per-user mascot (the crew pick isn't tied to this row server-side) and no
// "victorias" (there is no Battle model yet).
export function LeaderboardScreen({ route }: Props) {
  const { venueId } = route.params;
  const [scope, setScope] = useState<Scope>('tonight');
  const [rows, setRows] = useState<LeaderboardRow[] | null>(null);
  const [pose] = useState(pickDuo);
  const [champion] = useState(() => momentPose('ranking'));

  useEffect(() => {
    setRows(null);
    api
      .getLeaderboard(venueId, scope)
      .then((data) => setRows(data.ranking))
      .catch(() => setRows([]));
  }, [venueId, scope]);

  const [queen, second, third, ...rest] = rows ?? [];

  return (
    <View style={styles.screen} {...surface('wall')}>
      {/* The crew waits at the podium behind the standings. */}
      <View pointerEvents="none" style={styles.hostBackdrop}>
        <Image source={pose.img} style={styles.hostFigure} resizeMode="contain" />
      </View>
      <View style={styles.layerContent}>
        <View style={styles.header}>
          <View style={styles.tabs}>
            <Pressable accessibilityRole="button" accessibilityState={{ selected: scope === 'tonight' }} onPress={() => setScope('tonight')} style={[styles.tab, scope === 'tonight' && styles.tabOn]}>
              <Text style={[styles.tabText, scope === 'tonight' && styles.tabTextOn]}>ESTA NOCHE</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityState={{ selected: scope === 'all' }} onPress={() => setScope('all')} style={[styles.tab, scope === 'all' && styles.tabOn]}>
              <Text style={[styles.tabText, scope === 'all' && styles.tabTextOn]}>SIEMPRE</Text>
            </Pressable>
          </View>
        </View>

        {rows === null ? (
          <Text style={styles.empty}>Cargando…</Text>
        ) : queen ? (
          <>
            {/* Podium first: the top three of the night, then everyone else. */}
            <View style={styles.podium}>
              {[second, queen, third].map((row, i) => {
                const place = [2, 1, 3][i];
                if (!row) return <View key={place} style={styles.podiumGap} />;
                return (
                  <View key={place} style={[styles.podiumSlot, place === 1 && styles.podiumSlotTop]}>
                    <Text style={styles.podiumMedal}>{place === 1 ? '👑' : place === 2 ? '🥈' : '🥉'}</Text>
                    <Text style={styles.podiumName} numberOfLines={1}>
                      {row.displayName ?? 'Cantante'}
                    </Text>
                    <Text style={styles.podiumPts}>{row.points}</Text>
                    <Text style={styles.podiumMeta}>{scope === 'tonight' ? 'hoy' : 'acumulado'}</Text>
                  </View>
                );
              })}
            </View>

            <FlatList
              data={rest}
              keyExtractor={(item) => item.userId}
              contentContainerStyle={styles.list}
              renderItem={({ item, index }) => (
                <View style={styles.row}>
                  <Text style={styles.rowPos}>{index + 4}</Text>
                  <MascotBlock label={item.displayName ?? '?'} accent={colors.ink} size={36} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowName}>{item.displayName ?? 'Cantante'}</Text>
                    <Text style={styles.rowMeta}>{metaLine(item, scope)}</Text>
                  </View>
                  <Text style={styles.rowPts}>{item.points}</Text>
                </View>
              )}
            />
          </>
        ) : (
          <Text style={styles.empty}>
            {scope === 'tonight' ? 'Nadie ha cantado todavía esta noche.' : 'Todavía no hay actuaciones puntuadas.'}
          </Text>
        )}

        <View style={styles.mcRow}>
          <MascotBlock label="MOE'S MOTTE" accent={colors.gold} variant="figure" size={148} aspect={champion.aspect} source={champion.img} />
          <TypedBubble accent={colors.cyan} text="¿Quién se anima a subir al trono esta noche?" style={{ flex: 1, maxWidth: undefined }} />
        </View>
      </View>
    </View>
  );
}

function metaLine(row: LeaderboardRow, scope: Scope): string {
  const songs = `${row.songs} ${row.songs === 1 ? 'canción' : 'canciones'}`;
  const stars = row.average !== null ? ` · ★ ${row.average.toFixed(1)}` : '';
  const votes = row.votes ? ` · ${row.votes} ${row.votes === 1 ? 'voto' : 'votos'}` : '';
  return `${songs}${stars}${votes}${scope === 'tonight' ? ' hoy' : ''}`;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  hostBackdrop: { position: 'absolute', right: -6, bottom: 210, width: 168, height: 384, opacity: 0.2, zIndex: 0 },
  hostFigure: { width: '100%', height: '100%' },
  layerContent: { flex: 1, position: 'relative', zIndex: 1 },
  header: { padding: spacing.xl, paddingTop: spacing.md, paddingBottom: spacing.sm },
  tabs: { flexDirection: 'row', gap: 6 },
  tab: { flex: 1, minHeight: 44, justifyContent: 'center', alignItems: 'center', borderRadius: radius.sm, borderWidth: 1, borderColor: colors.controlBorder },
  tabOn: { borderColor: colors.lime, backgroundColor: 'rgba(242,172,58,0.12)' },
  tabText: { color: colors.inkFaint, fontSize: 12, letterSpacing: 1, fontWeight: '700' },
  tabTextOn: { color: colors.lime },
  empty: { color: colors.inkFaint, fontSize: 14, textAlign: 'center', marginTop: spacing.xl },
  podium: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.sm,
    marginHorizontal: spacing.xl,
    marginTop: spacing.sm,
  },
  podiumGap: { flex: 1 },
  podiumSlot: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
    paddingVertical: spacing.md,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface2,
  },
  podiumSlotTop: {
    borderColor: 'rgba(242,172,58,0.5)',
    backgroundColor: 'rgba(242,172,58,0.1)',
    paddingTop: spacing.lg,
    paddingBottom: spacing.lg,
  },
  podiumMedal: { fontSize: 22 },
  podiumName: { color: colors.ink, fontSize: 13, fontWeight: '700' },
  podiumPts: { color: colors.lime, fontSize: 19, fontWeight: '800' },
  podiumMeta: { color: colors.inkFaint, fontSize: 12 },
  list: { paddingHorizontal: spacing.xl, paddingTop: spacing.md },
  row: {
    flexDirection: 'row',
    gap: spacing.md,
    alignItems: 'center',
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  rowPos: { color: colors.inkFaint, fontSize: 14, fontWeight: '700', width: 20 },
  rowName: { fontSize: 14, fontWeight: '600', color: colors.ink },
  rowMeta: { color: colors.inkFaint, fontSize: 12 },
  rowPts: { fontSize: 14, fontWeight: '700', color: colors.ink },
  mcRow: {
    borderRadius: radius.sm,
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'center',
    // The MC block belongs on the floor of the screen; the standings scroll into
    // the slack above it instead of leaving a hole under the card.
    marginHorizontal: spacing.xl,
    marginTop: 'auto',
    marginBottom: spacing.xl,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.line,
    padding: spacing.md,
  },
});
