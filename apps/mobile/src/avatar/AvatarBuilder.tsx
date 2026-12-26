// The avatar builder: live 3D figure, suggestions from a photo, and every trait
// editable. Web only (the app ships as a web build). It does not talk to the
// server: `onDone` hands back the picture and the recipe.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '../components/Text';
import { Button } from '../components/Button';
import { useReducedMotion } from '../lib/motion';
import { colors, radius, spacing } from '../theme';
import {
  BACKGROUND, DEFAULT_RECIPE, EYE_COLOR, HAIR_COLOR, OPTIONS, SKIN, randomRecipe,
  type ColorKey, type ListKey, type Recipe,
} from './recipe';
import { createStage, REST_TURN, type Stage } from './stage';
import { NoFaceError, readPhoto, suggestions, type Suggestion } from './suggest';

type Section = { list?: ListKey; color?: ColorKey; title?: string };

const TABS: { id: string; label: string; sections: Section[] }[] = [
  { id: 'face', label: 'Cara', sections: [{ list: 'head' }, { color: 'skin', title: 'Piel' }] },
  { id: 'hair', label: 'Pelo', sections: [{ color: 'hairColor', title: 'Color' }, { list: 'hair' }] },
  { id: 'eyes', label: 'Ojos', sections: [{ color: 'eyeColor', title: 'Color' }, { list: 'eyes' }, { list: 'brows', title: 'Cejas' }] },
  { id: 'mouth', label: 'Boca', sections: [{ list: 'mouth' }, { list: 'nose', title: 'Nariz' }] },
  { id: 'beard', label: 'Barba', sections: [{ list: 'beard' }] },
  { id: 'glasses', label: 'Lentes', sections: [{ list: 'glasses' }] },
  { id: 'hat', label: 'Cabeza', sections: [{ list: 'headgear' }] },
  { id: 'bling', label: 'Joyas', sections: [{ list: 'earrings', title: 'Aros' }, { list: 'neck', title: 'Cuello' }, { list: 'piercing', title: 'Piercing' }] },
  { id: 'paint', label: 'Pintura', sections: [{ list: 'paint' }] },
  { id: 'outfit', label: 'Ropa', sections: [{ list: 'outfit' }] },
  { id: 'bg', label: 'Fondo', sections: [{ color: 'background' }] },
];

const PALETTES: Record<ColorKey, string[]> = { skin: SKIN, hairColor: HAIR_COLOR, eyeColor: EYE_COLOR, background: BACKGROUND };
const COLOR_NAMES: Record<ColorKey, string> = { skin: 'Piel', hairColor: 'Color de pelo', eyeColor: 'Color de ojos', background: 'Fondo' };

/** False where the builder cannot run (native app, or a browser without WebGL). */
export function canBuildAvatar() {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return false;
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return !!gl;
  } catch {
    return false;
  }
}

/** The browser's picker (camera or gallery). Resolves null if dismissed. */
function choosePhoto(): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.style.display = 'none';
    input.addEventListener('cancel', () => {
      input.remove();
      resolve(null);
    });
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      input.remove();
      if (!file) return resolve(null);
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('No se pudo leer la foto'));
      reader.readAsDataURL(file);
    });
    document.body.appendChild(input);
    input.click();
  });
}

type Props = {
  /** A saved avatar to keep editing. */
  initial?: Recipe | null;
  /** A photo already taken (data URL): suggestions are built from it on arrival. */
  initialPhoto?: string | null;
  confirmLabel?: string;
  busy?: boolean;
  onDone: (dataUrl: string, recipe: Recipe) => void;
  onSkip?: () => void;
};

