import { useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '../components/Text';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../../App';
import { api, type UserStats } from '../lib/api';
import { authStore } from '../lib/authStore';
import { ballotStore } from '../lib/ballotStore';
import { canPickPhoto, pickPhoto, saveAvatar, syncAvatar } from '../lib/avatar';
import { singerInitials } from '@karaokebo/shared';
import { BallotBanner } from '../components/BallotBanner';
import { BottomNav } from '../components/BottomNav';
import { AvatarBlock } from '../components/AvatarBlock';
import { TypedBubble } from '../components/TypedBubble';
import { karabol } from '../assets/karabol';
import { colors, spacing, type, radius } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Profile'>;

// 08 Perfil — real display name from auth. CANCIONES/PROMEDIO come from
// GET /users/me/stats (real Score/QueueEntry data); BATTLES stays a dash —
// there's no Battle model yet (BattleScreen is still a fixed local demo),
// so that stat would have to be invented. "Bio" is local-only (no
// profile-update endpoint yet), but genuinely editable.
export function ProfileScreen({ route, navigation }: Props) {
  const { venueId, tableId } = route.params;
  const [name, setName] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [bio, setBio] = useState('Karaoke es vida, bro…');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(bio);
  const [stats, setStats] = useState<UserStats | null>(null);

  useEffect(() => {
    ballotStore.focus(venueId, tableId);
  }, [venueId, tableId]);

  useEffect(() => {
    authStore.getUser().then((u) => setName(u?.displayName ?? 'Cantante'));
    syncAvatar().then(setPhoto);
    api.getMyStats().then(setStats).catch(() => setStats(null));
  }, []);

  async function choose() {
    if (!canPickPhoto) return;
    try {
      const next = await pickPhoto();
      if (next) await changePhoto(next);
    } catch {
      // Rejected file or a cancelled dialog: the tile simply keeps the current face.
    }
  }

  async function changePhoto(next: string | null) {
    setBusy(true);
    try {
      await saveAvatar(next);
      setPhoto(next);
    } catch {
      // The upload is the only thing failing here: the tile keeps the old face.
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await authStore.clear();
    navigation.replace('Auth');
  }

  return (
    <View style={styles.screen}>
      <View style={styles.banner}>
        <Image source={karabol.bar} style={styles.bannerImg} resizeMode="cover" />
        <TypedBubble accent={colors.purple} text={bio} style={styles.bannerBubble} />
      </View>

      <View style={styles.header}>
        <View>
          <Text style={styles.name}>{name}</Text>
          <Text style={styles.crewLine}>{photo ? 'Tu foto sale en el tablero' : 'Sin foto: el tablero solo ve tu nombre'}</Text>
          {editing ? (
            <TextInput
              style={styles.bioInput}
              value={draft}
              onChangeText={setDraft}
              autoFocus
              onSubmitEditing={() => {
                setBio(draft);
                setEditing(false);
              }}
            />
          ) : (
            <Text style={styles.bio}>{bio}</Text>
          )}
        </View>
        <Pressable accessibilityRole="button" onPress={choose}>
          <AvatarBlock photo={photo} label={singerInitials(name)} accent={colors.gold} size={56} />
        </Pressable>
      </View>

      <View style={styles.statsGrid}>
        <View style={styles.statCell}>
          <Text style={styles.statNum}>{stats ? stats.songsCompleted : '—'}</Text>
          <Text style={styles.statLabel}>CANCIONES</Text>
        </View>
        <View style={styles.statCell}>
          <Text style={styles.statNum}>—</Text>
          <Text style={styles.statLabel}>BATTLES</Text>
        </View>
        <View style={styles.statCell}>
          <Text style={styles.statNum}>{stats?.averageScore ?? '—'}</Text>
          <Text style={styles.statLabel}>PROMEDIO</Text>
        </View>
      </View>

      <View style={styles.actions}>
        <Pressable accessibilityRole="button"
          style={styles.editBtn}
          onPress={() => {
            if (editing) {
              setBio(draft);
              setEditing(false);
            } else {
              setDraft(bio);
              setEditing(true);
            }
          }}
        >
          <Text style={styles.editBtnText}>{editing ? 'GUARDAR' : 'EDITAR PERFIL'}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" style={styles.linkBtn} onPress={() => navigation.navigate('Wallet')}>
          <Text style={styles.linkBtnText}>Ver mis premios</Text>
        </Pressable>
        {canPickPhoto && (
          <Pressable accessibilityRole="button" style={styles.linkBtn} onPress={() => (photo ? changePhoto(null) : choose())}>
            <Text style={[styles.linkBtnText, { color: photo ? colors.danger : colors.lime }]}>
              {busy ? 'GUARDANDO…' : photo ? 'Quitar mi foto' : 'Subir mi foto'}
            </Text>
          </Pressable>
        )}
        <Pressable accessibilityRole="button" style={styles.linkBtn} onPress={logout}>
          <Text style={[styles.linkBtnText, { color: colors.danger }]}>Cerrar sesión</Text>
        </Pressable>
      </View>

      <BallotBanner navigation={navigation} venueId={venueId} tableId={tableId} />

      <BottomNav active="Profile" navigation={navigation} venueId={venueId} tableId={tableId} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  banner: { margin: spacing.xl, marginBottom: 0, height: 180, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.bg },
  bannerImg: { width: '100%', height: '100%' },
  bannerBubble: { position: 'absolute', bottom: 10, left: 12 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    padding: spacing.xl,
    paddingTop: spacing.lg,
  },
  name: { color: colors.ink, fontSize: 22, ...type.heading },
  crewLine: { color: colors.purple, fontSize: 12, fontWeight: '600', marginTop: 2 },
  bio: { color: colors.inkFaint, fontSize: 13, marginTop: 2 },
  bioInput: { color: colors.ink, fontSize: 13, marginTop: 2, borderBottomWidth: 1, borderBottomColor: colors.lime, minWidth: 180 },
  statsGrid: { flexDirection: 'row', gap: 1, backgroundColor: colors.line, marginHorizontal: spacing.xl },
  statCell: { flex: 1, backgroundColor: colors.bg, padding: spacing.md, alignItems: 'center' },
  statNum: { color: colors.lime, fontSize: 22, fontWeight: '800' },
  statLabel: { color: colors.inkFaint, fontSize: 12, letterSpacing: 1, marginTop: 2 },
  sectionLabel: { color: colors.inkFaint, fontSize: 12, letterSpacing: 1.2, paddingHorizontal: spacing.xl, marginTop: spacing.lg },
  crewRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingHorizontal: spacing.xl, marginTop: spacing.sm },
  actions: { marginTop: 'auto', paddingHorizontal: spacing.xl, gap: spacing.sm, paddingBottom: spacing.lg },
  editBtn: { borderRadius: radius.md, borderWidth: 1, borderColor: colors.lineStrong, padding: spacing.md, alignItems: 'center' },
  editBtnText: { color: colors.ink, fontSize: 13, fontWeight: '700' },
  linkBtn: { minHeight: 48, justifyContent: 'center', alignItems: 'center', paddingVertical: spacing.xs },
  linkBtnText: { color: colors.inkFaint, fontSize: 13, fontWeight: '600' },
});
