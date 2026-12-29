import { Platform, type ViewStyle } from 'react-native';

/**
 * The look of Élise OS, shared with the web dashboard (apps/dashboard/src/theme.css).
 *
 * Rules of the house
 * - A cool morning ground, one white sheet on top of it, navy ink. Nothing is tinted for decoration.
 * - Amber means « à surveiller » and nothing else; green means all is well; red means act now.
 * - Blocks are separated by space and by one hairline, not by a box inside another box.
 * - No text under 13 px, no uppercase labels.
 */
export const colors = {
  ground: '#edf2f6',
  surface: '#ffffff',
  fill: '#f4f7f9',
  fill2: '#e8eef3',
  night: '#07182b',

  line: '#dfe6ec',
  lineStrong: '#bccad6',

  ink: '#0b2540',
  ink2: '#3a5066',
  ink3: '#566b7f',
  ink4: '#8a9dae',
  onDark: '#ffffff',
  onDarkSoft: '#c9d8e5',

  navy: '#0f3459',
  navyPressed: '#0a2745',
  blue: '#1e6199',
  blueSoft: '#e9f1f8',
  blueLine: '#bfd6e8',

  ok: '#1d704e',
  okMid: '#35976c',
  okSoft: '#e8f4ee',
  okLine: '#b9dccb',

  warn: '#8a4f07',
  amber: '#e8963c',
  warnSoft: '#fdf3e3',
  warnLine: '#f1d3a4',

  alert: '#ae3320',
  alertSoft: '#fcedea',
  alertLine: '#efc2b8',

  /** Behind a dialog or a sheet. */
  scrim: 'rgba(7, 24, 43, 0.44)',
} as const;

/** One corner per kind of thing: chips, fields and buttons, cards, sheets. */
export const radius = { s: 8, m: 10, control: 12, card: 16, sheet: 24, pill: 999 } as const;

/** The font files loaded in app/_layout.tsx, one family per weight as React Native expects. */
export const fontFamily = {
  text: 'MadeforText',
  textMedium: 'MadeforTextMedium',
  textSemiBold: 'MadeforTextSemiBold',
  display: 'MadeforDisplay',
  displaySemiBold: 'MadeforDisplaySemiBold',
  mono: Platform.select({ ios: 'Menlo', default: 'monospace' }),
} as const;

/** Only what really floats has a shadow. */
export const shadows = {
  card: {
    shadowColor: colors.ink,
    shadowOpacity: 0.05,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 1,
  },
  floating: {
    shadowColor: colors.ink,
    shadowOpacity: 0.14,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 10 },
    elevation: 8,
  },
} satisfies Record<string, ViewStyle>;
