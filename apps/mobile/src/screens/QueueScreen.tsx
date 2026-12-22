import { useEffect, useState } from 'react';
import { FlatList, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { SocketEvent, cleanSongTitle } from '@karaokebo/shared';
import type { RootStackParamList } from '../../App';
import { api, type QueueEntry } from '../lib/api';
import { authStore } from '../lib/authStore';
import { getSocket } from '../lib/socket';
import { BottomNav } from '../components/BottomNav';
import { MascotBlock } from '../components/MascotBlock';
import { TypedBubble } from '../components/TypedBubble';
import { EqBars } from '../components/EqBars';
import { karabol } from '../assets/karabol';
import { colors, spacing, type } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Queue'>;

// El Pirata comments on the queue — tapping him cycles the line, matching
// the mockup's mascot commentary (no backend for this, just flavor text).
const ELPIRATA_LINES = [
  '¡Qué notón! Next up en la lista 🎤',
  'Nadie se salva de cantar esta noche.',
  '¡Ese aplauso se sintió hasta la barra!',
  'Prepárate, que tu turno se acerca.',
];

// 03 La Lista — 3.2/3.3 live queue view. Auto-advances to the performance
// screen when this table's entry starts playing; calls the patron back to vote
// the moment a song ends.
export function QueueScreen({ route, navigation }: Props) {
  const { venueId, tableId } = route.params;
  const [entries, setEntries] = useState<QueueEntry[]>([]);
  const [nowPlaying, setNowPlaying] = useState<QueueEntry | null>(null);
  const [ballot, setBallot] = useState<QueueEntry | null>(null);
  const [, setTick] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [lineIdx, setLineIdx] = useState(0);

  useEffect(() => {
    let cancelled = false;

    function refresh() {
      api
        .getQueue(venueId)
        .then((data) => !cancelled && setEntries(data))
        .catch(() => !cancelled && setError('No se pudo cargar la lista'));
    }
    refresh();

    // The ballot is a separate thing from the stage: it opens when a song ends
    // and closes 60s later, so the phone asks for it on its own clock.
    function checkBallot() {
      api
        .getOpenPerformance(venueId)
        .then((d) => !cancelled && setBallot(d.entry && d.entry.status !== 'PLAYING' ? d.entry : null))
        .catch(() => {});
    }
    checkBallot();

    authStore.getToken().then((token) => {
      if (!token || cancelled) return;
      const socket = getSocket(token);
      socket.emit(SocketEvent.QUEUE_JOIN, venueId);
      socket.on(SocketEvent.QUEUE_STATE, refresh);
      socket.on(SocketEvent.VOTE_OPEN, checkBallot);
      socket.on(SocketEvent.VOTE_FINAL, checkBallot);
      socket.on(SocketEvent.NOW_PLAYING, (entry: QueueEntry) => {
        setNowPlaying(entry);
        setBallot(null);
        if (entry.tableId === tableId) {
          navigation.navigate('YourTurn', { queueEntryId: entry.id, venueId, tableId, title: entry.title });
        }
      });
    });

    return () => {
      cancelled = true;
    };
  }, [venueId, tableId, navigation]);

  // Only runs while a ballot is actually open, so the countdown can expire on screen.
  useEffect(() => {
    if (!ballot?.votingClosesAt) return;
    const timer = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [ballot?.votingClosesAt]);

  const secondsLeft = ballot?.votingClosesAt
    ? Math.max(0, Math.round((new Date(ballot.votingClosesAt).getTime() - Date.now()) / 1000))
    : 0;

  const upcoming = entries.filter((e) => e.status === 'PENDING');
  // The list rows carry the label the bar gave the table; a raw id never belongs
  // on a screen the patron reads.
  const myTableLabel = (entries as any[]).find((e) => e.tableId === tableId)?.tableLabel as string | undefined;

  return (
    <View style={styles.screen}>
      {/* An empty list is still the bar: El Pirata waits behind the rows. */}
      <View pointerEvents="none" style={styles.hostBackdrop}>
        <Image source={karabol.crew.elpirata[1]} style={styles.hostFigure} resizeMode="contain" />
      </View>
      <View style={styles.layerContent}>
      <View style={styles.header}>
        <Text style={styles.title}>
          La Lista <Text style={{ color: colors.lime }}>· {upcoming.length}</Text>
        </Text>
        <Text style={styles.sub}>{myTableLabel ?? 'Tu mesa'}</Text>
      </View>

      {error && <Text style={styles.error}>{error}</Text>}

      {nowPlaying && (
        <View style={styles.nowCard}>
          <MascotBlock
            label="EL PIRATA"
            accent={colors.gold}
            variant="figure"
            size={118}
            aspect={karabol.crewAspect.elpirata[5]}
            source={karabol.crew.elpirata[5]}
            onTap={() => setLineIdx((n) => (n + 1) % ELPIRATA_LINES.length)}
          />
          <View style={{ flex: 1 }}>
            <Text style={styles.nowLabel}>AHORA CANTA</Text>
            <Text style={styles.nowTitle} numberOfLines={2}>
              {(nowPlaying as any).singerName ? `${(nowPlaying as any).singerName} · ` : ''}
              {(nowPlaying as any).tableLabel || 'Tu mesa'} — &quot;{cleanSongTitle(nowPlaying.title)}&quot;
            </Text>
            <View style={{ marginTop: spacing.xs }}>
              <EqBars />
            </View>
          </View>
          <TypedBubble
            accent={colors.gold}
            text={ELPIRATA_LINES[lineIdx]}
            style={{ position: 'absolute', top: -14, right: 8 }}
          />
        </View>
      )}

      {/* The call-back to vote: a song just finished and the room has 60s. */}
      {ballot && ballot.tableId !== tableId && (
        <Pressable style={styles.ballotCta} onPress={() => navigation.navigate('Vote', { venueId, tableId })}>
          <Text style={styles.ballotEmoji}>👑</Text>
          <View style={{ flex: 1 }}>
            <Text style={styles.ballotTitle}>VOTA LO QUE ACABAS DE OÍR</Text>
            <Text style={styles.ballotSub} numberOfLines={1}>
              {cleanSongTitle(ballot.title)}
            </Text>
          </View>
          <Text style={styles.ballotClock}>{secondsLeft}s</Text>
        </Pressable>
      )}

      <Text style={styles.sectionLabel}>SIGUIENTES EN LA LISTA</Text>
      <FlatList
        data={upcoming}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        ListEmptyComponent={<Text style={styles.empty}>Nadie en la lista todavía.</Text>}
        renderItem={({ item, index }) => (
          <View style={styles.row}>
            <Text style={[styles.pos, index === 0 && { color: colors.lime }]}>{index + 1}</Text>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle} numberOfLines={1}>
                {(item as any).singerName ? `${(item as any).singerName} · ` : ''}
                {(item as any).tableLabel || 'Mesa'}
              </Text>
              <Text style={styles.rowSong} numberOfLines={1}>
                &quot;{cleanSongTitle(item.title)}&quot;
              </Text>
            </View>
            {item.mode !== 'SOLO' && (
              <Text style={[styles.modeTag, item.mode === 'BATTLE' ? styles.modeTagBattle : styles.modeTagDuo]}>
                {item.mode === 'BATTLE' ? 'BATTLE' : 'DÚO'}
              </Text>
            )}
          </View>
        )}
      />

      <View style={styles.actions}>
        <Pressable style={styles.joinBtn} onPress={() => navigation.replace('Home', { venueId, tableId })}>
          <Text style={styles.joinBtnText}>+ UNIRME A LA LISTA</Text>
        </Pressable>
        <Pressable style={styles.rankBtn} onPress={() => navigation.navigate('Leaderboard', { venueId, tableId })}>
          <Text style={styles.rankBtnText}>⇅</Text>
        </Pressable>
      </View>

      <BottomNav active="Queue" navigation={navigation} venueId={venueId} tableId={tableId} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  hostBackdrop: { position: 'absolute', right: -8, bottom: 60, width: 196, height: 446, opacity: 0.24, zIndex: 0 },
  hostFigure: { width: '100%', height: '100%' },
  layerContent: { flex: 1, position: 'relative', zIndex: 1 },
  header: { paddingTop: spacing.xl, paddingHorizontal: spacing.xl, paddingBottom: spacing.sm },
  title: { color: colors.ink, fontSize: 24, ...type.heading },
  sub: { color: colors.inkFaint, fontSize: 13, marginTop: 2 },
  error: { color: colors.danger, fontSize: 13, paddingHorizontal: spacing.xl },
  nowCard: {
    marginHorizontal: spacing.xl,
    marginTop: spacing.sm,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.line,
    padding: spacing.md,
    flexDirection: 'row',
    gap: spacing.md,
    alignItems: 'center',
  },
  nowLabel: { color: colors.cyan, fontSize: 11, letterSpacing: 1 },
  nowTitle: { color: colors.ink, fontSize: 16, fontWeight: '700', marginTop: 2 },
  ballotCta: { marginHorizontal: spacing.xl, marginTop: spacing.sm, flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    borderWidth: 1, borderColor: colors.lime, backgroundColor: 'rgba(199,243,0,0.12)', padding: spacing.md },
  ballotEmoji: { fontSize: 26 },
  ballotTitle: { color: colors.lime, fontSize: 12, fontWeight: '800', letterSpacing: 0.6 },
  ballotSub: { color: colors.inkFaint, fontSize: 12, marginTop: 2 },
  ballotClock: { color: colors.lime, fontSize: 18, fontWeight: '800' },
  sectionLabel: { color: colors.inkFaint, fontSize: 12, letterSpacing: 1.2, paddingHorizontal: spacing.xl, marginTop: spacing.lg },
  list: { paddingHorizontal: spacing.xl, paddingTop: spacing.sm },
  empty: { color: colors.inkFaint, fontSize: 14, paddingVertical: spacing.lg, textAlign: 'center' },
  row: {
    flexDirection: 'row',
    gap: spacing.md,
    alignItems: 'center',
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  pos: { color: colors.inkFaint, fontSize: 14, fontWeight: '700', width: 20 },
  rowTitle: { color: colors.ink, fontSize: 14, fontWeight: '600' },
  rowSong: { color: colors.inkFaint, fontSize: 12 },
  modeTag: { fontSize: 10, fontWeight: '700', borderWidth: 1, paddingVertical: 3, paddingHorizontal: 7 },
  modeTagDuo: { color: colors.purple, borderColor: colors.purple },
  modeTagBattle: { color: colors.cyan, borderColor: colors.cyan },
  actions: { flexDirection: 'row', gap: spacing.sm, padding: spacing.xl, paddingTop: spacing.md },
  joinBtn: { flex: 1, backgroundColor: colors.lime, padding: spacing.md, alignItems: 'center' },
  joinBtnText: { color: colors.limeInk, fontWeight: '800', fontSize: 14 },
  rankBtn: { borderWidth: 1, borderColor: 'rgba(216,185,255,0.5)', paddingHorizontal: spacing.lg, justifyContent: 'center' },
  rankBtnText: { color: colors.purple, fontWeight: '700', fontSize: 16 },
});
