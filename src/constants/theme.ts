/**
 * Calm, focused palette. A deep teal for actions, a warm amber for reviews and
 * highlights, and a warm cream canvas matching the logo (no plain white) so the cards and the text to learn
 * carry the screen. Cards are solid (not see-through) so text always reads well.
 */
export const Colors = {
  light: {
    text: '#0F2420',
    textSecondary: '#5A6D69',
    bgTop: '#FCF7EA',
    bgMid: '#F9F4E8',
    bgBottom: '#F5EFE0',
    background: '#F9F4E8',
    card: '#FFFCF5',
    cardSolid: '#FFFCF5',
    border: 'rgba(15,36,32,0.08)',
    primary: '#0E7A65',
    primaryText: '#F2FBF8',
    primarySoft: 'rgba(14,122,101,0.10)',
    accent: '#E07A1F',
    accentSoft: 'rgba(224,122,31,0.12)',
    onAccent: '#0F2420',
    sky: '#2C67A6',
    skySoft: 'rgba(44,103,166,0.10)',
    warning: '#A15F08',
    warningSoft: 'rgba(224,150,40,0.15)',
    danger: '#BA3A2E',
    dangerSoft: 'rgba(186,58,46,0.10)',
    heroFrom: '#0C7F68',
    heroTo: '#1F4F8C',
    blobA: 'rgba(14,122,101,0.06)',
    blobB: 'rgba(224,122,31,0.08)',
    shadow: '#0B2E27',
    muted: 'rgba(15,36,32,0.06)',
  },
  dark: {
    text: '#EAF3F0',
    textSecondary: '#98ADA8',
    bgTop: '#0C211D',
    bgMid: '#0D171A',
    bgBottom: '#141621',
    background: '#0D171A',
    card: '#152227',
    cardSolid: '#1A2A30',
    border: 'rgba(255,255,255,0.07)',
    primary: '#4CC7AD',
    primaryText: '#04201A',
    primarySoft: 'rgba(76,199,173,0.14)',
    accent: '#F4AD62',
    accentSoft: 'rgba(244,173,98,0.14)',
    onAccent: '#04201A',
    sky: '#80B4E8',
    skySoft: 'rgba(128,180,232,0.13)',
    warning: '#F0A43A',
    warningSoft: 'rgba(240,164,58,0.15)',
    danger: '#F07A6B',
    dangerSoft: 'rgba(240,122,107,0.14)',
    heroFrom: '#0F6652',
    heroTo: '#22457A',
    blobA: 'rgba(76,199,173,0.08)',
    blobB: 'rgba(244,173,98,0.06)',
    shadow: '#000000',
    muted: 'rgba(255,255,255,0.06)',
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

export const Radius = { small: 14, medium: 18, large: 26 } as const;

export const MaxContentWidth = 700;

/** IBM Plex Sans Arabic covers both Arabic and Latin. Each weight is a separate family on native. */
export const Font = {
  regular: 'IBMPlexSansArabic_400Regular',
  medium: 'IBMPlexSansArabic_500Medium',
  semibold: 'IBMPlexSansArabic_600SemiBold',
  bold: 'IBMPlexSansArabic_700Bold',
} as const;
