import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '../components/Text';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import jsQR from 'jsqr';
import type { RootStackParamList } from '../../App';
import { api, type TableSummary } from '../lib/api';
import { authStore } from '../lib/authStore';
import { crewById, pickHost, type CrewMember } from '../lib/crew';
import { VENUE_SLUG } from '../lib/config';
import { Screen } from '../components/Screen';
import { Button } from '../components/Button';
import { MascotBlock } from '../components/MascotBlock';
import { TypedBubble } from '../components/TypedBubble';
import { karabol } from '../assets/karabol';
import { colors, spacing, radius } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'TableJoin'>;

/** One owner greets you, then you take one path. Never both at once. */
type Step = 'welcome' | 'pick' | 'scan' | 'seating' | 'name';

type Credentials = { qrToken: string } | { tableId: string } | { pin: string };

/**
 * How the visit arrived decides how many steps the wizard has: a printed table
 * QR or a PIN already knows the seat, the TV board's QR names the bar only, and
 * someone who typed the link walks the whole way.
 */
type Arrival = { kind: 'manual' | 'picker' | 'seat'; slug: string | null; credentials: Credentials | null };

function readArrival(): Arrival {
  if (typeof window === 'undefined' || !window.location) return { kind: 'manual', slug: null, credentials: null };
  const search = window.location.search || '';
  const slug = search.match(/[?&]slug=([^&]+)/)?.[1];
  if (!slug) return { kind: 'manual', slug: null, credentials: null };
  const clean = decodeURIComponent(slug);
  const qr = search.match(/[?&]qr=([^&]+)/)?.[1];
  if (qr) return { kind: 'seat', slug: clean, credentials: { qrToken: decodeURIComponent(qr) } };
  const pin = search.match(/[?&]pin=([^&]+)/)?.[1];
  if (pin) return { kind: 'seat', slug: clean, credentials: { pin: decodeURIComponent(pin) } };
  return { kind: 'picker', slug: clean, credentials: null };
}

const CORNER = 34;

// The web scanner renders a raw <video> inside the RN frame View (which becomes
// a div), so absolute fill + cover has to be plain CSS rather than a RN style.
const CAM_STYLE = {
  position: 'absolute',
  left: 0,
  top: 0,
  width: '100%',
  height: '100%',
  objectFit: 'cover',
};

// Every cutout the crew already has, so tapping the host flips its pose.
const POSES: Record<string, number[]> = {
  eliana: karabol.crew.eliana,
  elpirata: karabol.crew.elpirata,
};

const WELCOME_LINE: Record<string, string> = {
  eliana: 'Bienvenidos a Open Mic Night. Miér y jue, el bar vota tu canción.',
  elpirata: '¡Bienvenido a Moe! Elige cómo entrar y arrancamos la noche.',
};

const PICK_LINE = '¿Ya está tu gente? Toca tu mesa y entras.';
const SCAN_LINE = 'Apunta al QR de la mesa, del TV o del cartel… ¡ya casi!';
const SEATING_LINE = 'Un momento, te estamos sentando…';
const NAME_LINE = 'Con este nombre te presentamos en el escenario. Puedes cambiarlo cuando quieras.';

// A printed table QR encodes https://moe.clubemkt.digital/join?slug=<venueSlug>&qr=<qrToken>
// (see POST /venues/:id/tables on the API) — parsed by hand rather than via
// URL/URLSearchParams, which aren't reliably available on Hermes without an
// extra polyfill dependency this doesn't otherwise need.
function parseJoinUrl(data: string): { slug: string; qr: string } | null {
  const slug = data.match(/[?&]slug=([^&]+)/)?.[1];
  const qr = data.match(/[?&]qr=([^&]+)/)?.[1];
  if (!slug || !qr) return null;
  return { slug: decodeURIComponent(slug), qr: decodeURIComponent(qr) };
}

