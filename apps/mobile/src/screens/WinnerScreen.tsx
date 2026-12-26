import { surface } from '../lib/webStyles';
import { Image, Share, StyleSheet, View } from 'react-native';
import { Button } from '../components/Button';
import { Text } from '../components/Text';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../../App';
import { MascotBlock } from '../components/MascotBlock';
import { TypedBubble } from '../components/TypedBubble';
import { Confetti } from '../components/Confetti';
import { karabol } from '../assets/karabol';
import { colors, spacing, type, radius } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Winner'>;

// Marisol (Cambita) vs Diego (Alpacho) are the only two Battle contestants
// today, so the champion art/badge/title just switches on which of the two
// names won — swap this for real per-round contestant data once battles
// have a backend.
const WINNER_ART: Record<string, { hero: number; aspect: number; badge: number; title: string; cheer: string }> = {
  MARISOL: { hero: karabol.crew.eliana[7], aspect: karabol.crewAspect.eliana[7], badge: karabol.logo, title: '¡CAMPEONA!', cheer: '¡La reina de la noche!' },
  DIEGO: { hero: karabol.crew.elpirata[3], aspect: karabol.crewAspect.elpirata[3], badge: karabol.logo, title: '¡CAMPEÓN!', cheer: '¡El rey de la noche!' },
};

// 06 Winner — reached from Battle once voting closes.
export function WinnerScreen({ route, navigation }: Props) {
  const { venueId, tableId, winnerLabel, votePink, voteLime } = route.params;
  const votes = votePink + voteLime;
  const art = WINNER_ART[winnerLabel] ?? WINNER_ART.DIEGO;

  return (
    <View style={styles.screen} {...surface('wall')}>
      <Confetti />
      <Image source={art.badge} style={styles.badge} resizeMode="contain" />
      <Text style={styles.title} {...surface('title')}>{art.title}</Text>
      <View style={styles.heroWrap}>
        <MascotBlock label={winnerLabel} accent={colors.lime} variant="figure" size={290} aspect={art.aspect} source={art.hero} />
        <TypedBubble accent={colors.lime} text={art.cheer} style={styles.winBubble} />
      </View>
      <Text style={styles.name}>{winnerLabel}</Text>

      <View style={styles.stats}>
        <View style={styles.stat}>
          <Text style={[styles.statNum, { color: colors.lime }]}>{votes}</Text>
          <Text style={styles.statLabel}>VOTOS</Text>
        </View>
        <View style={styles.stat}>
          <Text style={[styles.statNum, { color: colors.magenta }]}>{votePink}</Text>
          <Text style={styles.statLabel}>MARISOL</Text>
        </View>
        <View style={styles.stat}>
          <Text style={[styles.statNum, { color: colors.lime }]}>{voteLime}</Text>
          <Text style={styles.statLabel}>DIEGO</Text>
        </View>
      </View>

      <View style={styles.buttons}>
        <Button
          title="COMPARTIR"
          onPress={() => Share.share({ message: `${winnerLabel} ganó la batalla en Moe Taberna con ${votes} votos 🏆` })}
        />
        <Button title="REVANCHA" variant="ghost" tone={colors.magenta} onPress={() => navigation.replace('Battle', { venueId, tableId })} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg, alignItems: 'center', paddingTop: spacing.xxl },
  badge: { width: 96, height: 96, marginTop: spacing.lg },
  title: {
    color: colors.lime,
    fontSize: 30,
    textShadowColor: 'rgba(242,172,58,0.6)',
    textShadowRadius: 30,
    textShadowOffset: { width: 0, height: 0 },
    ...type.displayItalic,
  },
  heroWrap: { marginVertical: spacing.lg, position: 'relative', alignSelf: 'stretch', height: 300, alignItems: 'center', justifyContent: 'flex-end' },
  winBubble: { position: 'absolute', top: 10, right: spacing.md, maxWidth: '48%', zIndex: 2 },
  name: { color: colors.ink, fontSize: 20, ...type.heading },
  stats: { flexDirection: 'row', gap: spacing.xl, marginTop: spacing.lg },
  stat: { alignItems: 'center' },
  statNum: { fontSize: 28, fontWeight: '800' },
  statLabel: { color: colors.inkFaint, fontSize: 12, letterSpacing: 1 },
  buttons: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xl },
});
