import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Text, TextInput } from '../components/Text';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { LinearGradient } from 'expo-linear-gradient';
import { cleanSongTitle } from '@karaokebo/shared';
import type { RootStackParamList } from '../../App';
import { api, type PerformanceMode, type PopularSong, type TableSummary, type YoutubeResult } from '../lib/api';
import { authStore } from '../lib/authStore';
import { VENUE_SLUG } from '../lib/config';
import { pickHost, type CrewMember } from '../lib/crew';
import { karabol } from '../assets/karabol';
import { MascotBlock } from '../components/MascotBlock';
import { RoomBackdrop } from '../components/RoomBackdrop';
import { ThreeInputGlow } from '../components/ThreeInputGlow';
import { colors, spacing, type, radius } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'SongPick'>;

type Mode = 'solo' | 'duo' | 'battle';
type Step = 'search' | 'versions' | 'confirm' | 'table' | 'pitch';
type Credentials = { qrToken: string } | { pin: string };

/** Quick-tap moods: they only fill the search query, no canned song lists. */
const GENRES = ['Clásicos', 'Rock', 'Pop', 'Baladas', 'Reggaetón', 'Cumbia'];

/** The address the QR wrote. A table QR carries the seat; the TV board's names the bar only. */
function readArrival(): { slug: string | null; credentials: Credentials | null } {
  if (typeof window === 'undefined' || !window.location) return { slug: null, credentials: null };
  const search = window.location.search || '';
  const slug = search.match(/[?&]slug=([^&]+)/)?.[1];
  if (!slug) return { slug: null, credentials: null };
  const clean = decodeURIComponent(slug);
  const qr = search.match(/[?&]qr=([^&]+)/)?.[1];
  if (qr) return { slug: clean, credentials: { qrToken: decodeURIComponent(qr) } };
  const pin = search.match(/[?&]pin=([^&]+)/)?.[1];
  if (pin) return { slug: clean, credentials: { pin: decodeURIComponent(pin) } };
  return { slug: clean, credentials: null };
}

/** What a table chip says about tonight, derived from the API's two counters. */
function tableStatus(t: TableSummary): { text: string; accent: string } {
  if (t.seatedTonight > 0) return { text: `${t.seatedTonight} aquí`, accent: colors.magenta };
  if (t.reservedTonight > 0) return { text: 'apartada', accent: colors.gold };
  return { text: 'libre', accent: colors.success };
}

// GET /tables answers with the booking key the 3D scene writes ('miercoles' /
// 'jueves'); the screen shows the word with its accent.
function nightLabel(night: string): string {
  if (night === 'jueves') return 'Jueves';
  if (night === 'miercoles') return 'Miércoles';
  return night;
}

/**
 * 4.0 Guest-first onboarding — the song comes first, always.
 *   search → versions → confirm (name + mode), then:
 *   · the QR's seat or the phone's stored table is taken silently;
 *   · without one, a one-tap table list;
 *   · a guest gets the account pitch (prizes + voting) before the queue call,
 *     so a "yes" makes this very song points-eligible.
 * Home hands a seated patron straight in with venueId + tableId params; every
 * other arrival reads the address the QR wrote, exactly as the old wizard did.
 */
