"""The worlds as keys (I-0027): the same scale built on each world's own tonic, compared in exact fractions.

Nothing here is rounded to a piano. Cents are printed only to show how near two different fractions lie.
Run: python world_keys.py
"""
from fractions import Fraction as F
from math import log2

WORLDS = [1, 3, 5, 7, 9, 11, 13, 15]


def octave(x):
    """The same note moved by octaves (doubling, halving) until it lies from 1 up to 2."""
    x = F(x)
    while x >= 2:
        x /= 2
    while x < 1:
        x *= 2
    return x


# Which of these is "the" structure of every world is open (Q30).
SCALES = {
    "major scale": [F(1), F(9, 8), F(5, 4), F(4, 3), F(3, 2), F(5, 3), F(15, 8)],
    "eight torches": [octave(n) for n in WORLDS],
}


def on(world, scale):
    return [octave(world * step) for step in scale]


def cents(a, b):
    return (1200 * log2(a / b) + 600) % 1200 - 600


def shared(a, b, scale):
    return [n for n in on(a, scale) if n in on(b, scale)]


def near(a, b, scale, limit=50):
    """Pairs a piano would tempt us to call the same note, and that are not."""
    return [(x, y, cents(y, x)) for x in on(a, scale) for y in on(b, scale) if x != y and abs(cents(y, x)) < limit]


if __name__ == "__main__":
    for name, scale in SCALES.items():
        print(f"\n{name}: notes exactly shared (near misses)")
        print("      " + "".join(f"{b:>8}" for b in WORLDS))
        for a in WORLDS:
            print(f"{a:>5} " + "".join(f"{len(shared(a, b, scale)):>4} ({len(near(a, b, scale))})" for b in WORLDS))
    for a, b in ((1, 3), (1, 5), (3, 5)):
        major = SCALES["major scale"]
        print(f"\nWorlds {a} and {b}, major scale")
        print("  ", *on(a, major), "\n  ", *on(b, major))
        print("   shared:", *shared(a, b, major))
        for x, y, c in near(a, b, major):
            print(f"   not the same: {x} and {y}, {c:+.1f} cents")
    torches = SCALES["eight torches"]
    assert all(octave(a * b) in shared(a, b, torches) for a in WORLDS for b in WORLDS)
    print("\nBuilt on the eight torches, any two worlds share at least the note a x b.")
