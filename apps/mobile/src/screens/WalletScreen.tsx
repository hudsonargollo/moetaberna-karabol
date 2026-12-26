import { surface } from '../lib/webStyles';
import { useEffect, useState } from 'react';
import { FlatList, Image, StyleSheet, View } from 'react-native';
import { Text } from '../components/Text';
import { api, type WalletItem } from '../lib/api';
import { colors, radius, spacing } from '../theme';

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

// 3.1 Digital Wallet / 3.5 QR Redemption — earned discount QR codes, newest first.
export function WalletScreen() {
  const [items, setItems] = useState<WalletItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.getWallet().then(setItems).catch(() => setError('No pudimos cargar tus premios'));
  }, []);

  if (error) return <Text style={[styles.message, styles.messageError]}>{error}</Text>;
  if (items.length === 0) return <Text style={styles.message}>Canta una canción y empieza a ganar premios.</Text>;

  return (
    <FlatList
      style={styles.screen}
      {...surface('wall')}
      contentContainerStyle={styles.list}
      data={items}
      keyExtractor={(item) => item.id}
      renderItem={({ item }) => (
        <View style={[styles.card, item.redeemedAt ? styles.cardRedeemed : null]}>
          <Text style={[styles.tier, { color: TIER_COLOR[item.tier] }]}>
            {TIER_LABEL[item.tier]} — {item.discountPercent}% de descuento
          </Text>
          <Image source={{ uri: item.qrImageDataUrl }} style={styles.qr} />
          <Text style={styles.caption}>{item.redeemedAt ? 'Canjeado' : 'Muéstralo en la barra'}</Text>
        </View>
      )}
    />
  );
}

const styles = StyleSheet.create({
  screen: { backgroundColor: colors.bg },
  list: { padding: spacing.lg, gap: spacing.lg },
  message: { flex: 1, backgroundColor: colors.bg, color: colors.inkSoft, padding: spacing.xl, fontSize: 15 },
  messageError: { color: colors.danger },
  card: {
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.lg,
  },
  cardRedeemed: { opacity: 0.45 },
  tier: { fontSize: 17, fontWeight: '700' },
  qr: { width: 200, height: 200, borderRadius: radius.sm },
  caption: { color: colors.inkFaint, fontSize: 13 },
});