export function AvatarBuilder({ initial, initialPhoto, confirmLabel = 'USAR ESTE AVATAR', busy, onDone, onSkip }: Props) {
  const [recipe, setRecipe] = useState<Recipe>(initial ?? DEFAULT_RECIPE);
  const [tab, setTab] = useState(TABS[1].id);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [ideas, setIdeas] = useState<(Suggestion & { img: string })[]>([]);
  const [reading, setReading] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [failed, setFailed] = useState(!canBuildAvatar());
  const [ready, setReady] = useState(false);
  const hostRef = useRef<any>(null);
  const stageRef = useRef<Stage | null>(null);
  const turn = useRef({ user: 0, touched: false });
  const alive = useRef(true);
  const reduced = useReducedMotion();

  // one WebGL context for the life of the screen
  useEffect(() => {
    alive.current = true;
    const host: HTMLElement | null = hostRef.current;
    if (failed || !host) return;
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'width:100%;height:100%;display:block;touch-action:pan-y;cursor:grab';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'Vista previa de tu avatar. Arrastra para girarlo.');
    host.appendChild(canvas);
    let stage: Stage;
    try {
      stage = createStage(canvas);
    } catch {
      canvas.remove();
      setFailed(true);
      return;
    }
    stageRef.current = stage;

    const layout = () => {
      if (!host.clientWidth || !host.clientHeight) return;
      stage.resize(host.clientWidth, host.clientHeight);
      stage.render();
    };
    const ro = new ResizeObserver(layout);
    ro.observe(host);

    let from: number | null = null;
    const down = (e: PointerEvent) => {
      from = e.clientX;
      turn.current.touched = true;
      canvas.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (from === null) return;
      turn.current.user = Math.max(-1, Math.min(1, turn.current.user + (e.clientX - from) * 0.01));
      from = e.clientX;
      stage.turn(REST_TURN + turn.current.user);
      stage.render();
    };
    const up = () => (from = null);
    const lost = (e: Event) => {
      e.preventDefault();
      setFailed(true);
    };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('webglcontextlost', lost);
    setReady(true);

    return () => {
      alive.current = false;
      ro.disconnect();
      canvas.removeEventListener('webglcontextlost', lost);
      stage.dispose();
      stageRef.current = null;
      canvas.remove();
    };
  }, [failed]);

  useEffect(() => {
    stageRef.current?.set(recipe);
    stageRef.current?.render();
  }, [recipe, ready]);

  // a slow idle sway, until the person turns the figure or if they asked for less motion
  useEffect(() => {
    if (!ready || reduced) return;
    let raf = 0;
    let last = 0;
    const start = performance.now();
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (turn.current.touched || document.hidden || now - last < 33) return;
      last = now;
      stageRef.current?.turn(REST_TURN + Math.sin((now - start) / 1600) * 0.14);
      stageRef.current?.render();
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [ready, reduced]);

  const current = TABS.find((t) => t.id === tab)!;

  // option pictures: the person's own figure wearing each choice, drawn one per tick
  const wanted = useMemo(
    () =>
      current.sections.flatMap(({ list }) =>
        list
          ? OPTIONS[list].map((opt) => {
              const r = { ...recipe, [list]: opt.id };
              return { key: JSON.stringify(r), recipe: r };
            })
          : [],
      ),
    [current, recipe],
  );
  useEffect(() => {
    if (!ready) return;
    const todo = wanted.filter((w) => !thumbs[w.key]);
    if (!todo.length) return;
    const timer = setTimeout(() => {
      const stage = stageRef.current;
      if (!stage) return;
      const url = stage.thumbnail(todo[0].recipe);
      setThumbs((t) => ({ ...(Object.keys(t).length > 150 ? {} : t), [todo[0].key]: url }));
    }, 30);
    return () => clearTimeout(timer);
  }, [wanted, thumbs, ready]);

  const suggestFrom = useCallback(async (photo: string) => {
    setReading(true);
    setIdeas([]);
    setNote('Mirando tu foto en este teléfono… La primera vez tarda un poco (descarga unos 25 MB).');
    try {
      const list = suggestions(await readPhoto(photo));
      const stage = stageRef.current;
      if (!alive.current || !stage) return;
      setIdeas(list.map((s) => ({ ...s, img: stage.thumbnail(s.recipe) })));
      setRecipe(list[0].recipe);
      setNote('Elige una y cambia lo que quieras.');
    } catch (err) {
      if (!alive.current) return;
      setNote(
        err instanceof NoFaceError
          ? 'No encontré una cara. Prueba con una foto de frente y con luz.'
          : 'No pude leer la foto. Revisa tu conexión o arma el avatar a mano.',
      );
    } finally {
      if (alive.current) setReading(false);
    }
  }, []);

  const arrived = useRef(false);
  useEffect(() => {
    if (ready && initialPhoto && !arrived.current) {
      arrived.current = true;
      void suggestFrom(initialPhoto);
    }
  }, [ready, initialPhoto, suggestFrom]);

  async function fromPhoto() {
    try {
      const photo = await choosePhoto();
      if (photo) await suggestFrom(photo);
    } catch {
      setNote('No pude abrir esa foto. Prueba con otra.');
    }
  }

  function done() {
    const stage = stageRef.current;
    if (stage) onDone(stage.photo(recipe), recipe);
  }

  if (failed) {
    return (
      <View style={styles.fallback}>
        <Text style={styles.note}>Este teléfono no puede mostrar el creador de avatar en 3D. Puedes subir una foto.</Text>
        {onSkip && <Button title="Seguir" onPress={onSkip} />}
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <View ref={hostRef} style={styles.stage} />

      <View style={styles.actions}>
        <Button title="📷 Desde una foto" variant="ghost" onPress={fromPhoto} loading={reading} style={styles.action} />
        <Button title="🎲 Sorpréndeme" variant="ghost" onPress={() => setRecipe(randomRecipe({ skin: recipe.skin }))} style={styles.action} />
      </View>
      <Text style={styles.note} accessibilityLiveRegion="polite">
        {note ?? 'Tu foto no se envía a ningún lado: se mira aquí mismo.'}
      </Text>

      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs} accessibilityRole="tablist">
          {TABS.map((t) => (
            <Pressable
              key={t.id}
              onPress={() => setTab(t.id)}
              accessibilityRole="tab"
              accessibilityState={{ selected: t.id === tab }}
              style={[styles.tab, t.id === tab && styles.tabOn]}
            >
              <Text style={[styles.tabText, t.id === tab && styles.tabTextOn]}>{t.label}</Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>

      <ScrollView style={styles.options} contentContainerStyle={styles.optionsBody}>
        {ideas.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Sugerencias de tu foto</Text>
            <View style={styles.grid}>
              {ideas.map((s) => (
                <Tile key={s.id} label={s.label} img={s.img} selected={JSON.stringify(s.recipe) === JSON.stringify(recipe)} onPress={() => setRecipe(s.recipe)} />
              ))}
            </View>
          </View>
        )}
        {current.sections.map(({ list, color, title }) => (
          <View key={list ?? color} style={styles.section}>
            {title && <Text style={styles.sectionTitle}>{title}</Text>}
            {color && (
              <View style={styles.grid}>
                {PALETTES[color].map((hex, i) => (
                  <Pressable
                    key={hex}
                    onPress={() => setRecipe((r) => ({ ...r, [color]: hex }))}
                    accessibilityRole="button"
                    accessibilityLabel={`${COLOR_NAMES[color]} ${i + 1}`}
                    accessibilityState={{ selected: recipe[color] === hex }}
                    style={[styles.swatchRing, recipe[color] === hex && styles.swatchOn]}
                  >
                    <View style={[styles.swatch, { backgroundColor: hex }]} />
                  </Pressable>
                ))}
              </View>
            )}
            {list && (
              <View style={styles.grid}>
                {OPTIONS[list].map((opt) => (
                  <Tile
                    key={opt.id}
                    label={opt.label}
                    img={thumbs[JSON.stringify({ ...recipe, [list]: opt.id })]}
                    selected={recipe[list] === opt.id}
                    onPress={() => setRecipe((r) => ({ ...r, [list]: opt.id }))}
                  />
                ))}
              </View>
            )}
          </View>
        ))}
      </ScrollView>

      <View style={styles.footer}>
        <Button title={confirmLabel} onPress={done} loading={busy} disabled={busy || reading} />
        {onSkip && <Button title="Ahora no" variant="text" onPress={onSkip} />}
      </View>
    </View>
  );
}

function Tile({ label, img, selected, onPress }: { label: string; img?: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      style={[styles.tile, selected && styles.tileOn]}
    >
      <View style={styles.tileImage}>
        {img ? <Image source={{ uri: img }} style={styles.tileImageFill} /> : <ActivityIndicator color={colors.inkFaint} />}
      </View>
      <Text style={styles.tileText} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, gap: spacing.sm, minHeight: 0 },
  stage: { width: '100%', height: '34%', minHeight: 200, borderRadius: radius.lg, overflow: 'hidden' },
  fallback: { flex: 1, justifyContent: 'center', gap: spacing.lg },
  actions: { flexDirection: 'row', gap: spacing.sm },
  action: { flex: 1, paddingHorizontal: spacing.sm },
  note: { color: colors.inkFaint, fontSize: 12, lineHeight: 16, textAlign: 'center' },
  tabs: { gap: spacing.xs },
  tab: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.md, borderRadius: radius.pill },
  tabOn: { backgroundColor: colors.gold },
  tabText: { color: colors.inkSoft, fontWeight: '700', fontSize: 14 },
  tabTextOn: { color: colors.goldInk },
  options: { flex: 1, minHeight: 0 },
  optionsBody: { gap: spacing.md, paddingBottom: spacing.sm },
  section: { gap: spacing.xs },
  sectionTitle: { color: colors.inkFaint, fontSize: 12, fontWeight: '700', letterSpacing: 0.5 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  tile: { width: 78, borderRadius: radius.md, borderWidth: 2, borderColor: 'transparent', padding: 2, alignItems: 'center' },
  tileOn: { borderColor: colors.gold },
  tileImage: { width: 70, height: 70, borderRadius: radius.sm, overflow: 'hidden', backgroundColor: colors.surface2, justifyContent: 'center' },
  tileImageFill: { width: 70, height: 70 },
  tileText: { color: colors.inkSoft, fontSize: 11, marginTop: 2 },
  swatchRing: { width: 44, height: 44, borderRadius: 22, borderWidth: 2, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  swatchOn: { borderColor: colors.gold },
  swatch: { width: 32, height: 32, borderRadius: 16, borderWidth: 1, borderColor: colors.lineStrong },
  footer: { gap: spacing.xs },
});
