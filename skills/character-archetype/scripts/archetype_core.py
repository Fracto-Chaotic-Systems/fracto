"""Archetype genetics: turn one archetype file into any number of individuals.

Pure Python (no Blender, no numpy) so it can be tested anywhere.

A gene is one of
  {"base": x, "world": a, "even": c, "individual": b, "min": lo, "max": hi}   a number
  {"choices": [...], "weights": [...], "per": "world"|"individual"} a pick
  {"deal": "inventory"}                                             a pick no one else in the family has
  {"deal": "placements", "weighted": true}                          a pick from an inventory, by its items' "often"
  a plain value                                                      a constant

value = base + world * u(world) + even * u(world, individual) + individual * t(world, individual), clamped.
`world` is what a family has in common (a docent's clothes); `even` gives every individual the whole
range of the species, whatever its family; `individual` keeps most near the middle.
u (even) and t (peaked at 0) are random numbers in -1..1, seeded by names, so an individual is
reproducible from (archetype, world, individual) alone and adding a gene never
changes the values of the existing ones.
"""
import json
import os
import random


def load_archetype(path):
    """The archetype, with the hairstyle inventory it names loaded beside it."""
    with open(path, encoding="utf-8") as f:
        arch = json.load(f)
    if "hairstyles" in arch:
        with open(os.path.join(os.path.dirname(os.path.abspath(path)), arch["hairstyles"]), encoding="utf-8") as f:
            arch["inventory"] = json.load(f)["styles"]
    if "swatches" in arch:
        with open(os.path.join(os.path.dirname(os.path.abspath(path)), arch["swatches"]), encoding="utf-8") as f:
            arch["swatches"] = json.load(f)
        arch["placements"] = arch["swatches"]["placements"]
    if "gestures" in arch:
        with open(os.path.join(os.path.dirname(os.path.abspath(path)), arch["gestures"]), encoding="utf-8") as f:
            arch["gestures"] = json.load(f)["gestures"]
    return arch


def _t(*parts):
    """Most individuals are near the middle."""
    return random.Random("|".join(map(str, parts))).triangular(-1.0, 1.0, 0.0)


def _u(*parts):
    """Spread evenly over the range."""
    return random.Random("|".join(map(str, parts))).uniform(-1.0, 1.0)


def world_base(number):
    """The torch world a number belongs to: factors of two removed (12 -> 3)."""
    while number > 0 and number % 2 == 0:
        number //= 2
    return number


def resolve(arch, world, individual, overrides=None):
    """Genome of one individual: a flat {gene: value}, plus who it is."""
    seed = arch["seed"]
    family = arch.get("worlds", {}).get(str(world), {})
    out = {}
    for name, spec in arch["genes"].items():
        spec_family = family.get(name)
        if not isinstance(spec, dict):
            value = spec if spec_family is None else spec_family
        elif "deal" in spec and spec.get("weighted"):
            names = sorted(arch[spec["deal"]])
            value = random.Random(f"{seed}|{name}|{world}|{individual}").choices(names, weights=[arch[spec["deal"]][n]["often"] for n in names])[0]
        elif "deal" in spec:
            # dealt like cards: within a world nobody shares until all are used
            names = sorted(arch[spec["deal"]])
            random.Random(f"{seed}|{name}|{world}").shuffle(names)
            value = names[(int(individual) - 1) % len(names)]
        elif "choices" in spec:
            who = (seed, name, world) if spec.get("per") == "world" else (seed, name, world, individual)
            pick = random.Random("|".join(map(str, who)))
            value = pick.choices(spec["choices"], weights=spec.get("weights"))[0]
            if spec_family is not None:
                value = spec_family
        else:
            if spec_family is not None:
                value = spec_family
            else:
                value = spec["base"] + spec.get("world", 0) * _u(seed, name, world)
            if spec.get("even"):
                value += spec["even"] * _u(seed, name, world, individual, "even")
            value += spec.get("individual", 0) * _t(seed, name, world, individual)
            value = max(spec.get("min", value), value)
            value = min(spec.get("max", value), value)
        out[name] = value
    out.update(overrides or {})
    out["world"] = world
    out["individual"] = individual
    return out


def target_weights(arch, genome):
    """MakeHuman target weights: the "t:" genes plus the trait links."""
    weights = {k[2:]: v for k, v in genome.items() if k.startswith("t:")}
    for link in arch.get("links", []):
        amount = genome[link["trait"]] - link.get("from", 0)
        weights[link["target"]] = weights.get(link["target"], 0) + link["gain"] * amount
    return {k: v for k, v in weights.items() if abs(v) > 1e-3}


def hsv(h, s, v):
    """HSV (h in degrees) to linear RGB."""
    import colorsys
    rgb = colorsys.hsv_to_rgb((h % 360) / 360, min(1, max(0, s)), min(1, max(0, v)))
    return tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb)


def grown(genome):
    """How far a lifetime's growth has gone, 0 (young adult) to 1 (elder)."""
    t = min(1.0, max(0.0, (genome["age"] - 0.52) / 0.40))
    return t * t * (3 - 2 * t)
