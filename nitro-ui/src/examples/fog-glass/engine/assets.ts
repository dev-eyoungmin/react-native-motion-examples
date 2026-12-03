// The street photo (CC BY 2.0, see ../assets/photo/SOURCES.md) is shipped as raw RGBA so it can go straight into GPU textures.
import { loadBytes } from '../../../shared/assets';
import type { Photo, Tex } from './engine';
import street from '../assets/photo/street.bin';
import streetB1 from '../assets/photo/street-b1.bin';
import streetB2 from '../assets/photo/street-b2.bin';
import glow from '../assets/photo/glow.bin';
import glowB1 from '../assets/photo/glow-b1.bin';
import glowB2 from '../assets/photo/glow-b2.bin';

const SRC: Record<keyof Photo, [string, number, number]> = {
  street: [street, 900, 2000],
  b1: [streetB1, 450, 1000],
  b2: [streetB2, 225, 500],
  glow: [glow, 450, 1000],
  gb1: [glowB1, 225, 500],
  gb2: [glowB2, 113, 250],
};

export async function loadPhoto(): Promise<Photo> {
  const keys = Object.keys(SRC) as (keyof Photo)[];
  const texs = await Promise.all(keys.map(async (k): Promise<Tex> => { const [mod, w, h] = SRC[k]; return { w, h, data: await loadBytes(mod) }; }));
  return Object.fromEntries(keys.map((k, i) => [k, texs[i]])) as Photo;
}
