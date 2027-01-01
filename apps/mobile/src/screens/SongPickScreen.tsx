import { surface } from '../lib/webStyles';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Button } from '../components/Button';
import { Text, TextInput } from '../components/Text';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { BANNED_MUSIC_MESSAGE, cleanSongTitle, isBannedMusic, singerInitials } from '@karaokebo/shared';
import type { RootStackParamList } from '../../App';
import { api, type PerformanceMode, type Person, type PopularSong, type YoutubeResult } from '../lib/api';
import { ballotStore } from '../lib/ballotStore';
import { notify } from '../lib/toasts';
import { AvatarBlock } from '../components/AvatarBlock';
import { authStore } from '../lib/authStore';
import { needsSeat, withSeat } from '../lib/entry';
import { VENUE_SLUG } from '../lib/config';
import { karabol } from '../assets/karabol';
import { TonightNotice, useNoKaraokeTonight } from '../components/TonightNotice';
import { RoomBackdrop } from '../components/RoomBackdrop';
import { CoupleStage } from '../components/CoupleStage';
import { colors, spacing, radius } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'SongPick'>;

type Mode = 'solo' | 'duo' | 'battle';
type Step = 'search' | 'versions' | 'confirm';

/**
 * Song picker: search → versions → confirm (name + mode) → the list. Only a
 * seated patron gets here (Home hands over venueId + tableId).
 */
