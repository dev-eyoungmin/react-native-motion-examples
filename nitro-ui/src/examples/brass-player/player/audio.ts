// The sound of the comb, two voices:
//   reed  steel: a decaying sine, a weak octave, the short inharmonic "tink" of a reed
//   bar   toy:   a bright short sine with the knock of a mallet
// One pre-rendered WAV per key (assets/sfx), two players each so a key that is plucked again keeps ringing
// underneath (NitroUI: app-webgpu's AudioPlayer instead of expo-audio's).
import { AudioPlayer } from 'app-webgpu';
import { CLICK_LATCH, CLICK_PRESS } from './sfx.gen';

type Pool = { players: AudioPlayer[]; i: number };
export type Voice = 'reed' | 'bar';

let serial = 0;

export class Box {
  private sets = new Map<string[], Pool[]>();
  private wav: string[] = [];
  private clicks: Pool[] = [];
  /** which comb is playing */
  use(_voice: Voice, _freq: number[], wav: string[]) { this.wav = wav; if (this.clicks.length) this.ready(); }
  /** `n` players for one sound (a base64 WAV), each with its own file name */
  private pool(src: string, n: number): Pool {
    const id = serial++;
    return {
      players: Array.from({ length: n }, (_, k) => {
        const a = new AudioPlayer();
        a.load(src, `brass-${id}-${k}.wav`);
        return a;
      }),
      i: 0,
    };
  }
  private ready() { if (!this.sets.has(this.wav)) this.sets.set(this.wav, this.wav.map((r) => this.pool(r, 2))); }
  /** load the players once (call after the first frame is up) */
  load() {
    if (this.clicks.length) return;
    this.clicks = [this.pool(CLICK_PRESS, 2), this.pool(CLICK_LATCH, 2)];
    this.ready();
  }
  /** let every player go (the screen is closing) */
  release() {
    for (const pools of [...this.sets.values(), this.clicks]) for (const p of pools) for (const a of p.players) { try { a.release(); } catch { /* already gone */ } }
    this.sets.clear(); this.clicks = [];
  }
  private fire(p: Pool | undefined, volume: number) {
    if (!p) return;
    const a = p.players[p.i]; p.i = (p.i + 1) % p.players.length;
    try { a.volume = Math.min(1, volume); a.seekTo(0); a.play(); } catch { /* a missed note is not worth a crash */ }
  }
  pluck(i: number, v: number) { this.fire(this.sets.get(this.wav)?.[i], 0.75 * v); }
  click(deep: boolean) { this.fire(this.clicks[deep ? 1 : 0], 0.9); }
}