function WebCameraScanner({ onScan }: { onScan: (data: string) => void }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let animId: number | null = null;
    let isStopped = false;

    async function startCamera() {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCameraError('Cámara no disponible en este navegador');
        return;
      }
      try {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: 'environment', width: { ideal: 640 }, height: { ideal: 640 } },
          });
        } catch {
          // Fallback for laptops/desktops with front camera only
          stream = await navigator.mediaDevices.getUserMedia({ video: true });
        }

        if (isStopped) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.setAttribute('playsinline', 'true');
          videoRef.current.muted = true;
          await videoRef.current.play().catch(() => {});
        }

        scanLoop();
      } catch (err: any) {
        console.warn('Web camera access error:', err);
        setCameraError('Permiso de cámara necesario para escanear.');
      }
    }

    async function scanLoop() {
      if (isStopped) return;
      const video = videoRef.current;
      if (video && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
        const canvas = canvasRef.current || document.createElement('canvas');
        canvasRef.current = canvas;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });

        if (ctx) {
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const code = jsQR(imageData.data, imageData.width, imageData.height, {
            inversionAttempts: 'dontInvert',
          });

          if (code && code.data) {
            onScan(code.data);
            return;
          }
        }
      }
      animId = requestAnimationFrame(scanLoop);
    }

    startCamera();

    return () => {
      isStopped = true;
      if (animId) cancelAnimationFrame(animId);
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [onScan]);

  if (cameraError) {
    return (
      <View style={styles.camNotice}>
        <Text style={styles.camNoticeText}>📷 {cameraError}</Text>
        <Text style={styles.camNoticeSub}>Toca VOLVER y elige tu mesa en la lista.</Text>
      </View>
    );
  }

  return <video ref={videoRef} autoPlay playsInline muted style={CAM_STYLE as any} />;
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
 * 3.1 Table Association, walked one decision at a time:
 *   welcome — an owner (Eliana or El Pirata, handed over by the api's shared
 *             counter so the room sees them in turn) asks how they want to join;
 *   pick / scan — only the path they chose;
 *   seating — the seat the link or the tap named, taken.
 * The account gate in front of this wizard (AuthScreen) already owns the name, so
 * this screen never asks for it again; the name step survives only as the fallback
 * for a phone that somehow reached here without an account.
 * A table QR arrives with its seat already chosen, so it opens on the join.
 */
