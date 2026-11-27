// The sound of the comb, two voices:
//   reed  steel: a decaying sine, a weak octave, the short inharmonic "tink" of a reed
//   bar   toy:   a bright short sine with the knock of a mallet
// One pre-rendered WAV per key (assets/sfx), two players each so a key that is plucked again keeps ringing
// underneath (expo-audio).
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { CLICK_LATCH, CLICK_PRESS } from './sfx.gen';

type Pool = { players: AudioPlayer[]; i: number };
export type Voice = 'reed' | 'bar';

export class Box {
  private sets = new Map<number[], Pool[]>();
  private wav: number[] = [];
  private clicks: Pool[] = [];
  /** which comb is playing */
  use(_voice: Voice, _freq: number[], wav: number[]) { this.wav = wav; if (this.clicks.length) this.ready(); }
  private pool(src: number, n: number): Pool { return { players: Array.from({ length: n }, () => createAudioPlayer(src)), i: 0 }; }
  private ready() { if (!this.sets.has(this.wav)) this.sets.set(this.wav, this.wav.map((r) => this.pool(r, 2))); }
  /** load the players once (call after the first frame is up) */
  load() {
    if (this.clicks.length) return;
    setAudioModeAsync({ playsInSilentMode: true, interruptionMode: 'mixWithOthers' }).catch(() => {});
    this.clicks = [this.pool(CLICK_PRESS, 2), this.pool(CLICK_LATCH, 2)];
    this.ready();
  }
  /** let every player go (the screen is closing) */
  release() {
    for (const pools of [...this.sets.values(), this.clicks]) for (const p of pools) for (const a of p.players) { try { a.remove(); } catch { /* already gone */ } }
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
