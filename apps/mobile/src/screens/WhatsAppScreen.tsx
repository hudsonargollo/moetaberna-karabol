import { surface } from '../lib/webStyles';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text, TextInput } from '../components/Text';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../../App';
import { api } from '../lib/api';
import { authStore } from '../lib/authStore';
import { enterShow } from '../lib/entry';
import { Button } from '../components/Button';
import { Screen } from '../components/Screen';
import { colors, spacing, type, radius } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'WhatsApp'>;

// 01c WhatsApp line — required for every account, so the bar can reach the patron
// (a prize waiting, next week's open mic). The only other way on is as a guest.
export function WhatsAppScreen({ navigation, route }: Props) {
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
      if (route.params?.isNew) navigation.replace('AvatarPick');
      else await enterShow(navigation);
    } catch {
      setError('No se pudo guardar. Revisa el internet e inténtalo de nuevo.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <View>
        <Text style={styles.title} {...surface('title')}>Tu WhatsApp</Text>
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
        <Button
          title="Salir y entrar como invitado"
          variant="text"
          onPress={() => void authStore.clear().then(() => navigation.replace('Auth'))}
        />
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
    borderColor: colors.controlBorder,
    paddingVertical: 12,
    paddingHorizontal: 14,
    fontSize: 16,
  },
  error: { color: colors.danger, fontSize: 13 },
});
