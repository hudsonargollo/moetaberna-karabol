import { useEffect, useRef, type ReactNode } from 'react';
import { Animated, Easing } from 'react-native';
import { motion } from '@karaokebo/shared';
import { useReducedMotion } from '../lib/motion';

/**
 * A row of the live list: it slides in when someone joins, and when the order
 * changes it travels from its old place to the new one instead of jumping.
 */
export function QueueRowMotion({ index, children }: { index: number; children: ReactNode }) {
  const reduced = useReducedMotion();
  const enter = useRef(new Animated.Value(0)).current;
  const offset = useRef(new Animated.Value(0)).current;
  const height = useRef(0);
  const previous = useRef(index);

  useEffect(() => {
    Animated.timing(enter, {
      toValue: 1,
      duration: reduced ? motion.duration.fast : motion.duration.slow,
      easing: Easing.bezier(...motion.easing.enter),
      useNativeDriver: true,
    }).start();
  }, [enter, reduced]);

  useEffect(() => {
    const moved = previous.current - index;
    previous.current = index;
    if (!moved || reduced || !height.current) return;
    offset.setValue(moved * height.current);
    Animated.spring(offset, {
      toValue: 0,
      stiffness: motion.reorder.stiffness,
      damping: motion.reorder.damping,
      mass: 1,
      useNativeDriver: true,
    }).start();
  }, [index, offset, reduced]);

  const slide = enter.interpolate({ inputRange: [0, 1], outputRange: [reduced ? 0 : 16, 0] });
  return (
    <Animated.View
      onLayout={(e) => (height.current = e.nativeEvent.layout.height)}
      style={{ opacity: enter, transform: [{ translateY: Animated.add(slide, offset) }] }}
    >
      {children}
    </Animated.View>
  );
}