export function TableJoinScreen({ navigation }: Props) {
  const [arrival] = useState(readArrival);
  const [gate, setGate] = useState<'checking' | 'gated' | 'ask'>('checking');
  const [step, setStep] = useState<Step>(
    arrival.kind === 'manual' ? 'welcome' : arrival.kind === 'picker' ? 'pick' : 'seating',
  );
  const [host, setHost] = useState<CrewMember>(pickHost);
  const [pose, setPose] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const scannedRef = useRef(false);
  const [name, setName] = useState('');
  const [storedName, setStoredName] = useState<string | null>(null);
  // A QR that points somewhere other than the table this phone already owns for
  // tonight is a change of plans, so it gets asked for rather than taken.
  const [moveAsk, setMoveAsk] = useState<{ target: { tableId: string; label: string }; current: string } | null>(null);
  const moveAnswerRef = useRef<((value: 'go' | 'stay') => void) | null>(null);
  // Where the patron is about to be sat, held until the name step confirms it.
  const pendingRef = useRef<Credentials | null>(arrival.credentials);
  // Which rung the name step hands them back to; null when a QR linked them in.
  const fromRef = useRef<'pick' | 'scan' | null>(null);

  const [tables, setTables] = useState<TableSummary[] | null>(null);
  const [night, setNight] = useState<string>('');
  const [venueName, setVenueName] = useState<string>('');
  const [listError, setListError] = useState<string | null>(null);
  const [loadingList, setLoadingList] = useState(false);
  // Guards against a slow response for a previous venue overwriting the new one.
  const listSeq = useRef(0);
  // This bar only — the slug comes from the QR/deep link, never from a field.
  const slugRef = useRef(arrival.slug || VENUE_SLUG);

  const loadTables = useCallback(async (rawSlug: string) => {
    const clean = (rawSlug || VENUE_SLUG).trim() || VENUE_SLUG;
    const seq = ++listSeq.current;
    setLoadingList(true);
    setListError(null);
    try {
      const data = await api.listTables(clean);
      if (seq !== listSeq.current) return;
      setTables(data.tables);
      setNight(data.night ?? '');
      setVenueName(data.venueName ?? '');
    } catch (err: any) {
      if (seq !== listSeq.current) return;
      console.warn('Table list failed:', err);
      setTables(null);
      setListError('No pudimos cargar las mesas. Revisa el internet e inténtalo de nuevo.');
    } finally {
      if (seq === listSeq.current) setLoadingList(false);
    }
  }, []);

  async function join(credentials: { qrToken: string } | { tableId: string } | { pin: string }) {
    setError(null);
    setSubmitting(true);
    const cleanSlug = slugRef.current.trim();
    try {
      const credentialsClean =
        'pin' in credentials
          ? { pin: credentials.pin.trim() }
          : 'qrToken' in credentials
            ? { qrToken: credentials.qrToken.trim() }
            : { tableId: credentials.tableId.trim() };
      const { venueId, tableId, label } = await api.joinTable(cleanSlug, credentialsClean);
      // The seat is theirs for the whole night, so it goes on the phone: a reload
      // lands them back at their table instead of at the wizard's front door.
      await authStore.setTable({ venueId, tableId, label });
      navigation.replace('Home', { venueId, tableId });
    } catch (err: any) {
      const msg = err?.message?.replace(/^\d+\s*/, '') || 'No pudimos entrar a esa mesa — pide el QR al personal';
      setError(msg);
      setPickedId(null);
      scannedRef.current = false;
      // A stale list (table deleted / renamed by staff) is the usual cause of a
      // failed pick, so pull a fresh one rather than let them tap it again.
      if ('tableId' in credentials) loadTables(cleanSlug);
    } finally {
      setSubmitting(false);
    }
  }

  // The account in front of this screen already carries the name, so the phone
  // that walks in holding one never gets asked again — and the seat the link
  // brought is taken as soon as the gate is known.
  useEffect(() => {
    let alive = true;
    Promise.all([authStore.getToken(), authStore.getUser()])
      .then(([token, u]) => {
        if (!alive) return;
        if (!token || !u?.displayName) {
          setGate('ask');
          // A QR named the seat but nobody is signed in: the name step is the
          // only way left to make an account.
          if (arrival.kind === 'seat') setStep('name');
          return;
        }
        setGate('gated');
        setStoredName(u.displayName);
        setName(u.displayName);
        const credentials = pendingRef.current;
        if (!credentials) return;
        pendingRef.current = null;
        void proceed(credentials);
      })
      .catch(() => {
        if (!alive) return;
        setGate('ask');
        if (arrival.kind === 'seat') setStep('name');
      });
    return () => {
      alive = false;
    };
    // `proceed` only closes over refs, the navigation object and stable setters, so
    // the first render's copy is the right one to keep.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arrival.kind]);

  // The table list is needed for the welcome card's count as well as step 2.
  useEffect(() => {
    loadTables(slugRef.current);
  }, [loadTables]);

  // Ask the bar who is on the door. The local rotation already put someone on
  // screen, so a slow or failed answer never leaves the welcome empty.
  useEffect(() => {
    let alive = true;
    api
      .host(slugRef.current)
      .then((d) => {
        if (alive) setHost(crewById(d.host));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  // Only the fallback path reaches this: a phone that got here without the
  // account gate, where the name typed now IS the account.
  async function confirmName() {
    const clean = name.trim();
    if (submitting) return;
    if (!clean) {
      setError('Escribe tu nombre para entrar');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      if (storedName && clean === storedName) {
        // Returning phone, same name: keep the account, call nothing.
      } else if (storedName) {
        try {
          const { user } = await api.rename(clean);
          await authStore.setUser(user);
          setStoredName(user.displayName ?? clean);
        } catch (err: any) {
          if (!String(err?.message).startsWith('401')) throw err;
          // The stored token outlived its user row, so there is nothing to rename.
          const { token, user } = await api.quickJoin(clean);
          await authStore.setToken(token);
          await authStore.setUser(user);
          setStoredName(user.displayName);
        }
      } else {
        const { token, user } = await api.quickJoin(clean);
        await authStore.setToken(token);
        await authStore.setUser(user);
        setStoredName(user.displayName);
      }
    } catch {
      setSubmitting(false);
      setError('No pudimos guardar tu nombre. Revisa el internet e inténtalo otra vez.');
      return;
    }
    setSubmitting(false);
    const credentials = pendingRef.current;
    if (!credentials) {
      setStep('pick');
      return;
    }
    await proceed(credentials);
  }

  /**
   * The way out of the wizard: take the seat the link or the tap named, after
   * checking it is not a silent move of a patron who already owns a table tonight.
   */
  async function proceed(credentials: Credentials) {
    if ((await askBeforeMoving(credentials)) === 'stay') {
      const seated = await authStore.getTable();
      if (seated) {
        navigation.replace('Home', { venueId: seated.venueId, tableId: seated.tableId });
        return;
      }
      setStep('pick');
      return;
    }
    await join(credentials);
  }

  /**
   * The seat is this person's for the whole night, so a scan that points at a
   * different table has to be confirmed — never taken silently. 'go' means there
   * was nothing to ask, or they chose to move; 'stay' means they kept their table.
   */
  async function askBeforeMoving(credentials: Credentials): Promise<'go' | 'stay'> {
    const seated = await authStore.getTable();
    if (!seated) return 'go';

    // A preview that failed must never block a join that would still work.
    const target = await api.previewTable(slugRef.current, credentials).catch(() => null);
    if (!target || target.tableId === seated.tableId) return 'go';

    return new Promise((resolve) => {
      moveAnswerRef.current = resolve;
      setMoveAsk({ target, current: seated.label });
    });
  }

  function answerMove(value: 'go' | 'stay') {
    const resolve = moveAnswerRef.current;
    moveAnswerRef.current = null;
    setMoveAsk(null);
    resolve?.(value);
  }

  function askName(credentials: Credentials, from: 'pick' | 'scan') {
    pendingRef.current = credentials;
    fromRef.current = from;
    setError(null);
    // Past the gate the account and its name already exist, so the seat is taken
    // straight away — the name step is only for a phone that skipped the gate.
    if (gate !== 'ask') {
      pendingRef.current = null;
      setStep('seating');
      void proceed(credentials);
      return;
    }
    setStep('name');
  }

  function pickTable(t: TableSummary) {
    if (submitting) return;
    setPickedId(t.id);
    askName({ tableId: t.id }, 'pick');
  }

  function handleRawScan(rawData: string) {
    if (scannedRef.current) return;
    const parsed = parseJoinUrl(rawData);
    if (parsed) {
      scannedRef.current = true;
      slugRef.current = parsed.slug;
      askName({ qrToken: parsed.qr }, 'scan');
      return;
    }
    if (rawData.includes('slug=')) {
      const slugMatch = rawData.match(/[?&]slug=([^&]+)/)?.[1];
      const qrMatch = rawData.match(/[?&]qr=([^&]+)/)?.[1];
      const pinMatch = rawData.match(/[?&]pin=([^&]+)/)?.[1];
      if (!slugMatch) return;
      scannedRef.current = true;
      slugRef.current = decodeURIComponent(slugMatch);
      if (qrMatch) askName({ qrToken: decodeURIComponent(qrMatch) }, 'scan');
      else if (pinMatch) askName({ pin: decodeURIComponent(pinMatch) }, 'scan');
      else {
        if (!tables) loadTables(slugRef.current);
        setStep('pick');
      }
      return;
    }
    scannedRef.current = true;
    askName({ qrToken: rawData }, 'scan');
  }

  function onScan(result: BarcodeScanningResult) {
    handleRawScan(result.data);
  }

  function backToWelcome() {
    setStep('welcome');
    setError(null);
    setPickedId(null);
    scannedRef.current = false;
  }

  function backFromName() {
    setError(null);
    setPickedId(null);
    pendingRef.current = null;
    scannedRef.current = false;
    setStep(fromRef.current === 'scan' ? 'scan' : 'pick');
  }

  const canUseNativeCamera = Platform.OS !== 'web' && permission?.granted;
  const list = tables ?? [];
  // The wizard is three rungs when the patron chooses everything, two when the TV
  // board's QR already named the bar, one when a printed QR brought them to a
  // seat. The gate in front of it owns the name, so that rung only counts for a
  // phone that arrived without an account.
  const asksName = gate === 'ask';
  const total =
    arrival.kind === 'manual' ? (asksName ? 3 : 2) : arrival.kind === 'picker' ? (asksName ? 2 : 1) : 1;
  const firstStep: Step =
    arrival.kind === 'manual' ? 'welcome' : arrival.kind === 'picker' ? 'pick' : asksName ? 'name' : 'seating';
  const stepNo = step === 'welcome' ? 1 : step === 'name' || step === 'seating' ? total : arrival.kind === 'manual' ? 2 : 1;
  const seatLabel = pickedId ? list.find((t) => t.id === pickedId)?.label ?? null : null;
  const poses = POSES[host.id] ?? [];
  const hostPose = poses.length ? poses[pose % poses.length] : host.img;
  const aspects = karabol.crewAspect[host.id] ?? [];
  const hostAspect = aspects[pose % (aspects.length || 1)] ?? host.aspect;

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.rail}>
          {step !== firstStep ? (
            <Pressable accessibilityRole="button" onPress={step === 'name' ? backFromName : backToWelcome} hitSlop={8}>
              <Text style={styles.backText}>← VOLVER</Text>
            </Pressable>
          ) : (
            <View />
          )}
          <View style={styles.railBars}>
            {Array.from({ length: total }, (_, i) => (
              <View key={i} style={[styles.railBar, i < stepNo && styles.railBarOn]} />
            ))}
          </View>
          <Text style={styles.railText}>PASO {stepNo} DE {total}</Text>
        </View>

        {moveAsk && (
          <View style={styles.moveCard}>
            <Text style={styles.moveTitle}>¿Cambiar de mesa?</Text>
            <Text style={styles.moveText}>
              Esta noche ya estás en <Text style={styles.moveSeat}>{moveAsk.current}</Text>, y el QR que leíste es de{' '}
              <Text style={styles.moveSeat}>{moveAsk.target.label}</Text>.
            </Text>
            <Text style={styles.moveHint}>
              Tu lugar, tu nombre y tus puntos siguen en tu mesa. Cambiar solo tiene sentido si te sentaste en otra.
            </Text>
            <View style={styles.moveActions}>
              <Pressable accessibilityRole="button"
                style={({ pressed }) => [styles.moveBtn, pressed && styles.moveBtnPressed]}
                onPress={() => answerMove('stay')}
              >
                <Text style={styles.moveBtnText}>Volver a mi mesa</Text>
              </Pressable>
              <Pressable accessibilityRole="button"
                style={({ pressed }) => [styles.moveBtnGhost, pressed && styles.moveBtnPressed]}
                onPress={() => answerMove('go')}
              >
                <Text style={styles.moveBtnGhostText}>Sí, cambiar</Text>
              </Pressable>
            </View>
          </View>
        )}

        {step === 'welcome' && (
          <>
            <View>
              <Text style={styles.kicker}>MOE TABERNA · OPEN MIC NIGHT</Text>
              <Text style={styles.title}>Bienvenidos a{'\n'}tu mesa</Text>
            </View>

            <View style={styles.hostWrap}>
              <MascotBlock
                label={host.name}
                accent={host.accent}
                variant="figure"
                size={268}
                aspect={hostAspect}
                source={hostPose}
                onTap={() => setPose((p) => p + 1)}
              />
              <Text style={[styles.hostName, { color: host.accent }]}>{host.name} TE RECIBE</Text>
              <TypedBubble
                accent={host.accent}
                text={WELCOME_LINE[host.id] ?? WELCOME_LINE.eliana}
                style={styles.welcomeBubble}
              />
            </View>

            <Text style={styles.question}>¿Cómo te sumas?</Text>

            <View style={styles.choices}>
              <Pressable accessibilityRole="button"
                onPress={() => {
                  setStep('pick');
                  if (!tables) loadTables(slugRef.current);
                }}
                style={({ pressed }) => [styles.choice, styles.choicePick, pressed && styles.choicePressed]}
              >
                <View style={[styles.choiceFlag, { backgroundColor: colors.gold }]} />
                <Text style={styles.choiceTitle}>ELEGIR MESA</Text>
                <Text style={styles.choiceSub}>
                  {loadingList
                    ? 'Buscando las mesas…'
                    : list.length
                      ? `${list.length} ${list.length === 1 ? 'mesa' : 'mesas'} en la lista — toca la tuya`
                      : 'Toca tu mesa en la lista'}
                </Text>
              </Pressable>

              <Pressable accessibilityRole="button"
                onPress={() => setStep('scan')}
                style={({ pressed }) => [styles.choice, styles.choiceScan, pressed && styles.choicePressed]}
              >
                <View style={[styles.choiceFlag, { backgroundColor: colors.cyan }]} />
                <Text style={styles.choiceTitle}>ESCANEAR QR</Text>
                <Text style={styles.choiceSub}>Mesa, TV o cartel</Text>
              </Pressable>
            </View>

            <Text style={styles.hint}>
              ¿Vienes con el link de tu mesa? Se entra solo, sin pasos.
            </Text>
          </>
        )}

        {step === 'pick' && (
          <>
            <Text style={styles.title}>Elige tu{'\n'}mesa</Text>

            <View style={styles.venueRow}>
              <Text style={styles.venueLine}>
                {venueName || 'Moe Taberna'}
                {night ? ` · ${nightLabel(night)}` : ''}
              </Text>
              <Pressable accessibilityRole="button" style={styles.refreshBtn} onPress={() => loadTables(slugRef.current)}>
                <Text style={styles.refreshText}>{loadingList ? '…' : '↻'}</Text>
              </Pressable>
            </View>

            {listError && <Text style={styles.error}>{listError}</Text>}

            {!listError && list.length === 0 && (
              <Text style={styles.empty}>
                {loadingList
                  ? 'Buscando las mesas…'
                  : 'Todavía no hay mesas cargadas. Escanea el QR de la mesa o del TV.'}
              </Text>
            )}

            <View style={styles.grid}>
              {list.map((t) => {
                const status = tableStatus(t);
                const isPicked = pickedId === t.id;
                return (
                  <Pressable accessibilityRole="button"
                    key={t.id}
                    onPress={() => pickTable(t)}
                    disabled={submitting}
                    style={({ pressed }) => [
                      styles.chip,
                      isPicked && styles.chipOn,
                      pressed && !submitting && styles.chipPressed,
                    ]}
                  >
                    <View style={[styles.dot, { backgroundColor: status.accent }]} />
                    <Text style={[styles.chipLabel, isPicked && styles.chipLabelOn]} numberOfLines={1}>
                      {t.label}
                    </Text>
                    <Text style={[styles.chipStatus, { color: status.accent }]}>
                      {isPicked ? 'entrando…' : status.text}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.legend}>
              <Text style={{ color: colors.success }}>libre</Text> ·{' '}
              <Text style={{ color: colors.gold }}>apartada</Text> ·{' '}
              <Text style={{ color: colors.magenta }}>gente ya dentro</Text>
            </Text>
          </>
        )}

        {step === 'scan' && (
          <>
            <Text style={styles.title}>Escanea el{'\n'}QR</Text>
            <Text style={styles.sub}>
              Apunta a la tabla de tu mesa, al TV del bar o al cartel del escenario.
            </Text>

            <View style={styles.frame}>
              {Platform.OS === 'web' ? (
                <WebCameraScanner onScan={handleRawScan} />
              ) : canUseNativeCamera ? (
                <CameraView
                  style={StyleSheet.absoluteFill}
                  facing="back"
                  barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                  onBarcodeScanned={onScan}
                />
              ) : (
                <View style={styles.frameFallback}>
                  <Text style={styles.camNoticeText}>Necesitamos la cámara para leer el QR.</Text>
                  {!permission?.granted && (
                    <Pressable accessibilityRole="button" onPress={requestPermission} style={styles.permBtn}>
                      <Text style={styles.permBtnText}>Dar permiso de cámara</Text>
                    </Pressable>
                  )}
                </View>
              )}
              <View style={[styles.corner, styles.cornerTL]} />
              <View style={[styles.corner, styles.cornerTR]} />
              <View style={[styles.corner, styles.cornerBL]} />
              <View style={[styles.corner, styles.cornerBR]} />
            </View>

            {!canUseNativeCamera && Platform.OS !== 'web' && (
              <Text style={styles.hint}>¿Sin cámara? Toca VOLVER y elige tu mesa en la lista.</Text>
            )}
          </>
        )}

        {step === 'seating' && (
          <>
            <Text style={styles.title}>
              {storedName ? `${storedName},\nesto es todo.` : 'Ya casi\nestás dentro.'}
            </Text>
            <View style={styles.seatCard}>
              <Text style={styles.seatCardLabel}>{seatLabel ? `TU MESA · ${seatLabel}` : 'TE ESTAMOS SENTANDO'}</Text>
              <Text style={styles.seatCardText}>
                {error ? 'Miramos una cosa con la mesa y entramos.' : 'Un segundo, estamos tomando tu sitio en la lista del bar.'}
              </Text>
            </View>
          </>
        )}

        {step === 'name' && (
          <>
            <Text style={styles.title}>¿Cómo te{'\n'}llamas?</Text>
            <Text style={styles.sub}>
              Es el nombre que aparece en la pantalla del bar cuando subes a cantar.
            </Text>

            <TextInput
              style={styles.nameInput}
              value={name}
              onChangeText={setName}
              placeholder="Tu nombre"
              placeholderTextColor={colors.inkFaint}
              maxLength={40}
              autoCapitalize="words"
              autoCorrect={false}
              returnKeyType="done"
              enablesReturnKeyAutomatically
              onSubmitEditing={confirmName}
            />

            <Text style={styles.hint}>
              {storedName
                ? `Volviste como ${storedName}: tu cuenta y tus puntos siguen ahí.`
                : 'Escribe tu nombre, tal como quieres que te llamen desde el escenario.'}
            </Text>

            {seatLabel && <Text style={styles.seatLine}>Te sentamos en {seatLabel}</Text>}

            <Button
              title={submitting ? 'ENTRANDO…' : 'ENTRAR AL SHOW'}
              onPress={confirmName}
              disabled={submitting || !name.trim() || Boolean(moveAsk)}
              loading={submitting}
            />
          </>
        )}

        {step !== 'welcome' && (
          <View style={styles.hostWrap}>
            <MascotBlock
              label={host.name}
              accent={host.accent}
              variant="figure"
              size={196}
              aspect={hostAspect}
              source={hostPose}
              onTap={() => setPose((p) => p + 1)}
            />
            <TypedBubble
              accent={colors.cyan}
              text={step === 'pick' ? PICK_LINE : step === 'scan' ? SCAN_LINE : step === 'seating' ? SEATING_LINE : NAME_LINE}
              style={styles.welcomeBubble}
            />
          </View>
        )}

        {error && <Text style={styles.error}>{error}</Text>}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.lg, paddingBottom: spacing.xxl },
  rail: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  backText: { color: colors.inkSoft, fontSize: 12, fontWeight: '800', letterSpacing: 1 },
  railBars: { flexDirection: 'row', gap: 4, flex: 1, justifyContent: 'center' },
  railBar: { width: 34, height: 3, backgroundColor: colors.line },
  railBarOn: { backgroundColor: colors.gold },
  railText: { color: colors.inkFaint, fontSize: 12, letterSpacing: 1, fontWeight: '700' },
  kicker: { color: colors.magenta, fontSize: 12, fontWeight: '800', letterSpacing: 1.5 },
  title: { color: colors.ink, fontSize: 26, fontWeight: '800', letterSpacing: -0.5, lineHeight: 30, marginTop: 4 },
  sub: { color: colors.inkFaint, fontSize: 13, marginTop: -spacing.sm },
  hostWrap: { alignItems: 'center', gap: spacing.sm, marginTop: spacing.sm },
  hostName: { fontSize: 12, fontWeight: '800', letterSpacing: 1.5 },
  welcomeBubble: { maxWidth: 250 },
  question: { color: colors.ink, fontSize: 16, fontWeight: '800' },
  choices: { gap: spacing.sm },
  choice: {
    borderWidth: 1,
    borderColor: colors.lineStrong,
    backgroundColor: colors.surface,
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.lg,
    gap: 4,
  },
  choicePick: { borderColor: colors.gold },
  choiceScan: { borderColor: colors.cyan },
  choicePressed: { opacity: 0.75, backgroundColor: colors.surface2 },
  choiceFlag: { width: 26, height: 4, marginBottom: 4 },
  choiceTitle: { color: colors.ink, fontSize: 16, fontWeight: '800', letterSpacing: 0.5 },
  choiceSub: { color: colors.inkSoft, fontSize: 12 },
  hint: { color: colors.inkFaint, fontSize: 12, flex: 1 },
  nameInput: {
    borderRadius: radius.sm,
    backgroundColor: colors.surface2,
    color: colors.ink,
    borderWidth: 1,
    borderColor: colors.gold,
    paddingVertical: 14,
    paddingHorizontal: 14,
    fontSize: 20,
    fontWeight: '700',
  },
  seatLine: { color: colors.gold, fontSize: 13, fontWeight: '800', letterSpacing: 0.5 },
  seatCard: { borderRadius: radius.lg, borderWidth: 1, borderColor: colors.gold, backgroundColor: colors.surface, padding: spacing.lg, gap: 6 },
  seatCardLabel: { color: colors.gold, fontSize: 12, fontWeight: '800', letterSpacing: 1.2 },
  seatCardText: { color: colors.inkSoft, fontSize: 14, lineHeight: 20 },
  venueRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  venueLine: { color: colors.inkFaint, fontSize: 12, letterSpacing: 0.5 },
  refreshBtn: {
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    backgroundColor: colors.surface2,
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  refreshText: { color: colors.gold, fontSize: 18, fontWeight: '800' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    borderRadius: radius.sm,
    width: '31%',
    minWidth: 96,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm,
    gap: 3,
  },
  chipOn: { borderColor: colors.gold, backgroundColor: colors.surface2 },
  chipPressed: { opacity: 0.75 },
  dot: { width: 8, height: 8 },
  chipLabel: { color: colors.ink, fontSize: 14, fontWeight: '800' },
  chipLabelOn: { color: colors.gold },
  chipStatus: { fontSize: 12, fontWeight: '600' },
  legend: { color: colors.inkFaint, fontSize: 12 },
  empty: { color: colors.inkFaint, fontSize: 12 },
  frame: {
    alignSelf: 'center',
    width: 260,
    height: 260,
    position: 'relative',
    overflow: 'hidden',
    backgroundColor: colors.bg,
  },
  frameFallback: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.md, gap: spacing.sm },
  permBtn: { borderRadius: radius.md, borderWidth: 1, borderColor: colors.gold, paddingVertical: spacing.sm, paddingHorizontal: spacing.md },
  permBtnText: { color: colors.gold, fontSize: 13, fontWeight: '700', textAlign: 'center' },
  camNotice: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.md, gap: 6 },
  camNoticeText: { color: colors.gold, fontSize: 12, textAlign: 'center' },
  camNoticeSub: { color: colors.inkSoft, fontSize: 12, textAlign: 'center' },
  corner: { position: 'absolute', width: CORNER, height: CORNER, borderColor: colors.gold },
  cornerTL: { top: 0, left: 0, borderTopWidth: 4, borderLeftWidth: 4 },
  cornerTR: { top: 0, right: 0, borderTopWidth: 4, borderRightWidth: 4 },
  cornerBL: { bottom: 0, left: 0, borderBottomWidth: 4, borderLeftWidth: 4 },
  cornerBR: { bottom: 0, right: 0, borderTopWidth: 4, borderRightWidth: 4 },
  moveCard: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.gold,
    backgroundColor: colors.surface,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  moveTitle: { color: colors.ink, fontSize: 20, fontWeight: '800' },
  moveText: { color: colors.inkSoft, fontSize: 14, lineHeight: 20 },
  moveSeat: { color: colors.gold, fontWeight: '800' },
  moveHint: { color: colors.inkFaint, fontSize: 12 },
  moveActions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  moveBtn: { borderRadius: radius.md, flex: 1, backgroundColor: colors.lime, paddingVertical: spacing.md, alignItems: 'center' },
  moveBtnText: { color: colors.limeInk, fontSize: 14, fontWeight: '800', textAlign: 'center' },
  moveBtnGhost: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  moveBtnGhostText: { color: colors.ink, fontSize: 14, fontWeight: '700', textAlign: 'center' },
  moveBtnPressed: { opacity: 0.75 },
  error: { color: colors.danger, fontSize: 13 },
});
