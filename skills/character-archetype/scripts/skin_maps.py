"""Skin as it is seen near by: color without blotches, and a relief of what is really there. Needs numpy, not Blender.

Both come from photographs, on which every blotch looks like a bump, and the large heads of the docents show it enlarged. So what is
fainter than a line or an edge is taken away, most of it from the young (user, 2026-12-29: even their skin looked bumpy).

    python skin_maps.py <kit folder>        redoes skin_*.jpg and relief_*.jpg of a finished kit; run it once, on the maps as built

By Claude Opus 5.6 (claude-opus-5-6).
"""
import os
import sys

import numpy as np

# by age of the skin: how faint a light or dark spot has to be to go (of 1), how much of the finest is left, how deep the relief is
SMOOTH = {"young": (0.050, 0.15, 0.55), "middleage": (0.034, 0.25, 0.7), "old": (0.018, 0.5, 1.0)}
SCALES = (1.0, 2.0, 4.0, 8.0, 16.0)  # sizes of spots, in points of a map 1024 wide


def blur(a, size):
    """Soft over `size` points; the map goes on beyond its edges as it began."""
    fy, fx = np.fft.fftfreq(a.shape[0])[:, None], np.fft.rfftfreq(a.shape[1])[None]
    g = np.exp(-2 * (np.pi * size) ** 2 * (fx**2 + fy**2))
    if a.ndim == 2:
        return np.fft.irfft2(np.fft.rfft2(a) * g, s=a.shape)
    return np.stack([blur(a[..., c], size) for c in range(a.shape[2])], -1)


def bands(a, unit):
    """The map as spots of each size, and the rest."""
    out, now = [], a
    for size in SCALES:
        soft = blur(a, size * unit)
        out.append(now - soft)
        now = soft
    return out, now


def kept(light, unit, faint):
    """0 where nothing but faint spots is, 1 at lines and edges."""
    fine = light - blur(light, 10 * unit)
    much = np.sqrt(blur(fine**2, 3.0 * unit).clip(0))
    t = np.clip((much - 0.55 * faint) / (0.75 * faint), 0, 1)
    return blur(t * t * (3 - 2 * t), 1.5 * unit).clip(0, 1)


def color(rgb, years):
    """The skin's color, 0 to 1, without its blotches."""
    faint, finest, _ = SMOOTH[years]
    unit = rgb.shape[1] / 1024
    red = rgb[..., 0] - rgb[..., 1]
    lips = np.clip((np.abs(blur(red, 2 * unit) - np.median(red)) - 0.05) / 0.05, 0, 1)  # what has a color of its own keeps it
    here = np.maximum(kept(rgb.mean(2), unit, faint), blur(lips, 2 * unit).clip(0, 1))[..., None]
    spots, rest = bands(rgb, unit)
    for k, s in enumerate(spots):
        rest = rest + s * (here + (1 - here) * finest * (1.0 if k < 2 else 0.6))
    return rest.clip(0, 1)


def relief(light, years):
    """Slopes across and down, from the light and dark of the skin (0 to 1) that is left when the blotches are gone."""
    faint, _, deep = SMOOTH[years]
    unit = light.shape[1] / 1024
    height = (blur(light, 1.3 * unit) - blur(light, 9 * unit)) * kept(light, unit, faint * 1.25)
    height = np.clip(height, -0.05, 0.05) * deep
    return (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * 10 / unit, (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * 10 / unit


def normals(light, years):
    gx, gy = relief(light, years)
    n = np.stack([-gx, gy, np.ones_like(gx)], 2)  # rows run down, the map's own up is up
    return n / np.linalg.norm(n, axis=2, keepdims=True) * 0.5 + 0.5


def years_of(path):
    """The age a photograph stands for, by its name."""
    return next(y for y in SMOOTH for part in os.path.normpath(path).split(os.sep)[-2:] if part.startswith(y))


def main(folder):
    from PIL import Image

    for years in SMOOTH:
        path = lambda kind: os.path.join(folder, f"{kind}_{years}.jpg")
        rgb = np.asarray(Image.open(path("skin")).convert("RGB"), float) / 255
        write = lambda a, kind: Image.fromarray(np.round(a * 255).astype(np.uint8)).save(path(kind), quality=93, subsampling=0)
        write(normals(rgb.mean(2), years), "relief")
        write(color(rgb, years), "skin")


if __name__ == "__main__":
    main(sys.argv[1])
