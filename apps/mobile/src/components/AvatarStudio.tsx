import { surface } from '../lib/webStyles';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import type { AvatarChoice, AvatarConfig, AvatarEngine, AvatarView } from '../avatar3d/contract';
import { pickPhoto, saveAvatar } from '../lib/avatar';
import { useReducedMotion } from '../lib/motion';
import { colors, radius, spacing, type } from '../theme';
import { Button } from './Button';
import { Screen } from './Screen';
import { Text } from './Text';
import { useThumbnails } from './useThumbnails';

type Props = {
  load: () => Promise<AvatarEngine>;
  onDone: () => void;
  /** The builder could not load or draw: the caller shows the plain photo step. */
  onUnavailable: () => void;
};

const NONE: AvatarChoice[] = [];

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
  // short phones give the title's room to the options
  const short = useWindowDimensions().height < 700;
  const editing = config !== null;
  // the figure shows from the first screen on, so guests see what they are making
  const staged = engine !== null && busy !== 'suggest';
  const section = engine?.sections.find((x) => x.id === tab) ?? engine?.sections[0];
  const choices = editing && section ? section.choices : NONE;
  const pictureOf = useThumbnails(engine, config, choices);

  useEffect(() => {
    let alive = true;
    load().then(
      (e) => {
        if (!alive) return;
        setEngine(e);
        setTab(e.sections[0]?.id ?? '');
      },
      () => alive && onUnavailable(),
    );
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!engine || !staged || !host.current) return;
    const canvas = document.createElement('canvas');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', editing ? 'Tu avatar. Arrastra para girarlo.' : 'Ejemplo de avatar');
    host.current.appendChild(canvas);
    try {
      view.current = engine.mount(canvas, { reducedMotion });
    } catch {
      canvas.remove();
      onUnavailable();
      return;
    }
    if (config) view.current.update(config);
    return () => {
      view.current?.dispose();
      view.current = null;
      canvas.remove();
    };
  }, [staged, editing, reducedMotion]);

  useEffect(() => {
    if (config) view.current?.update(config);
  }, [config]);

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

  function choose(choice: AvatarChoice, id: string) {
    setConfig((current) => (current ? { ...current, [choice.id]: id } : current));
  }

  if (!engine || busy === 'suggest') {
    return (
      <Screen center>
        <ActivityIndicator color={colors.gold} size="large" />
        <Text style={styles.sub} accessibilityLiveRegion="polite">
          {engine ? 'Armando tu avatar…' : 'Abriendo el camerino…'}
        </Text>
        {!engine && <Button title="Saltar este paso" variant="text" onPress={onDone} />}
      </Screen>
    );
  }

  if (!config) {
    return (
      <Screen>
        <View>
          <Text style={styles.title} accessibilityRole="header" {...surface('title')}>Arma tu rockero</Text>
          <Text style={styles.sub}>Es la cara que sale en la pantalla del bar cuando cantas.</Text>
        </View>
        {notice && <Text style={styles.notice} accessibilityLiveRegion="polite">{notice}</Text>}
        <View ref={host} style={[styles.stage, styles.stageStart]} {...surface('cut')} />
        <View style={styles.actions}>
          <Button title="SACAR UNA SELFIE" onPress={() => void fromPhoto(true)} />
          <Text style={styles.hint}>Armamos uno parecido a ti y lo puedes cambiar.</Text>
          <Button title="USAR UNA FOTO MÍA" variant="ghost" onPress={() => void fromPhoto(false)} />
          <Button title="ARMARLO SIN FOTO" variant="ghost" onPress={() => setConfig(engine.defaultConfig())} />
          <Button title="Saltar este paso" variant="text" onPress={onDone} />
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      {!short && <Text style={styles.title} accessibilityRole="header" {...surface('title')}>Dale tu estilo</Text>}
      {notice && <Text style={styles.notice} accessibilityLiveRegion="polite">{notice}</Text>}
      <View ref={host} style={styles.stage} {...surface('cut')} />

      <View style={styles.tabs} accessibilityRole="tablist">
        {engine.sections.map((x) => (
          <Pressable
            key={x.id}
            onPress={() => setTab(x.id)}
            accessibilityRole="tab"
            aria-selected={x.id === section!.id}
            style={[styles.tab, x.id === section!.id && styles.tabOn]}
          >
            <Text style={[styles.tabText, x.id === section!.id && styles.tabTextOn]}>{x.label}</Text>
          </Pressable>
        ))}
      </View>

      <ScrollView style={styles.choiceScroll} contentContainerStyle={styles.choices}>
        {choices.map((choice) => {
          const chosen = choice.options.find((o) => o.id === config[choice.id]);
          return (
            <View key={choice.id} style={styles.choice}>
              <Text style={styles.heading}>
                {choice.label}
                {choice.show === 'color' && chosen ? <Text style={styles.headingValue}>{`  ${chosen.label}`}</Text> : null}
              </Text>
              <View style={styles.options} accessibilityRole="radiogroup" aria-label={choice.label}>
                {offered(choice, config[choice.id]).map((o) => {
                  const on = o.id === config[choice.id];
                  const picture = pictureOf(config, choice, o.id);
                  return (
                    <Pressable
                      key={o.id}
                      onPress={() => choose(choice, o.id)}
                      accessibilityRole="radio"
                      accessibilityLabel={o.label}
                      aria-checked={on}
                      style={o.swatch ? [styles.dot, on && styles.on] : styles.card}
                    >
                      {o.swatch ? (
                        <View style={[styles.swatch, { backgroundColor: o.swatch }]} />
                      ) : (
                        <>
                          <View style={[styles.thumb, on && styles.on]}>
                            {picture ? <Image source={{ uri: picture }} style={styles.thumbImage} /> : null}
                          </View>
                          <Text style={[styles.cardText, on && styles.cardTextOn]} numberOfLines={1}>{o.label}</Text>
                        </>
                      )}
                    </Pressable>
                  );
                })}
              </View>
            </View>
          );
        })}
      </ScrollView>

      <View style={styles.footer}>
        <Button title="LISTO, ESTE SOY YO" loading={busy === 'save'} onPress={() => void finish(() => view.current?.snapshot() ?? null)} />
        <View style={styles.quietRow}>
          {photo && <Button title="Prefiero mi foto" variant="text" disabled={busy === 'save'} onPress={() => void finish(() => photo)} />}
          <Button title="Saltar este paso" variant="text" disabled={busy === 'save'} onPress={onDone} />
        </View>
      </View>
    </Screen>
  );
}