export function SongPickScreen({ route, navigation }: Props) {
  const direct =
    route.params?.venueId && route.params?.tableId
      ? { venueId: route.params.venueId, tableId: route.params.tableId }
      : null;
  const arrival = direct ? null : readArrival();
  const slugRef = useRef(direct ? null : arrival?.slug || VENUE_SLUG);

  const [host] = useState<CrewMember>(pickHost);
  // The fixed greeter pose for the welcome: El Pirata's raised hand reads as a
  // wave at the door, so the search step's couple welcomes every patron.
  const duoIdx = 7; // duo-08: the one pair shot with no hand or elbow cut off
  const [authed, setAuthed] = useState(false);

  const [venueId, setVenueId] = useState<string | null>(direct?.venueId ?? null);
  const [tableId, setTableId] = useState<string | null>(direct?.tableId ?? null);
  const [tables, setTables] = useState<TableSummary[] | null>(null);
  const [venueName, setVenueName] = useState('');
  const [night, setNight] = useState('');
  const [loadError, setLoadError] = useState<string | null>(null);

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
  // Which rung the pitch hands a "back" to: the table list, or the confirm step
  // when the QR's seat was taken silently.
  const pitchFromRef = useRef<'confirm' | 'table'>('confirm');

  // The seat the phone already owns for the whole night counts as arrived, the
  // account state decides whether the pitch happens, and the typed name starts
  // from whoever is on this device. Non-direct arrivals also resolve the bar
  // here — its id for the queue call and its tables for the table step.
  useEffect(() => {
    let alive = true;
    authStore.getTable().then((t) => {
      if (!alive || !t) return;
      setTableId(t.tableId);
      setVenueId((v) => v ?? t.venueId);
    });
    Promise.all([authStore.getToken(), authStore.getUser(), authStore.getGuestName()])
      .then(([token, u, guest]) => {
        if (!alive) return;
        setAuthed(Boolean(token && u?.displayName));
        setName(u?.displayName ?? guest ?? '');
      })
      .catch(() => {});
    if (!direct) {
      api
        .listTables(slugRef.current ?? VENUE_SLUG)
        .then((d) => {
          if (!alive) return;
          setVenueId((v) => v ?? d.venueId);
          setTables(d.tables);
          setVenueName(d.venueName ?? '');
          setNight(d.night ?? '');
        })
        .catch(() => {
          if (alive) setLoadError('No pudimos cargar el bar. Revisa el internet e inténtalo de nuevo.');
        });
    }
    return () => {
      alive = false;
    };
  }, [direct]);

  // Search as they type: the query is the only source of results, so a patron
  // who asks for a song we never listed still gets YouTube's answer.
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
  // never a canned shelf. The venue id arrives with the table list (or the
  // stored seat), so this waits for it and then stays quiet if it never comes.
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
    } catch {
      setStatus('Búsqueda falló');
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

  /**
   * Out of the confirm step: take the seat (the QR's, silently), then either
   * hand the guest the account pitch or queue straight away.
   */
  async function continueFlow() {
    if (!picked || busy) return;
    const clean = name.trim();
    if (!clean) {
      setStatus('Falta tu nombre');
      return;
    }
    setBusy(true);
    setStatus(null);
    let vid = venueId;
    let tid = tableId;
    try {
      if (!tid) {
        if (!arrival?.credentials) {
          setBusy(false);
          setStep('table');
          return;
        }
        setStatus('Un momento, te estamos sentando…');
        const joined = await api.joinTable(slugRef.current ?? VENUE_SLUG, arrival.credentials);
        vid = joined.venueId;
        tid = joined.tableId;
        await authStore.setTable({ venueId: joined.venueId, tableId: joined.tableId, label: joined.label });
        setVenueId(joined.venueId);
        setTableId(joined.tableId);
      }
      if (!authed) {
        pitchFromRef.current = 'confirm';
        setBusy(false);
        setStatus(null);
        setStep('pitch');
        return;
      }
      await queueAndLand(vid!, tid!, true);
    } catch (err) {
      setStatus(errorText(err));
      setBusy(false);
    }
  }

  async function pickTable(t: TableSummary) {
    if (busy) return;
    setBusy(true);
    setStatus(null);
    try {
      const joined = await api.joinTable(slugRef.current ?? VENUE_SLUG, { tableId: t.id });
      await authStore.setTable({ venueId: joined.venueId, tableId: joined.tableId, label: joined.label });
      setVenueId(joined.venueId);
      setTableId(joined.tableId);
      if (!authed) {
        pitchFromRef.current = 'table';
        setBusy(false);
        setStep('pitch');
        return;
      }
      await queueAndLand(joined.venueId, joined.tableId, true);
    } catch (err) {
      setStatus(errorText(err));
      setBusy(false);
    }
  }

  /** The one call that matters: into the list, then land on it. */
  async function queueAndLand(vid: string, tid: string, withAccount: boolean) {
    if (!picked) return;
    setBusy(true);
    setStatus(null);
    try {
      await api.queueSong({
        venueId: vid,
        tableId: tid,
        youtubeVideoId: picked.youtubeVideoId,
        title: cleanSongTitle(picked.title),
        singerName: name.trim(),
        mode: mode.toUpperCase() as PerformanceMode,
      });
      if (withAccount) {
        const user = await authStore.getUser();
        if (user) await authStore.setUser({ ...user, displayName: name.trim() });
      } else {
        await authStore.setGuestName(name.trim());
      }
      navigation.replace('Queue', { venueId: vid, tableId: tid });
    } catch (err) {
      setStatus(errorText(err));
      setBusy(false);
    }
  }

  /** The pitch's yes: the name already typed becomes the account, then the song queues as theirs. */
  async function joinParty() {
    if (busy) return;
    setBusy(true);
    setStatus(null);
    try {
      const { token, user } = await api.quickJoin(name.trim());
      await authStore.setToken(token);
      await authStore.setUser(user);
      setAuthed(true);
      await queueAndLand(venueId!, tableId!, true);
    } catch (err) {
      setStatus(errorText(err));
      setBusy(false);
    }
  }

  async function skipAccount() {
    if (busy) return;
    await queueAndLand(venueId!, tableId!, false);
  }

  function goBack() {
    setStatus(null);
    if (step === 'versions') setStep('search');
    else if (step === 'confirm') setStep('versions');
    else if (step === 'table') setStep('confirm');
    else if (step === 'pitch') setStep(pitchFromRef.current);
    else if (navigation.canGoBack()) navigation.goBack();
  }

  const typing = query.trim().length >= 2;
  const isSongStep = step === 'search' || step === 'versions' || step === 'confirm';
  const stepNo = step === 'search' ? 1 : step === 'versions' ? 2 : 3;
  const topTitle =
    step === 'table'
      ? 'TU MESA'
      : step === 'pitch'
        ? 'ENTRA AL PARTY'
        : step === 'search'
          ? 'Busca tu canción'
          : step === 'versions'
            ? 'Elige la versión karaoke'
            : 'Confirma y entra a la lista';
  const canBack = step !== 'search' || navigation.canGoBack();
  // Only a seated account holder queues from the confirm step; everyone else
  // walks on to the table list and/or the pitch first.
  const straight = Boolean(venueId && tableId && authed);
  // The duo hugs the bottom-right; on short screens it shrinks so the keyboard
  // still leaves the results room to scroll.
  const { height: winH } = useWindowDimensions();
  const duoSize = winH < 700 ? 200 : 260;
  const showPopular = !typing && (popular?.length ?? 0) > 0;

  return (
    <View style={styles.screen}>
      {step === 'search' && <RoomBackdrop scrim={0.66} />}
      {step === 'pitch' && <RoomBackdrop scrim={0.55} />}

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
        <View style={styles.topSideRight}>
          {isSongStep && <Text style={styles.headerStep}>Paso {stepNo} de 3</Text>}
        </View>
      </View>

      {isSongStep && (
        <View style={styles.progressRow}>
          <View style={[styles.progressBar, { backgroundColor: stepNo >= 1 ? colors.lime : colors.line }]} />
          <View style={[styles.progressBar, { backgroundColor: stepNo >= 2 ? colors.lime : colors.line }]} />
          <View style={[styles.progressBar, { backgroundColor: stepNo >= 3 ? colors.lime : colors.line }]} />
        </View>
      )}

      <Text style={[styles.screenTitle, isSongStep && styles.screenTitleSong]}>{topTitle}</Text>

      {step === 'search' && (
        <>
          <Text style={styles.stepSubtitle}>Escribe el título o artista y te buscamos la versión karaoke.</Text>
          <View style={[styles.welcomeBubble, { bottom: duoSize + 18 }]} pointerEvents="none">
            <Text style={styles.welcomeBubbleText}>¡Bienvenidos a Moe Taberna!</Text>
            <View style={styles.welcomeTail} />
          </View>
          <MascotBlock
            label="Moe's Motte"
            accent={colors.magenta}
            source={karabol.crew.duo[duoIdx]}
            variant="figure"
            aspect={karabol.crewAspect.duo[duoIdx]}
            size={duoSize}
            style={styles.searchDuo}
          />
          <LinearGradient colors={['transparent', '#0b0b0e']} style={styles.duoFade} pointerEvents="none" />
          <View style={styles.searchWrap}>
            <View style={[styles.searchBar, !searchFocused && styles.searchBarIdle]}>
              <ThreeInputGlow />
              <Text style={styles.searchIcon}>⌕</Text>
              <TextInput
                style={styles.searchInput}
                placeholder="Ej: Soda Stereo, Karol G, Queen…"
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
            <View style={styles.chipRow}>
              {GENRES.map((g) => {
                const active = query.trim().toLowerCase() === g.toLowerCase();
                return (
                  <Pressable
                    key={g}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => setQuery(g)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>{g}</Text>
                  </Pressable>
                );
              })}
            </View>
            {typing && (
              <Pressable accessibilityRole="button" style={styles.searchCta} onPress={() => query.trim() && chooseTitle(query.trim())}>
                <Text style={styles.searchCtaText}>{liveSearching ? 'BUSCANDO TODAS LAS VERSIONES…' : 'VER TODAS LAS VERSIONES'}</Text>
              </Pressable>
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
          <FlatList<YoutubeResult | PopularSong>
            data={typing ? live ?? [] : popular ?? []}
            keyExtractor={(item, i) => `${item.youtubeVideoId}-${i}`}
            contentContainerStyle={[styles.songList, { paddingBottom: duoSize + 60 }]}
            keyboardShouldPersistTaps="handled"
            ListEmptyComponent={
              typing ? (
                liveSearching ? (
                  <View style={styles.searching}>
                    <ActivityIndicator color={colors.lime} />
                    <Text style={styles.searchingText}>Buscando versiones…</Text>
                  </View>
                ) : (
                  <Text style={styles.empty}>Sin resultados — prueba con el artista y el título.</Text>
                )
              ) : null
            }
            renderItem={({ item, index }) =>
              typing ? (
                <Pressable accessibilityRole="button"
                  style={({ pressed }) => [styles.songRow, pressed && styles.songRowPressed]}
                  onPress={() => pickLive(item as YoutubeResult)}
                >
                  <View style={styles.songThumbWrap}>
                    {(item as YoutubeResult).thumbnailUrl ? (
                      <Image source={{ uri: (item as YoutubeResult).thumbnailUrl! }} style={styles.songThumb} />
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
                      <Text style={styles.songMeta} numberOfLines={1}>{(item as YoutubeResult).channelTitle}</Text>
                      <Text style={styles.songTag}>KARAOKE</Text>
                    </View>
                  </View>
                  <Text style={styles.songArrow}>›</Text>
                </Pressable>
              ) : (
                <Pressable accessibilityRole="button"
                  style={({ pressed }) => [styles.popularRow, pressed && styles.songRowPressed]}
                  onPress={() => chooseTitle(item.title)}
                >
                  <Text style={styles.popularRank}>{index + 1}</Text>
                  <Text style={styles.popularTitle} numberOfLines={1}>
                    {cleanSongTitle(item.title) || item.title}
                  </Text>
                  <Text style={styles.popularCount}>×{(item as PopularSong).count} HOY</Text>
                </Pressable>
              )
            }
          />
        </>
      )}

      {step === 'versions' && (
        <>
          <View style={styles.videoHeader}>
            <Text style={styles.videoTitle}>&quot;{chosenTitle}&quot;</Text>
            <Text style={styles.videoSub}>
              {searching ? 'Buscando versiones…' : `${videos?.length ?? 0} versiones karaoke en YouTube`}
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

          <Text style={styles.confirmNameLabel}>Escribe tu nombre para entrar a la lista</Text>
          <TextInput
            style={styles.singerInput}
            placeholder="Nombre o apodo"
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
          <Pressable accessibilityRole="button" style={styles.confirmBtn} onPress={continueFlow} disabled={busy}>
            <Text style={styles.confirmBtnText}>{busy ? 'UN MOMENTO…' : straight ? 'AÑADIR A LA LISTA 🎤' : 'SIGUIENTE →'}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => setStep('versions')} disabled={busy}>
            <Text style={styles.changeLink}>Cambiar versión</Text>
          </Pressable>
        </ScrollView>
      )}

      {step === 'table' && (
        <>
          <View style={styles.tableHeader}>
            <Text style={styles.tableTitle}>¿En qué mesa estás?</Text>
            <Text style={styles.tableSub}>
              {venueName ? `${venueName} · ` : ''}
              {night ? `${nightLabel(night)} · ` : ''}toca tu mesa y entras
            </Text>
          </View>
          {loadError ? (
            <Text style={styles.empty}>{loadError}</Text>
          ) : !tables ? (
            <Text style={styles.empty}>Cargando mesas…</Text>
          ) : (
            <FlatList
              data={tables}
              keyExtractor={(t) => t.id}
              contentContainerStyle={styles.list}
              renderItem={({ item }) => {
                const s = tableStatus(item);
                return (
                  <Pressable accessibilityRole="button"
                    style={[styles.tableRow, { borderColor: s.accent }]}
                    onPress={() => pickTable(item)}
                    disabled={busy}
                  >
                    <Text style={styles.tableRowLabel}>{item.label}</Text>
                    <Text style={[styles.tableRowStatus, { color: s.accent }]}>{s.text}</Text>
                  </Pressable>
                );
              }}
            />
          )}
          {status && <Text style={styles.status}>{status}</Text>}
        </>
      )}

      {step === 'pitch' && (
        <View style={styles.pitchWrap}>
          <MascotBlock
            label={host.name}
            accent={host.accent}
            source={host.img}
            variant="figure"
            aspect={host.aspect}
            size={220}
            style={styles.pitchHost}
          />
          <View style={styles.pitchBody}>
            <Text style={styles.pitchEyebrow}>TU CANCIÓN ESTÁ LISTA</Text>
            <Text style={styles.pitchTitle}>Crea tu cuenta y entra al party</Text>
            <Text style={styles.pitchSub}>
              Con tu cuenta votas a los cantantes y sumas puntos. Los mejores de la noche se llevan premios del bar —
              tragos gratis.
            </Text>

            {status && <Text style={styles.status}>{status}</Text>}

            <Pressable accessibilityRole="button" style={styles.pitchCta} onPress={joinParty} disabled={busy}>
              <Text style={styles.pitchCtaText}>{busy ? 'CREANDO TU CUENTA…' : 'CREAR CUENTA · UN TOQUE'}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={skipAccount} disabled={busy}>
              <Text style={styles.pitchSkip}>SEGUIR COMO INVITADO</Text>
            </Pressable>
            <Text style={styles.pitchNote}>Como invitado igual cantas; no votas ni sumas puntos.</Text>
          </View>
        </View>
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
  headerStep: { color: colors.inkFaint, fontSize: 12, fontWeight: '700', letterSpacing: 1 },
  topCenter: { alignItems: 'center', gap: 3 },
  topLogo: { width: 120, height: 22 },
  screenTitle: { color: colors.ink, fontSize: 27, fontWeight: '900', letterSpacing: 3, textAlign: 'center', marginTop: spacing.md, paddingHorizontal: spacing.xl },
  screenTitleSong: { fontSize: 25, letterSpacing: 1.5, lineHeight: 30 },
  stepSubtitle: { color: colors.inkSoft, fontSize: 14, lineHeight: 19, textAlign: 'center', marginTop: spacing.sm, paddingHorizontal: spacing.xl },
  progressRow: { flexDirection: 'row', gap: spacing.sm, marginHorizontal: spacing.xl, marginTop: spacing.sm },
  progressBar: { flex: 1, height: 5 },

  searchWrap: { marginHorizontal: spacing.xl, marginTop: spacing.md, gap: spacing.sm },
  searchDuo: { position: 'absolute', right: 0, bottom: 0, zIndex: 1 },
  duoFade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 96, zIndex: 2 },
  welcomeBubble: { position: 'absolute', right: 20, zIndex: 2, backgroundColor: colors.lime, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, maxWidth: 220 },
  welcomeBubbleText: { color: colors.limeInk, fontSize: 13, fontWeight: '800', lineHeight: 17 },
  welcomeTail: { position: 'absolute', left: '50%', marginLeft: -5, bottom: -5, width: 10, height: 10, backgroundColor: colors.lime, transform: [{ rotate: '45deg' }] },
  searchBar: {
    borderRadius: radius.sm,
    backgroundColor: '#161616',
    borderWidth: 2,
    borderColor: colors.lime,
    paddingVertical: 15,
    paddingHorizontal: spacing.md,
    minHeight: 54,
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'center',
    overflow: 'hidden',
  },
  searchBarIdle: { borderColor: colors.lineStrong },
  searchClearHit: { width: 44, height: 44, marginVertical: -12, marginRight: -8, alignItems: 'center', justifyContent: 'center' },
  searchIcon: { color: colors.lime, fontSize: 18, fontWeight: '700' },
  // The bar around the field is the focus indicator; the browser's own ring drew a second box inside it.
  searchInput: { color: colors.ink, fontSize: 16, fontWeight: '600', flex: 1, padding: 0, ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null) },
  searchClear: { color: colors.inkFaint, fontSize: 15, fontWeight: '700' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { borderRadius: radius.sm, borderWidth: 1, borderColor: colors.lineStrong, backgroundColor: colors.surface2, minHeight: 44, justifyContent: 'center', paddingHorizontal: 14 },
  chipActive: { backgroundColor: colors.lime, borderColor: colors.lime },
  chipText: { color: colors.inkSoft, fontSize: 14, fontWeight: '700' },
  chipTextActive: { color: colors.limeInk },
  searchCta: { borderRadius: radius.md, backgroundColor: colors.lime, paddingVertical: spacing.md, alignItems: 'center' },
  searchCtaText: { color: colors.limeInk, fontWeight: '800', fontSize: 13, letterSpacing: 1 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingHorizontal: spacing.xl, marginTop: spacing.lg },
  sectionLabel: { color: colors.inkSoft, fontSize: 13, fontWeight: '700', letterSpacing: 1.2 },
  list: { paddingHorizontal: spacing.xl, paddingTop: spacing.sm, gap: 2, paddingBottom: spacing.xl },
  empty: { color: colors.inkSoft, fontSize: 15, lineHeight: 21, paddingVertical: spacing.lg, textAlign: 'center' },
  songList: { paddingHorizontal: spacing.xl, paddingTop: spacing.sm, gap: spacing.sm, paddingBottom: spacing.xl },
  searching: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.lg },
  searchingText: { color: colors.inkFaint, fontSize: 14 },
  popularRow: {
    borderRadius: radius.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.line,
  },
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
  confirmPreview: { marginHorizontal: spacing.xl, marginTop: spacing.md, height: 150, backgroundColor: colors.surface2, borderWidth: 1, borderColor: 'rgba(199,243,0,0.4)', justifyContent: 'flex-end', padding: spacing.sm, overflow: 'hidden' },
  confirmPreviewTitle: { color: colors.ink, fontSize: 13, backgroundColor: 'rgba(12,14,16,0.7)', alignSelf: 'flex-start', paddingHorizontal: 6, paddingVertical: 2 },
  singerInput: { borderRadius: radius.sm, marginHorizontal: spacing.xl, marginTop: spacing.xs, backgroundColor: colors.bg, borderBottomWidth: 2, borderBottomColor: colors.lime, color: colors.ink, fontSize: 15, fontWeight: '700', paddingVertical: 8, paddingHorizontal: 12 },
  confirmNameLabel: { color: colors.ink, fontSize: 17, fontWeight: '800', marginHorizontal: spacing.xl, marginTop: spacing.md },
  modeLabel: { color: colors.inkFaint, fontSize: 12, letterSpacing: 1, marginHorizontal: spacing.xl, marginTop: spacing.md },
  modeRow: { flexDirection: 'row', gap: spacing.sm, marginHorizontal: spacing.xl, marginTop: spacing.sm },
  modeBtn: { borderRadius: radius.md, flex: 1, borderWidth: 1, paddingVertical: spacing.sm, alignItems: 'center' },
  modeBtnText: { fontSize: 12, fontWeight: '700' },
  status: { color: colors.lime, fontSize: 13, paddingHorizontal: spacing.xl, marginTop: spacing.sm },
  confirmBtn: { borderRadius: radius.md, marginHorizontal: spacing.xl, marginTop: spacing.md, backgroundColor: colors.lime, padding: spacing.md, alignItems: 'center' },
  confirmBtnText: { color: colors.limeInk, fontWeight: '800', fontSize: 15 },
  changeLink: { color: colors.inkFaint, fontSize: 12, textAlign: 'center', marginTop: spacing.sm, textDecorationLine: 'underline' },

  tableHeader: { paddingHorizontal: spacing.xl, marginTop: spacing.md },
  tableTitle: { color: colors.ink, fontSize: 22, ...type.heading },
  tableSub: { color: colors.inkFaint, fontSize: 13, marginTop: 2 },
  tableRow: { borderRadius: radius.sm, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderWidth: 1, padding: spacing.md, marginTop: spacing.sm },
  tableRowLabel: { color: colors.ink, fontSize: 16, fontWeight: '700' },
  tableRowStatus: { fontSize: 12, fontWeight: '700', letterSpacing: 0.5 },

  pitchWrap: { flex: 1 },
  pitchHost: { position: 'absolute', right: -8, bottom: 0, zIndex: 1 },
  pitchBody: { flex: 1, justifyContent: 'center', paddingHorizontal: spacing.xl, paddingBottom: spacing.xxl, gap: spacing.sm },
  pitchEyebrow: { color: colors.lime, fontSize: 12, letterSpacing: 1.5, fontWeight: '700' },
  pitchTitle: { color: colors.ink, fontSize: 24, lineHeight: 28, ...type.heading },
  pitchSub: { color: colors.inkFaint, fontSize: 13, lineHeight: 19, paddingRight: 64 },
  pitchCta: { borderRadius: radius.md, backgroundColor: colors.lime, padding: spacing.md, alignItems: 'center', marginTop: spacing.md },
  pitchCtaText: { color: colors.limeInk, fontWeight: '800', fontSize: 15 },
  pitchSkip: { color: colors.ink, fontSize: 13, fontWeight: '700', textAlign: 'center', marginTop: spacing.md, textDecorationLine: 'underline' },
  pitchNote: { color: colors.inkFaint, fontSize: 12, textAlign: 'center', marginTop: spacing.sm },
});
