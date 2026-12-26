import { useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../components/Text';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../../App';
import { ballotStore } from '../lib/ballotStore';
import { BallotBanner } from '../components/BallotBanner';
import { BottomNav } from '../components/BottomNav';
import { TypedBubble } from '../components/TypedBubble';
import { karabol } from '../assets/karabol';
import { colors, spacing, radius } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Battle'>;

// 05 Battle Mode — there's no battle backend yet, so this round and its two
// contestants are a fixed local demo; only the vote tally is live state.
const ROUND = { label: 'ROUND 2 · DUELO DE CUMBIA', left: 'MARISOL', right: 'DIEGO' };

const MC_LINES = [
  'Dos voces, un trono. ¡Vota ya!',
  '¡El público nunca miente, bro!',
  'Se está poniendo bueno esto…',
  '¡Griten por su favorito!',
];

export function BattleScreen({ route, navigation }: Props) {
  const { venueId, tableId } = route.params;
  const [votePink, setVotePink] = useState(96);
  const [voteLime, setVoteLime] = useState(88);
  const [lineIdx, setLineIdx] = useState(0);
  const [pow, setPow] = useState(false);
  const total = votePink + voteLime;
  const pinkPct = Math.round((votePink / total) * 100);

  // A ballot has to reach the patron wherever they are parked, and this is one of
  // the four tabs they can sit on.
  useEffect(() => {
    ballotStore.focus(venueId, tableId);
  }, [venueId, tableId]);

  function vote(setter: (fn: (v: number) => number) => void) {
    setter((v) => v + 1);
    setPow(true);
    setTimeout(() => setPow(false), 700);
  }

  function closeVoting() {
    const winnerLabel = votePink >= voteLime ? ROUND.left : ROUND.right;
    navigation.navigate('Winner', { venueId, tableId, winnerLabel, votePink, voteLime });
  }

  return (
    <View style={styles.screen}>
      <View style={styles.roundTag}>
        <Text style={styles.roundTagText}>{ROUND.label}</Text>
      </View>

      <View style={styles.duel}>
        <Image source={karabol.crew.eliana[5]} style={styles.duelImg} resizeMode="contain" />
        <Text style={styles.duelVs}>VS</Text>
        <Image source={karabol.crew.elpirata[3]} style={styles.duelImg} resizeMode="contain" />
      </View>
      <View style={styles.duelNames}>
        <Text style={[styles.sideName, { color: colors.magenta }]}>{ROUND.left}</Text>
        <Text style={[styles.sideName, { color: colors.lime }]}>{ROUND.right}</Text>
      </View>

      <View style={styles.voteSection}>
        <View style={styles.voteHeader}>
          <Text style={styles.voteLabel}>EL PÚBLICO DECIDE</Text>
          <Text style={styles.voteLabel}>{total} votos</Text>
        </View>
        <View style={styles.voteBar}>
          <View style={[styles.voteBarPink, { flex: pinkPct }]} />
          <View style={[styles.voteBarLime, { flex: 100 - pinkPct }]} />
        </View>
        <View style={styles.voteCounts}>
          <Text style={[styles.voteCount, { color: colors.magenta }]}>{votePink}</Text>
          <Text style={[styles.voteCount, { color: colors.lime }]}>{voteLime}</Text>
        </View>
      </View>

      <View style={styles.voteButtons}>
        {pow && (
          <View style={styles.powBadge}>
            <Text style={styles.powBadgeText}>¡POW!</Text>
          </View>
        )}
        <Pressable accessibilityRole="button" style={[styles.voteBtn, { borderColor: colors.magenta }]} onPress={() => vote(setVotePink)}>
          <Text style={[styles.voteBtnText, { color: colors.magenta }]}>🔥 {ROUND.left}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" style={[styles.voteBtn, { borderColor: colors.lime }]} onPress={() => vote(setVoteLime)}>
          <Text style={[styles.voteBtnText, { color: colors.lime }]}>🔥 {ROUND.right}</Text>
        </Pressable>
      </View>

      <View style={styles.mcRow}>
        <Pressable accessibilityRole="button" style={{ flex: 1 }} onPress={() => setLineIdx((n) => (n + 1) % MC_LINES.length)}>
          <TypedBubble
            accent={colors.magenta}
            text={MC_LINES[lineIdx]}
            style={{ flex: 1, maxWidth: undefined }}
          />
        </Pressable>
      </View>

      <Pressable accessibilityRole="button" style={styles.closeBtn} onPress={closeVoting}>
        <Text style={styles.closeBtnText}>CERRAR VOTACIÓN</Text>
      </Pressable>

      <BallotBanner navigation={navigation} venueId={venueId} tableId={tableId} />

      <BottomNav active="Battle" navigation={navigation} venueId={venueId} tableId={tableId} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  roundTag: { alignItems: 'center', paddingTop: spacing.xl },
  roundTagText: {
    color: colors.purple,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1.6,
    borderWidth: 1,
    borderColor: 'rgba(216,185,255,0.5)',
    paddingVertical: 6,
    paddingHorizontal: 14,
  },
  duel: {
    width: '100%',
    height: 258,
    marginTop: spacing.md,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.line,
    overflow: 'hidden',
  },
  duelImg: { width: 148, height: '100%' },
  duelVs: {
    color: colors.purple,
    fontSize: 22,
    fontWeight: '900',
    fontStyle: 'italic',
    marginBottom: spacing.xl,
  },
  duelNames: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xl,
    marginTop: spacing.sm,
  },
  sideName: { fontSize: 14, fontWeight: '700' },
  voteSection: { paddingHorizontal: spacing.xl, marginTop: spacing.xl },
  voteHeader: { flexDirection: 'row', justifyContent: 'space-between' },
  voteLabel: { color: colors.inkFaint, fontSize: 12 },
  voteBar: { flexDirection: 'row', height: 14, marginTop: spacing.sm, borderWidth: 1, borderColor: colors.line },
  voteBarPink: { backgroundColor: colors.magenta },
  voteBarLime: { backgroundColor: colors.lime },
  voteCounts: { flexDirection: 'row', justifyContent: 'space-between', marginTop: spacing.xs },
  voteCount: { fontSize: 14, fontWeight: '700' },
  voteButtons: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.xl, marginTop: spacing.md, position: 'relative' },
  powBadge: {
    position: 'absolute',
    top: -18,
    left: '50%',
    marginLeft: -34,
    backgroundColor: colors.magenta,
    transform: [{ rotate: '-6deg' }],
    paddingVertical: 5,
    paddingHorizontal: 12,
    zIndex: 2,
  },
  powBadgeText: { color: colors.limeInk, fontSize: 13, fontWeight: '800', fontStyle: 'italic' },
  voteBtn: { borderRadius: radius.md, flex: 1, borderWidth: 1, paddingVertical: spacing.md, alignItems: 'center' },
  voteBtnText: { fontSize: 14, fontWeight: '700' },
  mcRow: {
    borderRadius: radius.sm,
    flexDirection: 'row',
    gap: spacing.md,
    alignItems: 'center',
    marginHorizontal: spacing.xl,
    marginTop: spacing.lg,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.line,
    padding: spacing.md,
  },
  closeBtn: { borderRadius: radius.md, marginHorizontal: spacing.xl, marginTop: 'auto', marginBottom: spacing.lg, borderWidth: 1, borderColor: colors.lineStrong, padding: spacing.md, alignItems: 'center' },
  closeBtnText: { color: colors.ink, fontSize: 13, fontWeight: '700', letterSpacing: 0.5 },
});
