import { Image, StyleSheet, View } from 'react-native';
import { Text } from './Text';
import { colors } from '../theme';

type Props = {
  /** The patron's own photo, as the data URL the phone uploaded. */
  photo?: string | null;
  /** Two letters to paint while there is no photo. */
  label: string;
  accent?: string;
  size?: number;
  style?: object;
};

// The patron's face — not a bar mascot — is the avatar everywhere the app
// announces a name: the photo if they added one, their initials otherwise.
export function AvatarBlock({ photo, label, accent = colors.lime, size = 56, style }: Props) {
  return (
    <View style={[styles.box, { width: size, height: size, borderColor: accent }, style]}>
      {photo ? (
        <Image source={{ uri: photo }} style={styles.image} />
      ) : (
        <Text style={[styles.label, { color: accent, fontSize: Math.round(size * 0.34) }]} numberOfLines={1}>
          {label}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    backgroundColor: colors.surface2,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  image: { width: '100%', height: '100%' },
  label: { fontWeight: '800', letterSpacing: 0.5, textTransform: 'uppercase' },
});
