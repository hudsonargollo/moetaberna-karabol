import { useEffect, useRef, useState } from 'react';
import { FlatList, Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { cleanSongTitle } from '@karaokebo/shared';
import type { RootStackParamList } from '../../App';
import { api, type PerformanceMode, type QueueEntry, type YoutubeResult } from '../lib/api';
import { authStore } from '../lib/authStore';
import { crewAvatar } from '../lib/crew';
import { BottomNav } from '../components/BottomNav';
import { MascotBlock } from '../components/MascotBlock';
import { karabol } from '../assets/karabol';
import { colors, spacing, type } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Home'>;

// Sample-only until there's a "trending at this venue" endpoint.
const TRENDING = [
  { n: '01', title: 'Llorando se fue', artist: 'Los Kjarkas', tag: 'HOT', color: colors.lime, why: '12 veces esta semana' },
  { n: '02', title: 'De Música Ligera', artist: 'Soda Stereo', tag: 'CLASSIC', color: colors.cyan, why: 'versión original 1981' },
  { n: '03', title: 'Bohemian Rhapsody', artist: 'Queen', tag: 'EPIC', color: colors.purple, why: 'nota alta al final' },
  { n: '04', title: 'Como la flor', artist: 'Selena', tag: 'DUET', color: colors.magenta, why: '2 voces marcadas' },
  { n: '05', title: 'La Bamba', artist: 'Ritchie Valens', tag: 'PARTY', color: colors.lime, why: 'pista bailable' },
];

type Step = 0 | 1 | 2 | 3;
type Mode = 'solo' | 'duo' | 'battle';
type PickRow = { n: string; title: string; artist: string; tag: string; color: string; why: string; video?: YoutubeResult };

// 02 Home — Dashboard (step 0) plus a 3-step song picker: 1 search/browse,
// 2 pick the real YouTube version (3.1 YouTube Integration), 3 confirm mode
// and add to queue.
export function HomeScreen({ route, navigation }: Props) {
  const { venueId, tableId } = route.params;
  const [name, setName] = useState('');
  const [singerName, setSingerName] = useState('');
  const [crewImg, setCrewImg] = useState<number>(karabol.crew.eliana[1]);
  const [myEntry, setMyEntry] = useState<{ position: number; entry: QueueEntry } | null>(null);
  const [myRank, setMyRank] = useState<{ points: number; place: number } | null>(null);

  const [step, setStep] = useState<Step>(0);
  const [query, setQuery] = useState('');
  const [chosenTitle, setChosenTitle] = useState('');
  const [videos, setVideos] = useState<YoutubeResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [pickedVideo, setPickedVideo] = useState<YoutubeResult | null>(null);
  const [mode, setMode] = useState<Mode>('solo');
  const [status, setStatus] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [live, setLive] = useState<YoutubeResult[] | null>(null);
  const [liveSearching, setLiveSearching] = useState(false);
  const searchSeq = useRef(0);

  // The five TRENDING titles below are a shelf, not a library: a patron who
  // types a song we never listed used to read "Sin resultados" and give up,
  // because only the Enter key reached YouTube. Search as they type instead.
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      searchSeq.current += 1;
      setLive(null);
      setLiveSearching(false);
      return;
    }
    const mine = ++searchSeq.current;
    setLiveSearching(true);
    const timer = setTimeout(() => {
      api
        .searchYoutube(q)
        .then((list) => { if (mine === searchSeq.current) setLive(list ?? []); })
        .catch(() => { if (mine === searchSeq.current) setLive([]); })
        .finally(() => { if (mine === searchSeq.current) setLiveSearching(false); });
    }, 450);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    authStore.getUser().then((u) => {
      const disp = u?.displayName ?? 'Cantante';
      setName(disp);
      setSingerName(disp);
    });
    authStore.getCrew().then((id) => setCrewImg(crewAvatar(id)));
  }, []);

  useEffect(() => {
    if (step !== 0) return;
    api
      .getQueue(venueId)
      .then((entries) => {
        const pending = entries.filter((e) => e.status === 'PENDING');
        const idx = pending.findIndex((e) => e.tableId === tableId);
        setMyEntry(idx >= 0 ? { position: idx + 1, entry: pending[idx] } : null);
      })
      .catch(() => setMyEntry(null));

    // Real "tonight" points + rank — finds this user's own row in the venue
    // leaderboard (see GET /venues/:id/leaderboard). No streak here: there's
    // no consecutive-win tracking anywhere yet, so RACHA stays a dash below
    // rather than a made-up number.
    Promise.all([api.getLeaderboard(venueId), authStore.getUser()])
      .then(([board, user]) => {
        const rows = board.ranking;
        const idx = user ? rows.findIndex((r) => r.userId === user.id) : -1;
        setMyRank(idx >= 0 ? { points: rows[idx].points, place: idx + 1 } : null);
      })
      .catch(() => setMyRank(null));
  }, [step, venueId, tableId]);

  function goDash() {
    setStep(0);
  }

  function openPicker(startMode: Mode = 'solo') {
    setMode(startMode);
    setStep(1);
  }

  async function chooseTitle(title: string) {
    setChosenTitle(title);
    setStep(2);
    setSearching(true);
    setVideos(null);
    try {
      setVideos(await api.searchYoutube(title));
    } catch {
      setStatus('Búsqueda falló');
    } finally {
      setSearching(false);
    }
  }

  function pickVideo(video: YoutubeResult) {
    setPickedVideo(video);
    setStep(3);
  }

  // A typed result already IS a specific karaoke version, so it skips straight
  // to the confirm step instead of asking the patron to choose it twice.
  function pickLive(video: YoutubeResult) {
    setChosenTitle(cleanSongTitle(video.title) || video.title);
    setVideos(live);
    setPickedVideo(video);
    setStep(3);
  }

  async function confirmQueue() {
    if (!pickedVideo) return;
    setAdding(true);
    const finalSinger = singerName.trim() || name || 'Cantante';
    try {
      await api.queueSong({
        venueId,
        tableId,
        youtubeVideoId: pickedVideo.youtubeVideoId,
        title: cleanSongTitle(pickedVideo.title),
        singerName: finalSinger,
        mode: mode.toUpperCase() as PerformanceMode,
      });
      const user = await authStore.getUser();
      if (user) {
        await authStore.setUser({ ...user, displayName: finalSinger });
      }
      navigation.replace('Queue', { venueId, tableId });
    } catch {
      setStatus('No se pudo añadir esa canción a la lista');
    } finally {
      setAdding(false);
    }
  }

  const typing = query.trim().length >= 2;
  const liveRows: PickRow[] = (live ?? []).map((v) => ({
    n: '♪',
    title: cleanSongTitle(v.title) || v.title,
    artist: v.channelTitle,
    tag: 'KARAOKE',
    color: colors.cyan,
    why: 'toca para confirmar',
    video: v,
  }));
  const matches: PickRow[] = typing
    ? liveRows
    : TRENDING.filter((t) => t.title.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <View style={styles.screen}>
      {step === 0 && (
        <View style={styles.layer}>
          <View pointerEvents="none" style={styles.hostBackdrop}>
            <Image source={crewImg} style={styles.hostFigure} resizeMode="contain" />
          </View>
          <View style={styles.layerContent}>
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <MascotBlock label={name.slice(0, 2)} accent={colors.lime} size={48} source={crewImg} />
              <View>
                <Text style={styles.eyebrow}>KARAOKE NIGHT</Text>
                <Text style={styles.greeting}>Hola, {name}</Text>
              </View>
            </View>
          </View>

          <View style={styles.statsRow}>
            <View style={styles.statCell}>
              <Text style={[styles.statNum, { color: colors.lime }]}>{myRank ? myRank.points : '—'}</Text>
              <Text style={styles.statLabel}>PUNTOS</Text>
            </View>
            <View style={styles.statCell}>
              <Text style={[styles.statNum, { color: colors.magenta }]}>—</Text>
              <Text style={styles.statLabel}>RACHA</Text>
            </View>
            <View style={styles.statCell}>
              <Text style={[styles.statNum, { color: colors.cyan }]}>{myRank ? `#${myRank.place}` : '—'}</Text>
              <Text style={styles.statLabel}>RANKING</Text>
            </View>
          </View>

          {myEntry && (
            <Pressable style={styles.turnCard} onPress={() => navigation.navigate('Queue', { venueId, tableId })}>
              <MascotBlock label="EL PIRATA" accent={colors.gold} size={52} source={karabol.crew.elpirata[1]} />
              <View style={{ flex: 1 }}>
                <Text style={styles.turnLabel}>TU TURNO</Text>
                <Text style={styles.turnTitle}>#{myEntry.position} en la lista</Text>
                <Text style={styles.turnSong} numberOfLines={1}>
                  "{myEntry.entry.title}"
                </Text>
              </View>
              <Text style={styles.turnChevron}>›</Text>
            </Pressable>
          )}

          <Pressable style={styles.pickCta} onPress={() => openPicker('solo')}>
            <Text style={styles.pickCtaIcon}>🎶</Text>
            <View style={{ flex: 1 }}>
              <Text style={styles.pickCtaTitle}>ELEGIR CANCIÓN</Text>
              <Text style={styles.pickCtaSub}>Busca · elige versión · entra a la lista</Text>
            </View>
            <Text style={styles.pickCtaArrow}>→</Text>
          </Pressable>

          <View style={styles.dualRow}>
            <Pressable style={[styles.dualBtn, { borderColor: colors.magenta }]} onPress={() => navigation.navigate('Battle', { venueId, tableId })}>
              <Text style={[styles.dualBtnText, { color: colors.magenta }]}>⚔ RETAR A BATTLE</Text>
            </Pressable>
            <Pressable style={[styles.dualBtn, { borderColor: colors.purple }]} onPress={() => openPicker('duo')}>
              <Text style={[styles.dualBtnText, { color: colors.purple }]}>👥 PEDIR DÚO</Text>
            </Pressable>
          </View>

          {/* The host stands in this slack: the rail drops to the bar's floor and
              Eliana fills the middle of the screen behind the cards. */}
          <View style={styles.spacer} />

          <View style={styles.sectionHeader}>
            <Text style={styles.sectionLabel}>HOT EN TU BAR</Text>
            <Text style={styles.aiTag}>✦ MOE AI</Text>
          </View>
          <FlatList
            horizontal
            style={styles.hotScroll}
            data={TRENDING}
            keyExtractor={(item) => item.n}
            contentContainerStyle={styles.hotList}
            showsHorizontalScrollIndicator={false}
            renderItem={({ item }) => (
              <Pressable style={styles.hotCard} onPress={() => chooseTitle(item.title)}>
                <Text style={[styles.hotTag, { color: item.color, borderColor: item.color }]}>{item.tag}</Text>
                <Text style={styles.hotTitle} numberOfLines={2}>{item.title}</Text>
                <Text style={styles.hotArtist}>{item.artist}</Text>
              </Pressable>
            )}
          />

          <BottomNav active="Home" navigation={navigation} venueId={venueId} tableId={tableId} />
          </View>
        </View>
      )}

      {step > 0 && (
        <>
          <View style={styles.pickerHeader}>
            <Pressable onPress={goDash} style={styles.pickerBack}>
              <Text style={styles.pickerBackText}>‹ Inicio</Text>
            </Pressable>
            <Text style={styles.pickerTitle}>Elegir canción</Text>
          </View>

          <View style={styles.progressRow}>
            <Pressable style={[styles.progressBar, { backgroundColor: step >= 1 ? colors.lime : colors.line }]} onPress={() => setStep(1)} />
            <Pressable style={[styles.progressBar, { backgroundColor: step >= 2 ? colors.lime : colors.line }]} onPress={() => videos && setStep(2)} />
            <Pressable style={[styles.progressBar, { backgroundColor: step >= 3 ? colors.lime : colors.line }]} onPress={() => pickedVideo && setStep(3)} />
          </View>
          <View style={styles.stepLabelRow}>
            <Text style={styles.stepLabel}>
              {step === 1 ? '1 · BUSCA TU CANCIÓN' : step === 2 ? '2 · ELIGE LA VERSIÓN KARAOKE' : '3 · CONFIRMA Y ENTRA A LA LISTA'}
            </Text>
            <Text style={styles.stepCount}>PASO {step} / 3</Text>
          </View>

          {step === 1 && (
            <>
              <View style={styles.searchBar}>
                <Text style={styles.searchIcon}>⌕</Text>
                <TextInput
                  style={styles.searchInput}
                  placeholder='Busca tu canción… artista y título'
                  placeholderTextColor={colors.inkFaint}
                  value={query}
                  onChangeText={setQuery}
                  onSubmitEditing={() => query.trim() && chooseTitle(query.trim())}
                  returnKeyType="search"
                />
              </View>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionLabel}>
                  {typing ? (liveSearching ? 'BUSCANDO…' : 'RESULTADOS') : 'TRENDING EN TU BAR'}
                </Text>
                <Text style={styles.aiTag}>✦ ORDENADO POR MOE AI</Text>
              </View>
              <FlatList
                data={matches}
                keyExtractor={(item, i) => `${item.n}-${i}-${item.title}`}
                contentContainerStyle={styles.list}
                ListEmptyComponent={
                  <Text style={styles.empty}>
                    {liveSearching
                      ? 'Buscando versiones…'
                      : typing
                        ? 'Sin resultados — prueba con el artista y el título.'
                        : 'Sin resultados.'}
                  </Text>
                }
                renderItem={({ item }) => (
                  <Pressable style={styles.songRow} onPress={() => (item.video ? pickLive(item.video) : chooseTitle(item.title))}>
                    <Text style={[styles.songN, { color: item.color }]}>{item.n}</Text>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.songTitle}>{item.title}</Text>
                      <Text style={styles.songMeta}>{item.artist} · {item.why}</Text>
                    </View>
                    <Text style={[styles.songTag, { color: item.color, borderColor: item.color }]}>{item.tag}</Text>
                  </Pressable>
                )}
              />
            </>
          )}

          {step === 2 && (
            <>
              <View style={styles.videoHeader}>
                <Text style={styles.videoTitle}>&quot;{chosenTitle}&quot;</Text>
                <Text style={styles.videoSub}>{searching ? 'Buscando versiones…' : `${videos?.length ?? 0} versiones karaoke en YouTube`}</Text>
              </View>
              {status && <Text style={styles.status}>{status}</Text>}
              <FlatList
                data={videos ?? []}
                keyExtractor={(item) => item.youtubeVideoId}
                contentContainerStyle={styles.list}
                ListEmptyComponent={!searching ? <Text style={styles.empty}>Sin resultados.</Text> : null}
                renderItem={({ item }) => (
                  <Pressable style={styles.videoRow} onPress={() => pickVideo(item)}>
                    {item.thumbnailUrl ? (
                      <Image source={{ uri: item.thumbnailUrl }} style={styles.thumb} />
                    ) : (
                      <View style={[styles.thumb, styles.thumbFallback]} />
                    )}
                    <View style={styles.rowText}>
                      <Text style={styles.rowTitle} numberOfLines={2}>{item.title}</Text>
                      <Text style={styles.rowChannel}>{item.channelTitle}</Text>
                    </View>
                  </Pressable>
                )}
              />
            </>
          )}

          {step === 3 && pickedVideo && (
            <>
              <View style={styles.confirmPreview}>
                {pickedVideo.thumbnailUrl ? (
                  <Image source={{ uri: pickedVideo.thumbnailUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" />
                ) : null}
                <Text style={styles.confirmPreviewTitle} numberOfLines={2}>{cleanSongTitle(pickedVideo.title)}</Text>
              </View>

              <Text style={styles.modeLabel}>TU NOMBRE EN PANTALLA</Text>
              <TextInput
                style={styles.singerInput}
                placeholder="Nombre o apodo del cantante"
                placeholderTextColor={colors.inkFaint}
                value={singerName}
                onChangeText={setSingerName}
              />

              <Text style={styles.modeLabel}>¿CÓMO LA CANTAS?</Text>
              <View style={styles.modeRow}>
                {(['solo', 'duo', 'battle'] as Mode[]).map((m) => {
                  const active = mode === m;
                  const accent = m === 'solo' ? colors.lime : m === 'duo' ? colors.magenta : colors.cyan;
                  return (
                    <Pressable
                      key={m}
                      style={[styles.modeBtn, { borderColor: accent, backgroundColor: active ? accent : 'transparent' }]}
                      onPress={() => setMode(m)}
                    >
                      <Text style={[styles.modeBtnText, { color: active ? colors.limeInk : accent }]}>
                        {m === 'solo' ? 'SOLO' : m === 'duo' ? 'DÚO' : 'BATTLE'}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {status && <Text style={styles.status}>{status}</Text>}
              <Pressable style={styles.confirmBtn} onPress={confirmQueue} disabled={adding}>
                <Text style={styles.confirmBtnText}>{adding ? 'AÑADIENDO…' : 'AÑADIR A LA LISTA 🎤'}</Text>
              </Pressable>
              <Pressable onPress={() => setStep(2)}>
                <Text style={styles.changeLink}>Cambiar versión</Text>
              </Pressable>
            </>
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  // The host stands in the room behind the dashboard instead of only as a header
  // chip: same cutout, scaled up, dimmed so the cards and text stay readable.
  layer: { flex: 1, position: 'relative' },
  // Full-bleed host: head in the open band above the HOT rail, legs behind it.
  hostBackdrop: { position: 'absolute', right: -12, bottom: 52, width: 232, height: 528, opacity: 0.26, zIndex: 0 },
  hostFigure: { width: '100%', height: '100%' },
  layerContent: { flex: 1, position: 'relative', zIndex: 1 },
  spacer: { flexGrow: 1, minHeight: spacing.lg },
  header: { paddingTop: spacing.xl, paddingHorizontal: spacing.xl, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  headerLeft: { flexDirection: 'row', gap: spacing.md, alignItems: 'center' },
  eyebrow: { color: colors.inkFaint, fontSize: 11, letterSpacing: 1.2, fontWeight: '600' },
  greeting: { color: colors.ink, fontSize: 22, ...type.heading },
  statsRow: { flexDirection: 'row', gap: 1, backgroundColor: colors.line, borderWidth: 1, borderColor: colors.line, marginHorizontal: spacing.xl, marginTop: spacing.md },
  statCell: { flex: 1, backgroundColor: colors.bg, padding: spacing.md, alignItems: 'center' },
  statNum: { fontSize: 22, fontWeight: '800' },
  statLabel: { color: colors.inkFaint, fontSize: 10, letterSpacing: 1, marginTop: 2 },
  turnCard: {
    marginHorizontal: spacing.xl,
    marginTop: spacing.md,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: 'rgba(46,230,255,0.35)',
    padding: spacing.md,
    flexDirection: 'row',
    gap: spacing.md,
    alignItems: 'center',
  },
  turnLabel: { color: colors.cyan, fontSize: 10, letterSpacing: 1 },
  turnTitle: { color: colors.ink, fontSize: 15, fontWeight: '700' },
  turnSong: { color: colors.inkFaint, fontSize: 11 },
  turnChevron: { color: colors.inkFaint, fontSize: 22 },
  pickCta: {
    marginHorizontal: spacing.xl,
    marginTop: spacing.md,
    backgroundColor: colors.lime,
    padding: spacing.md,
    flexDirection: 'row',
    gap: spacing.md,
    alignItems: 'center',
  },
  pickCtaIcon: { width: 56, height: 56, fontSize: 30, lineHeight: 34, textAlign: 'center', alignSelf: 'center' },
  pickCtaTitle: { color: colors.limeInk, fontSize: 18, fontWeight: '800', lineHeight: 20 },
  pickCtaSub: { color: '#2a3300', fontSize: 12, marginTop: 2 },
  pickCtaArrow: { color: colors.limeInk, fontSize: 24, fontWeight: '800' },
  dualRow: { flexDirection: 'row', gap: spacing.sm, marginHorizontal: spacing.xl, marginTop: spacing.sm },
  dualBtn: { flex: 1, borderWidth: 1, paddingVertical: spacing.sm, alignItems: 'center' },
  dualBtnText: { fontSize: 12, fontWeight: '700' },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingHorizontal: spacing.xl, marginTop: spacing.lg },
  sectionLabel: { color: colors.inkFaint, fontSize: 12, letterSpacing: 1.2 },
  aiTag: { color: colors.purple, fontSize: 10, letterSpacing: 0.5 },
  // flexGrow: 0 keeps the rail the height of its cards — otherwise the horizontal
  // list eats the leftover screen and every card stretches into an empty column.
  hotScroll: { flexGrow: 0 },
  hotList: { paddingHorizontal: spacing.xl, paddingTop: spacing.sm, gap: spacing.sm },
  hotCard: { width: 140, backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.line, padding: spacing.sm },
  hotTag: { fontSize: 10, borderWidth: 1, alignSelf: 'flex-start', paddingVertical: 2, paddingHorizontal: 6 },
  hotTitle: { color: colors.ink, fontSize: 13, fontWeight: '600', marginTop: spacing.sm },
  hotArtist: { color: colors.inkFaint, fontSize: 11 },

  pickerHeader: { paddingTop: spacing.xl, paddingHorizontal: spacing.xl, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  pickerBack: { flexDirection: 'row', alignItems: 'center' },
  pickerBackText: { color: colors.inkFaint, fontSize: 13 },
  pickerTitle: { color: colors.ink, fontSize: 16, fontWeight: '700' },
  progressRow: { flexDirection: 'row', gap: spacing.sm, marginHorizontal: spacing.xl, marginTop: spacing.md },
  progressBar: { flex: 1, height: 3 },
  stepLabelRow: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: spacing.xl, marginTop: spacing.sm },
  stepLabel: { color: colors.lime, fontSize: 11, letterSpacing: 1 },
  stepCount: { color: colors.inkFaint, fontSize: 11, letterSpacing: 1 },

  searchBar: {
    marginHorizontal: spacing.xl,
    marginTop: spacing.md,
    backgroundColor: colors.bg,
    borderBottomWidth: 2,
    borderBottomColor: colors.lime,
    paddingVertical: 13,
    paddingHorizontal: spacing.md,
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'center',
  },
  searchIcon: { color: colors.lime, fontSize: 15 },
  searchInput: { color: colors.ink, fontSize: 14, flex: 1, padding: 0 },
  status: { color: colors.lime, fontSize: 13, paddingHorizontal: spacing.xl, marginTop: spacing.sm },
  list: { paddingHorizontal: spacing.xl, paddingTop: spacing.sm, gap: 2 },
  empty: { color: colors.inkFaint, fontSize: 14, paddingVertical: spacing.lg, textAlign: 'center' },
  songRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.line },
  songN: { fontSize: 14, fontWeight: '700', width: 22 },
  songTitle: { color: colors.ink, fontSize: 14, fontWeight: '600' },
  songMeta: { color: colors.inkFaint, fontSize: 12 },
  songTag: { fontSize: 11, borderWidth: 1, paddingVertical: 3, paddingHorizontal: 8 },

  videoHeader: { paddingHorizontal: spacing.xl, marginTop: spacing.md },
  videoTitle: { color: colors.ink, fontSize: 20, fontWeight: '700' },
  videoSub: { color: colors.inkFaint, fontSize: 13 },
  videoRow: { flexDirection: 'row', gap: spacing.md, alignItems: 'center', paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.line },
  thumb: { width: 72, height: 54 },
  thumbFallback: { backgroundColor: colors.surface3 },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { color: colors.ink, fontSize: 14, fontWeight: '600' },
  rowChannel: { color: colors.inkFaint, fontSize: 12 },

  confirmPreview: { marginHorizontal: spacing.xl, marginTop: spacing.md, height: 150, backgroundColor: colors.surface2, borderWidth: 1, borderColor: 'rgba(199,243,0,0.4)', justifyContent: 'flex-end', padding: spacing.sm, overflow: 'hidden' },
  confirmPreviewTitle: { color: colors.ink, fontSize: 13, backgroundColor: 'rgba(12,14,16,0.7)', alignSelf: 'flex-start', paddingHorizontal: 6, paddingVertical: 2 },
  singerInput: { marginHorizontal: spacing.xl, marginTop: spacing.xs, backgroundColor: colors.bg, borderBottomWidth: 2, borderBottomColor: colors.lime, color: colors.ink, fontSize: 15, fontWeight: '700', paddingVertical: 8, paddingHorizontal: 12 },
  modeLabel: { color: colors.inkFaint, fontSize: 11, letterSpacing: 1, marginHorizontal: spacing.xl, marginTop: spacing.md },
  modeRow: { flexDirection: 'row', gap: spacing.sm, marginHorizontal: spacing.xl, marginTop: spacing.sm },
  modeBtn: { flex: 1, borderWidth: 1, paddingVertical: spacing.sm, alignItems: 'center' },
  modeBtnText: { fontSize: 12, fontWeight: '700' },
  confirmBtn: { marginHorizontal: spacing.xl, marginTop: spacing.md, backgroundColor: colors.lime, padding: spacing.md, alignItems: 'center' },
  confirmBtnText: { color: colors.limeInk, fontWeight: '800', fontSize: 15 },
  changeLink: { color: colors.inkFaint, fontSize: 12, textAlign: 'center', marginTop: spacing.sm, textDecorationLine: 'underline' },
});
