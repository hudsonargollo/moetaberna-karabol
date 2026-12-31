import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { createNavigationContainerRef, DarkTheme, NavigationContainer, type Theme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { setSignedOutHandler } from './src/lib/api';
import { ballotStore } from './src/lib/ballotStore';
import { Overlays } from './src/components/Overlays';
import { NightCodeSheet } from './src/components/NightCodeSheet';
import { SplashScreen } from './src/screens/SplashScreen';
import { AuthScreen } from './src/screens/AuthScreen';
import { WhatsAppScreen } from './src/screens/WhatsAppScreen';
import { AvatarPickScreen } from './src/screens/AvatarPickScreen';
import { TableJoinScreen } from './src/screens/TableJoinScreen';
import { SongPickScreen } from './src/screens/SongPickScreen';
import { HomeScreen } from './src/screens/HomeScreen';
import { QueueScreen } from './src/screens/QueueScreen';
import { YourTurnScreen } from './src/screens/YourTurnScreen';
import { BattleScreen } from './src/screens/BattleScreen';
import { LeaderboardScreen } from './src/screens/LeaderboardScreen';
import { ProfileScreen } from './src/screens/ProfileScreen';
import { PerformanceScreen } from './src/screens/PerformanceScreen';
import { VoteScreen } from './src/screens/VoteScreen';
import { WalletScreen } from './src/screens/WalletScreen';
import { colors, fonts } from './src/theme';

// Splash -> Auth (Google or guest) -> WhatsApp (accounts) -> TableJoin -> the
// Home/Queue/Battle/Profile tab set. lib/entry.ts is the one door.
export type RootStackParamList = {
  Splash: undefined;
  Auth: undefined;
  WhatsApp: { isNew?: boolean } | undefined;
  /** `fromProfile`: opened from Perfil, so finishing goes back there. */
  AvatarPick: { fromProfile?: boolean } | undefined;
  TableJoin: undefined;
  SongPick: { venueId: string; tableId: string; initialMode?: 'solo' | 'duo' | 'battle' };
  Home: { venueId: string; tableId: string };
  Queue: { venueId: string; tableId: string };
  YourTurn: { queueEntryId: string; venueId: string; tableId: string; title: string };
  Battle: { venueId: string; tableId: string };
  Profile: { venueId: string; tableId: string };
  Performance: { queueEntryId: string; venueId: string; tableId: string };
  Vote: { venueId: string; tableId: string };
  Leaderboard: { venueId: string; tableId: string };
  Wallet: { venueId?: string } | undefined;
};

const Stack = createNativeStackNavigator<RootStackParamList>();

// The ballot opens itself, and the store that notices it has no screen of its
// own to navigate from.
export const navigationRef = createNavigationContainerRef<RootStackParamList>();

const karabolTheme: Theme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: colors.bg,
    card: colors.surface,
    text: colors.ink,
    border: colors.line,
    primary: colors.lime,
  },
};

export default function App() {
  // The screen on top, so the pop-ups don't cover the one that already asks.
  const [route, setRoute] = useState<string | undefined>();
  const track = () => setRoute(navigationRef.getCurrentRoute()?.name);

  useEffect(() => {
    setSignedOutHandler(() => {
      if (navigationRef.isReady()) navigationRef.reset({ index: 0, routes: [{ name: 'Auth' }] });
    });
  }, []);

  // One watch for the whole app: ballot, invites and turns reach every screen.
  useEffect(() => {
    ballotStore.start({
      myTurn: (entry) => {
        if (!navigationRef.isReady()) return;
        const { venueId, tableId, id: queueEntryId, title } = entry;
        navigationRef.navigate('YourTurn', { queueEntryId, venueId, tableId, title });
      },
    });
  }, []);

  return (
    <View style={styles.webBackdrop}>
      <View style={styles.phoneFrame}>
        <NavigationContainer ref={navigationRef} theme={karabolTheme} onReady={track} onStateChange={track}>
          <Stack.Navigator
            initialRouteName="Splash"
            screenOptions={{
              headerStyle: { backgroundColor: colors.bg },
              headerTintColor: colors.ink,
              headerTitleStyle: { fontWeight: '700', fontFamily: fonts.display },
              headerShadowVisible: false,
              contentStyle: { backgroundColor: colors.bg },
            }}
          >
            <Stack.Screen name="Splash" component={SplashScreen} options={{ headerShown: false }} />
            <Stack.Screen name="Auth" component={AuthScreen} options={{ headerShown: false }} />
            <Stack.Screen name="WhatsApp" component={WhatsAppScreen} options={{ headerShown: false }} />
            <Stack.Screen name="AvatarPick" component={AvatarPickScreen} options={{ title: 'Tu foto' }} />
            <Stack.Screen name="TableJoin" component={TableJoinScreen} options={{ title: 'Tu mesa' }} />
            <Stack.Screen name="SongPick" component={SongPickScreen} options={{ headerShown: false }} />
            <Stack.Screen name="Home" component={HomeScreen} options={{ headerShown: false }} />
            <Stack.Screen name="Queue" component={QueueScreen} options={{ headerShown: false }} />
            <Stack.Screen name="YourTurn" component={YourTurnScreen} options={{ headerShown: false }} />
            <Stack.Screen name="Battle" component={BattleScreen} options={{ headerShown: false }} />
            <Stack.Screen name="Profile" component={ProfileScreen} options={{ headerShown: false }} />
            <Stack.Screen name="Performance" component={PerformanceScreen} options={{ title: '¡Te toca!' }} />
            <Stack.Screen name="Vote" component={VoteScreen} options={{ headerShown: false }} />
            <Stack.Screen name="Leaderboard" component={LeaderboardScreen} options={{ title: 'Ranking' }} />
            <Stack.Screen name="Wallet" component={WalletScreen} options={{ title: 'Mis premios' }} />
          </Stack.Navigator>
        </NavigationContainer>
        <Overlays route={route} />
        <NightCodeSheet />
      </View>
    </View>
  );
}

// On native this is inert (the device screen already is the frame). On the
// web build it keeps the app phone-shaped — capped on both axes, not just
// width — instead of stretching full-bleed (or oddly tall) on a desktop
// browser.
const styles = StyleSheet.create({
  webBackdrop: { flex: 1, backgroundColor: colors.surface3, alignItems: 'center', justifyContent: 'center' },
  phoneFrame: { flex: 1, width: '100%', maxWidth: 430, maxHeight: 932, overflow: 'hidden' },
});
