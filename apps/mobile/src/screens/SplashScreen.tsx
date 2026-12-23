import { useEffect, useRef } from 'react';
import { Animated, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../../App';
import { authStore } from '../lib/authStore';
import { karabol } from '../assets/karabol';
import { colors, spacing } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Splash'>;

// Existing cutouts only: Eliana (arms crossed) + El Pirata (mic + thumbs up),
// rendered at the same, larger size side by side.
const ELIANA = karabol.crew.eliana[4];
const PIRATA = karabol.crew.elpirata[1];

export function SplashScreen({ navigation }: Props) {
  const glow = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(glow, { toValue: 1, duration: 1200, useNativeDriver: false }),
        Animated.timing(glow, { toValue: 0, duration: 1200, useNativeDriver: false }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [glow]);

  // A scanned QR already answered the question this screen asks. Only TableJoin
  // reads the link, so parking a patron here makes them tap through to the screen
  // that knows their table — and "Solo mirar la lista" throws the scan away.
  //
  // A phone that already owns a seat goes straight back to it. The table is theirs
  // for the whole night, so reopening the app to ask for another song must not
  // make them walk the wizard again.
  useEffect(() => {
    if (typeof window === 'undefined' || !window.location) return;
    if (/[?&]slug=/.test(window.location.search || '')) {
      navigation.replace('TableJoin');
      return;
    }
    let alive = true;
    Promise.all([authStore.getToken(), authStore.getTable()])
      .then(([token, table]) => {
        if (!alive || !token || !table) return;
        navigation.replace('Home', { venueId: table.venueId, tableId: table.tableId });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [navigation]);

  const shadowRadius = glow.interpolate({ inputRange: [0, 1], outputRange: [16, 34] });

  return (
    <View style={styles.screen}>
      <Image source={karabol.logo} style={styles.moeLogo} resizeMode="contain" />

      <View style={styles.duo}>
        <Image source={ELIANA} style={styles.duoImg} resizeMode="contain" />
        <Image source={PIRATA} style={styles.duoImg} resizeMode="contain" />
      </View>

      <View style={styles.content}>
        <Image source={karabol.openmic} style={styles.openmic} resizeMode="contain" />
        <Text style={styles.tagline}>Open mic de rock en Santa Cruz. Miér y jue, el bar vota tu canción.</Text>

        <Pressable onPress={() => navigation.replace('TableJoin')}>
          <Animated.View
            style={[
              styles.primaryBtn,
              { shadowRadius: shadowRadius as unknown as number, shadowColor: colors.lime, shadowOpacity: 0.6, shadowOffset: { width: 0, height: 0 } },
            ]}
          >
            <Text style={styles.primaryBtnText}>ENTRAR AL SHOW</Text>
          </Animated.View>
        </Pressable>
        <Pressable style={styles.secondaryBtn} onPress={() => navigation.replace('Auth')}>
          <Text style={styles.secondaryBtnText}>Solo mirar la lista</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  moeLogo: { width: 210, height: 115, alignSelf: 'center', marginTop: spacing.lg },
  duo: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.sm,
  },
  // Both figures take the same share of the duo row's height so they render at
  // the same size and scale up with the available space.
  duoImg: { height: '92%', width: '48%', maxWidth: 200 },
  content: { padding: spacing.xl, gap: spacing.md, paddingBottom: spacing.xl },
  openmic: { width: 230, height: 84, alignSelf: 'center' },
  tagline: { color: colors.ink, fontSize: 15, textAlign: 'center' },
  primaryBtn: { backgroundColor: colors.lime, padding: spacing.lg },
  primaryBtnText: { color: colors.limeInk, fontSize: 15, fontWeight: '700', textAlign: 'center' },
  secondaryBtn: {
    borderWidth: 1,
    borderColor: colors.lineStrong,
    padding: spacing.md,
  },
  secondaryBtnText: { color: colors.ink, fontSize: 14, fontWeight: '600', textAlign: 'center' },
});