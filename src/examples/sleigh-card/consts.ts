// Layout of the screen (pt, for the 440 x 956 pt iPhone 18 Pro Max) and of the card (mm, ID-1 85.6 x 54).
// The camera looks down -z at the screen from CAMZ: the z = 0 plane maps 1:1 to screen points, anything nearer
// (z > 0) is larger by CAMZ / (CAMZ - z).
export const D2R = Math.PI / 180;
export const CARD = { x: 24, y: 281, w: 392, h: (392 * 54) / 85.6 };
export const MM = CARD.w / 85.6;                                   // pt per mm on the card
export const CT_W = 2048;                                           // card textures (foil, ink): px
export const CT_H = Math.round((2048 * 54) / 85.6);
export const CPX = CT_W / 85.6;                                     // card texture px per mm
export const SIL_AR = 469.25 / 128;                                 // sleigh silhouette aspect
export const OBJ_W = 46 * MM;                                       // the sleigh on the card: pt
export const OBJ_H = OBJ_W / SIL_AR;
export const HOME = { x: CARD.x + 50.0 * MM, y: CARD.y + 25.5 * MM, rot: -6 * D2R };
export const CAMZ = 1400;
export const OT_W = 2048, OT_H = Math.round(2048 / SIL_AR);         // silhouette mask: px
export const PH_W = 1024, PH_H = Math.round(1024 / SIL_AR);         // inflation grid: px
export const NOSE_R = 0.0105;                                       // the red nose: radius / object width
// inflation profile: thin parts stay round, bodies get flat faces with a rounded bevel (a cast charm, not a balloon)
export const PROF = { P: 7.0, D: 0.12, K: 1.3 };
export const prof = (s: number) => PROF.P * (1 - Math.exp(-s / PROF.P)) + PROF.D * s;
export const GOLD_UI = '#D3B47A';
export const INK_UI = '#F4F2ED';
export const BG = '#0B0B0C';
