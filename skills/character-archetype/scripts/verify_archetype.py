"""Check an archetype file without Blender: python verify_archetype.py <archetype.json>

Samples many individuals and reports whether they are reproducible, inside
their limits, varied, and closer to their own family than to other families.
"""
import statistics
import sys

import archetype_core as core


def main(path):
    a = core.load_archetype(path)
    worlds, people = list(range(1, 17)), range(1, 41)
    pop = {w: [core.resolve(a, w, i) for i in people] for w in worlds}
    assert pop[5][0] == core.resolve(a, 5, 1), "not reproducible"
    ratio, dull = [], []
    for name, spec in a["genes"].items():
        if not isinstance(spec, dict) or "choices" in spec or "deal" in spec:
            continue
        values = [g[name] for w in worlds for g in pop[w]]
        lo, hi = spec.get("min", -1e9), spec.get("max", 1e9)
        assert lo <= min(values) and max(values) <= hi, name
        inside = statistics.mean(statistics.pstdev(g[name] for g in pop[w]) for w in worlds)
        total = statistics.pstdev(values)
        if total < 1e-6 and (spec.get("world") or spec.get("individual")):
            dull.append(name)
        if spec.get("world") and total:
            ratio.append(inside / total)
    assert not dull, f"genes with a range but no variation: {dull}"
    height = [g["stature"] for w in worlds for g in pop[w]]
    print(f"{len(a['genes'])} genes, {len(worlds) * len(people)} individuals sampled")
    if a["name"] == "docent":
        assert 1.2192 - 5e-3 <= min(height) and max(height) <= 1.3716 + 5e-3, "outside 4 to 4.5 feet"
    if "inventory" in a:
        for w in worlds:
            first = [g["hair.style"] for g in pop[w][: len(a["inventory"])]]
            assert len(set(first)) == len(first), f"world {w} repeats a hairstyle too soon"
        print(f"{len(a['inventory'])} hairstyles, none repeated in a world's first {len(a['inventory'])} docents")
    print(f"height {min(height):.2f}-{max(height):.2f} m")
    print(f"spread inside a family / whole species: {statistics.mean(ratio):.2f} (below 1 = families differ)")
    assert statistics.mean(ratio) < 0.85, "families are not distinct"
    print("ok")


main(sys.argv[1])