/** The options to draw: the offered ones, plus whatever a selfie picked outside them. */
function offered(choice: AvatarChoice, current: string) {
  const all = choice.options;
  const at = all.findIndex((o) => o.id === current && o.extra);
  if (at < 0) return all.filter((o) => !o.extra);
  // it takes the place of its nearest neighbour, so the grid keeps its shape and order
  const gap = (i: number) => Math.abs(i - at);
  const out = all.reduce((best, o, i) => (!o.extra && i > 0 && (best < 0 || gap(i) < gap(best)) ? i : best), -1);
  return all.filter((o, i) => i === at || (!o.extra && i !== out));
}

const styles = StyleSheet.create({
  title: { color: colors.ink, fontSize: 24, lineHeight: 28, ...type.heading },
  sub: { color: colors.inkSoft, fontSize: 14, marginTop: spacing.xs },
  notice: { color: colors.gold, fontSize: 13 },
  hint: { color: colors.inkSoft, fontSize: 13, textAlign: 'center', marginTop: -spacing.xs },
  actions: { marginTop: 'auto', gap: spacing.md },
  // Square, and it gives up height first so that short phones still reach the options.
  stage: { alignSelf: 'center', height: '24%', minHeight: 120, maxHeight: 240, aspectRatio: 1, borderRadius: radius.md, backgroundColor: colors.surface2, overflow: 'hidden' },
  stageStart: { height: '32%' },
  tabs: { flexDirection: 'row' },
  tab: { flexGrow: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 3, borderBottomColor: colors.line },
  tabOn: { borderBottomColor: colors.gold },
  tabText: { color: colors.inkSoft, fontSize: 14, fontWeight: '700' },
  tabTextOn: { color: colors.gold },
  choiceScroll: { flex: 1, minHeight: 100 },
  choices: { gap: spacing.lg },
  choice: { gap: spacing.sm },
  heading: { color: colors.ink, fontSize: 14, fontWeight: '700' },
  headingValue: { color: colors.inkSoft, fontWeight: '400' },
  options: { flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing.sm },
  card: { width: '25%', alignItems: 'center', gap: spacing.xs, paddingHorizontal: 3 },
  thumb: { width: '100%', maxWidth: 80, aspectRatio: 1, borderRadius: radius.sm, borderWidth: 2, borderColor: 'transparent', backgroundColor: colors.surface2, overflow: 'hidden' },
  thumbImage: { width: '100%', height: '100%' },
  cardText: { color: colors.inkSoft, fontSize: 12 },
  cardTextOn: { color: colors.gold, fontWeight: '700' },
  dot: { flexGrow: 1, flexBasis: '16%', height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm, borderWidth: 2, borderColor: 'transparent' },
  on: { borderColor: colors.gold },
  swatch: { width: 32, height: 32, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.controlBorder },
  footer: { gap: spacing.xs },
  quietRow: { flexDirection: 'row', justifyContent: 'center', gap: spacing.lg },
});
