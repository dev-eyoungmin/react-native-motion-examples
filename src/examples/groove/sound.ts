// A loop of music for each playlist, played at the speed the record turns (its pitch goes with it), the crackle of the
// groove, and the few sounds the player itself makes (assets/sfx, made by tools/gen-sound.py).
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';

const SIDES = [require('./assets/sfx/side-0.wav'), require('./assets/sfx/side-1.wav'), require('./assets/sfx/side-2.wav')];
const FX = { needle: require('./assets/sfx/needle.wav'), close: require('./assets/sfx/close.wav') };

export class Sound {
  private sides: AudioPlayer[] = []; private crackle: AudioPlayer | null = null; private fx: Partial<Record<keyof typeof FX, AudioPlayer>> = {};
  private at = -1; private rate = -1; private vol = -1; private last = 0;
  load() {
    if (this.crackle) return;
    setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers' }).catch(() => {});
    const loop = (src: number) => { const a = createAudioPlayer(src); a.loop = true; a.shouldCorrectPitch = false; a.volume = 0; return a; };
    this.sides = SIDES.map(loop); this.crackle = loop(require('./assets/sfx/crackle.wav'));
    this.fx = { needle: createAudioPlayer(FX.needle), close: createAudioPlayer(FX.close) };
  }
  release() {
    for (const a of [...this.sides, this.crackle, this.fx.needle, this.fx.close]) { try { a?.remove(); } catch { /* already gone */ } }
    this.sides = []; this.crackle = null; this.fx = {};
  }
  /** every frame: which playlist, how fast the record turns (1: as it should), whether the needle is down */
  follow(list: number, speed: number, down: boolean, now: number) {
    if (!this.crackle) return;
    const s = Math.min(2, Math.abs(speed)), vol = down ? Math.min(1, s * 2.5) : 0, rate = Math.max(0.1, Math.round(s * 25) / 25);
    if (list === this.at && Math.abs(vol - this.vol) < 0.03 && !(vol <= 0.02 && this.vol > 0.02) && (rate === this.rate || now - this.last < 50)) return;
    try {
      const a = this.sides[list];
      if (list !== this.at) { if (this.at >= 0) this.sides[this.at].pause(); this.at = list; this.rate = -1; a.seekTo(0).catch(() => {}); }
      if (vol > 0.02 && !a.playing) { a.play(); this.crackle.play(); this.rate = -1; } else if (vol <= 0.02 && a.playing) { a.pause(); this.crackle.pause(); }
      if (vol > 0.02 && rate !== this.rate) { a.setPlaybackRate(rate); this.crackle.setPlaybackRate(Math.max(0.5, rate)); this.rate = rate; }
      a.volume = vol * 0.8; this.crackle.volume = vol * 0.22; this.vol = vol; this.last = now;
    } catch { /* a missed note is not worth a crash */ }
  }
  /** the app is not in front: nothing is heard, until the next frame says so */
  hush() { try { this.sides[this.at]?.pause(); this.crackle?.pause(); } catch { /* as above */ } this.vol = -1; }
  play(k: keyof typeof FX, volume = 0.7) { const a = this.fx[k]; if (!a) return; try { a.volume = volume; a.seekTo(0); a.play(); } catch { /* as above */ } }
}
