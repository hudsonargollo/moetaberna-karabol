import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import jsQR from 'jsqr';
import type { RootStackParamList } from '../../App';
import { api, type TableSummary } from '../lib/api';
import { VENUE_SLUG } from '../lib/config';
import { Button } from '../components/Button';
import { TextField } from '../components/TextField';
import { Screen } from '../components/Screen';
import { MascotBlock } from '../components/MascotBlock';
import { TypedBubble } from '../components/TypedBubble';
import { karabol } from '../assets/karabol';
import { colors, spacing } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'TableJoin'>;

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
        <Text style={styles.camNoticeSub}>Toca tu mesa en la lista, o entra con el código PIN.</Text>
      </View>
    );
  }

  return (
    <video ref={videoRef} autoPlay playsInline muted style={CAM_STYLE as any} />
  );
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

// 3.1 Table Association — scan the table/stage QR, tap the table in the list,
// or type the 6-digit PIN. All three end in the same POST /tables/join.
export function TableJoinScreen({ navigation }: Props) {
  const [mode, setMode] = useState<'scan' | 'pick'>('pick');
  const [venueSlug, setVenueSlug] = useState(VENUE_SLUG);
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const scannedRef = useRef(false);

  const [tables, setTables] = useState<TableSummary[] | null>(null);
  const [night, setNight] = useState<string>('');
  const [venueName, setVenueName] = useState<string>('');
  const [listError, setListError] = useState<string | null>(null);
  const [loadingList, setLoadingList] = useState(false);
  // Guards against a slow response for a previous bar name overwriting the new one.
  const listSeq = useRef(0);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location) {
      const search = window.location.search || '';
      const slugMatch = search.match(/[?&]slug=([^&]+)/)?.[1];
      const pinMatch = search.match(/[?&]pin=([^&]+)/)?.[1];
      const qrMatch = search.match(/[?&]qr=([^&]+)/)?.[1];
      const activeSlug = slugMatch ? decodeURIComponent(slugMatch) : VENUE_SLUG;
      const activePin = pinMatch ? decodeURIComponent(pinMatch) : '';
      setVenueSlug(activeSlug);
      setPin(activePin);
      if (slugMatch && qrMatch && !scannedRef.current) {
        scannedRef.current = true;
        join(activeSlug, { qrToken: decodeURIComponent(qrMatch) });
      } else if (slugMatch && pinMatch && !scannedRef.current) {
        scannedRef.current = true;
        join(activeSlug, { pin: activePin });
      } else if (slugMatch && !scannedRef.current) {
        scannedRef.current = true;
        join(activeSlug, { qrToken: 'board' });
      }
    }
  }, []);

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
      setListError('No pudimos cargar las mesas de este bar.');
    } finally {
      if (seq === listSeq.current) setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    loadTables(VENUE_SLUG);
  }, [loadTables]);

  async function join(venueSlugValue: string, credentials: { pin: string } | { qrToken: string } | { tableId: string }) {
    setError(null);
    setSubmitting(true);
    try {
      const cleanSlug = venueSlugValue.trim();
      const credentialsClean =
        'pin' in credentials
          ? { pin: credentials.pin.trim() }
          : 'qrToken' in credentials
            ? { qrToken: credentials.qrToken.trim() }
            : { tableId: credentials.tableId.trim() };
      const { venueId, tableId } = await api.joinTable(cleanSlug, credentialsClean);
      navigation.replace('Home', { venueId, tableId });
    } catch (err: any) {
      const msg = err?.message?.replace(/^\d+\s*/, '') || 'Table not found — check the venue name and PIN';
      setError(msg);
      setPickedId(null);
      scannedRef.current = false;
      // A stale list (table deleted / renamed by staff) is the usual cause of a
      // failed pick, so pull a fresh one rather than let them tap it again.
      if ('tableId' in credentials) loadTables(venueSlugValue);
    } finally {
      setSubmitting(false);
    }
  }

  function pickTable(t: TableSummary) {
    if (submitting) return;
    setPickedId(t.id);
    join(venueSlug, { tableId: t.id });
  }

  function handleRawScan(rawData: string) {
    if (scannedRef.current) return;
    const parsed = parseJoinUrl(rawData);
    if (parsed) {
      scannedRef.current = true;
      join(parsed.slug, { qrToken: parsed.qr });
    } else if (rawData.includes('slug=')) {
      const slugMatch = rawData.match(/[?&]slug=([^&]+)/)?.[1];
      const qrMatch = rawData.match(/[?&]qr=([^&]+)/)?.[1];
      const pinMatch = rawData.match(/[?&]pin=([^&]+)/)?.[1];
      if (slugMatch && qrMatch) {
        scannedRef.current = true;
        join(decodeURIComponent(slugMatch), { qrToken: decodeURIComponent(qrMatch) });
      } else if (slugMatch && pinMatch) {
        scannedRef.current = true;
        join(decodeURIComponent(slugMatch), { pin: decodeURIComponent(pinMatch) });
      } else if (slugMatch) {
        scannedRef.current = true;
        join(decodeURIComponent(slugMatch), { qrToken: 'board' });
      }
    } else {
      scannedRef.current = true;
      join(venueSlug, { qrToken: rawData });
    }
  }

  function onScan(result: BarcodeScanningResult) {
    handleRawScan(result.data);
  }

  const canUseNativeCamera = Platform.OS !== 'web' && permission?.granted;
  const list = tables ?? [];

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.title}>Únete a{'\n'}tu mesa</Text>
        <Text style={styles.sub}>
          Escanea el QR de la mesa o del TV — o toca tu mesa en la lista y entra directo.
        </Text>

        <View style={styles.tabs}>
          <Pressable style={[styles.tab, mode === 'pick' && styles.tabOn]} onPress={() => setMode('pick')}>
            <Text style={[styles.tabText, mode === 'pick' && styles.tabTextOn]}>ELEGIR MESA</Text>
            <Text style={[styles.tabSub, mode === 'pick' && styles.tabSubOn]}>
              {loadingList ? 'cargando…' : `${list.length} ${list.length === 1 ? 'mesa' : 'mesas'}`}
            </Text>
          </Pressable>
          <Pressable style={[styles.tab, mode === 'scan' && styles.tabOn]} onPress={() => setMode('scan')}>
            <Text style={[styles.tabText, mode === 'scan' && styles.tabTextOn]}>ESCANEAR QR</Text>
            <Text style={[styles.tabSub, mode === 'scan' && styles.tabSubOn]}>Mesa, TV o cartel</Text>
          </Pressable>
        </View>

        {mode === 'pick' ? (
          <View style={styles.picker}>
            <View style={styles.barRow}>
              <View style={{ flex: 1 }}>
                <TextField
                  label="Nombre del bar"
                  autoCapitalize="none"
                  value={venueSlug}
                  onChangeText={setVenueSlug}
                  onSubmitEditing={() => loadTables(venueSlug)}
                  returnKeyType="search"
                />
              </View>
              <Pressable style={styles.refreshBtn} onPress={() => loadTables(venueSlug)}>
                <Text style={styles.refreshText}>{loadingList ? '…' : '↻'}</Text>
              </Pressable>
            </View>

            {venueName ? <Text style={styles.venueLine}>{venueName}{night ? ` · ${nightLabel(night)}` : ''}</Text> : null}

            {listError && <Text style={styles.error}>{listError}</Text>}

            {!listError && list.length === 0 && (
              <Text style={styles.empty}>
                {loadingList ? 'Buscando las mesas…' : 'Este bar todavía no tiene mesas cargadas. Escanea el QR o pide el código al personal.'}
              </Text>
            )}

            <View style={styles.grid}>
              {list.map((t) => {
                const status = tableStatus(t);
                const isPicked = pickedId === t.id;
                return (
                  <Pressable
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
              <Text style={{ color: colors.success }}>libre</Text> · <Text style={{ color: colors.gold }}>apartada</Text> ·{' '}
              <Text style={{ color: colors.magenta }}>gente ya dentro</Text>
            </Text>
          </View>
        ) : (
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
                {!permission?.granted && (
                  <Pressable onPress={requestPermission} style={styles.permBtn}>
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
        )}

        <View style={styles.hostWrap}>
          <MascotBlock label="EL PIRATA" accent={colors.gold} size={120} source={karabol.crew.elpirata[1]} />
          <TypedBubble
            accent={colors.cyan}
            text={mode === 'pick' ? '¿Ya está tu gente? Toca tu mesa y entras.' : 'Apunta al QR de la pantalla… ¡ya casi!'}
          />
        </View>

        {error && <Text style={styles.error}>{error}</Text>}

        <View style={styles.divider}>
          <View style={styles.dividerLine} />
          <Text style={styles.dividerText}>O INGRESA EL CÓDIGO DIRECTO</Text>
          <View style={styles.dividerLine} />
        </View>

        <TextField
          placeholder="6 dígitos"
          label="Código de mesa"
          keyboardType="number-pad"
          value={pin}
          onChangeText={setPin}
        />
        <Button title="Entrar" onPress={() => join(venueSlug, { pin })} loading={submitting && !pickedId} disabled={!venueSlug || !pin} />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.lg, paddingBottom: spacing.xxl },
  title: { color: colors.ink, fontSize: 26, fontWeight: '800', letterSpacing: -0.5, lineHeight: 30 },
  sub: { color: colors.inkFaint, fontSize: 13, marginTop: -spacing.sm },
  tabs: { flexDirection: 'row', gap: spacing.sm },
  tab: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    gap: 2,
  },
  tabOn: { borderColor: colors.lime, backgroundColor: colors.surface2 },
  tabText: { color: colors.inkFaint, fontSize: 13, fontWeight: '800', letterSpacing: 0.5 },
  tabTextOn: { color: colors.lime },
  tabSub: { color: colors.inkFaint, fontSize: 11 },
  tabSubOn: { color: colors.inkSoft },
  picker: { gap: spacing.md },
  barRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
  refreshBtn: {
    borderWidth: 1,
    borderColor: colors.lineStrong,
    backgroundColor: colors.surface2,
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  refreshText: { color: colors.lime, fontSize: 20, fontWeight: '800' },
  venueLine: { color: colors.inkFaint, fontSize: 12, letterSpacing: 0.5 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    width: '31%',
    minWidth: 96,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm,
    gap: 3,
  },
  chipOn: { borderColor: colors.lime, backgroundColor: colors.surface2 },
  chipPressed: { opacity: 0.75 },
  dot: { width: 8, height: 8 },
  chipLabel: { color: colors.ink, fontSize: 14, fontWeight: '800' },
  chipLabelOn: { color: colors.lime },
  chipStatus: { fontSize: 11, fontWeight: '600' },
  legend: { color: colors.inkFaint, fontSize: 11 },
  empty: { color: colors.inkFaint, fontSize: 12 },
  frame: {
    alignSelf: 'center',
    width: 220,
    height: 220,
    position: 'relative',
    overflow: 'hidden',
    backgroundColor: colors.bg,
  },
  frameFallback: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.md },
  permBtn: { borderWidth: 1, borderColor: colors.lime, paddingVertical: spacing.sm, paddingHorizontal: spacing.md },
  permBtnText: { color: colors.lime, fontSize: 13, fontWeight: '700', textAlign: 'center' },
  camNotice: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.md, gap: 6 },
  camNoticeText: { color: colors.lime, fontSize: 12, textAlign: 'center' },
  camNoticeSub: { color: colors.inkSoft, fontSize: 11, textAlign: 'center' },
  corner: { position: 'absolute', width: CORNER, height: CORNER, borderColor: colors.lime },
  cornerTL: { top: 0, left: 0, borderTopWidth: 4, borderLeftWidth: 4 },
  cornerTR: { top: 0, right: 0, borderTopWidth: 4, borderRightWidth: 4 },
  cornerBL: { bottom: 0, left: 0, borderBottomWidth: 4, borderLeftWidth: 4 },
  cornerBR: { bottom: 0, right: 0, borderTopWidth: 4, borderRightWidth: 4 },
  hostWrap: {
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  divider: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  dividerLine: { flex: 1, height: 1, backgroundColor: colors.line },
  dividerText: { color: colors.inkFaint, fontSize: 11, letterSpacing: 1 },
  error: { color: colors.danger, fontSize: 13 },
});
