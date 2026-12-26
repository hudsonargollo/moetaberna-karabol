import { useEffect, useState } from 'react';
import { Image, Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '../components/Text';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as AuthSession from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';
import type { RootStackParamList } from '../../App';
import { api } from '../lib/api';
import { authStore } from '../lib/authStore';
import { GOOGLE_CLIENT_ID, API_URL } from '../lib/config';
import { Button } from '../components/Button';
import { Screen } from '../components/Screen';
import { RoomBackdrop } from '../components/RoomBackdrop';
import { pickHost } from '../lib/crew';
import { karabol } from '../assets/karabol';
import { colors, spacing, radius } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Auth'>;

WebBrowser.maybeCompleteAuthSession();

// Google's OAuth2 discovery doc for the authorization-code flow — the
// building block `expo-auth-session/providers/google` wraps; using it
// directly here since its exact wrapper API has moved around across SDKs.
const discovery = {
  authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
  tokenEndpoint: 'https://oauth2.googleapis.com/token',
};

// Google matches a redirect URI byte for byte, so the address to whitelist is exactly the
// one this screen sends. makeRedirectUri was seen returning the same build's URI with and
// without its trailing slash, so the string is built from the origin instead: same host the
// patron is already on, one shape, nothing inferring the path.
const redirectUri = `${(typeof window !== 'undefined' && window.location?.origin) || ''}/app/`;

// Terms and privacy live on the site root, next to /app/ — the same host the patron is
// already on, so the links follow the API host instead of hardcoding a domain.
const siteBase = API_URL.replace(/\/api\/?$/, '');

// 3.1 The account gate. Nobody reaches the show without an account, and Google
// is the front door: one tap, and the name the TV board prints is the one on
// their Google profile. The name-only path underneath is not a shortcut around
// the gate — it creates the same kind of account, for the patron who has no
// Google on this device or whose sign-in the browser refused.
export function AuthScreen({ navigation }: Props) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [googleError, setGoogleError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [host] = useState(pickHost);

  // The host stands in the right margin of the gate instead of in the reading column:
  // head at the wordmark, feet at the Google button, shoulder running off the edge.
  // The band is measured from the top of the screen, not the viewport, because the copy
  // above the button is flow-sized and always lands in the same place.
  const figureH = 424;
  const figureW = Math.round(figureH * host.aspect);

  const [request, response, promptAsync] = AuthSession.useAuthRequest(
    {
      clientId: GOOGLE_CLIENT_ID,
      scopes: ['openid', 'profile', 'email'],
      redirectUri,
      responseType: AuthSession.ResponseType.Code,
      // PKCE is for public clients that can't hold a secret; the code
      // exchange happens on our backend, authenticated with
      // GOOGLE_CLIENT_SECRET, so it isn't needed here.
      usePKCE: false,
    },
    discovery,
  );

  useEffect(() => {
    // A QR arrival carries the seat in the address and Google returns to the fixed
    // redirect URI without it, so the arrival is held on the device as soon as the gate
    // is up — before any round trip, and whichever door the patron takes.
    const search = typeof window !== 'undefined' ? window.location.search : '';
    if (/[?&](slug|qr|pin)=/.test(search)) void authStore.stashEntry(search);
    if (__DEV__) console.log('[auth] Google redirect URI to whitelist:', redirectUri);
  }, []);

  useEffect(() => {
    if (response?.type !== 'success') {
      if (response?.type === 'error') setGoogleError('Google no terminó de entrar. Puedes seguir con tu nombre.');
      return;
    }
    const code = response.params.code;
    if (!code) {
      setGoogleError('Google no devolvió un código válido. Puedes seguir con tu nombre.');
      return;
    }

    setSubmitting(true);
    setError(null);
    api
      .google(code, redirectUri)
      .then(async ({ token, user, isNewUser }) => {
        await authStore.setToken(token);
        await authStore.setUser(user);
        // A brand-new account walks the onboarding steps (WhatsApp line, photo);
        // a returning one goes straight to the song picker.
        navigation.replace(isNewUser ? 'WhatsApp' : 'SongPick');
      })
      .catch((err) => {
        // An unconfigured server (no GOOGLE_CLIENT_SECRET yet) or an refused code
        // both mean the same thing to the patron: this door is shut tonight, the
        // other one works. Never leave them stranded on a gate with no way in.
        const msg = err instanceof Error ? err.message : '';
        setGoogleError(
          msg.startsWith('500') || msg.includes('not configured')
            ? 'Google todavía no está activo en este bar. Entra con tu nombre.'
            : 'Google no terminó de entrar. Puedes seguir con tu nombre.',
        );
      })
      .finally(() => setSubmitting(false));
  }, [response, navigation]);

  async function quickJoin() {
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Escribe tu nombre para crear tu cuenta');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const { token, user, isNewUser } = await api.quickJoin(trimmed);
      await authStore.setToken(token);
      await authStore.setUser(user);
      // Same as the Google door: a brand-new account walks the onboarding steps
      // (WhatsApp line, photo); a returning one goes straight to the song picker.
      navigation.replace(isNewUser ? 'WhatsApp' : 'SongPick');
    } catch {
      setError('No se pudo crear tu cuenta. Intenta de nuevo.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Screen>
      <RoomBackdrop scrim={0.55} />
      <View
        pointerEvents="none"
        style={[styles.hostFigure, { width: figureW, height: figureH, right: -Math.round(figureW * 0.2) }]}
      >
        <Image source={host.img} style={styles.hostImage} resizeMode="contain" />
      </View>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <Image source={karabol.wordmark} style={styles.brand} resizeMode="contain" />
        <View style={styles.headBlock}>
          <Text style={styles.title}>Crea tu cuenta</Text>
          <Text style={styles.sub}>
            Para entrar al open mic necesitas una. Con Google queda lista en un toque — el nombre de tu cuenta es el que
            el bar canta cuando subes.
          </Text>
        </View>

        <View style={styles.hostBand} />

        <Pressable accessibilityRole="button"
          onPress={() => promptAsync()}
          disabled={!request || submitting}
          style={({ pressed }) => [styles.googleBtn, { opacity: pressed || !request || submitting ? 0.65 : 1 }]}
        >
          <Text style={styles.googleMark}>G</Text>
          <Text style={styles.googleText}>Continuar con Google</Text>
        </Pressable>

        {googleError && <Text style={styles.googleNotice}>{googleError}</Text>}

        <View style={styles.orRow}>
          <View style={styles.orLine} />
          <Text style={styles.orText}>o entra con tu nombre</Text>
          <View style={styles.orLine} />
        </View>

        <TextInput
          style={styles.input}
          placeholder="Tu nombre"
          placeholderTextColor={colors.inkFaint}
          value={name}
          onChangeText={setName}
          autoCapitalize="words"
          autoCorrect={false}
          maxLength={40}
          editable={!submitting}
          onSubmitEditing={quickJoin}
          returnKeyType="go"
        />

        <Button
          title="Crear cuenta y entrar"
          onPress={quickJoin}
          loading={submitting}
          disabled={submitting || !name.trim()}
        />

        {error && <Text style={styles.error}>{error}</Text>}

        <Text style={styles.mcText}>
          <Text style={styles.mcLink} onPress={() => void Linking.openURL(`${siteBase}/terms`)}>Términos</Text> ·{' '}
          <Text style={styles.mcLink} onPress={() => void Linking.openURL(`${siteBase}/privacidad`)}>Privacidad</Text>
        </Text>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.md, paddingBottom: spacing.xxl },
  brand: { width: 190, height: 120, alignSelf: 'center' },
  headBlock: { gap: 4, paddingRight: 86 },
  title: { color: colors.ink, fontSize: 26, fontWeight: '800', letterSpacing: -0.5, lineHeight: 30 },
  sub: { color: colors.inkFaint, fontSize: 13, lineHeight: 19 },
  // Sits behind the copy in Screen's padding box: top:0 is the wordmark's own line, and
  // the height reaches the Google button. Outside the ScrollView so the shoulder can
  // bleed past the screen edge instead of being clipped by the scroll container.
  hostFigure: { position: 'absolute', top: 0, zIndex: 0 },
  hostImage: { width: '100%', height: '100%' },
  // Keeps the button where it was while the host moved out of the reading column.
  hostBand: { height: 172 },
  googleBtn: {
    borderRadius: radius.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    backgroundColor: colors.ink,
    paddingVertical: 15,
  },
  googleMark: { color: colors.lime, fontSize: 19, fontWeight: '900', width: 18, textAlign: 'center' },
  googleText: { color: colors.bg, fontWeight: '800', fontSize: 15 },
  googleNotice: { color: colors.gold, fontSize: 12, lineHeight: 17 },
  orRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.lg },
  orLine: { flex: 1, height: 1, backgroundColor: colors.line },
  orText: { color: colors.inkFaint, fontSize: 12, letterSpacing: 0.4 },
  input: {
    borderRadius: radius.sm,
    backgroundColor: colors.surface2,
    color: colors.ink,
    borderWidth: 1,
    borderColor: colors.line,
    paddingVertical: 12,
    paddingHorizontal: 14,
    fontSize: 16,
    marginTop: spacing.md,
    marginBottom: spacing.md,
  },
  error: { color: colors.danger, fontSize: 13, marginTop: spacing.sm },
  mcText: { color: colors.inkFaint, fontSize: 12, lineHeight: 16, textAlign: 'center', marginTop: spacing.md },
  mcLink: { color: colors.ink, textDecorationLine: 'underline' },
});
