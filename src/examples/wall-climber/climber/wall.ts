// The wall, drawn by Skia once: glazed subway tiles. The result lives in a WebGPU texture that the TypeGPU jelly shader
// samples, for the wall itself and for what it sees refracted through the jelly. The sticky prints the jelly men leave
// are drawn over it by TypeGPU (prints.ts), each once: painting the whole wall again while they faded was the slowest
// thing this screen did, and on Android much the slowest.
//
// iOS / Android (Skia on Graphite): Skia and WebGPU share one Dawn device (importDevice(Skia.getNativeDevice())), and
// Skia draws straight into the WebGPU texture (Skia.Surface.MakeFromGPUTexture) — no copy, no readback.
// Web (Skia on CanvasKit, a different GPU context): Skia draws into a raster surface and the pixels are uploaded with
// queue.writeTexture.
import { AlphaType, BlendMode, ColorType, Skia, TileMode, type SkCanvas } from 'react-native-skia';

const rgba = (r: number, g: number, b: number, a = 1) => Skia.Color(`rgba(${Math.round(Math.min(1, r) * 255)}, ${Math.round(Math.min(1, g) * 255)}, ${Math.round(Math.min(1, b) * 255)}, ${a})`);

export class Wall {
  readonly texture: GPUTexture;

  /** W, H: design size (what the sim and the shader use); pw, ph: texture pixels. Painted once */
  constructor(device: GPUDevice, private W: number, private H: number, private pw: number, private ph: number, native: boolean) {
    const usage = GPUTextureUsage.TEXTURE_BINDING | (native ? GPUTextureUsage.RENDER_ATTACHMENT : GPUTextureUsage.COPY_DST);
    this.texture = device.createTexture({ size: [pw, ph], format: 'rgba8unorm', usage });
    const surface = native ? Skia.Surface.MakeFromGPUTexture(this.texture as unknown as { nativePointer: bigint }) : Skia.Surface.MakeRaster(pw, ph);
    if (!surface) throw new Error('Skia surface unavailable');
    this.drawTiles(surface.getCanvas());
    surface.flush();
    if (!native) {
      const img = surface.makeImageSnapshot();
      const px = img.readPixels(0, 0, { width: pw, height: ph, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Premul });
      if (px) device.queue.writeTexture({ texture: this.texture }, px as Uint8Array<ArrayBuffer>, { bytesPerRow: pw * 4 }, [pw, ph]);
      img.dispose();
    }
    surface.dispose();
  }

  // ---------------------------------------------------------------- tiles
  private drawTiles(c: SkCanvas) {
    const { W, H } = this, tw = 216, th = 72, gap = 2.6;
    c.save();
    c.scale(this.pw / W, this.ph / H);
    const paint = Skia.Paint();
    paint.setAntiAlias(true);
    paint.setColor(rgba(0.74, 0.72, 0.68));
    c.drawRect(Skia.XYWHRect(0, 0, W, H), paint);
    for (let row = 0; row * th < H + th; row++) {
      const odd = row % 2;
      for (let col = -1; col * tw < W + tw; col++) {
        const x = col * tw - odd * tw * 0.5, y = row * th;
        const cx = Math.floor((x + odd * tw * 0.5) / tw);
        const v = 0.985 + 0.03 * (((Math.sin(cx * 127.1 + row * 311.7) * 43758.5453) % 1 + 1) % 1);
        const base = [0.955 * v, 0.952 * v, 0.94 * v];
        const r = Skia.XYWHRect(x + gap / 2, y + gap / 2, tw - gap, th - gap);
        // glaze: bright top bevel, darker bottom bevel, flat middle
        paint.setShader(Skia.Shader.MakeLinearGradient(
          { x: 0, y: y }, { x: 0, y: y + th },
          [rgba(base[0] + 0.05, base[1] + 0.05, base[2] + 0.05), rgba(base[0], base[1], base[2]), rgba(base[0], base[1], base[2]), rgba(base[0] - 0.035, base[1] - 0.035, base[2] - 0.03)],
          [0, 0.2, 0.78, 1], TileMode.Clamp));
        c.drawRRect(Skia.RRectXY(r, 4, 4), paint);
        // a soft diagonal sheen across the glaze
        paint.setShader(Skia.Shader.MakeLinearGradient(
          { x: x + tw * 0.15, y }, { x: x + tw * 0.55, y: y + th },
          [rgba(1, 1, 1, 0), rgba(1, 1, 1, 0.16), rgba(1, 1, 1, 0)], [0.2, 0.5, 0.8], TileMode.Clamp));
        c.drawRRect(Skia.RRectXY(r, 4, 4), paint);
      }
    }
    // light falls off down and to the right
    paint.setShader(Skia.Shader.MakeLinearGradient({ x: 0, y: 0 }, { x: W * 0.35, y: H }, [rgba(1, 1, 1), rgba(0.89, 0.89, 0.89)], null, TileMode.Clamp));
    paint.setBlendMode(BlendMode.Multiply);
    c.drawRect(Skia.XYWHRect(0, 0, W, H), paint);
    c.restore();
  }
}
