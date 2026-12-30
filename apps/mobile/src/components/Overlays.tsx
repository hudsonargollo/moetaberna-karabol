import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { BATTLE_LEAD, BATTLE_RIVAL, VOTE_OPTIONS, cleanSongTitle, isBattle } from '@karaokebo/shared';
import { api, type Invite } from '../lib/api';
import { ballotStore, useBallot } from '../lib/ballotStore';
import { withSeat } from '../lib/entry';
import { useReducedMotion } from '../lib/motion';
import { dismissToast, notify, useToasts } from '../lib/toasts';
import { colors, radius, spacing } from '../theme';
import { Button } from './Button';
import { Text } from './Text';

/** What floats above every screen: notices, an invite to answer, the ballot. */
export function Overlays({ route }: { route?: string }) {
  const { open, secondsLeft, invites, dismissedId } = useBallot();
  const incoming = invites.find((i) => i.incoming && i.status === 'PENDING');
  const entry = open?.entry;
  const ballot =
    !!entry && secondsLeft > 0 && !open.isMine && open.myVote == null && dismissedId !== entry.id && route !== 'Vote';

  return (
    <>
      {ballot ? <VoteSheet /> : incoming ? <InviteSheet key={incoming.id} invite={incoming} /> : null}
      <Toasts />
    </>
  );
}

function Sheet({ label, onClose, children }: { label: string; onClose: () => void; children: React.ReactNode }) {
  const reduced = useReducedMotion();
  return (
    // Modal traps the focus and closes on Escape / the back button.
    <Modal transparent visible animationType={reduced ? 'none' : 'slide'} onRequestClose={onClose} {...({ 'aria-label': label } as object)}>
      <View style={styles.scrim}>
        <View style={styles.sheet} accessibilityViewIsModal accessibilityLabel={label}>
          {children}
        </View>
      </View>
    </Modal>
  );
}

const reason = (err: unknown) => (err instanceof Error ? err.message.replace(/^\d+\s+/, '') : '') || 'No se pudo — revisa el internet';

function VoteSheet() {
  const { open, secondsLeft } = useBallot();
  const [sending, setSending] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const entry = open!.entry!;
  const battle = isBattle(entry);
  useEffect(() => setError(null), [entry.id]);

  async function vote(value: number) {
    setSending(value);
    setError(null);
    try {
      await withSeat(() => api.castVote(entry.id, value));
      notify({ title: 'Tu voto está dentro ✓', tone: 'gold' });
      await ballotStore.refresh();
    } catch (err) {
      setError(reason(err));
    } finally {
      setSending(null);
    }
  }

  const sides = [
    { value: BATTLE_LEAD, name: entry.leadName ?? 'Cantante', color: colors.magenta },
    { value: BATTLE_RIVAL, name: entry.partnerName ?? 'Rival', color: colors.cyan },
  ];

  return (
    <Sheet label="Votación abierta" onClose={ballotStore.dismissBallot}>
      <View style={styles.head}>
        <Text style={styles.kicker}>{battle ? '⚔ BATALLA · ¿QUIÉN GANA?' : '★ VOTA AHORA'}</Text>
        <Text style={styles.clock} accessibilityLabel={`${secondsLeft} segundos`}>{secondsLeft}s</Text>
      </View>
      <Text style={styles.title} numberOfLines={2}>{entry.singerName ?? 'Cantante'}</Text>
      <Text style={styles.song} numberOfLines={2}>«{cleanSongTitle(entry.title)}»</Text>
      {battle ? (
        <View style={styles.sides}>
          {sides.map((side) => (
            <Pressable
              key={side.value}
              accessibilityRole="button"
              accessibilityLabel={`Votar por ${side.name}`}
              disabled={sending !== null}
              onPress={() => vote(side.value)}
              style={({ pressed }) => [styles.side, { borderColor: side.color }, (pressed || sending === side.value) && styles.dim]}
            >
              <Text style={[styles.sideName, { color: side.color }]} numberOfLines={2}>{side.name}</Text>
            </Pressable>
          ))}
        </View>
      ) : (
        <View style={styles.options}>
          {VOTE_OPTIONS.map((option) => (
            <Pressable
              key={option.value}
              accessibilityRole="button"
              accessibilityLabel={`${option.value} de 5: ${option.label}`}
              disabled={sending !== null}
              onPress={() => vote(option.value)}
              style={({ pressed }) => [styles.option, (pressed || sending === option.value) && styles.dim]}
            >
              <Text style={styles.emoji}>{option.emoji}</Text>
              <Text style={styles.optionLabel}>{option.label}</Text>
            </Pressable>
          ))}
        </View>
      )}
      {error && <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text>}
      <Button title="Ahora no" variant="text" onPress={ballotStore.dismissBallot} />
    </Sheet>
  );
}

