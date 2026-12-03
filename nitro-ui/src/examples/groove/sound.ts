// A loop of music for each playlist, played at the speed the record turns (its pitch goes with it), the crackle of the
// groove, and the few sounds the player itself makes (assets/sfx, made by tools/gen-sound.py).
// NitroUI: app-webgpu's AudioPlayer instead of expo-audio's (its rate changes speed and pitch together, as
// shouldCorrectPitch = false did); the sounds are imported as base64.
import { AudioPlayer } from 'app-webgpu';
import side0 from './assets/sfx/side-0.wav';
import side1 from './assets/sfx/side-1.wav';
import side2 from './assets/sfx/side-2.wav';
import crackleWav from './assets/sfx/crackle.wav';
import needleWav from './assets/sfx/needle.wav';
import closeWav from './assets/sfx/close.wav';

const SIDES = [side0, side1, side2];
const FX = { needle: needleWav, close: closeWav };

/** a player for one sound (a base64 WAV); `name` names its cached file */
function player(src: string, name: string) { const a = new AudioPlayer(); a.load(src, name); return a; }

export class Sound {
  private sides: AudioPlayer[] = []; private crackle: AudioPlayer | null = null; private fx: Partial<Record<keyof typeof FX, AudioPlayer>> = {};
  private at = -1; private rate = -1; private vol = -1; private last = 0;
  load() {
    if (this.crackle) return;
    const loop = (src: string, name: string) => { const a = player(src, name); a.loop = true; a.volume = 0; return a; };
    this.sides = SIDES.map((s, i) => loop(s, `groove-side-${i}.wav`)); this.crackle = loop(crackleWav, 'groove-crackle.wav');
    this.fx = { needle: player(FX.needle, 'groove-needle.wav'), close: player(FX.close, 'groove-close.wav') };
  }
  release() {
    for (const a of [...this.sides, this.crackle, this.fx.needle, this.fx.close]) { try { a?.release(); } catch { /* already gone */ } }
    this.sides = []; this.crackle = null; this.fx = {};
  }
  /** every frame: which playlist, how fast the record turns (1: as it should), whether the needle is down */
  follow(list: number, speed: number, down: boolean, now: number) {
    if (!this.crackle) return;
    const s = Math.min(2, Math.abs(speed)), vol = down ? Math.min(1, s * 2.5) : 0, rate = Math.max(0.1, Math.round(s * 25) / 25);
    if (list === this.at && Math.abs(vol - this.vol) < 0.03 && !(vol <= 0.02 && this.vol > 0.02) && (rate === this.rate || now - this.last < 50)) return;
    try {
      const a = this.sides[list];
      if (list !== this.at) { if (this.at >= 0) this.sides[this.at].pause(); this.at = list; this.rate = -1; a.seekTo(0); }
      if (vol > 0.02 && !a.playing) { a.play(); this.crackle.play(); this.rate = -1; } else if (vol <= 0.02 && a.playing) { a.pause(); this.crackle.pause(); }
      if (vol > 0.02 && rate !== this.rate) { a.setPlaybackRate(rate); this.crackle.setPlaybackRate(Math.max(0.5, rate)); this.rate = rate; }
      a.volume = vol * 0.8; this.crackle.volume = vol * 0.22; this.vol = vol; this.last = now;
    } catch { /* a missed note is not worth a crash */ }
  }
  /** the app is not in front: nothing is heard, until the next frame says so */
  hush() { try { this.sides[this.at]?.pause(); this.crackle?.pause(); } catch { /* as above */ } this.vol = -1; }
  play(k: keyof typeof FX, volume = 0.7) { const a = this.fx[k]; if (!a) return; try { a.volume = volume; a.seekTo(0); a.play(); } catch { /* as above */ } }
}
