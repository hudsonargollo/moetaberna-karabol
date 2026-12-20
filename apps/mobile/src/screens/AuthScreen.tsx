import { useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as AuthSession from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';
import type { RootStackParamList } from '../../App';
import { api } from '../lib/api';
import { authStore } from '../lib/authStore';
import { GOOGLE_CLIENT_ID } from '../lib/config';
import { Button } from '../components/Button';
import { Screen } from '../components/Screen';
import { MascotBlock } from '../components/MascotBlock';
import { CREW } from '../lib/crew';
import { karabol } from '../assets/karabol';
import { colors, spacing } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Auth'>;

WebBrowser.maybeCompleteAuthSession();

// Google's OAuth2 discovery doc for the authorization-code flow — the
// building block `expo-auth-session/providers/google` wraps; using it
// directly here since its exact wrapper API has moved around across SDKs.
const discovery = {
  authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
  tokenEndpoint: 'https://oauth2.googleapis.com/token',
};

const redirectUri = AuthSession.makeRedirectUri();

// Moe Taberna open-mic sign-in: the primary path is a name-only quick join
// (bar-goers scan the table QR and type a name — no password, no email, no
// Google). Google is kept only as an optional secondary for patrons who want
// to carry their account across venues. The server mints a fresh name-only
// PATRON and returns a token, so this screen never handles a secret.
// The login form features one owner at a time — Eliana or El Pirata — and the
// pick rotates on every page load (counter persisted locally so consecutive
// loads alternate instead of rolling dice).
function pickHost() {
  let n = 0;
  try {
    n = (parseInt(localStorage.getItem('moe.authHost') ?? '0', 10) || 0) + 1;
    localStorage.setItem('moe.authHost', String(n));
  } catch {
    n = 1 + Math.floor(Math.random() * 2);
  }
  return CREW[(n - 1) % 2];
}

export function AuthScreen({ navigation }: Props) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [host] = useState(pickHost);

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
    if (__DEV__) console.log('[auth] Google redirect URI to whitelist:', redirectUri);
  }, []);

  useEffect(() => {
    if (response?.type !== 'success') {
      if (response?.type === 'error') setError('No se pudo entrar con Google');
      return;
    }
    const code = response.params.code;
    if (!code) {
      setError('Google no devolvió un código válido');
      return;
    }

    setSubmitting(true);
    setError(null);
    api
      .google(code, redirectUri)
      .then(async ({ token, user, isNewUser }) => {
        await authStore.setToken(token);
        await authStore.setUser(user);
        navigation.replace(isNewUser ? 'CrewPick' : 'TableJoin');
      })
      .catch(() => setError('No se pudo entrar con Google'))
      .finally(() => setSubmitting(false));
  }, [response, navigation]);

  async function quickJoin() {
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Escribe tu nombre para entrar');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const { token, user } = await api.quickJoin(trimmed);
      await authStore.setToken(token);
      await authStore.setUser(user);
      navigation.replace('CrewPick');
    } catch {
      setError('No se pudo crear tu cuenta. Intenta de nuevo.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Screen center>
      <Image source={karabol.wordmark} style={styles.brand} resizeMode="contain" />
      <Text style={styles.title}>Open Mic{'\n'}en vivo</Text>
      <Text style={styles.sub}>Escanea el QR de tu mesa y entra con solo tu nombre. Sin contraseñas.</Text>

      <View style={styles.hostWrap}>
        <MascotBlock label={host.name} accent={host.accent} size={150} source={host.img} />
        <Text style={[styles.hostLine, { color: host.accent }]}>
          {host.name}: {host.line}
        </Text>
      </View>

      {error && <Text style={styles.error}>{error}</Text>}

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
        title="Entrar al open mic"
        onPress={quickJoin}
        loading={submitting}
        disabled={submitting || !name.trim()}
      />

      <View style={styles.orRow}>
        <View style={styles.orLine} />
        <Text style={styles.orText}>o</Text>
        <View style={styles.orLine} />
      </View>

      <Pressable
        onPress={() => GOOGLE_CLIENT_ID && promptAsync()}
        disabled={!request || submitting || !GOOGLE_CLIENT_ID}
        style={({ pressed }) => [styles.googleBtn, { opacity: pressed || !GOOGLE_CLIENT_ID ? 0.6 : 1 }]}
      >
        <Text style={styles.googleText}>Continuar con Google</Text>
      </Pressable>

      <View style={styles.mcRow}>
        <Text style={styles.mcText}>
          <Text style={styles.mcLink}>Términos</Text> ·{' '}
          <Text style={styles.mcLink}>Privacidad</Text>
        </Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  brand: { width: 240, height: 150, marginBottom: spacing.md },
  title: { color: colors.ink, fontSize: 26, fontWeight: '800', letterSpacing: -0.5, lineHeight: 30, textAlign: 'center' },
  sub: { color: colors.inkFaint, fontSize: 14, textAlign: 'center', marginTop: spacing.xs, marginBottom: spacing.lg },
  error: { color: colors.danger, fontSize: 13, marginBottom: spacing.sm },
  input: {
    width: '100%',
    backgroundColor: colors.surface2,
    color: colors.ink,
    borderWidth: 1,
    borderColor: colors.line,
    paddingVertical: 12,
    paddingHorizontal: 14,
    fontSize: 16,
    marginBottom: spacing.md,
  },
  orRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, width: '100%', marginVertical: spacing.md },
  orLine: { flex: 1, height: 1, backgroundColor: colors.line },
  orText: { color: colors.inkFaint, fontSize: 12 },
  googleBtn: {
    width: '100%',
    paddingVertical: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.lineStrong,
  },
  googleText: { color: colors.ink, fontWeight: '600', fontSize: 14 },
  mcRow: {
    position: 'absolute',
    bottom: spacing.xl,
    left: spacing.xl,
    right: spacing.xl,
    flexDirection: 'row',
    gap: spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hostWrap: { alignItems: 'center', marginBottom: spacing.md },
  hostLine: { fontSize: 12, fontWeight: '700', marginTop: spacing.xs, textAlign: 'center' },
  mcText: { flex: 1, color: colors.inkFaint, fontSize: 11, lineHeight: 16, textAlign: 'center' },
  mcLink: { color: colors.ink, textDecorationLine: 'underline' },
});