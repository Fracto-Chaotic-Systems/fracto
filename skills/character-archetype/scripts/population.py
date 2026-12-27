"""Assembles a species' population: one genome for every place that needs someone.

    python population.py <archetype.json> <folder with WORLD-NN.md> <population.json>

Python with numpy, no Blender. The places are the torch rooms of the world layouts. An individual is called
by the code of its room, "W5-N2b" (ADR-0030); `world` is the torch whose room it is in. A
place keeps the individual it was given when the file is written again, so a changed
layout or archetype never reshuffles who stands where; new places get the next
number in their world. Age follows rank (ADR-0033): in every ring of a room the youngest
keeps the largest emblem and the oldest the smallest. Where a kit lies beside the
population, in `kit/`, every head and neck is fitted to its body (head_fit.py). Changes made in the app are kept elsewhere (edits.json) and
are never touched here. After a new gene is added, run it again.
"""
import json
import os
import random
import re
import sys

import archetype_core as core
import head_fit

AGES = (0.53, 0.95)  # the youngest and the oldest of a ring
UNEVEN = 0.35  # how far a docent's age may be off the even step, in steps; below 0.5 nobody passes anybody


def places(folder):
    out = []
    for name in sorted(os.listdir(folder)):
        m = re.fullmatch(r"WORLD-(\d+)\.md", name)
        if not m:
            continue
        world, number = int(m.group(1)), None
        with open(os.path.join(folder, name), encoding="utf-8") as f:
            for line in f:
                if h := re.match(r"## (\d+)\s*$", line):
                    number = int(h.group(1))
                cells = [c.strip() for c in line.strip().strip("|").split("|")]
                if number and len(cells) == 10 and cells[0].isdigit():
                    out.append(dict(world=world, number=number, order=int(cells[0]), code=cells[1], angle=float(cells[2].strip("°").replace("−", "-")),
                                    side=cells[3], bailiwick=cells[4].strip("`"), kind=cells[5],
                                    magnitude=float(cells[6])))
    return out


def ranks(where):
    """{code: (rank, how many)}, 1 for the youngest: by size of the emblem, within one ring."""
    out = {}
    for number in {p["number"] for p in where}:
        ring = sorted((p for p in where if p["number"] == number), key=lambda p: (-p["magnitude"], p["order"]))
        out.update({p["code"]: (i + 1, len(ring)) for i, p in enumerate(ring)})
    return out


def age_of(seed, code, rank, many):
    off = random.Random(f"{seed}|age of rank|{code}").uniform(-UNEVEN, UNEVEN)
    at = min(1.0, max(0.0, (rank - 1 + off) / max(1, many - 1)))
    return AGES[0] + (AGES[1] - AGES[0]) * at


def assemble(arch, where, before=None):
    known = {}
    for p in (before or {}).get("individuals", []):
        known[(p["world"], p["place"]["number"], p["place"]["bailiwick"], p["place"]["side"])] = p["individual"]
    taken = {}
    for (w, *_), i in known.items():
        taken.setdefault(w, set()).add(i)
    fixed = {n for n, spec in arch["genes"].items() if not isinstance(spec, dict)}
    out, ranked = [], ranks(where)
    for p in where:
        w = p["world"]
        key = (w, p["number"], p["bailiwick"], p["side"])
        if key not in known:
            i = 1
            while i in taken.setdefault(w, set()):
                i += 1
            known[key] = i
            taken[w].add(i)
        i = known[key]
        g = core.resolve(arch, w, i)
        rank, many = ranked[p["code"]]
        g["age"] = age_of(arch["seed"], p["code"], rank, many)
        genes = {n: round(v, 4) if isinstance(v, float) else v for n, v in g.items() if n not in fixed and n not in ("world", "individual")}
        out.append(dict(id=p["code"], world=w, individual=i, rank=rank, presides=p["kind"] == "inline",
                        place={k: v for k, v in p.items() if k not in ("world", "code")}, genes=genes))
    return dict(schema="fracto-population/1", species=arch["name"], character=arch.get("character"), individuals=out)


def main(archetype, worlds, target):
    before = None
    if os.path.exists(target):
        with open(target, encoding="utf-8") as f:
            before = json.load(f)
    pop = assemble(core.load_archetype(archetype), places(worlds), before)
    kit = os.path.join(os.path.dirname(os.path.abspath(target)), "kit")
    if os.path.exists(os.path.join(kit, "kit.json")):
        head_fit.fit_all(kit, pop["individuals"])
    else:
        print("no kit beside the population: heads are not fitted to their bodies; run again when it is there")
    os.makedirs(os.path.dirname(os.path.abspath(target)), exist_ok=True)
    with open(target, "w", encoding="utf-8", newline="\n") as f:
        head = {k: v for k, v in pop.items() if k != "individuals"}
        f.write(json.dumps(head)[:-1] + ', "individuals": [\n' + ",\n".join(json.dumps(p, separators=(",", ":"), ensure_ascii=False) for p in pop["individuals"]) + "\n]}\n")
    return pop


if __name__ == "__main__":
    pop = main(*sys.argv[1:4])
    per = {}
    for p in pop["individuals"]:
        per[p["world"]] = per.get(p["world"], 0) + 1
    print(len(pop["individuals"]), "individuals;", per)
