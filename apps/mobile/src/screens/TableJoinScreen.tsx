import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import jsQR from 'jsqr';
import type { RootStackParamList } from '../../App';
import { api } from '../lib/api';
import { Button } from '../components/Button';
import { TextField } from '../components/TextField';
import { Screen } from '../components/Screen';
import { MascotBlock } from '../components/MascotBlock';
import { TypedBubble } from '../components/TypedBubble';
import { karabol } from '../assets/karabol';
import { colors, spacing } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'TableJoin'>;

const CORNER = 34;

// A printed table QR encodes https://karabol.app/join?slug=<venueSlug>&qr=<qrToken>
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
      <div style={{ padding: '16px', textAlign: 'center', color: colors.lime, fontSize: '12px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%' }}>
        <span>📷 {cameraError}</span>
        <span style={{ color: colors.inkSoft, marginTop: '6px', fontSize: '11px' }}>Ingresa con el código PIN abajo</span>
      </div>
    );
  }

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden', background: '#000' }}>
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          objectFit: 'cover',
        }}
      />
    </div>
  );
}

// 3.1 Table Association — QR camera scanning on web & native with instant PIN fallback
export function TableJoinScreen({ navigation }: Props) {
  const [venueSlug, setVenueSlug] = useState('moe');
  const [pin, setPin] = useState('700955');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [showPinForm, setShowPinForm] = useState(Platform.OS === 'web');
  const [permission, requestPermission] = useCameraPermissions();
  const scannedRef = useRef(false);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location) {
      const search = window.location.search || '';
      const slugMatch = search.match(/[?&]slug=([^&]+)/)?.[1];
      const pinMatch = search.match(/[?&]pin=([^&]+)/)?.[1];
      const qrMatch = search.match(/[?&]qr=([^&]+)/)?.[1];
      const activeSlug = slugMatch ? decodeURIComponent(slugMatch) : 'moe';
      const activePin = pinMatch ? decodeURIComponent(pinMatch) : '700955';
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

  async function join(venueSlugValue: string, credentials: { pin: string } | { qrToken: string }) {
    setError(null);
    setSubmitting(true);
    try {
      const cleanSlug = venueSlugValue.trim();
      const credentialsClean = 'pin' in credentials ? { pin: credentials.pin.trim() } : { qrToken: credentials.qrToken.trim() };
      const { venueId, tableId } = await api.joinTable(cleanSlug, credentialsClean);
      navigation.replace('Home', { venueId, tableId });
    } catch (err: any) {
      const msg = err?.message?.replace(/^\d+\s*/, '') || 'Table not found — check the venue name and PIN';
      setError(msg);
      scannedRef.current = false;
    } finally {
      setSubmitting(false);
    }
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
      join(venueSlug || 'moe', { qrToken: rawData });
    }
  }

  function onScan(result: BarcodeScanningResult) {
    handleRawScan(result.data);
  }

  const canUseNativeCamera = Platform.OS !== 'web' && permission?.granted;

  return (
    <Screen>
      <Text style={styles.title}>Escanea el QR{'\n'}de tu mesa</Text>
      <Text style={styles.sub}>Apunta tu cámara a la pantalla del TV o al código de tu mesa.</Text>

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

      <View style={styles.mcRow}>
        <MascotBlock label="LA PARABA" accent={colors.cyan} size={46} source={karabol.parabaHero} />
        <TypedBubble accent={colors.cyan} text="Apunta al QR de la pantalla… ¡ya casi!" style={{ flex: 1, maxWidth: undefined }} />
      </View>

      {error && <Text style={styles.error}>{error}</Text>}

      <View style={styles.divider}>
        <View style={styles.dividerLine} />
        <Text style={styles.dividerText}>O INGRESA EL CÓDIGO DIRECTO</Text>
        <View style={styles.dividerLine} />
      </View>

      {Platform.OS === 'web' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, width: '100%' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <label style={{ color: colors.inkSoft, fontSize: '13px', fontWeight: '600' }}>Venue name / Bar</label>
            <input
              placeholder="e.g. moe"
              value={venueSlug}
              onChange={(e) => setVenueSlug(e.target.value)}
              style={{
                backgroundColor: colors.surface2,
                border: '1px solid ' + colors.lineStrong,
                padding: '12px',
                color: colors.ink,
                fontSize: '15px',
                outline: 'none',
                width: '100%',
                boxSizing: 'border-box',
                borderRadius: '6px',
              }}
            />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <label style={{ color: colors.inkSoft, fontSize: '13px', fontWeight: '600' }}>Table PIN</label>
            <input
              placeholder="6-digit PIN"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              style={{
                backgroundColor: colors.surface2,
                border: '1px solid ' + colors.lineStrong,
                padding: '12px',
                color: colors.ink,
                fontSize: '15px',
                outline: 'none',
                width: '100%',
                boxSizing: 'border-box',
                borderRadius: '6px',
              }}
            />
          </div>
        </div>
      ) : (
        <>
          <TextField placeholder="e.g. moe" label="Venue name" autoCapitalize="none" value={venueSlug} onChangeText={setVenueSlug} />
          <TextField placeholder="6-digit PIN" label="Table PIN" keyboardType="number-pad" value={pin} onChangeText={setPin} />
        </>
      )}
      <Button title="Entrar a cantar (Moe · 700955)" onPress={() => join(venueSlug, { pin })} loading={submitting} disabled={!venueSlug || !pin} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { color: colors.ink, fontSize: 26, fontWeight: '800', letterSpacing: -0.5, lineHeight: 30 },
  sub: { color: colors.inkFaint, fontSize: 13, marginTop: -spacing.sm },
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
  corner: { position: 'absolute', width: CORNER, height: CORNER, borderColor: colors.lime },
  cornerTL: { top: 0, left: 0, borderTopWidth: 4, borderLeftWidth: 4 },
  cornerTR: { top: 0, right: 0, borderTopWidth: 4, borderRightWidth: 4 },
  cornerBL: { bottom: 0, left: 0, borderBottomWidth: 4, borderLeftWidth: 4 },
  cornerBR: { bottom: 0, right: 0, borderBottomWidth: 4, borderRightWidth: 4 },
  mcRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'center',
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: 'rgba(46,230,255,0.35)',
    padding: spacing.md,
  },
  pinLink: { color: colors.inkFaint, fontSize: 13, textAlign: 'center', textDecorationLine: 'underline' },
  divider: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  dividerLine: { flex: 1, height: 1, backgroundColor: colors.line },
  dividerText: { color: colors.inkFaint, fontSize: 11, letterSpacing: 1 },
  error: { color: colors.danger, fontSize: 13 },
});
