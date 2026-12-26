import { forwardRef } from 'react';
import { StyleSheet, Text as RNText, TextInput as RNTextInput, type TextInputProps, type TextProps } from 'react-native';
import { fonts } from '../theme';

// Every string in the app goes through these two, so the brand fonts apply in
// one place: Baloo 2 for titles and big numbers (20px up), Manrope for the rest.
function familyFor(style: TextProps['style']) {
  const flat = StyleSheet.flatten(style) ?? {};
  if (flat.fontFamily && flat.fontFamily !== 'System') return flat.fontFamily;
  return (flat.fontSize ?? 14) >= 20 ? fonts.display : fonts.body;
}

export function Text({ style, ...rest }: TextProps) {
  return <RNText {...rest} style={[style, { fontFamily: familyFor(style) }]} />;
}

export const TextInput = forwardRef<RNTextInput, TextInputProps>(function TextInput({ style, ...rest }, ref) {
  return <RNTextInput ref={ref} {...rest} style={[style, { fontFamily: fonts.body }]} />;
});
