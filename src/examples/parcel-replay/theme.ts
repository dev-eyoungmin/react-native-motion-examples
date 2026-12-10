// Package tracking: a store's order page (Lumen & Loam, made up). Neutrals lean a little toward its green.
export const SHOP = {
  brand: '#1C6B50',
  brandSoft: '#D6E8DF',       // the ring around the current step
  ink: '#18201C',
  text2: '#4B524E',
  muted: '#7A817D',
  faint: '#B6BCB8',
  hair: '#E3E6E3',
  track: '#E3E6E3',
} as const;

// The map: land, water and roads kept quiet so the route is the only strong color.
export const MAPC = {
  water: '#C3DAEA',
  waterLabel: '#5F86A3',
  land: '#F4F2EE',
  urban: '#EAE6DF',
  casing: '#DDD6C9',
  road: '#FFFFFF',
  minor: '#FFFFFF',
  border: '#B9B1A3',
  city: '#3A3A3C',
  town: '#86868B',
  route: '#1C6B50',           // the store's green (SHOP.brand)
  planned: '#9AA4B0',
  halo: '#F4F2EE',
} as const;

export function easeOut(x: number) {
  'worklet';
  return 1 - (1 - x) * (1 - x) * (1 - x);
}
export function easeInOut(x: number) {
  'worklet';
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function clamp01(x: number) {
  'worklet';
  return x < 0 ? 0 : x > 1 ? 1 : x;
}
