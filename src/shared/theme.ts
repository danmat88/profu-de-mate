export const colors = {
  // Surfaces (crisp cool porcelain canvas so pure-white Tier-1 cards separate sharply)
  canvas: '#F3F2F8',
  canvasWarm: '#ECEAF4',
  canvasDeep: '#E3DEF4',
  paper: '#FFFFFF',
  paperTint: '#F8F7FC',

  // High-contrast ink & text hierarchy
  ink: '#120D2B',
  inkSoft: '#453E66',
  inkMuted: '#686087',

  // Brand Royal Indigo-Violet (matches Profu 3D artwork)
  violet: '#6228F0',
  violetBright: '#8252FF',
  violetDeep: '#3E11AD',
  violetSoft: '#EFEAFF',
  violetShadow: '#260A6B',
  splashRoyal: '#5218D2',

  // Signature Warm Amber-Gold brand accent (matches Profu glasses, tassel, and golden pi)
  lime: '#FFC42E',
  limeBright: '#FFE074',
  limeSoft: '#FFF5D6',
  limeDeep: '#945A00',

  // Expressive & semantic accents
  cyan: '#1CA8BE',
  cyanSoft: '#E6F7FA',
  cyanDeep: '#0D6A7A',
  peach: '#F06A4A',
  peachBright: '#FF947A',
  peachSoft: '#FFF0EB',
  peachDeep: '#A8321B',
  peachShadow: '#731E10',
  berry: '#CE2B68',
  berryDeep: '#881343',
  gold: '#FFB82E',
  goldRich: '#E8920A',
  goldSoft: '#FFF4D2',
  goldDeep: '#8F5600',
  rose: '#E63B5A',
  roseSoft: '#FFE8EE',
  mint: '#14B881',
  mintSoft: '#E7FAF2',
  mintDeep: '#0B7A54',

  // Architectural hairlines, borders & dark studio surfaces
  line: '#E4DFF2',
  borderHairline: '#E8E4F4',
  borderSoft: '#D9D2EC',
  borderDark: 'rgba(182, 162, 255, 0.24)',
  surfaceDark: '#171036',
  surfaceDarkCard: '#21184A',
  shadowTint: 'rgba(20, 12, 56, 0.10)',
  shine: 'rgba(255, 255, 255, 0.55)',
  shineSoft: 'rgba(255, 255, 255, 0.16)',

  // Semantic aliases
  success: '#14B881',
  successSoft: '#E7FAF2',
  warning: '#FFB82E',
  warningSoft: '#FFF4D2',
  danger: '#E63B5A',
  dangerSoft: '#FFE8EE',
  info: '#1CA8BE',
  infoSoft: '#E6F7FA',
} as const;

export const fonts = {
  display: 'Outfit_700Bold',
  displaySemi: 'Outfit_600SemiBold',
  displayRegular: 'Outfit_500Medium',
  body: 'PlusJakartaSans_400Regular',
  bodyBold: 'PlusJakartaSans_600SemiBold',
  bodyMedium: 'PlusJakartaSans_500Medium',
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 28,
} as const;

export const radii = {
  sm: 12,
  md: 16,
  lg: 22,
  xl: 28,
  pill: 999,
} as const;

export const borders = {
  thin: 1,
  regular: 1.25,
  thick: 1.5,
} as const;

export const shadows = {
  sm: 2,
  md: 3,
  lg: 4,
} as const;

export const typography = {
  kicker: { fontFamily: fonts.bodyBold, fontSize: 11, lineHeight: 14, letterSpacing: 0.9 },
  caption: { fontFamily: fonts.bodyMedium, fontSize: 12, lineHeight: 16 },
  body: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20 },
  bodyBold: { fontFamily: fonts.bodyBold, fontSize: 14, lineHeight: 20 },
  cardTitle: { fontFamily: fonts.display, fontSize: 17, lineHeight: 21 },
  sectionTitle: { fontFamily: fonts.display, fontSize: 20, lineHeight: 24 },
  display: { fontFamily: fonts.display, fontSize: 26, lineHeight: 30, letterSpacing: -0.3 },
} as const;

export const layout = {
  gutter: 19,
  gutterNarrow: 15,
  sectionGap: 18,
  radius: 22,
  radiusSmall: 15,
  border: 1.25,
} as const;

export const motion = {
  press: 90,
  fast: 150,
  enter: 220,
  sheet: 240,
  entranceDistance: 18,
  springSpeed: 9,
  springBounce: 7,
} as const;

export const springs = {
  press: { damping: 20, stiffness: 520, mass: 0.7 },
  bouncy: { damping: 14, stiffness: 360, mass: 0.85 },
  snappy: { damping: 22, stiffness: 420, mass: 0.8 },
  gentle: { damping: 20, stiffness: 220, mass: 0.95 },
  pop: { damping: 12, stiffness: 420, mass: 0.75 },
} as const;
