import { Image, StyleSheet, View } from 'react-native';
import { karabol } from '../assets/karabol';

/**
 * The bar itself, softened at bake time, stretched behind a full-screen surface.
 * The blur lives in the file because react-native-web has no CSS filter for
 * <Image>. The scrim is a flat wash — RN has no gradient without an extra
 * native module — heavy enough that white copy still reads over the lit stage.
 */
export function RoomBackdrop({ scrim = 0.62 }: { scrim?: number }) {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Image source={karabol.heroRoomBlur} style={StyleSheet.absoluteFill} resizeMode="cover" />
      <View style={[styles.scrim, { backgroundColor: `rgba(11,11,14,${scrim})` }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: { ...StyleSheet.absoluteFillObject },
});
