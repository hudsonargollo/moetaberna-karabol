import { surface } from '../lib/webStyles';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../components/Text';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { BATTLE_LEAD, BATTLE_RIVAL, SocketEvent, VOTE_OPTIONS, isBattle, type VoteTally } from '@karaokebo/shared';
import type { RootStackParamList } from '../../App';
import { api, type OpenPerformance, type QueueEntry } from '../lib/api';
import { authStore } from '../lib/authStore';
import { needsSeat, withSeat } from '../lib/entry';
import { ballotStore } from '../lib/ballotStore';
import { joinVenue } from '../lib/socket';
import { BottomNav } from '../components/BottomNav';
import { MascotBlock } from '../components/MascotBlock';
import { MessageSlider } from '../components/MessageSlider';
import { momentPose } from '../lib/crew';
import { colors, spacing, type, radius } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Vote'>;

// 3.4 Peer voting — the crowd's ballot. One emoji per number, so the row reads
// without translation and a drunk table can tap the crown. Re-tapping changes the
// vote until the window closes. The ballot belongs to the song that just ended:
// NOW_PLAYING no longer opens it, VOTE_OPEN does.
export function VoteScreen({ route, navigation }: Props) {
  const { venueId, tableId } = route.params;
  const [open, setOpen] = useState<OpenPerformance | null>(null);
  const [closed, setClosed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState<number | null>(null);
  const [pose] = useState(() => momentPose('vote'));

  const reload = useCallback(() => {
    api
      .getOpenPerformance(venueId)
      .then((data) => {
        setOpen(data);
        setClosed(false);
        setError(null);
      })
      .catch(() => setError('No se pudo cargar la actuación'));
  }, [venueId]);

  useEffect(() => {
    reload();
    let disposed = false;
    let socket: ReturnType<typeof joinVenue> | null = null;
    const onOpen = () => reload();
    const onUpdate = (p: { queueEntryId: string; tally: VoteTally }) =>
      setOpen((cur) => (cur?.entry && cur.entry.id === p.queueEntryId ? { ...cur, tally: p.tally } : cur));
    const onFinal = (p: { queueEntryId: string; tally: VoteTally }) => {
      setOpen((cur) => (cur?.entry && cur.entry.id === p.queueEntryId ? { ...cur, tally: p.tally } : cur));
      setClosed(true);
    };

    authStore.getToken().then((token) => {
      if (!token || disposed) return;
      socket = joinVenue(token, venueId);
      socket.on(SocketEvent.VOTE_OPEN, onOpen);
      socket.on(SocketEvent.VOTE_FINAL, onFinal);
      socket.on(SocketEvent.VOTE_UPDATE, onUpdate);
    });

    return () => {
      disposed = true;
      socket?.off(SocketEvent.VOTE_OPEN, onOpen);
      socket?.off(SocketEvent.VOTE_FINAL, onFinal);
      socket?.off(SocketEvent.VOTE_UPDATE, onUpdate);
    };
  }, [venueId, reload]);

  async function vote(value: number) {
    if (!open?.entry) return;
    setSending(value);
    setError(null);
    try {
      const entryId = open.entry.id;
      const tally = await withSeat(() => api.castVote(entryId, value));
      setOpen({ ...open, tally, myVote: value });
      ballotStore.refresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      // Both 403s come from the server already phrased for the patron — voting on
      // your own song and not being seated at a table are different problems, and
      // guessing at one of them here sent people to the wrong fix.
      if (needsSeat(err)) {
        navigation.replace('TableJoin');
        return;
      }
      const detail = msg.replace(/^\d+\s+/, '');
      setError(msg.includes('409') ? 'La votación ya cerró' : msg.includes('403') && detail ? detail : 'No se pudo enviar tu voto');
    } finally {
      setSending(null);
    }
  }

  const entry: QueueEntry | null = open?.entry ?? null;
  const tally = open?.tally ?? null;
  const seat = entry?.table?.label || entry?.tableLabel || 'Tu mesa';
  const chosen = open?.myVote ?? 0;
  // A battle ballot picks one of the two singers; the rest is one emoji a number.
  const battle = !!entry && isBattle(entry);
  const options = battle
    ? [
        { value: BATTLE_LEAD, emoji: '🎤', label: entry.leadName ?? 'Cantante' },
        { value: BATTLE_RIVAL, emoji: '⚔', label: entry.partnerName ?? 'Rival' },
      ]
    : VOTE_OPTIONS;
  const sideVotes = (value: number) => tally?.distribution[value - 1] ?? 0;

  return (
    <View style={styles.screen} {...surface('wall')}>
      <View style={styles.header}>
        <Text style={styles.title} {...surface('title')}>{entry && closed ? 'Votación cerrada' : 'Vota'}</Text>
      </View>

      {!entry ? (
        <View style={styles.center}>
          <MascotBlock label="MOE'S MOTTE" accent={colors.gold} variant="figure" size={172} aspect={pose.aspect} source={pose.img} />
          <Text style={styles.empty}>Nadie está cantando ahora mismo.</Text>
          <Text style={styles.emptyHint}>Te avisamos aquí en cuanto termine la canción.</Text>
        </View>
      ) : (
        <View style={styles.body}>
          <Text style={styles.nowTitle} numberOfLines={2}>
            {entry.singerName ?? seat} · «{entry.title}»
          </Text>

          {open?.isMine ? (
            <Text style={styles.notice}>Es tu actuación — el público te vota a ti 🎤</Text>
          ) : (
            <View style={styles.ballot}>
              {options.map((option) => {
                const picked = chosen === option.value;
                return (
                  <Pressable accessibilityRole="button"
                    key={option.value}
                    disabled={closed || sending !== null}
                    accessibilityState={{ selected: picked, disabled: closed || sending !== null }}
                    onPress={() => vote(option.value)}
                    style={({ pressed }) => [
                      styles.option,
                      picked && styles.optionPicked,
                      pressed && { opacity: 0.6 },
                      sending === option.value && { opacity: 0.4 },
                    ]}
                  >
                    <Text style={styles.optionEmoji}>{option.emoji}</Text>
                    <Text style={[styles.optionLabel, picked && styles.optionLabelPicked]}>{option.label}</Text>
                  </Pressable>
                );
              })}
            </View>
          )}

          {chosen > 0 && !open?.isMine && (
            <Text style={styles.myVote}>
              {closed ? 'Tu voto quedó registrado' : 'Tu voto ya está dentro — toca otro si cambias de idea'}
            </Text>
          )}
          {error && <Text style={styles.error}>{error}</Text>}

          <View style={styles.tallyCard}>
            <Text style={styles.tallyBig}>
              {battle ? `${sideVotes(BATTLE_LEAD)} — ${sideVotes(BATTLE_RIVAL)}` : tally && tally.averageVote !== null ? `${tally.averageVote.toFixed(1)} ★` : '— ★'}
            </Text>
            <Text style={styles.tallySub}>
              {tally?.voteCount ? `${tally.voteCount} ${tally.voteCount === 1 ? 'voto' : 'votos'} del público` : 'Sé el primero en votar'}
            </Text>
          </View>

          <MessageSlider venueId={venueId} />
        </View>
      )}

      <BottomNav active="Queue" navigation={navigation} venueId={venueId} tableId={tableId} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  header: { paddingTop: spacing.xl, paddingHorizontal: spacing.xl, paddingBottom: spacing.sm },
  title: { color: colors.ink, fontSize: 24, ...type.heading },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md },
  empty: { color: colors.ink, fontSize: 16, fontWeight: '600' },
  emptyHint: { color: colors.inkFaint, fontSize: 13 },
  body: { flex: 1, paddingHorizontal: spacing.xl, paddingTop: spacing.lg, gap: spacing.md },
  nowTitle: { color: colors.ink, fontSize: 20, fontWeight: '700' },
  notice: { color: colors.inkFaint, fontSize: 14, marginTop: spacing.md },
  ballot: { flexDirection: 'row', justifyContent: 'space-between', marginTop: spacing.lg, gap: 6 },
  option: {
    borderRadius: radius.md,
    flex: 1,
    alignItems: 'center',
    gap: 4,
    paddingVertical: spacing.md,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface2,
  },
  optionPicked: { borderColor: colors.lime, backgroundColor: 'rgba(242,172,58,0.12)' },
  optionEmoji: { fontSize: 30 },
  optionLabel: { color: colors.inkFaint, fontSize: 12, letterSpacing: 0.4, fontWeight: '700', textAlign: 'center' },
  optionLabelPicked: { color: colors.lime },
  myVote: { color: colors.inkFaint, fontSize: 12, textAlign: 'center' },
  error: { color: colors.danger, fontSize: 13, textAlign: 'center' },
  tallyCard: {
    borderRadius: radius.lg,
    marginTop: spacing.lg,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.line,
    padding: spacing.lg,
    alignItems: 'center',
  },
  tallyBig: { color: colors.lime, fontSize: 40, fontWeight: '800' },
  tallySub: { color: colors.inkFaint, fontSize: 13, marginTop: 4 },
});
