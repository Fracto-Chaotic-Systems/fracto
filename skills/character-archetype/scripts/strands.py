"""Hair as tapered ribbons: brows, lashes, body hair and scalp styles.

No alpha textures and no particle system, so it exports to GLB as it is, takes
its colour from vertex colours, and follows skinning and expressions through
the base vertices each strand is rooted on.
"""
import numpy as np


def sample(rng, V, F, density, count):
    """Random points on triangles F of V. Returns positions, triangle, barycentric."""
    T = V[F]
    area = np.linalg.norm(np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]), axis=1) / 2
    p = area * density
    if count <= 0 or p.sum() <= 0:
        return np.zeros((0, 3)), np.zeros(0, int), np.zeros((0, 3))
    f = rng.choice(len(F), int(count), p=p / p.sum())
    a, b = rng.random(len(f)), rng.random(len(f))
    flip = a + b > 1
    a[flip], b[flip] = 1 - a[flip], 1 - b[flip]
    bc = np.stack([1 - a - b, a, b], 1)
    return np.einsum("nkc,nk->nc", T[f], bc), f, bc


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


def ribbons(rng, root, normal, direction, length, width, segs=3, lift=0.4, droop=0.0, curl=0.0, sink=0.0015):
    """Ribbon geometry. `direction` is laid along the skin and lifted by `lift`.

    Returns vertices, faces, root index per vertex, position along strand 0..1."""
    n = len(root)
    N = unit(normal)
    d = direction - N * np.einsum("nc,nc->n", direction, N)[:, None]
    d = unit(d)
    lift = np.broadcast_to(lift, (n,))[:, None]
    step = unit(d * (1 - lift) + N * lift)
    side = unit(np.cross(step, N) + 0.35 * rng.normal(size=(n, 3)))
    length = np.broadcast_to(length, (n,))[:, None]
    width = np.broadcast_to(width, (n,))[:, None]
    p = root - N * sink
    bend = unit(np.cross(N, d))
    phase = rng.random(n)[:, None] * 6.283
    rings, along = [], []
    for s in range(segs + 1):
        t = s / segs
        w = width * (1 - t**1.6) * 0.5
        if s < segs:
            rings += [p - side * w, p + side * w]
            along += [t, t]
        else:
            rings += [p]
            along += [1.0]
        step = unit(step + np.array([0, 0, -droop / segs]) + bend * curl * np.sin(phase + t * 5) / segs)
        p = p + step * length / segs
    m = 2 * segs + 1
    V = np.stack(rings, 1).reshape(-1, 3)
    base = np.arange(n)[:, None] * m
    faces = []
    for s in range(segs - 1):
        faces.append(base + np.array([2 * s, 2 * s + 1, 2 * s + 3, 2 * s + 2]))
    quads = np.concatenate(faces) if faces else np.zeros((0, 4), int)
    tris = base + np.array([2 * segs - 2, 2 * segs - 1, 2 * segs])
    return V, [list(map(int, q)) for q in quads] + [list(map(int, q)) for q in tris], np.repeat(np.arange(n), m), np.tile(along, n)
