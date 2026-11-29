// What is written on the vinyl and on the labels, painted by Skia once: the names of a playlist's tracks, a row each
// (the strips of the list wear them, and the bands of the record), and the label in the middle.
import { AlphaType, ColorType, PaintStyle, Skia, TextAlign, type SkCanvas, type SkTypeface } from 'react-native-skia';
import { NT, mmss, type Playlist } from './music';

export const MIPS = 4, ROW = 128, LABEL = 384;
export type Picture = { px: Uint8Array<ArrayBuffer>; w: number; h: number };

export class Faces {
  private fonts = Skia.TypefaceFontProvider.Make();
  /** the names' picture is this wide: a row of it is as wide for its height as a row of the list */
  readonly width: number;
  constructor(face: SkTypeface, rowW: number, rowH: number) { this.fonts.registerFont(face, 'Inter'); this.width = Math.round(((ROW * rowW) / rowH) / 8) * 8; }

  private text(c: SkCanvas, s: string, x: number, y: number, size: number, wght: number, color: string, width: number, align: TextAlign) {
    const p = Skia.ParagraphBuilder.Make({ textAlign: align, maxLines: 1 }, this.fonts)
      .pushStyle({ color: Skia.Color(color), fontFamilies: ['Inter'], fontSize: size, fontVariations: [{ axis: 'wght', value: wght }, { axis: 'opsz', value: 28 }] }).addText(s).build();
    p.layout(width); p.paint(c, x, y - p.getHeight() / 2);
  }
  private picture(w: number, h: number, scale: number, paint: (c: SkCanvas) => void): Picture {
    const s = Skia.Surface.MakeRaster(w, h);
    if (!s) throw new Error('Skia raster surface unavailable');
    const c = s.getCanvas();
    c.scale(scale, scale); paint(c); s.flush();
    const px = c.readPixels(0, 0, { width: w, height: h, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Premul }) as Uint8Array<ArrayBuffer> | null;
    if (!px) throw new Error('Skia readPixels failed');
    return { px, w, h };
  }
  /** the tracks of a playlist, white on nothing */
  names(l: Playlist, mip: number): Picture {
    const w = this.width;
    return this.picture(w >> mip, (ROW * NT) >> mip, 1 / (1 << mip), (c) => l.tracks.forEach((t, i) => {
      const y = i * ROW + ROW / 2;
      this.text(c, String(i + 1), 38, y, 47, 700, '#fff', 80, TextAlign.Left);
      this.text(c, t.name, 100, y, 47, 700, '#fff', w - 260, TextAlign.Left);
      this.text(c, mmss(t.secs), w - 238, y, 40, 500, '#fff', 200, TextAlign.Right);
    }));
  }
  label(l: Playlist, mip: number): Picture {
    const r = LABEL / 2;
    return this.picture(LABEL >> mip, LABEL >> mip, 1 / (1 << mip), (c) => {
      const p = Skia.Paint(); p.setAntiAlias(true); p.setColor(Skia.Color(l.label)); c.drawRect(Skia.XYWHRect(0, 0, LABEL, LABEL), p);
      p.setStyle(PaintStyle.Stroke); p.setStrokeWidth(3.4); p.setColor(Skia.Color(l.print)); p.setAlphaf(0.6); c.drawCircle(r, r, r * 0.92, p);
      this.text(c, l.name.join(' '), 0, r - r * 0.43, r * 0.24, 700, l.print, LABEL, TextAlign.Center);
      this.text(c, 'side A', 0, r + r * 0.46, r * 0.2, 600, l.print, LABEL, TextAlign.Center);
    });
  }
}
