import { surface } from '../lib/webStyles';
import { useEffect, useState } from 'react';
import { Image, ScrollView, StyleSheet, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../../App';
import { PrizeMeter } from '../components/PrizeMeter';
import { Text } from '../components/Text';
import { api, type PrizeWallet, type WalletItem } from '../lib/api';
import { colors, radius, spacing } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Wallet'>;

const TIER_LABEL: Record<WalletItem['tier'], string> = {
  GOLD: 'Oro',
  SILVER: 'Plata',
  BRONZE: 'Bronce',
};

const TIER_COLOR: Record<WalletItem['tier'], string> = {
  GOLD: colors.lime,
  SILVER: colors.silver,
  BRONZE: colors.bronze,
};

// 3.1 Digital Wallet / 3.5 QR Redemption — progress to the next prize, then
// everything earned: prizes first, discount codes after.
export function WalletScreen({ route }: Props) {
  const venueId = route.params?.venueId;
  const [items, setItems] = useState<WalletItem[] | null>(null);
  const [prizes, setPrizes] = useState<PrizeWallet | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Again every few seconds: staff redeem while the QR is still on screen.
    const load = () =>
      Promise.all([api.getWallet(), api.getPrizes(venueId)])
        .then(([w, p]) => {
          setItems(w);
          setPrizes(p);
          setError(null);
        })
        .catch(() => setError('No pudimos cargar tus premios'));
    load();
    const timer = setInterval(load, 10_000);
    return () => clearInterval(timer);
  }, [venueId]);

  if (!items || !prizes) {
    return <Text style={[styles.message, error ? styles.messageError : null]}>{error ?? 'Cargando tus premios…'}</Text>;
  }

  // Unused codes first: that is what gets shown at the bar.
  const claims = [...prizes.claims].sort((a, b) => Number(!!a.redeemedAt) - Number(!!b.redeemedAt));
  const empty = !claims.length && !items.length && !prizes.progress.length;
  if (empty) return <Text style={styles.message}>Canta una canción y empieza a ganar premios.</Text>;

  return (
    <ScrollView style={styles.screen} {...surface('wall')} contentContainerStyle={styles.list}>
      {prizes.needsAccount && (
        <Text style={styles.notice}>
          Los premios son para cuentas registradas. Cierra sesión en Perfil y entra con Google para empezar a sumar.
        </Text>
      )}

      {claims.map((claim) => (
        <View key={claim.id} style={[styles.card, claim.redeemedAt ? styles.cardRedeemed : styles.cardReady]}>
          <Text style={styles.prizeName}>🍺 {claim.prizeName}</Text>
          {!claim.redeemedAt && (
            <Image source={{ uri: claim.qrImageDataUrl }} style={styles.qr} accessibilityLabel={`Código QR de ${claim.prizeName}`} />
          )}
          <Text style={styles.caption}>{claim.redeemedAt ? 'Ya canjeado' : 'Muéstralo en la barra. Se usa una sola vez.'}</Text>
        </View>
      ))}

      {prizes.progress.map((prize) => (
        <View key={prize.ruleId} style={styles.progressCard}>
          <PrizeMeter prize={prize} />
        </View>
      ))}
      {prizes.progress.length > 0 && (
        <Text style={styles.caption}>Cuentan las canciones que cantas en el escenario; las saltadas no.</Text>
      )}

      {items.map((item) => (
        <View key={item.id} style={[styles.card, item.redeemedAt ? styles.cardRedeemed : null]}>
          <Text style={[styles.tier, { color: TIER_COLOR[item.tier] }]}>
            {TIER_LABEL[item.tier]} — {item.discountPercent}% de descuento
          </Text>
          <Image source={{ uri: item.qrImageDataUrl }} style={styles.qr} />
          <Text style={styles.caption}>{item.redeemedAt ? 'Canjeado' : 'Muéstralo en la barra'}</Text>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  list: { padding: spacing.lg, gap: spacing.lg },
  message: { flex: 1, backgroundColor: colors.bg, color: colors.inkSoft, padding: spacing.xl, fontSize: 15 },
  messageError: { color: colors.danger },
  notice: {
    color: colors.ink,
    fontSize: 15,
    padding: spacing.lg,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.gold,
    borderRadius: radius.lg,
  },
  card: {
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.lg,
  },
  cardReady: { borderColor: colors.gold, borderWidth: 2 },
  cardRedeemed: { opacity: 0.6 },
  progressCard: {
    padding: spacing.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.lg,
  },
  prizeName: { color: colors.gold, fontSize: 22, fontWeight: '800', textAlign: 'center' },
  tier: { fontSize: 17, fontWeight: '700' },
  qr: { width: 220, height: 220, borderRadius: radius.sm },
  caption: { color: colors.inkSoft, fontSize: 13, textAlign: 'center' },
});
