import { surface } from '../lib/webStyles';
import { useEffect, useState } from 'react';
import { FlatList, Image, Pressable, StyleSheet, View } from 'react-native';
import { Button } from '../components/Button';
import { Text } from '../components/Text';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { SocketEvent, cleanSongTitle } from '@karaokebo/shared';
import type { RootStackParamList } from '../../App';
import { api, type QueueEntry } from '../lib/api';
import { authStore } from '../lib/authStore';
import { ballotStore } from '../lib/ballotStore';
import { joinVenue } from '../lib/socket';
import { BallotBanner } from '../components/BallotBanner';
import { TonightNotice, useNoKaraokeTonight } from '../components/TonightNotice';
import { BottomNav } from '../components/BottomNav';
import { MascotBlock } from '../components/MascotBlock';
import { TypedBubble } from '../components/TypedBubble';
import { EqBars } from '../components/EqBars';
import { QueueRowMotion } from '../components/QueueRowMotion';
import { momentPose, pickDuo } from '../lib/crew';
import { useBallot } from '../lib/ballotStore';
import { colors, spacing, type, radius } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Queue'>;

// The crew comments on the queue — tapping them cycles the line, matching
// the mockup's mascot commentary (no backend for this, just flavor text).
const CREW_LINES = [
  '¡Qué notón! Next up en la lista 🎤',
  'Nadie se salva de cantar esta noche.',
  '¡Ese aplauso se sintió hasta la barra!',
  'Prepárate, que tu turno se acerca.',
];

