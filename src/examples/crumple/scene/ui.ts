// The screen, painted by Skia: an inbox whose rows are strips of paper lying on a desk. Two pictures are made of
// it, both in screen pixels:
//   the list   everything but the row that has been picked up (its place shows the desk under it), and one row more
//              than fits below the screen, so that the rows under the gap have something to bring up with them when
//              they close it
//   the strip  the row that has been picked up, alone: the paper TypeGPU crumples
// They are painted only when the rows change; every frame in between is TypeGPU's (src/scene/gpu.ts).
import { AlphaType, ColorType, Skia, TextAlign, type SkCanvas, type SkTypeface } from 'react-native-skia';

export type Mail = { name: string; subject: string; when: string; tint: string };
export const MAILS: Mail[] = [
  { name: 'Design weekly', subject: "Notes from Thursday's review", when: '9:12', tint: '#F5946B' },
  { name: 'Jun Park', subject: 'Re: the build is green again', when: '8:47', tint: '#73B8F5' },
  { name: 'Rail tickets', subject: 'Your trip to Busan on Saturday', when: '8:02', tint: '#8CD19E' },
  { name: 'Hana', subject: 'Photos from the weekend', when: 'Yesterday', tint: '#FACC6B' },
  { name: 'Newsletter', subject: 'Ten things you can skip this week', when: 'Yesterday', tint: '#CC9EF2' },
  { name: 'Bank', subject: 'Your statement is ready', when: 'Tue', tint: '#80CCD6' },
  { name: 'Soo-ah', subject: 'Lunch on Friday?', when: 'Tue', tint: '#F58FA8' },
  { name: 'Library', subject: 'Two books are due soon', when: 'Mon', tint: '#9EB3F5' },
  { name: 'Min-jae', subject: 'Slides for Monday', when: 'Mon', tint: '#BDDB80' },
  { name: 'Pharmacy', subject: 'Your order is ready to collect', when: 'Sun', tint: '#F2B08A' },
  { name: 'Yuna', subject: 'The trail map you asked for', when: 'Sun', tint: '#8AD6C4' },
];
/** the layout, in points: where the rows start, how tall a row is */
export const TOP = 190, ROW = 88;
/** the desk, and the paper of a row */
export const DESK = '#E9E7DF', PAPER = '#FBFAF6';
const INK = '#17191E', SOFT = '#5F6470', DIM = '#8C909B', RULE = '#E4E2DA';

export type Picture = { px: Uint8Array; w: number; h: number };

export class Ui {
  private fonts = Skia.TypefaceFontProvider.Make();
  constructor(face: SkTypeface) { this.fonts.registerFont(face, 'Inter'); }

  private text(c: SkCanvas, s: string, x: number, y: number, size: number, wght: number, color: string, width = 600, align = TextAlign.Left) {
    const p = Skia.ParagraphBuilder.Make({ textAlign: align, maxLines: 1 }, this.fonts)
      .pushStyle({ color: Skia.Color(color), fontFamilies: ['Inter'], fontSize: size, fontVariations: [{ axis: 'wght', value: wght }] })
      .addText(s).build();
    p.layout(width);
    p.paint(c, x, y);
  }
  /** a row: its paper and what is written on it, its top at y, the screen w wide */
  private row(c: SkCanvas, m: Mail, y: number, w: number) {
    const p = Skia.Paint(); p.setAntiAlias(true);
    p.setColor(Skia.Color(PAPER)); c.drawRect(Skia.XYWHRect(0, y, w, ROW), p);
    p.setColor(Skia.Color(m.tint)); c.drawCircle(51, y + 44, 23, p);
    this.text(c, m.name[0], 51 - 30, y + 44 - 12.5, 19, 650, INK, 60, TextAlign.Center);
    this.text(c, m.name, 92, y + 22, 17, 620, INK);
    this.text(c, m.subject, 92, y + 47, 15, 450, SOFT);
    this.text(c, m.when, w - 28 - 120, y + 26, 13, 500, DIM, 120, TextAlign.Right);
  }
  private read(s: ReturnType<typeof Skia.Surface.MakeRaster>, w: number, h: number): Picture {
    s!.flush();
    const px = s!.getCanvas().readPixels(0, 0, { width: w, height: h, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Premul }) as Uint8Array | null;
    if (!px) throw new Error('Skia readPixels failed');
    return { px, w, h };
  }

  /** the list, the screen w x h points at pr pixels a point; row `gone` is left out, the desk showing in its place
   *  (-1: none) */
  list(mails: Mail[], gone: number, w: number, h: number, pr: number): Picture {
    const pw = Math.round(w * pr), ph = Math.round((h + ROW) * pr);
    const s = Skia.Surface.MakeRaster(pw, ph);
    if (!s) throw new Error('Skia raster surface unavailable');
    const c = s.getCanvas();
    c.clear(Skia.Color(DESK));
    c.scale(pr, pr);
    this.text(c, 'Inbox', 28, 88, 34, 720, INK);
    this.text(c, `${mails.length + 1} unread`, 30, 136, 15, 500, SOFT);
    const rule = Skia.Paint(); rule.setColor(Skia.Color(RULE)); rule.setStrokeWidth(1 / pr);
    const dark = Skia.Paint();
    for (let k = 0; TOP + k * ROW < h + ROW; k++) {
      const y = TOP + k * ROW;
      if (k !== gone) { this.row(c, mails[k % mails.length], y, w); c.drawLine(92, y + ROW - 0.5 / pr, w, y + ROW - 0.5 / pr, rule); }
      else for (let i = 0; i < 7; i++) {                                 // the paper above it stands a little proud of the desk
        dark.setColor(Skia.Color(`rgba(40, 36, 24, ${(0.085 * (1 - i / 7) ** 2).toFixed(4)})`));
        c.drawRect(Skia.XYWHRect(0, y + i, w, 1), dark);
      }
    }
    return this.read(s, pw, ph);
  }
  /** a row on its own: w x ROW points of paper */
  strip(m: Mail, w: number, pr: number): Picture {
    const pw = Math.round(w * pr), ph = Math.round(ROW * pr);
    const s = Skia.Surface.MakeRaster(pw, ph);
    if (!s) throw new Error('Skia raster surface unavailable');
    const c = s.getCanvas();
    c.clear(Skia.Color(PAPER));
    c.scale(pr, pr);
    this.row(c, m, 0, w);
    return this.read(s, pw, ph);
  }
}
