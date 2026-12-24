"""The harmonic speech of the docent clans (I-0027): the numbers, and a way to hear them.

    python clan_music.py                 the table of all meetings between clans
    python clan_music.py <out folder>    also writes the listening examples (WAV)

Every clan speaks in the harmonic of its number, brought into one octave above a
home note (1) that all clans share. Needs numpy only.
"""
import itertools
import math
import os
import sys
import wave

import numpy as np

CLANS = (1, 3, 5, 7, 9, 11, 13, 15)
HOME = 132.0  # Hz, a low C
SR = 44100


def ratio(n):
    """The harmonic n within one octave above home: 1 to 2."""
    return n / 2 ** int(math.log2(n))


def cents(n):
    return 1200 * math.log2(ratio(n))


def hue(n):
    """The hue of a number in sdk/FractoColors.js, in degrees. It is cents(n) x 0.3."""
    return 360 * (math.log2(n) % 1)


def meeting(a, b):
    """The framework two clans share: home, mine, yours, ours."""
    return (1, a, b, a * b)


def roughness(freqs, partials=6, fall=0.75):
    """How much the tones and their overtones rub (Plomp and Levelt, Sethares), per pair."""
    f = np.concatenate([np.array(freqs) * k for k in range(1, partials + 1)])
    a = np.concatenate([np.full(len(freqs), fall ** (k - 1)) for k in range(1, partials + 1)])
    total = 0
    for i, j in itertools.combinations(range(len(f)), 2):
        s, d = 0.24 / (0.0207 * min(f[i], f[j]) + 18.96), abs(f[i] - f[j])
        total += a[i] * a[j] * (math.exp(-3.51 * s * d) - math.exp(-5.75 * s * d))
    return total / (len(freqs) * (len(freqs) - 1) / 2)


def distance(a, b):
    """How far apart two numbers are once what they share is taken out."""
    g = math.gcd(a, b)
    return math.log2(a * b / g**2)


def table():
    rows = []
    for a, b in itertools.combinations(CLANS[1:], 2):
        rows.append((a, b, a * b, cents(a * b), hue(a * b), roughness([2 * HOME * ratio(n) for n in meeting(a, b)]), distance(a, b)))
    return sorted(rows, key=lambda r: r[5])


# ---------------------------------------------------------------- sound

def tone(freq, seconds, kind, slide_from=None):
    """One note: `string` (plucked), `voice` (sung, swelling) or `bell`."""
    n = int(SR * seconds)
    t = np.arange(n) / SR
    f = np.full(n, float(freq))
    if slide_from:
        f = freq + (slide_from - freq) * np.exp(-t / 0.28)
    if kind == "voice":
        f = f * (1 + 0.0035 * np.sin(2 * np.pi * 4.8 * t) * np.clip(t / 0.5 - 0.4, 0, 1))
    phase = 2 * np.pi * np.cumsum(f) / SR
    if kind == "string":
        out = sum(np.sin(k * phase) * 0.72 ** (k - 1) * np.exp(-t * (1.1 + 0.75 * k)) for k in range(1, 11))
        env = np.clip(t / 0.004, 0, 1)
    elif kind == "voice":
        shape = {1: 1, 2: 0.55, 3: 0.34, 4: 0.12, 5: 0.07, 6: 0.03}
        out = sum(np.sin(k * phase) * v for k, v in shape.items())
        env = np.sin(np.pi * np.clip(t / seconds, 0, 1)) ** 0.7
    else:
        out = sum(np.sin(k * phase) * v * np.exp(-t * d) for k, v, d in ((1, 1, 1.0), (2, 0.5, 1.6), (3, 0.28, 2.2), (4, 0.16, 3.0), (6, 0.07, 4.5)))
        env = np.clip(t / 0.006, 0, 1)
    return out * env * np.clip((seconds - t) / 0.05, 0, 1)


class Score:
    def __init__(self):
        self.parts, self.now = [], 0.0

    def play(self, n, at, seconds, kind="string", side=0.0, gain=1.0, octave=0, slide=None):
        """Harmonic n at `at` seconds from now; side -1 left to 1 right."""
        f = 2 * HOME * ratio(n) * 2.0**octave
        w = tone(f, seconds, kind, slide_from=slide and 2 * HOME * ratio(slide) * 2.0**octave)
        self.parts.append((self.now + at, w * gain * 0.16, side))
        return self

    def rest(self, seconds):
        self.now += seconds
        return self

    def mix(self):
        end = max(at + len(w) / SR for at, w, _ in self.parts) + 1.6
        out = np.zeros((int(end * SR), 2))
        for at, w, side in self.parts:
            i, a = int(at * SR), (side + 1) * np.pi / 4
            out[i:i + len(w), 0] += w * np.cos(a)
            out[i:i + len(w), 1] += w * np.sin(a)
        rng = np.random.default_rng(1)  # a small stone room
        m = int(1.5 * SR)
        room = rng.normal(size=(m, 2)) * np.exp(-np.arange(m) / SR / 0.34)[:, None]
        room /= np.sqrt((room**2).sum(0))
        size = len(out) + m
        wet = np.fft.irfft(np.fft.rfft(out, size, axis=0) * np.fft.rfft(room, size, axis=0), size, axis=0)[: len(out)]
        out = out + 0.16 * wet
        return out / np.abs(out).max() * 0.86


