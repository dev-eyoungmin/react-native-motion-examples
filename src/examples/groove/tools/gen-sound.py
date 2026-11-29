# The records' music (a short loop each: electric piano, bass, brush), the crackle of the groove, the needle touching
# down, and the soft clap of the last band closing. All made here. python3 gen-sound.py
import math, os, random, struct, wave
RATE = 16000
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'sfx')
TAU = 2 * math.pi

def write(name, data, peak=0.85, rate=RATE):
    top = max(abs(v) for v in data) or 1
    with wave.open(os.path.join(OUT, name), 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate)
        w.writeframes(b''.join(struct.pack('<h', int(v / top * peak * 32767)) for v in data))

def song(name, root, chords, beat, seed):
    """four bars of four beats, looped: every note wraps round the end, so that the loop has no seam"""
    rnd = random.Random(seed); n = int(RATE * beat * 16); d = [0.0] * n
    def add(at, length, f):
        s0 = int(at * RATE)
        for i in range(int(length * RATE)): d[(s0 + i) % n] += f(i / RATE)
    for b, ch in enumerate(chords):
        for k in (0, 1.5, 2.5) if b % 2 == 0 else (0, 1, 2.75):
            for j, semi in enumerate(ch):
                f = 220 * 2 ** ((root + semi) / 12); a = 0.16 * rnd.uniform(0.75, 1)
                add((b * 4 + k) * beat + j * 0.012, 1.9, lambda t, f=f, a=a: a * math.exp(-t * 2.1) * min(1, t / 0.004) * (math.sin(TAU * f * t + 0.9 * math.exp(-t * 5) * math.sin(TAU * f * t * 2)) + 0.12 * math.exp(-t * 18) * math.sin(TAU * f * 7 * t)))
        for k, semi in ((0, ch[0]), (2, ch[0] + 7), (3, ch[0] + 12)):
            f = 55 * 2 ** ((root + semi) / 12)
            add((b * 4 + k) * beat, 0.9, lambda t, f=f: 0.34 * math.exp(-t * 3) * min(1, t / 0.008) * (math.sin(TAU * f * t) + 0.25 * math.sin(TAU * 2 * f * t)))
        for k in range(8):
            seed_ = rnd.random(); r2 = random.Random(seed_); st = {'y': 0.0}
            def brush(t, r2=r2, st=st, g=0.05 if k % 2 else 0.028):
                x = r2.uniform(-1, 1); y = x - st['y']; st['y'] = x
                return g * y * math.exp(-t * 26)
            add((b * 4 + k * 0.5 + (0.09 if k % 2 else 0)) * beat, 0.14, brush)
    write(name, [math.tanh(v * 1.1) for v in d])

song('side-0.wav', -2, [(0, 4, 7, 11), (-3, 0, 4, 7), (2, 5, 9, 12), (-5, -1, 2, 5)], 0.62, 3)
song('side-1.wav', 3, [(0, 3, 7, 10), (-4, 0, 3, 7), (-7, -4, 0, 3), (-2, 2, 5, 8)], 0.72, 5)
song('side-2.wav', 0, [(0, 4, 7, 9), (5, 9, 12, 16), (-3, 0, 4, 7), (-5, -1, 2, 7)], 0.54, 9)

rnd = random.Random(21); n = RATE * 3; d = [0.0] * n
for _ in range(120):
    at, a = rnd.randrange(n), rnd.random() ** 3
    for k in range(60): d[(at + k) % n] += rnd.uniform(-1, 1) * a * math.exp(-k / 6)
low = 0.0
for i in range(n): low += (rnd.uniform(-1, 1) - low) * 0.02; d[i] += low * 0.05
write('crackle.wav', d, 0.6)
write('needle.wav', [math.exp(-i / RATE * 26) * math.sin(TAU * (48 + 70 * math.exp(-i / RATE * 30)) * i / RATE) + 0.25 * rnd.uniform(-1, 1) * math.exp(-i / RATE * 90) for i in range(int(RATE * 0.25))], 0.8)
write('close.wav', [math.exp(-i / RATE * 60) * (math.sin(TAU * 380 * i / RATE) + 0.6 * math.sin(TAU * 910 * i / RATE)) + 0.5 * rnd.uniform(-1, 1) * math.exp(-i / RATE * 240) for i in range(int(RATE * 0.16))], 0.7)
