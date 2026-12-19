/**
 * The logo's palette (measured from public/logo-approved.png, 19 Dec): the logo's own green #035A4B, its
 * own cream #F4F1E5, and neutrals; the pen stays the logo's gold. Every other colour is the green or a neutral, so the
 * logo, the background and the buttons match. No gradients or decorative shapes.
 */
export const Colors = {
  light: {
    text: '#1E2B27',
    textSecondary: '#5F6B66',
    bgTop: '#F4F1E5',
    bgMid: '#F4F1E5',
    bgBottom: '#F4F1E5',
    background: '#F4F1E5',
    card: '#FFFCF5',
    cardSolid: '#FFFCF5',
    border: '#DDD8C6',
    primary: '#035A4B',
    primaryText: '#FFFFFF',
    primarySoft: '#DCE2D5',
    // Reviews and highlights use the pressed green, not a second hue.
    accent: '#02463A',
    onAccent: '#FFFFFF',
    accentSoft: '#DCE2D5',
    sky: '#5F6B66',
    skySoft: 'rgba(30,43,39,0.06)',
    warning: '#E0A100',
    warningSoft: 'rgba(224,161,0,0.14)',
    danger: '#C0392B',
    dangerSoft: 'rgba(192,57,43,0.10)',
    heroFrom: '#035A4B',
    heroTo: '#035A4B',
    blobA: 'transparent',
    blobB: 'transparent',
    shadow: '#02463A',
    muted: 'rgba(30,43,39,0.06)',
  },
  dark: {
    text: '#E8ECEA',
    textSecondary: '#9AA6A1',
    bgTop: '#121816',
    bgMid: '#121816',
    bgBottom: '#121816',
    background: '#121816',
    card: '#1B2321',
    cardSolid: '#1B2321',
    border: '#2C3633',
    primary: '#3FA884',
    primaryText: '#0B1F19',
    primarySoft: '#1C3530',
    accent: '#2E8A6A',
    onAccent: '#0B1F19',
    accentSoft: '#1C3530',
    sky: '#9AA6A1',
    skySoft: 'rgba(232,236,234,0.06)',
    warning: '#F2C14E',
    warningSoft: 'rgba(242,193,78,0.15)',
    danger: '#E5675A',
    dangerSoft: 'rgba(229,103,90,0.14)',
    heroFrom: '#1C3530',
    heroTo: '#1C3530',
    blobA: 'transparent',
    blobB: 'transparent',
    shadow: '#000000',
    muted: 'rgba(232,236,234,0.06)',
  },
} as const;

export type Palette = { [K in keyof typeof Colors.light]: string };

export const Spacing = {
  one: 4,
  two: 8,
  three: 12,
  four: 16,
  five: 24,
  six: 32,
} as const;

export const Radius = { small: 12, medium: 16, large: 22 } as const;

export const MaxContentWidth = 700;

/** IBM Plex Sans Arabic covers both Arabic and Latin. Each weight is a separate family on native. */
export const Font = {
  regular: 'IBMPlexSansArabic_400Regular',
  medium: 'IBMPlexSansArabic_500Medium',
  semibold: 'IBMPlexSansArabic_600SemiBold',
  bold: 'IBMPlexSansArabic_700Bold',
} as const;
