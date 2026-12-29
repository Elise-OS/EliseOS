import { createContext, useContext } from 'react';
import {
  Text as NativeText,
  TextInput as NativeTextInput,
  StyleSheet,
  type StyleProp,
  type TextInputProps,
  type TextProps,
  type TextStyle,
} from 'react-native';
import { fontFamily } from '../theme';
import { tidyChildren } from './typography';

/** Titles use the display cut of the font, from this size on. */
const DISPLAY_FROM = 20;
/** Only the largest titles are tightened as much as on the dashboard: smaller words would touch. */
const LARGE_FROM = 34;

type Cut = 'text' | 'display';
/** The cut of the surrounding text, so a bold word inside a title keeps the font of the title. */
const SurroundingCut = createContext<Cut | null>(null);

const isBold = (weight: TextStyle['fontWeight']) =>
  weight === 'bold' || weight === 'semibold' || Number(weight) >= 600;

const familyFor = (cut: Cut, weight: TextStyle['fontWeight']) => {
  if (cut === 'display') return isBold(weight) ? fontFamily.displaySemiBold : fontFamily.display;
  if (isBold(weight)) return fontFamily.textSemiBold;
  return Number(weight) === 500 ? fontFamily.textMedium : fontFamily.text;
};

/** Gives a text style the right font file: a custom font has one file per weight. */
export function withFont(style: StyleProp<TextStyle>, surrounding: Cut | null) {
  const flat = StyleSheet.flatten(style) ?? {};
  const { fontWeight, ...rest } = flat;
  const cut: Cut =
    flat.fontSize === undefined
      ? (surrounding ?? 'text')
      : flat.fontSize >= DISPLAY_FROM
        ? 'display'
        : 'text';
  // A nested text without its own weight or size already inherits the font around it.
  if (surrounding && fontWeight === undefined && flat.fontSize === undefined)
    return { cut, style: flat };
  const tightening =
    cut === 'display' && flat.letterSpacing === undefined && flat.fontSize !== undefined
      ? {
          letterSpacing:
            Math.round(flat.fontSize * (flat.fontSize >= LARGE_FROM ? -2 : -0.75)) / 100,
        }
      : null;
  return {
    cut,
    style: { ...tightening, ...rest, fontFamily: flat.fontFamily ?? familyFor(cut, fontWeight) },
  };
}

export type Text = NativeText;
export function Text({
  style,
  children,
  ...props
}: TextProps & { ref?: React.Ref<NativeText> | undefined }) {
  const surrounding = useContext(SurroundingCut);
  const font = withFont(style, surrounding);
  return (
    <NativeText {...props} style={font.style}>
      <SurroundingCut.Provider value={font.cut}>
        {tidyChildren(children, font.cut === 'display')}
      </SurroundingCut.Provider>
    </NativeText>
  );
}

export type TextInput = NativeTextInput;
export function TextInput({
  style,
  ...props
}: TextInputProps & { ref?: React.Ref<NativeTextInput> | undefined }) {
  return <NativeTextInput {...props} style={withFont(style, null).style} />;
}
