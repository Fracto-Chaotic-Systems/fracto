"""Assembles a species' population: one genome for every place that needs someone.

    python population.py <archetype.json> <folder with WORLD-NN.md> <population.json>

Plain Python, no Blender. The places are the torch rooms of the world layouts. An individual is called
by the code of its room, "W5-N2b" (ADR-0030); `world` is the torch whose room it is in. A
place keeps the individual it was given when the file is written again, so a changed
layout or archetype never reshuffles who stands where; new places get the next
number in their world. Changes made in the app are kept elsewhere (edits.json) and
are never touched here. After a new gene is added, run it again.
"""
import json
import os
import re
import sys

import archetype_core as core

ELDER = 0.86  # who presides is a senior: at least this far through life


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
                                    side=cells[3], bailiwick=cells[4].strip("`"), kind=cells[5]))
    return out


def assemble(arch, where, before=None):
    known = {}
    for p in (before or {}).get("individuals", []):
        known[(p["world"], p["place"]["number"], p["place"]["bailiwick"], p["place"]["side"])] = p["individual"]
    taken = {}
    for (w, *_), i in known.items():
        taken.setdefault(w, set()).add(i)
    fixed = {n for n, spec in arch["genes"].items() if not isinstance(spec, dict)}
    out = []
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
        presides = p["kind"].startswith("inline")
        if presides:
            g["age"] = max(g["age"], ELDER)
        genes = {n: round(v, 4) if isinstance(v, float) else v for n, v in g.items() if n not in fixed and n not in ("world", "individual")}
        out.append(dict(id=p["code"], world=w, individual=i, presides=presides,
                        place={k: v for k, v in p.items() if k not in ("world", "code")}, genes=genes))
    return dict(schema="fracto-population/1", species=arch["name"], character=arch.get("character"), individuals=out)


def main(archetype, worlds, target):
    before = None
    if os.path.exists(target):
        with open(target, encoding="utf-8") as f:
            before = json.load(f)
    pop = assemble(core.load_archetype(archetype), places(worlds), before)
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