// 03 La Lista — 3.2/3.3 live queue view. Takes the singer (not their whole
// table) to "¡TE TOCA!" when their song starts playing; calls the patron back to
// vote the moment a song ends.
export function QueueScreen({ route, navigation }: Props) {
  const { venueId, tableId } = route.params;
  const [entries, setEntries] = useState<QueueEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [lineIdx, setLineIdx] = useState(0);
  const [pose] = useState(pickDuo);
  // A duet or a battle only joins the list once the other phone says yes. Until
  // then it waits here, so whoever asked does not think it got lost.
  const waiting = useBallot().invites.filter((i) => i.status === 'PENDING');
  const [cheer] = useState(() => momentPose('singing'));
  const noKaraoke = useNoKaraokeTonight(venueId);

  useEffect(() => {
    ballotStore.focus(venueId, tableId);
  }, [venueId, tableId]);

  useEffect(() => {
    let disposed = false;
    let socket: ReturnType<typeof joinVenue> | null = null;

    // Only the newest answer counts: a slower, older one would put the song
    // that just started back under SIGUIENTES.
    let latest = 0;
    function refresh() {
      const request = ++latest;
      api
        .getQueue(venueId)
        .then((data) => !disposed && request === latest && setEntries(data))
        .catch(() => !disposed && setError('No se pudo cargar la lista'));
    }
    refresh();

    const onNowPlaying = async (entry: QueueEntry) => {
      // The event carries the bare row, without the singer's name, so it only
      // moves the row we already have; the reload brings anything we lack.
      setEntries((rows) =>
        rows.map((row) => {
          if (row.id === entry.id) return { ...row, status: 'PLAYING' };
          return row.status === 'PLAYING' ? { ...row, status: 'COMPLETED' } : row;
        }),
      );
      refresh();
      // Same rule as "TU TURNO" on Home: the song belongs to whoever asked for it.
      const user = await authStore.getUser();
      if (!disposed && user && (entry.requestedById === user.id || entry.partnerId === user.id)) {
        navigation.navigate('YourTurn', { queueEntryId: entry.id, venueId, tableId, title: entry.title });
      }
    };

    // These listeners live on a shared, long-lived socket, so they have to come
    // off on unmount: every tab switch would otherwise stack another pair.
    authStore.getToken().then((token) => {
      if (!token || disposed) return;
      socket = joinVenue(token, venueId);
      socket.on(SocketEvent.QUEUE_STATE, refresh);
      socket.on(SocketEvent.QUEUE_SKIP, refresh);
      socket.on(SocketEvent.NOW_PLAYING, onNowPlaying);
    });

    return () => {
      disposed = true;
      socket?.off(SocketEvent.QUEUE_STATE, refresh);
      socket?.off(SocketEvent.QUEUE_SKIP, refresh);
      socket?.off(SocketEvent.NOW_PLAYING, onNowPlaying);
    };
  }, [venueId, tableId, navigation]);

  // Read from the list, so it has the singer's name, is there for whoever opens
  // the screen mid-song and goes away when the song ends.
  const nowPlaying = entries.find((e) => e.status === 'PLAYING');
  const upcoming = entries.filter((e) => e.status === 'PENDING');
  // The list rows carry the label the bar gave the table; a raw id never belongs
  // on a screen the patron reads.
  const myTableLabel = (entries as any[]).find((e) => e.tableId === tableId)?.tableLabel as string | undefined;

  return (
    <View style={styles.screen} {...surface('wall')}>
      {/* An empty list is still the bar: the crew waits behind the rows. */}
      <View pointerEvents="none" style={styles.hostBackdrop}>
        <Image source={pose.img} style={styles.hostFigure} resizeMode="contain" />
      </View>
      <View style={styles.layerContent}>
      <View style={styles.header}>
        <Text style={styles.title} {...surface('title')}>
          La Lista <Text style={{ color: colors.lime }}>· {upcoming.length}</Text>
        </Text>
        <Text style={styles.sub}>{myTableLabel ?? 'Tu mesa'}</Text>
      </View>

      {error && <Text style={styles.error}>{error}</Text>}

      <TonightNotice off={noKaraoke} />

      {nowPlaying && (
        <View style={styles.nowCard}>
          <MascotBlock
            label="MOE'S MOTTE"
            accent={colors.gold}
            variant="figure"
            size={118}
            aspect={cheer.aspect}
            source={cheer.img}
            onTap={() => setLineIdx((n) => (n + 1) % CREW_LINES.length)}
          />
          <View style={{ flex: 1 }}>
            <Text style={styles.nowLabel}>AHORA CANTA</Text>
            <Text style={styles.nowTitle} numberOfLines={2}>
              {nowPlaying.singerName ? `${nowPlaying.singerName} · ` : ''}
              {nowPlaying.tableLabel || 'Mesa'} — &quot;{cleanSongTitle(nowPlaying.title)}&quot;
            </Text>
            <View style={{ marginTop: spacing.xs }}>
              <EqBars />
            </View>
          </View>
          <TypedBubble
            accent={colors.gold}
            text={CREW_LINES[lineIdx]}
            style={{ position: 'absolute', top: -14, right: 8 }}
          />
        </View>
      )}

      {/* The call-back to vote: a song just finished and the room has 60s. The
          singer's own table is not excluded — a tablemate who didn't pick the
          song still votes, and the API only refuses the one who requested it. */}
      <BallotBanner navigation={navigation} venueId={venueId} tableId={tableId} />

      {waiting.map((invite) => (
        <Pressable
          key={invite.id}
          accessibilityRole="button"
          style={[styles.invite, { borderColor: invite.mode === 'BATTLE' ? colors.cyan : colors.purple }]}
          onPress={() => navigation.navigate('Battle', { venueId, tableId })}
        >
          <View style={{ flex: 1 }}>
            <Text style={styles.rowTitle} numberOfLines={1}>
              {invite.incoming
                ? invite.mode === 'BATTLE' ? `${invite.name} te reta` : `${invite.name} te invita a un dúo`
                : `Falta que ${invite.name} acepte`}
            </Text>
            <Text style={styles.rowSong} numberOfLines={1}>
              &quot;{cleanSongTitle(invite.title)}&quot;
            </Text>
            <Text style={styles.rowSong} numberOfLines={1}>
              {invite.incoming ? 'Toca para responder' : 'Aún no está en la lista'}
            </Text>
          </View>
          <Text style={[styles.modeTag, invite.mode === 'BATTLE' ? styles.modeTagBattle : styles.modeTagDuo]}>
            {invite.mode === 'BATTLE' ? 'BATTLE' : 'DÚO'}
          </Text>
        </Pressable>
      ))}

      <Text style={styles.sectionLabel}>SIGUIENTES</Text>
      <FlatList
        data={upcoming}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        ListEmptyComponent={<Text style={styles.empty}>Nadie en la lista todavía.</Text>}
        renderItem={({ item, index }) => (
          <QueueRowMotion index={index}>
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
          </QueueRowMotion>
        )}
      />

      <View style={styles.actions}>
        <Button title="+ UNIRME A LA LISTA" onPress={() => navigation.replace('Home', { venueId, tableId })} style={styles.joinBtn} />
        <Button title="Ranking" variant="ghost" tone={colors.purple} onPress={() => navigation.navigate('Leaderboard', { venueId, tableId })} />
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
    borderRadius: radius.lg,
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
  nowLabel: { color: colors.cyan, fontSize: 12, letterSpacing: 1 },
  nowTitle: { color: colors.ink, fontSize: 16, fontWeight: '700', marginTop: 2 },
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
  modeTag: { borderRadius: radius.sm, fontSize: 12, fontWeight: '700', borderWidth: 1, paddingVertical: 3, paddingHorizontal: 7 },
  invite: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginHorizontal: spacing.xl,
    marginTop: spacing.sm,
    padding: spacing.md,
    minHeight: 56,
    borderRadius: radius.md,
    borderWidth: 1,
    borderStyle: 'dashed',
    backgroundColor: colors.surface2,
  },
  modeTagDuo: { color: colors.purple, borderColor: colors.purple },
  modeTagBattle: { color: colors.cyan, borderColor: colors.cyan },
  actions: { flexDirection: 'row', gap: spacing.sm, padding: spacing.xl, paddingTop: spacing.md },
  joinBtn: { flex: 1 },
});
