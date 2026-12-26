import { useEffect, useRef, useState } from 'react';
import { Animated, Image, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../components/Text';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../../App';
import { authStore } from '../lib/authStore';
import { pickDuo } from '../lib/crew';
import { karabol } from '../assets/karabol';
import { colors, spacing, radius } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Splash'>;

export function SplashScreen({ navigation }: Props) {
  const glow = useRef(new Animated.Value(0)).current;
  // The two owners photographed together, stepped on every page load.
  const [pose] = useState(pickDuo);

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
  // has to land on the screen that can spend it. A QR arrival (table QR or TV
  // board QR) lands on the song picker — the song is the front door now, and
  // SongPick reads ?slug=/?qr=/?pin= off the URL itself, session or not: the
  // onboarding the bar asked for is song first, then the table, then the account.
  // Only a bare reopen with a stored seat goes straight Home — the table is
  // theirs for the whole night, so asking for another song must not walk the
  // wizard again. Without a QR and without a seat, the picker is still the front
  // door: SongPick falls back to the default bar and asks the rest from there.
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
        if (/[?&](slug|qr|pin)=/.test(search)) {
          navigation.replace('SongPick');
          return;
        }
        if (token && table) {
          navigation.replace('Home', { venueId: table.venueId, tableId: table.tableId });
          return;
        }
        navigation.replace('SongPick');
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
        <Image source={pose.img} style={styles.duoImg} resizeMode="contain" />
      </View>

      <View style={styles.content}>
        <Image source={karabol.openmic} style={styles.openmic} resizeMode="contain" />
        <Text style={styles.tagline}>Open mic de rock en Santa Cruz. Miér y jue, el bar vota tu canción.</Text>

        <Pressable accessibilityRole="button" onPress={() => navigation.replace('Auth')}>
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
  // The pair shot keeps the row's full height so it reads as big as the two
  // solos it replaced; `contain` centres the cutout inside the wider box.
  duoImg: { height: '92%', width: '84%', maxWidth: 340 },
  content: { padding: spacing.xl, gap: spacing.md, paddingBottom: spacing.xl },
  openmic: { width: 230, height: 84, alignSelf: 'center' },
  tagline: { color: colors.ink, fontSize: 15, textAlign: 'center' },
  primaryBtn: { borderRadius: radius.md, backgroundColor: colors.lime, padding: spacing.lg },
  primaryBtnText: { color: colors.limeInk, fontSize: 15, fontWeight: '700', textAlign: 'center' },
  gateNote: { color: colors.inkFaint, fontSize: 12, textAlign: 'center' },
});