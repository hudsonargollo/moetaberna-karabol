import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Image, StyleSheet, View, type ImageSourcePropType } from 'react-native';
import { useReducedMotion } from '../lib/motion';
import { ThreeStageWave } from './ThreeStageWave';

type Props = {
  source: ImageSourcePropType;
  /** width ÷ height of the cutout. */
  aspect: number;
};

// The art is 830px tall: past this it turns soft.
const MAX_HEIGHT = 500;

/**
 * The owners, as big as the space left under the content allows. They sway from
 * the feet, so they stay standing on the floor instead of floating.
 */
export function CoupleStage({ source, aspect }: Props) {
  const [box, setBox] = useState({ w: 0, h: 0 });
  const sway = useRef(new Animated.Value(0)).current;
  const enter = useRef(new Animated.Value(0)).current;
  const reduced = useReducedMotion();

  useEffect(() => {
    if (reduced) {
      sway.setValue(0);
      enter.setValue(1);
      return;
    }
    const ease = Easing.inOut(Easing.sin);
    const to = (toValue: number, duration: number) =>
      Animated.timing(sway, { toValue, duration, easing: ease, useNativeDriver: true });
    const loop = Animated.loop(Animated.sequence([to(1, 1300), to(-1, 2600), to(0, 1300)]));
    const arrive = Animated.timing(enter, { toValue: 1, duration: 500, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    arrive.start();
    loop.start();
    return () => {
      arrive.stop();
      loop.stop();
    };
  }, [sway, enter, reduced]);

  const height = Math.max(0, Math.min(box.h - 12, MAX_HEIGHT, (box.w * 0.92) / aspect));

  return (
    <View
      style={styles.stage}
      pointerEvents="none"
      onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
    >
      <ThreeStageWave />
      {height > 0 && (
        <Animated.View
          style={{
            width: Math.round(height * aspect),
            height,
            marginBottom: 10,
            opacity: enter,
            transformOrigin: 'bottom',
            transform: [
              { translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) },
              { rotate: sway.interpolate({ inputRange: [-1, 1], outputRange: ['-0.9deg', '0.9deg'] }) },
            ],
          }}
        >
          <Image source={source} style={styles.image} resizeMode="contain" accessibilityLabel="Los anfitriones de Moe Taberna" />
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  // Absolute children keep the measured height independent of the cutout's size.
  stage: { flexGrow: 1, flexShrink: 0, flexBasis: 290, alignItems: 'center', justifyContent: 'flex-end', overflow: 'hidden' },
  image: { width: '100%', height: '100%' },
});