function InviteSheet({ invite }: { invite: Invite }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);
  const battle = invite.mode === 'BATTLE';

  async function answer(accept: boolean) {
    setBusy(true);
    setError(null);
    try {
      if (accept) {
        await withSeat(() => api.acceptInvite(invite.id));
        notify({ title: battle ? '¡Reto aceptado! ⚔' : '¡Dúo armado! 🎤', body: `«${invite.title}» ya está en la lista`, tone: 'gold' });
      } else {
        await api.declineInvite(invite.id);
      }
      setHidden(true);
      await ballotStore.refresh();
    } catch (err) {
      setError(reason(err));
    } finally {
      setBusy(false);
    }
  }

  if (hidden) return null;
  return (
    <Sheet label="Invitación para cantar" onClose={() => setHidden(true)}>
      <Text style={[styles.kicker, { color: battle ? colors.magenta : colors.cyan }]}>{battle ? '⚔ TE RETAN' : '👥 TE INVITAN A UN DÚO'}</Text>
      <Text style={styles.title}>
        {battle ? `${invite.name} te reta a una batalla` : `${invite.name} quiere cantar contigo`}
      </Text>
      <Text style={styles.song}>«{invite.title}»</Text>
      <Text style={styles.hint}>
        {battle ? 'Cantan la misma canción por turnos y el bar vota quién gana.' : 'Cantan juntos y el bar los vota.'}
      </Text>
      {error && <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text>}
      <Button title={battle ? 'ACEPTAR EL RETO' : 'CANTAR JUNTOS'} loading={busy} onPress={() => answer(true)} />
      <Button title="No, gracias" variant="text" disabled={busy} onPress={() => answer(false)} />
    </Sheet>
  );
}

const TONES = { gold: colors.gold, magenta: colors.magenta, cyan: colors.cyan };

function Toasts() {
  const toasts = useToasts();
  return (
    <View style={styles.toasts} pointerEvents="box-none" accessibilityLiveRegion="polite" {...{ role: 'status' }}>
      {toasts.map((toast) => (
        <View key={toast.id} style={[styles.toast, { borderLeftColor: TONES[toast.tone ?? 'gold'] }]}>
          <View style={{ flex: 1 }}>
            <Text style={styles.toastTitle}>{toast.title}</Text>
            {toast.body ? <Text style={styles.toastBody} numberOfLines={2}>{toast.body}</Text> : null}
          </View>
          {toast.action ? (
            <Pressable
              accessibilityRole="button"
              style={styles.toastHit}
              onPress={() => {
                dismissToast(toast.id);
                toast.action!.run();
              }}
            >
              <Text style={styles.toastAction}>{toast.action.label}</Text>
            </Pressable>
          ) : null}
          <Pressable accessibilityRole="button" accessibilityLabel="Cerrar aviso" style={styles.toastHit} onPress={() => dismissToast(toast.id)}>
            <Text style={styles.toastClose}>✕</Text>
          </Pressable>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: 'rgba(6,5,4,0.78)', justifyContent: 'flex-end', alignItems: 'center' },
  sheet: {
    width: '100%',
    maxWidth: 430,
    backgroundColor: colors.surface,
    borderTopWidth: 3,
    borderColor: colors.gold,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: spacing.xl,
    paddingBottom: spacing.xl,
    gap: spacing.sm,
  },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  kicker: { color: colors.gold, fontSize: 13, fontWeight: '800', letterSpacing: 1.2 },
  clock: { color: colors.gold, fontSize: 24, fontWeight: '800', fontVariant: ['tabular-nums'] },
  title: { color: colors.ink, fontSize: 24, fontWeight: '800', lineHeight: 30 },
  song: { color: colors.inkSoft, fontSize: 15, lineHeight: 21 },
  hint: { color: colors.inkFaint, fontSize: 13, marginBottom: spacing.sm },
  options: { flexDirection: 'row', gap: 6, marginTop: spacing.md },
  option: {
    flex: 1,
    minHeight: 80,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    backgroundColor: colors.surface2,
  },
  emoji: { fontSize: 30, lineHeight: 38 },
  optionLabel: { color: colors.inkSoft, fontSize: 12, fontWeight: '700', textAlign: 'center' },
  sides: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  side: { flex: 1, minHeight: 96, padding: spacing.sm, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderRadius: radius.md, backgroundColor: colors.surface2 },
  sideName: { fontSize: 22, fontWeight: '800', textAlign: 'center' },
  dim: { opacity: 0.55 },
  error: { color: colors.danger, fontSize: 13 },
  toasts: { position: 'absolute', top: spacing.sm, left: spacing.sm, right: spacing.sm, gap: spacing.sm, zIndex: 50 },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface3,
    borderRadius: radius.md,
    borderLeftWidth: 4,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    paddingLeft: spacing.md,
    paddingVertical: spacing.sm,
  },
  toastTitle: { color: colors.ink, fontSize: 14, fontWeight: '800' },
  toastBody: { color: colors.inkSoft, fontSize: 13, marginTop: 2 },
  toastHit: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  toastAction: { color: colors.gold, fontSize: 13, fontWeight: '800' },
  toastClose: { color: colors.inkSoft, fontSize: 15, fontWeight: '700' },
});
