// Jeeker design tokens. The single source of truth for mobile, web and admin.
// Rules and rationale: docs/design.md. Tool-facing mirror: DESIGN.md frontmatter.
// Components use the semantic roles in `light` / `dark`, never `palette`.

export const palette = {
  blue: {
    50: '#EEF1FF',
    100: '#DEE4FF',
    200: '#BDC9FF',
    300: '#94A6FF',
    400: '#6B80FF',
    500: '#4A5CFF',
    550: '#3D4EF7',
    600: '#2B3BF5',
    650: '#2432DB',
    700: '#1F2BCC',
    800: '#1A249E',
    900: '#151D75',
    950: '#0B1045',
  },
  neutral: {
    0: '#FFFFFF',
    50: '#F5F6FA',
    100: '#ECEEF4',
    200: '#DDE0EA',
    300: '#C2C7D4',
    400: '#969DB0',
    450: '#8A91A5',
    500: '#6A7186',
    600: '#4B5165',
    700: '#353A4A',
    800: '#1E212C',
    900: '#111319',
    950: '#08090D',
    1000: '#000000',
  },
} as const;

export const light = {
  canvas: '#FFFFFF', // the screen
  surface: '#F5F6FA', // quiet sections, skeletons, hover rows
  elevated: '#FFFFFF', // swipe cards, sheets, menus, toasts
  text: '#08090D',
  textSecondary: '#4B5165',
  textTertiary: '#6A7186', // hints and timestamps, on canvas only
  border: '#ECEEF4', // hairline between rows
  borderStrong: '#DDE0EA', // card and chip outlines
  interactiveBoundary: '#6A7186', // input, checkbox and secondary button outlines
  action: '#2B3BF5',
  actionHover: '#2432DB',
  actionPressed: '#1F2BCC',
  onAction: '#FFFFFF',
  link: '#2B3BF5',
  focus: '#6B80FF', // 2px ring, 2px gap
  selected: '#EEF1FF',
  onSelected: '#1F2BCC',
  success: '#0B7A3C',
  successSurface: '#E7F6ED',
  warning: '#9A5700',
  warningSurface: '#FFF3DE',
  error: '#C92222',
  errorSurface: '#FDECEC',
  errorFill: '#C92222', // destructive button
  clear: 'transparent',
  scrim: 'rgba(8, 9, 13, 0.5)',
  // Continue with Google only. The values are Google's.
  googleFill: '#FFFFFF',
  googleStroke: '#747775',
  googleText: '#1F1F1F',
};

export type Theme = typeof light;

export const dark: Theme = {
  canvas: '#000000',
  surface: '#111319',
  elevated: '#1E212C',
  text: '#F5F6FA',
  textSecondary: '#A9AFBF',
  textTertiary: '#8A91A5',
  border: '#1E212C',
  borderStrong: '#353A4A',
  interactiveBoundary: '#6A7186',
  action: '#4A5CFF',
  actionHover: '#3D4EF7',
  actionPressed: '#2B3BF5',
  onAction: '#FFFFFF',
  link: '#94A6FF',
  focus: '#94A6FF',
  selected: '#0B1045',
  onSelected: '#BDC9FF',
  success: '#3DD68C',
  successSurface: '#06281A',
  warning: '#FFB84D',
  warningSurface: '#2E1D00',
  error: '#FF7A70',
  errorSurface: '#330D0D',
  errorFill: '#D42A2A',
  clear: 'transparent',
  scrim: 'rgba(0, 0, 0, 0.6)',
  googleFill: '#131314',
  googleStroke: '#8E918F',
  googleText: '#E3E3E3',
};

export const themes = { light, dark } as const;

/** Resolves against the browser's active color-scheme. */
export const cssColour = (role: keyof Theme) => `light-dark(${light[role]}, ${dark[role]})`;

export const space = { 1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 8: 32, 10: 40, 12: 48, 16: 64 } as const;

export const radius = {
  none: 0, // list rows, full-width media
  sm: 8, // thumbnails, checkbox
  md: 14, // inputs, toasts, menus
  lg: 20, // swipe cards, profile media, date-picker popover
  xl: 28, // top corners of sheets
  full: 999, // buttons, chips, avatars, day cells
} as const;

export const fontFamily = {
  // Weights 600 and 700 only. A phone finds a weight by its family name: Android 8 and 9 hold one file per name.
  display: 'BricolageGrotesque', // weight 600
  displayBold: 'BricolageGrotesqueBold', // weight 700
  text: undefined, // undefined = the system font on native
  // The two middle families are device fonts, sized to match until the typeface arrives (fonts/fonts.css).
  displayWeb: '"Bricolage Grotesque", "Bricolage Arial", "Bricolage Roboto", system-ui, sans-serif',
  textWeb: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
} as const;

const d = fontFamily.display;
const b = fontFamily.displayBold;
const t = fontFamily.text;

export const type = {
  hero: { fontFamily: b, fontSize: 48, lineHeight: 52, fontWeight: '700', letterSpacing: -1 }, // web welcome at 1024 and wider
  display: { fontFamily: b, fontSize: 34, lineHeight: 38, fontWeight: '700', letterSpacing: -0.5 },
  title1: { fontFamily: b, fontSize: 28, lineHeight: 32, fontWeight: '700', letterSpacing: -0.4 },
  title2: { fontFamily: d, fontSize: 22, lineHeight: 28, fontWeight: '600', letterSpacing: -0.2 },
  title3: { fontFamily: d, fontSize: 18, lineHeight: 24, fontWeight: '600', letterSpacing: 0 },
  bodyLg: { fontFamily: t, fontSize: 16, lineHeight: 24, fontWeight: '400', letterSpacing: 0 },
  body: { fontFamily: t, fontSize: 14, lineHeight: 20, fontWeight: '400', letterSpacing: 0 },
  label: { fontFamily: t, fontSize: 14, lineHeight: 20, fontWeight: '600', letterSpacing: 0 },
  button: { fontFamily: t, fontSize: 16, lineHeight: 20, fontWeight: '600', letterSpacing: 0 },
  caption: { fontFamily: t, fontSize: 12, lineHeight: 16, fontWeight: '400', letterSpacing: 0.1 },
} as const;

export const size = {
  touchMin: 48,
  controlLg: 56, // bottom action bar button, text field
  controlMd: 48, // standard button
  controlSm: 36, // compact button and chip, inside a 48 touch area
  dayCell: 44, // date-picker day
  icon: 24,
  startupMark: 120,
  tabBar: 64,
  screenMargin: 20,
  // web
  navSidebar: 260,
  navRail: 72,
  feedMax: 640,
  contextColumn: 340,
  formMax: 680,
  contentMax: 1240,
} as const;

// Web layout checkpoints. Below `md`: bottom tabs. `md` to `lg`: icon rail. `lg` and up: sidebar plus context column.
export const breakpoint = { md: 640, lg: 1024 } as const;

export const motion = {
  press: 80,
  fast: 150,
  base: 220,
  slow: 320,
  startup: 1280,
  easeIn: [0.2, 0, 0, 1],
  easeOut: [0.4, 0, 1, 1],
  swipeSpring: { stiffness: 180, damping: 18 },
} as const;

// Light mode only. Dark mode uses `elevated` and `borderStrong` instead of shadows.
export const shadow = {
  overlay: '0 8px 24px rgba(8, 9, 13, 0.12)', // sheets, menus, toasts, popovers
  drag: '0 12px 32px rgba(8, 9, 13, 0.16)', // a swipe card while dragged
} as const;
