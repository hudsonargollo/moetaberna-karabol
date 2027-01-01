import { surface } from '../lib/webStyles';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '../components/Text';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../../App';
import { authStore } from '../lib/authStore';
import { enterShow } from '../lib/entry';
import { canPickPhoto, pickPhoto, saveAvatar, syncAvatar } from '../lib/avatar';
import { singerInitials } from '@karaokebo/shared';
import { AvatarBlock } from '../components/AvatarBlock';
import { AvatarStudio } from '../components/AvatarStudio';
import { loadAvatarEngine } from '../avatar3d/engine';
import { Button } from '../components/Button';
import { Screen } from '../components/Screen';
import { colors, spacing, type } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'AvatarPick'>;

// 01d Profile photo — shown right after the account is made, and again from
// Perfil when the guest asks for an avatar. The picture
// lives on the user row so the TV board can print a face beside the name; a
// patron who skips it is announced with initials alone.
function leave({ route, navigation }: Props) {
  if (route.params?.fromProfile && navigation.canGoBack()) navigation.goBack();
  else void enterShow(navigation);
}

export function AvatarPickScreen(props: Props) {
  const [studioFailed, setStudioFailed] = useState(false);
  if (loadAvatarEngine && canPickPhoto && !studioFailed) {
    return (
      <AvatarStudio
        load={loadAvatarEngine}
        onDone={() => leave(props)}
        onUnavailable={() => setStudioFailed(true)}
      />
    );
  }
  return <PhotoStep {...props} />;
}

function PhotoStep(props: Props) {
  const [name, setName] = useState('');
  const [stored, setStored] = useState<string | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    authStore.getUser().then((u) => setName(u?.displayName ?? ''));
    syncAvatar().then((a) => {
      setStored(a);
      setPhoto(a);
    });
  }, []);

  async function choose() {
    setBusy(true);
    setStatus(null);
    try {
      const next = await pickPhoto();
      if (next) setPhoto(next);
    } catch {
      setStatus('Esa foto no se pudo preparar. Prueba con otra.');
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    setBusy(true);
    // A photo that fails to upload must not keep the patron out of the party:
    // the cache stays as the server has it, the board keeps the initials, and
    // Perfil offers the picture again.
    if (photo !== stored) await saveAvatar(photo).catch(() => {});
    leave(props);
  }

  return (
    <Screen>
      <View>
        <Text style={styles.title} {...surface('title')}>
          {name ? `Hola, ${name}.\n` : ''}¿Con qué cara sales en la pantalla?
        </Text>
        <Text style={styles.sub}>Sin foto, el tablero muestra tus iniciales.</Text>
      </View>

      <View style={styles.previewWrap}>
        <AvatarBlock photo={photo} label={singerInitials(name)} accent={colors.cyan} size={168} />
        {photo ? <Text style={styles.previewHint}>Así te ve el tablero</Text> : null}
      </View>

      <View style={styles.pickRow}>
        {canPickPhoto && (
          <Button
            title={photo ? 'CAMBIAR FOTO' : 'ELEGIR FOTO'}
            onPress={choose}
            variant="ghost"
            loading={busy && !status}
          />
        )}
        {photo && (
          <Button title="Quitar foto" variant="text" tone={colors.danger} onPress={() => setPhoto(null)} />
        )}
      </View>

      {status && <Text style={styles.status}>{status}</Text>}
      {!canPickPhoto && (
        <Text style={styles.status}>Sube tu foto desde el navegador del bar: pide la canción y agrégala en Perfil.</Text>
      )}

      <View style={{ marginTop: 'auto', gap: spacing.md }}>
        <Button
          title={photo ? 'CONTINUAR 🎤' : 'SEGUIR SIN FOTO'}
          variant={photo || !canPickPhoto ? 'primary' : 'ghost'}
          onPress={confirm}
          disabled={busy}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { color: colors.ink, fontSize: 24, lineHeight: 28, ...type.heading },
  sub: { color: colors.inkFaint, fontSize: 13, marginTop: spacing.xs },
  previewWrap: { alignItems: 'center', gap: spacing.sm, marginTop: spacing.md },
  previewHint: { color: colors.inkFaint, fontSize: 12, letterSpacing: 0.5 },
  pickRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.lg },
  status: { color: colors.lime, fontSize: 12, textAlign: 'center' },
});
