import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '../components/Text';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../../App';
import { api } from '../lib/api';
import { Button } from '../components/Button';
import { Screen } from '../components/Screen';
import { colors, spacing, type, radius } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'WhatsApp'>;

// 01c WhatsApp line — asked once, right after the account is made, so the bar
// can reach the patron later (a prize waiting, next week's open mic). Skippable:
// a phone-shy patron still gets in, their ficha just stays without a line.
export function WhatsAppScreen({ navigation }: Props) {
  const [whatsapp, setWhatsapp] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    const digits = whatsapp.replace(/\D/g, '');
    if (digits.length < 8 || digits.length > 15) {
      setError('Escribe tu número completo, con el código de país. Ej: +591 71234567');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.setWhatsapp(whatsapp);
      navigation.replace('AvatarPick');
    } catch {
      // A failed save must not strand the patron before their table.
      setError('No se pudo guardar. Puedes dejarlo para después.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <View>
        <Text style={styles.title}>Tu WhatsApp</Text>
        <Text style={styles.sub}>
          Para avisarte cuando ganes un premio o llegue la próxima noche de open mic. No lo compartimos con nadie.
        </Text>
      </View>

      <View style={{ marginTop: spacing.lg, gap: spacing.sm }}>
        <TextInput
          style={styles.input}
          placeholder="+591 71234567"
          placeholderTextColor={colors.inkFaint}
          value={whatsapp}
          onChangeText={setWhatsapp}
          keyboardType="phone-pad"
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={20}
          editable={!busy}
          onSubmitEditing={save}
          returnKeyType="go"
        />
        {error && <Text style={styles.error}>{error}</Text>}
      </View>

      <View style={{ marginTop: 'auto', gap: spacing.md }}>
        <Button title="GUARDAR Y SEGUIR 🎤" onPress={save} loading={busy} disabled={busy} />
        <Pressable accessibilityRole="button" onPress={() => navigation.replace('AvatarPick')}>
          <Text style={styles.skip}>Ahora no</Text>
        </Pressable>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { color: colors.ink, fontSize: 24, lineHeight: 28, ...type.heading },
  sub: { color: colors.inkFaint, fontSize: 13, marginTop: spacing.xs },
  input: {
    borderRadius: radius.sm,
    backgroundColor: colors.surface2,
    color: colors.ink,
    borderWidth: 1,
    borderColor: colors.line,
    paddingVertical: 12,
    paddingHorizontal: 14,
    fontSize: 16,
  },
  error: { color: colors.danger, fontSize: 13 },
  skip: { color: colors.inkFaint, fontSize: 12, textAlign: 'center', textDecorationLine: 'underline' },
});
