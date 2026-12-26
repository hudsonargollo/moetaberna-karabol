import { surface } from '../lib/webStyles';
import { useEffect, useRef, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { Text } from './Text';
import { api, type ScreenItem } from '../lib/api';
import { API_URL } from '../lib/config';
import { colors, spacing, type } from '../theme';

type Props = {
  venueId: string;
};

/**
 * The phone reads the same messages the TV cycles while the room votes — the
 * bar's promos and one-liners, bold and unmissable, under the ballot card.
 * ONCE items show a single time per session; PERSISTENT/NIGHT rotate forever.
 */
export function MessageSlider({ venueId }: Props) {
  const [items, setItems] = useState<ScreenItem[]>([]);
  const [index, setIndex] = useState(0);
  const shownOnceRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      api
        .getActiveScreenItems(venueId)
        .then((res) => {
          if (!cancelled) setItems(res.items.filter((i) => i.kind === 'TEXT' || i.kind === 'IMAGE'));
        })
        .catch(() => {});
    load();
    const timer = setInterval(load, 15000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [venueId]);

  // Keyed on content, not array identity: the 15s re-poll must not restart the
  // clock of the message currently on screen.
  const sliderKey = items.map((i) => `${i.id}:${i.durationSec}:${i.scope}`).join('|');
  useEffect(() => {
    if (items.length === 0) return;
    const current = items[index % items.length];
    if (!current) return;
    const timer = setTimeout(() => {
      if (current.scope === 'ONCE') shownOnceRef.current.add(current.id);
      setIndex((prev) => {
        for (let step = 1; step <= items.length; step++) {
          const candidate = (prev + step) % items.length;
          if (!shownOnceRef.current.has(items[candidate].id)) return candidate;
        }
        return prev;
      });
    }, Math.max(3, current.durationSec) * 1000);
    return () => clearTimeout(timer);
  }, [index, sliderKey]);

  const current = items.length > 0 ? items[index % items.length] : null;
  if (!current) return null;

  return (
    <View key={current.id} style={styles.card} {...surface('wall')}>
      <Text style={styles.tag}>MENSAJE DEL BAR</Text>
      {current.kind === 'TEXT' ? (
        <Text style={styles.text} numberOfLines={3}>
          {current.text}
        </Text>
      ) : (
        <Image source={{ uri: current.imageUrl?.startsWith('/') ? `${API_URL}${current.imageUrl}` : (current.imageUrl ?? '') }} style={styles.image} resizeMode="contain" />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: spacing.lg,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.gold,
    borderRadius: 12,
    padding: spacing.lg,
    alignItems: 'center',
    gap: 6,
  },
  tag: {
    color: colors.inkFaint,
    fontSize: 12,
    letterSpacing: 1.6,
    fontWeight: '800',
  },
  text: {
    ...type.heading,
    color: colors.gold,
    fontSize: 20,
    fontWeight: '800',
    textAlign: 'center',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  image: {
    width: '100%',
    height: 120,
    borderRadius: 8,
  },
});
