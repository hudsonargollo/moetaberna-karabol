import { surface } from '../lib/webStyles';
import { useEffect, useRef, useState } from 'react';
import { Animated, Image, StyleSheet, View } from 'react-native';
import { Button } from '../components/Button';
import { Text } from '../components/Text';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../../App';
import { authStore } from '../lib/authStore';
import { pickDuo } from '../lib/crew';
import { enterShow } from '../lib/entry';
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

  // Google handing its code back on the same tab has to land on the screen that
  // can spend it. Everyone else goes through the one door (lib/entry): sign in,
  // then a table, then Home.
  useEffect(() => {
    if (typeof window === 'undefined' || !window.location) return;
    const search = window.location.search || '';
    if (!/[?&]code=/.test(search)) {
      void enterShow(navigation);
      return;
    }
    // Google comes home to the bare redirect URI, so the seat the patron scanned
    // — held on the device before the round trip — goes back onto the address
    // before any screen reads it.
    let alive = true;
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
    return () => {
      alive = false;
    };
  }, [navigation]);

  const shadowRadius = glow.interpolate({ inputRange: [0, 1], outputRange: [16, 34] });

  return (
    <View style={styles.screen} {...surface('wall')}>
      <Image source={karabol.logo} style={styles.moeLogo} resizeMode="contain" />

      <View style={styles.duo}>
        <Image source={pose.img} style={styles.duoImg} resizeMode="contain" />
      </View>

      <View style={styles.content}>
        <Image source={karabol.openmic} style={styles.openmic} resizeMode="contain" />
        <Text style={styles.tagline}>Open mic de rock en Santa Cruz. Miér y jue, el bar vota tu canción.</Text>

        <Animated.View
          style={[
            styles.glow,
            { shadowRadius: shadowRadius as unknown as number, shadowColor: colors.lime, shadowOpacity: 0.6, shadowOffset: { width: 0, height: 0 } },
          ]}
        >
          <Button title="ENTRAR AL SHOW" onPress={() => navigation.replace('Auth')} />
        </Animated.View>
        <Text style={styles.gateNote}>Con Google o como invitado.</Text>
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
  glow: { borderRadius: radius.md },
  gateNote: { color: colors.inkFaint, fontSize: 12, textAlign: 'center' },
});