import { surface } from '../lib/webStyles';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import type { AvatarCategory, AvatarConfig, AvatarEngine, AvatarView } from '../avatar3d/contract';
import { pickPhoto, saveAvatar } from '../lib/avatar';
import { useReducedMotion } from '../lib/motion';
import { colors, radius, spacing, type } from '../theme';
import { Button } from './Button';
import { Screen } from './Screen';
import { Text } from './Text';

type Props = {
  load: () => Promise<AvatarEngine>;
  onDone: () => void;
  /** The builder could not load or draw: the caller shows the plain photo step. */
  onUnavailable: () => void;
};

// Sign-up's face step: a selfie (or nothing) -> a suggested rocker -> the guest's own changes.
export function AvatarStudio({ load, onDone, onUnavailable }: Props) {
  const [engine, setEngine] = useState<AvatarEngine | null>(null);
  const [config, setConfig] = useState<AvatarConfig | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [tab, setTab] = useState('');
  const [busy, setBusy] = useState<null | 'suggest' | 'save'>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const view = useRef<AvatarView | null>(null);
  const host = useRef<any>(null);
  const reducedMotion = useReducedMotion();
  const editing = config !== null;

  useEffect(() => {
    let alive = true;
    load().then(
      (e) => {
        if (!alive) return;
        setEngine(e);
        setTab(e.categories[0]?.id ?? '');
      },
      () => alive && onUnavailable(),
    );
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!engine || !editing || !host.current) return;
    const canvas = document.createElement('canvas');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'Vista de tu avatar');
    host.current.appendChild(canvas);
    try {
      view.current = engine.mount(canvas, { reducedMotion });
    } catch {
      canvas.remove();
      onUnavailable();
      return;
    }
    return () => {
      view.current?.dispose();
      view.current = null;
      canvas.remove();
    };
  }, [engine, editing, reducedMotion]);

  useEffect(() => {
    if (config) view.current?.update(config);
  }, [config, reducedMotion]);

  async function fromPhoto(selfie: boolean) {
    if (!engine) return;
    setNotice(null);
    let next: string | null = null;
    try {
      next = await pickPhoto({ selfie });
      if (!next) return;
      setPhoto(next);
      setBusy('suggest');
      setConfig(await engine.suggest(next));
    } catch {
      if (next) {
        setConfig(engine.defaultConfig());
        setNotice('No pudimos leer la foto. Arma tu avatar a tu gusto.');
      } else {
        setNotice('Esa foto no se pudo preparar. Prueba con otra.');
      }
    } finally {
      setBusy(null);
    }
  }

  async function finish(picture: () => string | null) {
    setBusy('save');
    // As with the photo: a picture that fails to upload never holds anyone at the door.
    try {
      const data = picture();
      if (data) await saveAvatar(data);
    } catch {
      // The board keeps the initials and Perfil offers the picture again.
    }
    onDone();
  }

  function choose(category: AvatarCategory, id: string) {
    setConfig((current) => {
      if (!current) return current;
      if (!category.multi) return { ...current, [category.id]: id };
      const chosen = ([] as string[]).concat(current[category.id] ?? []);
      const next = chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id];
      return { ...current, [category.id]: next };
    });
  }

  if (!engine || busy === 'suggest') {
    return (
      <Screen center>
        <ActivityIndicator color={colors.gold} size="large" />
        <Text style={styles.sub} accessibilityLiveRegion="polite">
          {engine ? 'Armando tu avatar…' : 'Abriendo el camerino…'}
        </Text>
        {!engine && <Button title="Ahora no" variant="text" onPress={onDone} />}
      </Screen>
    );
  }

  if (!config) {
    return (
      <Screen>
        <View>
          <Text style={styles.title} accessibilityRole="header" {...surface('title')}>Arma tu rockero</Text>
          <Text style={styles.sub}>Con una selfie te sugerimos uno. Después cambias lo que quieras.</Text>
        </View>
        {notice && <Text style={styles.notice} accessibilityLiveRegion="polite">{notice}</Text>}
        <View style={styles.actions}>
          <Button title="SACAR UNA SELFIE" onPress={() => void fromPhoto(true)} />
          <Button title="ELEGIR UNA FOTO" variant="ghost" onPress={() => void fromPhoto(false)} />
          <Button title="ARMARLO DESDE CERO" variant="ghost" onPress={() => setConfig(engine.defaultConfig())} />
          <Button title="Ahora no" variant="text" onPress={onDone} />
        </View>
      </Screen>
    );
  }

  const category = engine.categories.find((c) => c.id === tab) ?? engine.categories[0];
  const chosen = ([] as string[]).concat(config[category.id] ?? []);

  return (
    <Screen>
      <Text style={styles.title} accessibilityRole="header" {...surface('title')}>Dale tu estilo</Text>
      {notice && <Text style={styles.notice} accessibilityLiveRegion="polite">{notice}</Text>}
      <View ref={host} style={styles.stage} {...surface('cut')} />

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tabs} accessibilityRole="tablist">
        {engine.categories.map((c) => (
          <Pressable
            key={c.id}
            onPress={() => setTab(c.id)}
            accessibilityRole="tab"
            aria-selected={c.id === category.id}
            style={[styles.tab, c.id === category.id && styles.tabOn]}
          >
            <Text style={[styles.tabText, c.id === category.id && styles.tabTextOn]}>{c.label}</Text>
          </Pressable>
        ))}
      </ScrollView>

      <ScrollView style={styles.optionScroll} contentContainerStyle={styles.options}>
        {category.options.map((o) => {
          const on = chosen.includes(o.id);
          return (
            <Pressable
              key={o.id}
              onPress={() => choose(category, o.id)}
              accessibilityRole={category.multi ? 'checkbox' : 'radio'}
              aria-checked={on}
              style={[styles.option, on && styles.optionOn]}
            >
              {o.swatch ? <View style={[styles.swatch, { backgroundColor: o.swatch }]} /> : null}
              <Text style={styles.optionText}>{on ? `✓ ${o.label}` : o.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <View style={styles.actions}>
        <Button title="GUARDAR Y SEGUIR" loading={busy === 'save'} onPress={() => void finish(() => view.current?.snapshot() ?? null)} />
        <View style={styles.quietRow}>
          {photo && <Button title="Usar mi foto" variant="text" disabled={busy === 'save'} onPress={() => void finish(() => photo)} />}
          <Button title="Ahora no" variant="text" disabled={busy === 'save'} onPress={onDone} />
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { color: colors.ink, fontSize: 24, lineHeight: 28, ...type.heading },
  sub: { color: colors.inkSoft, fontSize: 14, marginTop: spacing.xs },
  notice: { color: colors.gold, fontSize: 13 },
  actions: { marginTop: 'auto', gap: spacing.md },
  // Square, and narrow enough that short phones still reach the options.
  stage: { alignSelf: 'center', width: '64%', maxWidth: 260, aspectRatio: 1, borderRadius: radius.md, backgroundColor: colors.surface2, overflow: 'hidden' },
  tabs: { flexGrow: 0, flexShrink: 0 },
  tab: { minHeight: 44, minWidth: 44, justifyContent: 'center', paddingHorizontal: spacing.md, borderBottomWidth: 3, borderBottomColor: 'transparent' },
  tabOn: { borderBottomColor: colors.gold },
  tabText: { color: colors.inkFaint, fontSize: 14, fontWeight: '700' },
  tabTextOn: { color: colors.ink },
  optionScroll: { flex: 1, minHeight: 100 },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  option: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.controlBorder, backgroundColor: colors.surface2 },
  optionOn: { borderColor: colors.gold, borderWidth: 2 },
  optionText: { color: colors.ink, fontSize: 14 },
  swatch: { width: 20, height: 20, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.controlBorder },
  quietRow: { flexDirection: 'row', justifyContent: 'center', gap: spacing.lg },
});