export function SongPickScreen({ route, navigation }: Props) {
  const venueId = route.params?.venueId;
  const tableId = route.params?.tableId;
  // Reached without a seat (an old link, a stale history entry): back through the door.
  useEffect(() => {
    if (!venueId || !tableId) navigation.replace('Splash');
  }, [venueId, tableId, navigation]);

  // The fixed greeter pose for the welcome: El Pirata's raised hand reads as a
  // wave at the door, so the search step's couple welcomes every patron.
  const duoIdx = 7; // duo-08: the one pair shot with no hand or elbow cut off

  const [step, setStep] = useState<Step>('search');
  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [live, setLive] = useState<YoutubeResult[] | null>(null);
  const [liveSearching, setLiveSearching] = useState(false);
  const searchSeq = useRef(0);
  const [popular, setPopular] = useState<PopularSong[] | null>(null);
  const [chosenTitle, setChosenTitle] = useState('');
  const [videos, setVideos] = useState<YoutubeResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [picked, setPicked] = useState<YoutubeResult | null>(null);
  const [name, setName] = useState('');
  const [mode, setMode] = useState<Mode>(route.params?.initialMode ?? 'solo');
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The typed name starts from whoever is on this device.
  useEffect(() => {
    let alive = true;
    authStore
      .getUser()
      .then((u) => {
        if (alive) setName(u?.displayName ?? '');
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  // A duet or a battle needs a second real person: who is in the bar tonight.
  const [people, setPeople] = useState<Person[] | null>(null);
  const [partnerId, setPartnerId] = useState<string | null>(null);
  const together = mode !== 'solo';
  useEffect(() => {
    if (!venueId || !together || step !== 'confirm') return;
    let alive = true;
    const load = () =>
      api
        .getPeople(venueId)
        .then((list) => alive && setPeople(list))
        .catch(() => alive && setPeople([]));
    load();
    // Someone who scans the QR right now shows up without leaving the screen.
    const timer = setInterval(load, 8000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [venueId, together, step]);
  const partner = people?.find((p) => p.userId === partnerId) ?? null;

  // While they type, only saved songs answer. YouTube is asked when they submit
  // or tap the button, which is how a song we never listed is found.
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
        .suggestSongs(q)
        .then((list) => {
          if (mine === searchSeq.current) setLive(list ?? []);
        })
        .catch(() => {
          if (mine === searchSeq.current) setLive([]);
        })
        .finally(() => {
          if (mine === searchSeq.current) setLiveSearching(false);
        });
    }, 450);
    return () => clearTimeout(timer);
  }, [query]);

  // "Más cantadas hoy" comes from the venue's own queue rows — live data only,
  // never a canned shelf.
  useEffect(() => {
    if (!venueId) return;
    let alive = true;
    api
      .getPopular(venueId)
      .then((list) => {
        if (alive) setPopular(list ?? []);
      })
      .catch(() => {
        if (alive) setPopular([]);
      });
    return () => {
      alive = false;
    };
  }, [venueId]);

  async function chooseTitle(title: string) {
    setChosenTitle(title);
    setStep('versions');
    setSearching(true);
    setVideos(null);
    setStatus(null);
    try {
      setVideos(await api.searchYoutube(title));
    } catch (err) {
      setStatus(err instanceof Error && err.message ? err.message : 'Búsqueda falló');
    } finally {
      setSearching(false);
    }
  }

  function pickVersion(video: YoutubeResult) {
    setPicked(video);
    setStatus(null);
    setStep('confirm');
  }

  // A typed result already IS a specific karaoke version, so it skips straight
  // to the confirm step instead of asking the patron to choose it twice.
  function pickLive(video: YoutubeResult) {
    setChosenTitle(cleanSongTitle(video.title) || video.title);
    setPicked(video);
    setStatus(null);
    setStep('confirm');
  }

  function errorText(err: unknown): string {
    const msg = err instanceof Error ? err.message : '';
    return msg.replace(/^\d+\s*/, '') || 'No se pudo completar — revisa el internet e inténtalo de nuevo.';
  }

  /** The one call that matters: into the list, then land on it. */
  async function queueSong() {
    if (!picked || busy || !venueId || !tableId) return;
    const clean = name.trim();
    if (!clean) {
      setStatus('Falta tu nombre');
      return;
    }
    if (together && !partner) {
      setStatus(mode === 'duo' ? 'Elige con quién cantas' : 'Elige a quién retas');
      return;
    }
    setBusy(true);
    setStatus(null);
    try {
      if (partner && together) {
        // Nothing joins the list until the other person says yes on their phone.
        await withSeat(() =>
          api.invite({
            venueId,
            tableId,
            toId: partner.userId,
            mode: mode === 'duo' ? 'DUO' : 'BATTLE',
            youtubeVideoId: picked.youtubeVideoId,
            title: cleanSongTitle(picked.title),
            singerName: clean,
          }),
        );
        const me = await authStore.getUser();
        if (me) await authStore.setUser({ ...me, displayName: clean });
        notify({ title: `Invitación enviada a ${partner.name}`, body: 'Tiene 3 minutos para aceptar en su celular', tone: 'cyan' });
        ballotStore.refresh();
        navigation.replace('Battle', { venueId, tableId });
        return;
      }
      await withSeat(() =>
        api.queueSong({
          venueId,
          tableId,
          youtubeVideoId: picked.youtubeVideoId,
          title: cleanSongTitle(picked.title),
          singerName: clean,
          mode: mode.toUpperCase() as PerformanceMode,
        }),
      );
      const user = await authStore.getUser();
      if (user) await authStore.setUser({ ...user, displayName: clean });
      navigation.replace('Queue', { venueId, tableId });
    } catch (err) {
      if (needsSeat(err)) {
        navigation.replace('TableJoin');
        return;
      }
      setStatus(errorText(err));
      setBusy(false);
    }
  }

  function goBack() {
    setStatus(null);
    if (step === 'versions') setStep('search');
    else if (step === 'confirm') setStep('versions');
    else if (navigation.canGoBack()) navigation.goBack();
  }

  const typing = query.trim().length >= 2;
  const stepNo = step === 'search' ? 1 : step === 'versions' ? 2 : 3;
  const topTitle =
    step === 'search' ? 'Busca tu canción' : step === 'versions' ? 'Elige la versión karaoke' : 'Confirma tu canción';
  const canBack = step !== 'search' || navigation.canGoBack();
  const noKaraoke = useNoKaraokeTonight(venueId ?? VENUE_SLUG);
  const showPopular = !typing && (popular?.length ?? 0) > 0;

  return (
    <View style={styles.screen} {...surface('wall')}>
      {step === 'search' && <RoomBackdrop scrim={0.66} />}

      <View style={styles.topBar}>
        <View style={styles.topSideLeft}>
          {canBack ? (
            <Pressable onPress={goBack} style={styles.topBackHit} disabled={busy} accessibilityRole="button" accessibilityLabel="Volver">
              <Text style={styles.topBack}>‹</Text>
            </Pressable>
          ) : null}
        </View>
        <View style={styles.topCenter}>
          <Image source={karabol.wordmark} style={styles.topLogo} resizeMode="contain" />
        </View>
        <View style={styles.topSideRight} />
      </View>

      <View style={styles.progressRow} accessible accessibilityRole="progressbar" accessibilityLabel={`Paso ${stepNo} de 3`}>
        <View style={[styles.progressBar, { backgroundColor: stepNo >= 1 ? colors.lime : colors.line }]} />
        <View style={[styles.progressBar, { backgroundColor: stepNo >= 2 ? colors.lime : colors.line }]} />
        <View style={[styles.progressBar, { backgroundColor: stepNo >= 3 ? colors.lime : colors.line }]} />
      </View>

      <Text style={[styles.screenTitle, styles.screenTitleSong]}>{topTitle}</Text>

      {(step === 'search' || step === 'confirm') && <TonightNotice off={noKaraoke} />}

      {step === 'search' && (
        <ScrollView contentContainerStyle={styles.searchScroll} keyboardShouldPersistTaps="handled">
          <View style={styles.searchWrap}>
            <View style={[styles.searchBar, searchFocused ? styles.searchBarFocused : null]}>
              <View style={styles.searchIcon} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                <View style={styles.searchLens} />
                <View style={styles.searchHandle} />
              </View>
              <TextInput
                style={styles.searchInput}
                placeholder="Artista o canción"
                placeholderTextColor="#A3A3A3"
                accessibilityLabel="Buscar canción o artista"
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setSearchFocused(false)}
                value={query}
                onChangeText={setQuery}
                onSubmitEditing={() => query.trim() && chooseTitle(query.trim())}
                returnKeyType="search"
                autoFocus
                autoCorrect={false}
              />
              {query.length > 0 && (
                <Pressable onPress={() => setQuery('')} style={styles.searchClearHit} accessibilityRole="button" accessibilityLabel="Borrar búsqueda">
                  <Text style={styles.searchClear}>✕</Text>
                </Pressable>
              )}
            </View>
            {typing && (
              <Button
                title="BUSCAR EN YOUTUBE"
                onPress={() => query.trim() && chooseTitle(query.trim())}
              />
            )}
          </View>
          {(typing || showPopular) && (
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionLabel}>
                {typing
                  ? liveSearching
                    ? 'BUSCANDO…'
                    : `${live?.length ?? 0} RESULTADOS`
                  : 'MÁS CANTADAS HOY'}
              </Text>
            </View>
          )}
          {typing ? (
            <View style={styles.songList}>
              {(live ?? []).length === 0 ? (
                liveSearching ? (
                  <View style={styles.searching}>
                    <ActivityIndicator color={colors.lime} />
                    <Text style={styles.searchingText}>Buscando versiones…</Text>
                  </View>
                ) : (
                  <Text style={styles.empty}>{isBannedMusic(query) ? BANNED_MUSIC_MESSAGE : 'Toca BUSCAR EN YOUTUBE para encontrarla.'}</Text>
                )
              ) : (
                (live ?? []).map((item, i) => (
                  <Pressable accessibilityRole="button"
                    key={`${item.youtubeVideoId}-${i}`}
                    style={({ pressed }) => [styles.songRow, pressed && styles.songRowPressed]}
                    onPress={() => pickLive(item)}
                  >
                    <View style={styles.songThumbWrap}>
                      {item.thumbnailUrl ? (
                        <Image source={{ uri: item.thumbnailUrl }} style={styles.songThumb} />
                      ) : (
                        <View style={[styles.songThumb, styles.songThumbFallback]} />
                      )}
                      <View style={styles.songPlayBadge}>
                        <Text style={styles.songPlayIcon}>▶</Text>
                      </View>
                    </View>
                    <View style={styles.rowText}>
                      <Text style={styles.songTitle} numberOfLines={2}>
                        {cleanSongTitle(item.title) || item.title}
                      </Text>
                      <View style={styles.songMetaRow}>
                        <Text style={styles.songMeta} numberOfLines={1}>{item.channelTitle}</Text>
                        <Text style={styles.songTag}>KARAOKE</Text>
                      </View>
                    </View>
                    <Text style={styles.songArrow}>›</Text>
                  </Pressable>
                ))
              )}
            </View>
          ) : (
            <>
              {showPopular && (
                <View style={styles.popularList}>
                  {(popular ?? []).slice(0, 3).map((item, i) => (
                    <Pressable accessibilityRole="button"
                      key={`${item.youtubeVideoId}-${i}`}
                      style={({ pressed }) => [styles.popularRow, i > 0 && styles.popularDivider, pressed && styles.songRowPressed]}
                      onPress={() => chooseTitle(item.title)}
                    >
                      <Text style={styles.popularRank}>{i + 1}</Text>
                      <Text style={styles.popularTitle} numberOfLines={1}>
                        {cleanSongTitle(item.title) || item.title}
                      </Text>
                      {item.count > 1 && <Text style={styles.popularCount}>×{item.count}</Text>}
                      <Text style={styles.songArrow}>›</Text>
                    </Pressable>
                  ))}
                </View>
              )}
              <CoupleStage source={karabol.crew.duo[duoIdx]} aspect={karabol.crewAspect.duo[duoIdx]} />
            </>
          )}
        </ScrollView>
      )}

      {step === 'versions' && (
        <>
          <View style={styles.videoHeader}>
            <Text style={styles.videoTitle}>&quot;{chosenTitle}&quot;</Text>
            <Text style={styles.videoSub}>
              {searching ? 'Buscando versiones…' : `${videos?.length ?? 0} en YouTube`}
            </Text>
          </View>
          {status && <Text style={styles.status}>{status}</Text>}
          <FlatList
            data={videos ?? []}
            keyExtractor={(item) => item.youtubeVideoId}
            contentContainerStyle={styles.songList}
            ListEmptyComponent={!searching ? <Text style={styles.empty}>Sin resultados.</Text> : null}
            renderItem={({ item }) => (
              <Pressable accessibilityRole="button"
                style={({ pressed }) => [styles.songRow, pressed && styles.songRowPressed]}
                onPress={() => pickVersion(item)}
              >
                <View style={styles.songThumbWrap}>
                  {item.thumbnailUrl ? (
                    <Image source={{ uri: item.thumbnailUrl }} style={styles.songThumb} />
                  ) : (
                    <View style={[styles.songThumb, styles.songThumbFallback]} />
                  )}
                  <View style={styles.songPlayBadge}>
                    <Text style={styles.songPlayIcon}>▶</Text>
                  </View>
                </View>
                <View style={styles.rowText}>
                  <Text style={styles.rowTitle} numberOfLines={2}>{item.title}</Text>
                  <Text style={styles.rowChannel} numberOfLines={1}>{item.channelTitle}</Text>
                </View>
                <Text style={styles.songArrow}>›</Text>
              </Pressable>
            )}
          />
        </>
      )}

      {step === 'confirm' && picked && (
        <ScrollView contentContainerStyle={styles.confirmScroll} keyboardShouldPersistTaps="handled">
          <View style={styles.confirmPreview}>
            {picked.thumbnailUrl ? (
              <Image source={{ uri: picked.thumbnailUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" />
            ) : null}
            <Text style={styles.confirmPreviewTitle} numberOfLines={2}>{cleanSongTitle(picked.title)}</Text>
          </View>

          <Text style={styles.confirmNameLabel}>Tu nombre o apodo</Text>
          <TextInput
            style={styles.singerInput}
            placeholder="Así te anunciamos"
            accessibilityLabel="Tu nombre o apodo"
            placeholderTextColor={colors.inkFaint}
            value={name}
            onChangeText={setName}
            autoCapitalize="words"
            maxLength={40}
            editable={!busy}
          />

          <Text style={styles.modeLabel}>¿CÓMO LA CANTAS?</Text>
          <View style={styles.modeRow}>
            {(['solo', 'duo', 'battle'] as Mode[]).map((m) => {
              const active = mode === m;
              const accent = m === 'solo' ? colors.lime : m === 'duo' ? colors.magenta : colors.cyan;
              return (
                <Pressable accessibilityRole="button"
                  key={m}
                  style={[styles.modeBtn, { borderColor: accent, backgroundColor: active ? accent : 'transparent' }]}
                  accessibilityState={{ selected: active }}
                  onPress={() => setMode(m)}
                >
                  <Text style={[styles.modeBtnText, { color: active ? colors.limeInk : accent }]}>
                    {m === 'solo' ? 'SOLO' : m === 'duo' ? 'DÚO' : 'BATTLE'}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {together && (
            <>
              <Text style={styles.modeLabel}>{mode === 'duo' ? '¿CON QUIÉN CANTAS?' : '¿A QUIÉN RETAS?'}</Text>
              <View style={styles.people} accessibilityRole="radiogroup">
                {people === null ? (
                  <ActivityIndicator color={colors.lime} />
                ) : people.length === 0 ? (
                  <Text style={styles.peopleEmpty}>Todavía no hay nadie más en el show. Pídele que escanee el QR y aparecerá aquí.</Text>
                ) : (
                  people.map((p) => {
                    const chosen = p.userId === partnerId;
                    return (
                      <Pressable
                        key={p.userId}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: chosen }}
                        aria-checked={chosen}
                        style={[styles.person, chosen && styles.personChosen]}
                        onPress={() => {
                          setPartnerId(p.userId);
                          setStatus(null);
                        }}
                      >
                        <AvatarBlock photo={p.avatar} label={singerInitials(p.name)} size={40} />
                        <View style={{ flex: 1 }}>
                          <Text style={styles.personName} numberOfLines={1}>{p.name}</Text>
                          <Text style={styles.personTable}>{p.tableLabel}{p.online ? ' · en línea' : ''}</Text>
                        </View>
                        <Text style={styles.personMark}>{chosen ? '●' : '○'}</Text>
                      </Pressable>
                    );
                  })
                )}
              </View>
            </>
          )}

          {status && <Text style={styles.status} accessibilityLiveRegion="polite">{status}</Text>}
          <Button
            title={busy ? 'UN MOMENTO…' : together ? 'ENVIAR INVITACIÓN' : 'AÑADIR A LA LISTA 🎤'}
            onPress={queueSong}
            disabled={busy}
            style={styles.confirmBtn}
          />
          <Button title="Cambiar versión" variant="text" onPress={() => setStep('versions')} disabled={busy} />
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  topBar: { paddingTop: spacing.lg, paddingHorizontal: spacing.lg, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  topBackHit: { width: 44, height: 44, justifyContent: 'center' },
  topBack: { color: colors.ink, fontSize: 26, fontWeight: '700' },
  topSideLeft: { width: 80, alignItems: 'flex-start' },
  topSideRight: { width: 80, alignItems: 'flex-end', justifyContent: 'center' },
  topCenter: { alignItems: 'center', gap: 3 },
  topLogo: { width: 120, height: 22 },
  screenTitle: { color: colors.ink, fontSize: 27, fontWeight: '900', letterSpacing: 3, textAlign: 'center', marginTop: spacing.md, paddingHorizontal: spacing.xl },
  screenTitleSong: { fontSize: 25, letterSpacing: 1.5, lineHeight: 30 },
  progressRow: { flexDirection: 'row', gap: spacing.sm, marginHorizontal: spacing.xl, marginTop: spacing.sm },
  progressBar: { flex: 1, height: 5 },

  searchScroll: { flexGrow: 1 },
  searchWrap: { marginHorizontal: spacing.xl, marginTop: spacing.lg, gap: spacing.sm },
  searchBar: {
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.lineStrong,
    paddingHorizontal: spacing.lg,
    minHeight: 60,
    flexDirection: 'row',
    gap: spacing.md,
    alignItems: 'center',
  },
  searchBarFocused: { borderColor: colors.lime, shadowColor: colors.lime, shadowOpacity: 0.28, shadowRadius: 14, shadowOffset: { width: 0, height: 0 } },
  searchClearHit: { width: 44, height: 44, marginVertical: -12, marginRight: -8, alignItems: 'center', justifyContent: 'center' },
  searchIcon: { width: 20, height: 20 },
  searchLens: { width: 15, height: 15, borderRadius: 8, borderWidth: 2.5, borderColor: colors.lime },
  searchHandle: { position: 'absolute', left: 11, top: 14, width: 9, height: 2.5, backgroundColor: colors.lime, transform: [{ rotate: '45deg' }] },
  // The bar around the field is the focus indicator; the browser's own ring drew a second box inside it.
  searchInput: { minHeight: 44, color: colors.ink, fontSize: 17, fontWeight: '600', flex: 1, minWidth: 0, padding: 0, ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null) },
  searchClear: { color: colors.inkFaint, fontSize: 15, fontWeight: '700' },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingHorizontal: spacing.xl, marginTop: spacing.lg },
  sectionLabel: { color: colors.inkSoft, fontSize: 13, fontWeight: '700', letterSpacing: 1.2 },
  empty: { color: colors.inkSoft, fontSize: 15, lineHeight: 21, paddingVertical: spacing.lg, textAlign: 'center' },
  songList: { paddingHorizontal: spacing.xl, paddingTop: spacing.sm, gap: spacing.sm, paddingBottom: spacing.xl },
  searching: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.lg },
  searchingText: { color: colors.inkFaint, fontSize: 14 },
  popularList: { marginHorizontal: spacing.xl, marginTop: spacing.sm, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: 'rgba(24,20,18,0.82)', overflow: 'hidden' },
  popularRow: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg },
  popularDivider: { borderTopWidth: 1, borderTopColor: colors.line },
  popularRank: { color: colors.lime, fontSize: 18, fontWeight: '900', width: 20 },
  popularTitle: { color: colors.ink, fontSize: 15, fontWeight: '700', flex: 1 },
  popularCount: { color: colors.lime, fontSize: 12, fontWeight: '800', letterSpacing: 1 },
  songRow: {
    borderRadius: radius.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.sm,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.line,
  },
  songRowPressed: { backgroundColor: colors.surface3 },
  songThumbWrap: { width: 104, height: 72, backgroundColor: colors.surface3 },
  songThumb: { width: 104, height: 72 },
  songThumbFallback: { backgroundColor: colors.surface3 },
  songPlayBadge: { position: 'absolute', left: 0, bottom: 0, backgroundColor: colors.lime, paddingHorizontal: 6, paddingVertical: 2 },
  songPlayIcon: { color: colors.limeInk, fontSize: 12, fontWeight: '800' },
  songMetaRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  songTitle: { color: colors.ink, fontSize: 15, fontWeight: '700' },
  songMeta: { color: colors.inkFaint, fontSize: 12, flex: 1 },
  songTag: { borderRadius: radius.sm, fontSize: 12, fontWeight: '700', letterSpacing: 0.5, color: colors.lime, borderWidth: 1, borderColor: colors.lime, paddingVertical: 2, paddingHorizontal: 6 },
  rowText: { flex: 1, gap: 3 },
  songArrow: { color: colors.lime, fontSize: 22, fontWeight: '700' },

  videoHeader: { paddingHorizontal: spacing.xl, marginTop: spacing.md },
  videoTitle: { color: colors.ink, fontSize: 22, fontWeight: '800' },
  videoSub: { color: colors.inkFaint, fontSize: 13 },
  rowTitle: { color: colors.ink, fontSize: 15, fontWeight: '700' },
  rowChannel: { color: colors.inkFaint, fontSize: 12 },

  confirmScroll: { paddingBottom: spacing.xl },
  confirmPreview: { marginHorizontal: spacing.xl, marginTop: spacing.md, height: 150, backgroundColor: colors.surface2, borderWidth: 1, borderColor: 'rgba(242,172,58,0.4)', justifyContent: 'flex-end', padding: spacing.sm, overflow: 'hidden' },
  confirmPreviewTitle: { color: colors.ink, fontSize: 13, backgroundColor: 'rgba(16,12,10,0.7)', alignSelf: 'flex-start', paddingHorizontal: 6, paddingVertical: 2 },
  singerInput: { borderRadius: radius.sm, marginHorizontal: spacing.xl, marginTop: spacing.xs, backgroundColor: colors.bg, borderBottomWidth: 2, borderBottomColor: colors.lime, color: colors.ink, fontSize: 15, fontWeight: '700', paddingVertical: 8, paddingHorizontal: 12 },
  confirmNameLabel: { color: colors.ink, fontSize: 17, fontWeight: '800', marginHorizontal: spacing.xl, marginTop: spacing.md },
  modeLabel: { color: colors.inkFaint, fontSize: 12, letterSpacing: 1, marginHorizontal: spacing.xl, marginTop: spacing.md },
  modeRow: { flexDirection: 'row', gap: spacing.sm, marginHorizontal: spacing.xl, marginTop: spacing.sm },
  modeBtn: { borderRadius: radius.md, flex: 1, minHeight: 48, justifyContent: 'center', borderWidth: 1, paddingVertical: spacing.sm, alignItems: 'center' },
  modeBtnText: { fontSize: 12, fontWeight: '700' },
  status: { color: colors.lime, fontSize: 13, paddingHorizontal: spacing.xl, marginTop: spacing.sm },
  confirmBtn: { marginHorizontal: spacing.xl, marginTop: spacing.md },
  people: { marginHorizontal: spacing.xl, marginTop: spacing.sm, gap: spacing.sm },
  peopleEmpty: { color: colors.inkSoft, fontSize: 14, lineHeight: 20 },
  person: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.sm, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.lineStrong, backgroundColor: colors.surface2 },
  personChosen: { borderColor: colors.lime, borderWidth: 2 },
  personName: { color: colors.ink, fontSize: 15, fontWeight: '700' },
  personTable: { color: colors.inkSoft, fontSize: 12 },
  personMark: { color: colors.lime, fontSize: 18, paddingRight: spacing.sm },


});
