import { Pressable, StyleSheet, View } from 'react-native';
import { dismissInstall, install, useInstall } from '../lib/install';
import { colors, radius, spacing } from '../theme';
import { Text } from './Text';

export function InstallCard() {
  const how = useInstall();
  if (how === 'none') return null;
  return (
    <View style={styles.card}>
      <Pressable accessibilityRole="button" style={styles.main} disabled={how === 'ios'} onPress={() => void install()}>
        <Text style={styles.title}>📲 {how === 'prompt' ? 'INSTALAR LA APP' : 'Ponla en tu pantalla de inicio'}</Text>
        <Text style={styles.sub}>
          {how === 'prompt' ? 'Ábrela como una app, a pantalla completa.' : 'En Safari: toca Compartir y luego «Añadir a pantalla de inicio».'}
        </Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Ocultar" style={styles.close} onPress={dismissInstall}>
        <Text style={styles.closeText}>✕</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: spacing.xl,
    marginTop: spacing.md,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    borderRadius: radius.md,
    backgroundColor: colors.bg,
  },
  main: { flex: 1, padding: spacing.md, minHeight: 56 },
  title: { color: colors.ink, fontSize: 14, fontWeight: '800' },
  sub: { color: colors.inkSoft, fontSize: 12, marginTop: 2, lineHeight: 17 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  closeText: { color: colors.inkSoft, fontSize: 15 },
});
