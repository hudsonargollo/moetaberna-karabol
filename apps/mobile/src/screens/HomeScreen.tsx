import { surface } from '../lib/webStyles';
import { useEffect, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Button } from '../components/Button';
import { Text } from '../components/Text';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { singerInitials, color } from '@karaokebo/shared';
import type { RootStackParamList } from '../../App';
import { api, type PrizeWallet, type QueueEntry } from '../lib/api';
import { authStore } from '../lib/authStore';
import { ballotStore } from '../lib/ballotStore';
import { syncAvatar } from '../lib/avatar';
import { TonightNotice, useNoKaraokeTonight } from '../components/TonightNotice';
import { BallotBanner } from '../components/BallotBanner';
import { InstallCard } from '../components/InstallCard';
import { BottomNav } from '../components/BottomNav';
import { AvatarBlock } from '../components/AvatarBlock';
import { PrizeMeter } from '../components/PrizeMeter';
import { RoomBackdrop } from '../components/RoomBackdrop';
import { pickDuo } from '../lib/crew';
import { colors, spacing, type, radius } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Home'>;

// The pair figure only ever gets the slack left between the calls to action and
// the nav rail, so it stays modest and the dashboard never needs to scroll.
const DUO_H = 148;

// 02 Home — Dashboard. The song picker itself lives in SongPickScreen: the same
// search-first flow a QR arrival walks, reached here by the two calls to action.
export function HomeScreen({ route, navigation }: Props) {
  const { venueId, tableId } = route.params;
  const [name, setName] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  const [myEntry, setMyEntry] = useState<{ position: number; entry: QueueEntry } | null>(null);
  const [myRank, setMyRank] = useState<{ points: number; place: number } | null>(null);
  const [prizes, setPrizes] = useState<PrizeWallet | null>(null);
  const [pose] = useState(pickDuo);

  // The ballot belongs to the room, not to a tab: keep the watch alive while
  // this screen is up. Mid song-picker the app sits on SongPick, which is not a
  // tab route, so the auto-open waits for the return.
  const noKaraoke = useNoKaraokeTonight(venueId);

  useEffect(() => {
    ballotStore.focus(venueId, tableId);
  }, [venueId, tableId]);

  useEffect(() => {
    Promise.all([authStore.getUser(), authStore.getGuestName()]).then(([u, guest]) => {
      // A guest queued under the name they typed; greet them with it.
      setName(u?.displayName ?? guest ?? 'Cantante');
    });
    syncAvatar().then(setPhoto);
  }, []);

  useEffect(() => {
    // "TU TURNO" is this person's song, not the table's: guests carry a user id
    // too, so both match on who asked for it. The position is in the whole list.
    Promise.all([api.getQueue(venueId), authStore.getUser()])
      .then(([entries, user]) => {
        const pending = entries.filter((e) => e.status === 'PENDING');
        const idx = user ? pending.findIndex((e) => e.requestedById === user.id || e.partnerId === user.id) : -1;
        setMyEntry(idx >= 0 ? { position: idx + 1, entry: pending[idx] } : null);
      })
      .catch(() => setMyEntry(null));

    // Real "tonight" points + rank — finds this user's own row in the venue
    // leaderboard (see GET /venues/:id/leaderboard). No streak here: there's
    // no consecutive-win tracking anywhere yet, so RACHA stays a dash below
    // rather than a made-up number.
    Promise.all([api.getLeaderboard(venueId), authStore.getUser()])
      .then(([board, user]) => {
        const rows = board.ranking;
        const idx = user ? rows.findIndex((r) => r.userId === user.id) : -1;
        setMyRank(idx >= 0 ? { points: rows[idx].points, place: idx + 1 } : null);
      })
      .catch(() => setMyRank(null));
  }, [venueId, tableId]);

  // A song finishes or a vote lands while this screen stays up, so it asks again.
  useEffect(() => {
    const load = () => api.getPrizes(venueId).then(setPrizes).catch(() => {});
    load();
    const timer = setInterval(() => navigation.isFocused() && load(), 30_000);
    const unsubscribe = navigation.addListener('focus', load);
    return () => {
      clearInterval(timer);
      unsubscribe();
    };
  }, [venueId, navigation]);

  const ready = prizes?.claims.find((c) => !c.redeemedAt);
  const next = prizes?.progress[0];

  function openPicker(startMode: 'solo' | 'duo' | 'battle' = 'solo') {
    navigation.navigate('SongPick', { venueId, tableId, initialMode: startMode });
  }

  return (
    <View style={styles.screen} {...surface('wall')}>
      <RoomBackdrop />

      <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <AvatarBlock photo={photo} label={singerInitials(name)} accent={colors.lime} size={48} />
          <View>
            <Text style={styles.greeting} {...surface('title')}>Hola, {name}</Text>
          </View>
        </View>
      </View>

      <View style={styles.statsRow}>
        <View style={styles.statCell}>
          <Text style={[styles.statNum, { color: colors.lime }]}>{myRank ? myRank.points : '—'}</Text>
          <Text style={styles.statLabel}>PUNTOS</Text>
        </View>
        <View style={styles.statCell}>
          <Text style={[styles.statNum, { color: colors.magenta }]}>—</Text>
          <Text style={styles.statLabel}>RACHA</Text>
        </View>
        <View style={styles.statCell}>
          <Text style={[styles.statNum, { color: colors.cyan }]}>{myRank ? `#${myRank.place}` : '—'}</Text>
          <Text style={styles.statLabel}>RANKING</Text>
        </View>
      </View>

      <TonightNotice off={noKaraoke} />

      <InstallCard />

      {(ready || next) && (
        <Pressable
          accessibilityRole="button"
          style={[styles.prizeCard, ready ? styles.prizeReady : null]}
          onPress={() => navigation.navigate('Wallet', { venueId })}
        >
          <View style={{ flex: 1 }}>
            {ready ? (
              <>
                <Text style={styles.prizeReadyTitle}>¡PREMIO LISTO!</Text>
                <Text style={styles.prizeReadyName} numberOfLines={1}>🍺 {ready.prizeName} · muestra el QR en la barra</Text>
              </>
            ) : (
              next && <PrizeMeter prize={next} note={prizes?.needsAccount ? 'Solo para cuentas registradas' : undefined} />
            )}
          </View>
          <Text style={styles.turnChevron}>›</Text>
        </Pressable>
      )}

      {myEntry && (
        <Pressable accessibilityRole="button" style={styles.turnCard} onPress={() => navigation.navigate('Queue', { venueId, tableId })}>
          <AvatarBlock photo={photo} label={singerInitials(name)} accent={colors.gold} size={52} />
          <View style={{ flex: 1 }}>
            <Text style={styles.turnLabel}>TU TURNO</Text>
            <Text style={styles.turnTitle}>#{myEntry.position} en la lista</Text>
            <Text style={styles.turnSong} numberOfLines={1}>
              "{myEntry.entry.title}"
            </Text>
          </View>
          <Text style={styles.turnChevron}>›</Text>
        </Pressable>
      )}

      <Pressable accessibilityRole="button" style={styles.pickCta} {...surface('cut')} onPress={() => openPicker('solo')}>
        <Text style={styles.pickCtaIcon}>🎶</Text>
        <View style={{ flex: 1 }}>
          <Text style={styles.pickCtaTitle}>ELEGIR CANCIÓN</Text>
        </View>
        <Text style={styles.pickCtaArrow}>→</Text>
      </Pressable>

      <View style={styles.dualRow}>
        <Button title="⚔ RETAR A BATTLE" variant="ghost" tone={colors.magenta} onPress={() => openPicker('battle')} style={styles.dualBtn} />
        <Button title="👥 PEDIR DÚO" variant="ghost" tone={colors.purple} onPress={() => openPicker('duo')} style={styles.dualBtn} />
      </View>

      {/* The slack the host used to fill now carries tonight's pair shot and
          keeps the ballot banner and the nav rail pinned to the bottom. */}
      <View style={styles.spacer}>
        <Image
          source={pose.img}
          style={{ width: Math.round(DUO_H * pose.aspect), height: DUO_H }}
          resizeMode="contain"
        />
      </View>
      </ScrollView>

      <BallotBanner navigation={navigation} venueId={venueId} tableId={tableId} />

      <BottomNav active="Home" navigation={navigation} venueId={venueId} tableId={tableId} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  spacer: { flexGrow: 1, minHeight: spacing.lg, alignItems: 'center', justifyContent: 'flex-end' },
  header: { paddingTop: spacing.xl, paddingHorizontal: spacing.xl, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  headerLeft: { flexDirection: 'row', gap: spacing.md, alignItems: 'center' },
  greeting: { color: colors.ink, fontSize: 22, ...type.heading },
  statsRow: { borderRadius: radius.sm, flexDirection: 'row', gap: 1, backgroundColor: colors.line, borderWidth: 1, borderColor: colors.line, marginHorizontal: spacing.xl, marginTop: spacing.md },
  statCell: { flex: 1, backgroundColor: colors.bg, padding: spacing.md, alignItems: 'center' },
  statNum: { fontSize: 22, fontWeight: '800' },
  statLabel: { color: colors.inkFaint, fontSize: 12, letterSpacing: 1, marginTop: 2 },
  body: { flex: 1 },
  bodyContent: { flexGrow: 1 },
  prizeCard: {
    borderRadius: radius.lg,
    marginHorizontal: spacing.xl,
    marginTop: spacing.md,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    padding: spacing.md,
    flexDirection: 'row',
    gap: spacing.md,
    alignItems: 'center',
  },
  prizeReady: { borderColor: colors.gold, borderWidth: 2 },
  prizeReadyTitle: { color: colors.gold, fontSize: 15, fontWeight: '800', letterSpacing: 1 },
  prizeReadyName: { color: colors.ink, fontSize: 13, marginTop: 2 },
  turnCard: {
    borderRadius: radius.lg,
    marginHorizontal: spacing.xl,
    marginTop: spacing.md,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: 'rgba(134,189,176,0.35)',
    padding: spacing.md,
    flexDirection: 'row',
    gap: spacing.md,
    alignItems: 'center',
  },
  turnLabel: { color: colors.cyan, fontSize: 12, letterSpacing: 1 },
  turnTitle: { color: colors.ink, fontSize: 15, fontWeight: '700' },
  turnSong: { color: colors.inkFaint, fontSize: 12 },
  turnChevron: { color: colors.inkFaint, fontSize: 22 },
  pickCta: {
    borderRadius: radius.md,
    marginHorizontal: spacing.xl,
    marginTop: spacing.md,
    backgroundColor: color.gold,
    padding: spacing.md,
    flexDirection: 'row',
    gap: spacing.md,
    alignItems: 'center',
  },
  pickCtaIcon: { width: 40, fontSize: 30, lineHeight: 36, textAlign: 'center' },
  pickCtaTitle: { color: color.onAccent, fontSize: 18, fontWeight: '800', lineHeight: 20 },
  pickCtaArrow: { color: color.onAccent, fontSize: 24, fontWeight: '800' },
  dualRow: { flexDirection: 'row', gap: spacing.sm, marginHorizontal: spacing.xl, marginTop: spacing.sm },
  dualBtn: { flex: 1, paddingHorizontal: spacing.sm },
});
