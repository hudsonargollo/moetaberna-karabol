import { useState } from 'react';
import { Modal, StyleSheet, View } from 'react-native';
import { api } from '../lib/api';
import { useNightCodeAsk } from '../lib/nightCode';
import { useReducedMotion } from '../lib/motion';
import { colors, radius, spacing } from '../theme';
import { Button } from './Button';
import { Text } from './Text';
import { TextField } from './TextField';

/**
 * Asks for the five numbers on the bar's TV before the first song of the night.
 * The card sits at the top so the phone's number pad never covers it.
 */
export function NightCodeSheet() {
  const asking = useNightCodeAsk();
  // Mounted only while asking, so it opens above any sheet already on screen.
  return asking ? <CodeCard venueId={asking.venueId} done={asking.done} /> : null;
}

function CodeCard({ venueId, done }: { venueId: string; done: (confirmed: boolean) => void }) {
  const reduced = useReducedMotion();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(value: string) {
    if (value.length !== 5 || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.confirmNightCode(venueId, value);
      done(true);
    } catch (err) {
      setError((err instanceof Error ? err.message.replace(/^\d+\s+/, '') : '') || 'No se pudo — revisa el internet');
      setCode('');
      setBusy(false);
    }
  }

  function type(text: string) {
    const digits = text.replace(/\D/g, '').slice(0, 5);
    setCode(digits);
    if (digits.length === 5) void send(digits);
  }

  return (
    <Modal transparent visible animationType={reduced ? 'none' : 'fade'} onRequestClose={() => done(false)} {...({ 'aria-label': 'Código de esta noche' } as object)}>
      <View style={styles.scrim}>
        <View style={styles.card} accessibilityViewIsModal accessibilityLabel="Código de esta noche">
          <Text style={styles.kicker}>SOLO LA PRIMERA VEZ DE LA NOCHE</Text>
          <Text style={styles.title}>Escribe el código de la TV</Text>
          <Text style={styles.hint}>Son 5 números y están en la pantalla grande del bar.</Text>
          <TextField
            label="Código de hoy"
            value={code}
            onChangeText={type}
            onSubmitEditing={() => send(code)}
            keyboardType="number-pad"
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            maxLength={5}
            editable={!busy}
            placeholder="•••••"
            style={styles.input}
          />
          {error && <Text style={styles.error} accessibilityLiveRegion="assertive">{error}</Text>}
          <Button title="Confirmar" loading={busy} disabled={code.length !== 5} onPress={() => send(code)} />
          <Button title="Ahora no" variant="text" disabled={busy} onPress={() => done(false)} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: 'rgba(6,5,4,0.86)', alignItems: 'center', paddingTop: 56, paddingHorizontal: spacing.md },
  card: {
    width: '100%',
    maxWidth: 398,
    backgroundColor: colors.surface,
    borderTopWidth: 3,
    borderColor: colors.gold,
    borderRadius: radius.lg,
    padding: spacing.xl,
    gap: spacing.sm,
  },
  kicker: { color: colors.gold, fontSize: 13, fontWeight: '800', letterSpacing: 1.2 },
  title: { color: colors.ink, fontSize: 24, fontWeight: '800', lineHeight: 30 },
  hint: { color: colors.inkSoft, fontSize: 15, lineHeight: 21, marginBottom: spacing.sm },
  input: { minHeight: 72, fontSize: 36, fontWeight: '800', letterSpacing: 12, textAlign: 'center', fontVariant: ['tabular-nums'] },
  error: { color: colors.danger, fontSize: 14 },
});
