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

  // Three arrivals skip this screen. Google handing its code back on the same tab
  // has to land on the screen that can spend it. A table QR names the seat but not
  // the person, so it goes through the account gate first — and TableJoin reads
  // ?slug=/?qr=/?pin= off the URL whenever it mounts, so the seat survives the
  // detour. A phone that already owns a seat goes straight back to it: the table is
  // theirs for the whole night, so reopening the app to ask for another song must
  // not make them walk the wizard again.
  useEffect(() => {
    if (typeof window === 'undefined' || !window.location) return;
    const search = window.location.search || '';
    let alive = true;
    Promise.all([authStore.getToken(), authStore.getUser(), authStore.getTable()])
      .then(([token, user, table]) => {
        if (!alive) return;
        if (/[?&]code=/.test(search)) {
          // Google comes home to the bare redirect URI, so the seat the patron scanned
          // — held on the device before the round trip — goes back onto the address
          // before any screen reads it.
          authStore
            .takeEntry()
            .then((pending) => {
              if (!alive) return;
              if (pending && /[?&](slug|qr|pin)=/.test(pending)) {
                const merged = `${pending}${pending.endsWith('?') ? '' : '&'}${search.replace(/^\?/, '')}`;
                window.history.replaceState(null, '', `${window.location.pathname}${merged}`);
              }
              navigation.replace('Auth');
            })
            .catch(() => alive && navigation.replace('Auth'));
          return;
        }
        if (token && table) {
          navigation.replace('Home', { venueId: table.venueId, tableId: table.tableId });
          return;
        }
        if (/[?&]slug=/.test(search)) {
          navigation.replace(token && user?.displayName ? 'TableJoin' : 'Auth');
        }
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

        <Pressable onPress={() => navigation.replace('Auth')}>
          <Animated.View
            style={[
              styles.primaryBtn,
              { shadowRadius: shadowRadius as unknown as number, shadowColor: colors.lime, shadowOpacity: 0.6, shadowOffset: { width: 0, height: 0 } },
            ]}
          >
            <Text style={styles.primaryBtnText}>CREAR CUENTA Y ENTRAR</Text>
          </Animated.View>
        </Pressable>
        <Text style={styles.gateNote}>Con Google en un toque, o con tu nombre. La lista del bar también pide cuenta.</Text>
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
  gateNote: { color: colors.inkFaint, fontSize: 11, textAlign: 'center' },
});