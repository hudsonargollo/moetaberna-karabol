import { useEffect, useState } from 'react';
import { Image, ScrollView, StyleSheet, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { cleanSongTitle } from '@karaokebo/shared';
import type { RootStackParamList } from '../../App';
import { BallotBanner } from '../components/BallotBanner';
import { BottomNav } from '../components/BottomNav';
import { Button } from '../components/Button';
import { Text } from '../components/Text';
import { karabol } from '../assets/karabol';
import { api, type Invite } from '../lib/api';
import { ballotStore, isSinger, useBallot } from '../lib/ballotStore';
import { withSeat } from '../lib/entry';
import { notify } from '../lib/toasts';
import { surface } from '../lib/webStyles';
import { colors, radius, spacing, type } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Battle'>;

// 05 Battle — real people only: challenge someone in the bar, answer a
// challenge, and see which battles and duets are coming up tonight.
export function BattleScreen({ route, navigation }: Props) {
  const { venueId, tableId } = route.params;
  const { invites, queue, userId } = useBallot();
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    ballotStore.focus(venueId, tableId);
  }, [venueId, tableId]);

  const pending = invites.filter((i) => i.status === 'PENDING');
  const acts = queue.filter((e) => e.partnerId && (e.status === 'PENDING' || e.status === 'PLAYING'));
  const pick = (mode: 'duo' | 'battle') => navigation.navigate('SongPick', { venueId, tableId, initialMode: mode });

  async function answer(invite: Invite, accept: boolean) {
    setBusy(invite.id);
    try {
      await withSeat<unknown>(() => (accept ? api.acceptInvite(invite.id) : api.declineInvite(invite.id)));
      await ballotStore.refresh();
    } catch (err) {
      notify({ title: (err instanceof Error ? err.message.replace(/^\d+\s+/, '') : '') || 'No se pudo', tone: 'magenta' });
    } finally {
      setBusy(null);
    }
  }

  return (
    <View style={styles.screen} {...surface('wall')}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.content}>
        <Text style={styles.title} {...surface('title')}>Batallas y dúos</Text>

        <View style={styles.duel}>
          <Image source={karabol.crew.eliana[5]} style={styles.duelImg} resizeMode="contain" />
          <Text style={styles.duelVs}>VS</Text>
          <Image source={karabol.crew.elpirata[3]} style={styles.duelImg} resizeMode="contain" />
        </View>
        <Text style={styles.lead}>Elige una canción y a alguien del bar. Si acepta en su celular, suben a la lista.</Text>
        <Button title="⚔ RETAR A ALGUIEN" onPress={() => pick('battle')} />
        <Button title="👥 PEDIR UN DÚO" variant="ghost" tone={colors.cyan} onPress={() => pick('duo')} />

        {pending.length > 0 && <Text style={styles.section} accessibilityRole="header">INVITACIONES</Text>}
        {pending.map((invite) => (
          <View key={invite.id} style={styles.card}>
            <Text style={styles.cardTitle}>
              {invite.incoming
                ? invite.mode === 'BATTLE' ? `${invite.name} te reta` : `${invite.name} te invita a un dúo`
                : `Esperando a ${invite.name}…`}
            </Text>
            <Text style={styles.cardSub} numberOfLines={2}>
              {invite.mode === 'BATTLE' ? 'Batalla' : 'Dúo'} · «{invite.title}»
            </Text>
            <View style={styles.row}>
              {invite.incoming && (
                <Button title="Aceptar" style={styles.rowBtn} loading={busy === invite.id} onPress={() => answer(invite, true)} />
              )}
              <Button
                title={invite.incoming ? 'No' : 'Cancelar'}
                variant="ghost"
                style={styles.rowBtn}
                disabled={busy === invite.id}
                onPress={() => answer(invite, false)}
              />
            </View>
          </View>
        ))}

        <Text style={styles.section} accessibilityRole="header">ESTA NOCHE</Text>
        {acts.length === 0 && <Text style={styles.empty}>Todavía no hay batallas ni dúos en la lista. Sé el primero.</Text>}
        {acts.map((act) => (
          <View key={act.id} style={[styles.card, { borderColor: act.mode === 'BATTLE' ? colors.magenta : colors.cyan }]}>
            <Text style={styles.cardKicker}>
              {act.status === 'PLAYING' ? 'EN EL ESCENARIO · ' : ''}
              {act.mode === 'BATTLE' ? '⚔ BATALLA' : '👥 DÚO'}
              {isSinger(act, userId) ? ' · TÚ' : ''}
            </Text>
            <Text style={styles.cardTitle}>{act.singerName}</Text>
            <Text style={styles.cardSub} numberOfLines={1}>«{cleanSongTitle(act.title)}»</Text>
          </View>
        ))}
      </ScrollView>

      <BallotBanner navigation={navigation} venueId={venueId} tableId={tableId} />
      <BottomNav active="Battle" navigation={navigation} venueId={venueId} tableId={tableId} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.xl, gap: spacing.sm },
  title: { color: colors.ink, fontSize: 26, ...type.heading },
  duel: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: spacing.sm, height: 180 },
  duelImg: { width: 130, height: '100%' },
  duelVs: { color: colors.gold, fontSize: 28, fontWeight: '900', fontStyle: 'italic', marginBottom: spacing.xl },
  lead: { color: colors.inkSoft, fontSize: 15, lineHeight: 21, textAlign: 'center', marginBottom: spacing.sm },
  section: { color: colors.inkSoft, fontSize: 13, fontWeight: '800', letterSpacing: 1.2, marginTop: spacing.lg },
  empty: { color: colors.inkSoft, fontSize: 14, lineHeight: 20 },
  card: { backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.lineStrong, borderRadius: radius.md, padding: spacing.md, gap: 4 },
  cardKicker: { color: colors.inkSoft, fontSize: 12, fontWeight: '800', letterSpacing: 1 },
  cardTitle: { color: colors.ink, fontSize: 17, fontWeight: '800' },
  cardSub: { color: colors.inkSoft, fontSize: 13 },
  row: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  rowBtn: { flex: 1 },
});