def the_scale(s):
    """The eight torches in order of pitch, and the sixteenth harmonic that brings home back."""
    for i, h in enumerate(range(8, 16)):
        s.play(h, i * 0.62, 2.2, "bell", side=-0.6 + i * 0.17, octave=0)
    s.play(1, 8 * 0.62 + 0.75, 3.6, "bell", octave=1).play(1, 8 * 0.62 + 0.75, 3.6, "bell", octave=0, gain=0.7)
    s.rest(9.6)


def meet(s, a, b, hard=False, friend=None):
    """Two clans greet, learn each other's note, and find the note that is theirs together."""
    L, R = dict(kind="string", side=-0.55), dict(kind="voice", side=0.55, gain=0.62)
    beat = 0.36
    # each says who they are: home, my note, home
    for at, n, d in ((0, 1, 1), (1, a, 1), (1.5, 1, 0.8), (2, a, 2)):
        s.play(n, at * beat, d * beat + 1.0, **L)
    for at, n, d in ((4, 1, 1), (5, b, 1.2), (6, 1, 1), (7, b, 2.4)):
        s.play(n, at * beat, d * beat + 0.45, **R)
    s.rest(10 * beat)
    # each tries the other's word; between strangers it has to be found
    tries = 2 if hard else 1
    for k in range(tries):
        miss = hard and k == 0
        s.play(b, 0, 1.6, slide=a if miss else None, **L).play(a, 2 * beat, 1.7, slide=b if miss else None, **R)
        s.rest((5 if hard else 4) * beat)
    if friend:  # a third clan stands between them
        for at, n in ((0, a), (1, friend), (2, b), (3, friend), (4, a), (5, friend), (6, b)):
            s.play(n, at * beat, 1.7, "bell", side=(-0.5 if n == a else 0.5 if n == b else 0), gain=0.9)
        s.rest(8.5 * beat)
    # both at once, then the note neither had alone
    s.play(a, 0, 2.6, **L).play(b, 0, 2.6, **R).play(1, 0, 2.6, "voice", gain=0.4)
    s.rest(6 * beat)
    s.play(1, 0, 4.2, "voice", side=0, gain=0.42).play(a, 0.12, 4.4, **L).play(b, 0.3, 4.2, **R)
    s.play(a * b, 0.9, 3.9, "bell", side=0, gain=1.0)
    s.rest(13.5 * beat)


def the_gathering(s):
    """All eight, joining one after another as the torches are won; then sixteen."""
    for i, n in enumerate(CLANS):
        s.play(n, i * 0.85, 9.6 - i * 0.85, "voice", side=(-1) ** i * (0.15 + 0.08 * i), gain=0.4)
        s.play(n, i * 0.85, 2.4, "string", side=(-1) ** i * (0.15 + 0.08 * i), gain=0.8)
    s.rest(9.7)
    for o, g in ((-1, 0.8), (0, 0.9), (1, 0.9)):
        s.play(1, 0, 4.6, "bell", octave=o, gain=g)
    s.rest(4)


def save(path, sound):
    with wave.open(path, "wb") as f:
        f.setnchannels(2), f.setsampwidth(2), f.setframerate(SR)
        f.writeframes((sound * 32767).astype("<i2").tobytes())


if __name__ == "__main__":
    print("clan  cents  hue")
    for n in CLANS:
        print(f"{n:>4} {cents(n):6.0f} {hue(n):4.0f}")
    print("meeting  ours  cents  hue  roughness  distance")
    for a, b, ours, c, h, r, d in table():
        print(f"{a:>3} x {b:<3} {ours:>4} {c:6.0f} {h:4.0f} {r:8.3f} {d:9.1f}")
    if len(sys.argv) > 1:
        os.makedirs(sys.argv[1], exist_ok=True)
        s, marks = Score(), []
        for name, act in (("the eight torches as a scale, and sixteen", the_scale), ("3 meets 5", lambda s: meet(s, 3, 5)),
                          ("11 meets 13", lambda s: meet(s, 11, 13, hard=True)),
                          ("11 meets 13, with 3 between them", lambda s: meet(s, 11, 13, hard=True, friend=3)),
                          ("all eight gather, and sixteen", the_gathering)):
            marks.append((s.now, name))
            act(s)
            s.rest(0.9)
        sound = s.mix()
        save(os.path.join(sys.argv[1], "clan_music.wav"), sound)
        for at, name in marks:
            print(f"{int(at) // 60}:{int(at) % 60:02d}  {name}")
        print(f"{len(sound) / SR:.0f} s")
