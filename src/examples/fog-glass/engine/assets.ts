// The street photo (CC BY 2.0, see ../assets/photo/SOURCES.md) is shipped as raw RGBA so it can go straight into GPU textures.
import { loadBytes } from '../../../shared/assets';
import type { Photo, Tex } from './engine';

const SRC: Record<keyof Photo, [number, number, number]> = {
  street: [require('../assets/photo/street.bin'), 900, 2000],
  b1: [require('../assets/photo/street-b1.bin'), 450, 1000],
  b2: [require('../assets/photo/street-b2.bin'), 225, 500],
  glow: [require('../assets/photo/glow.bin'), 450, 1000],
  gb1: [require('../assets/photo/glow-b1.bin'), 225, 500],
  gb2: [require('../assets/photo/glow-b2.bin'), 113, 250],
};

export async function loadPhoto(): Promise<Photo> {
  const keys = Object.keys(SRC) as (keyof Photo)[];
  const texs = await Promise.all(keys.map(async (k): Promise<Tex> => { const [mod, w, h] = SRC[k]; return { w, h, data: await loadBytes(mod) }; }));
  return Object.fromEntries(keys.map((k, i) => [k, texs[i]])) as Photo;
}
