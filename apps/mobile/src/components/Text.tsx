import { forwardRef } from 'react';
import { StyleSheet, Text as RNText, TextInput as RNTextInput, type TextInputProps, type TextProps } from 'react-native';
import { fonts } from '../theme';

// Every string in the app goes through these two, so the brand fonts apply in
// one place: Oswald for titles and big numbers (20px up), Manrope for the rest.
function familyFor(style: TextProps['style']) {
  const flat = StyleSheet.flatten(style) ?? {};
  if (flat.fontFamily && flat.fontFamily !== 'System') return flat.fontFamily;
  return (flat.fontSize ?? 14) >= 20 ? fonts.display : fonts.body;
}

export function Text({ style, ...rest }: TextProps) {
  const family = familyFor(style);
  // Oswald's regular weight is not loaded: titles are at least semibold.
  const weight = family && family === fonts.display && !StyleSheet.flatten(style)?.fontWeight ? ('600' as const) : undefined;
  return <RNText {...rest} style={[style, { fontFamily: family }, weight && { fontWeight: weight }]} />;
}

export const TextInput = forwardRef<RNTextInput, TextInputProps>(function TextInput({ style, ...rest }, ref) {
  return <RNTextInput ref={ref} {...rest} style={[style, { fontFamily: fonts.body }]} />;
});
