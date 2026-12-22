"""Rebuild the destination manifests from a free_bailiwicks dump and selection.json.

Usage (from the repository root):  python game/worlds/build_manifest.py
Writes MANIFEST.md (comparison of the configurations), MANIFEST-<key>.md
(detail for each) and, for the configuration named in "layout_configuration",
one WORLD-NN.md and WORLD-NN.svg per torch world with a proposed emblem-wall
layout. Document tooling only; no game rules live here.
"""
import json, math, os, re, datetime

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
COLS = ("id name CQ_code pattern best_level free_ordinal magnitude core_point "
        "octave_point display_settings thumbnail_name updated_at published_at "
        "is_inline is_node").split()


def parse_dump(path):
    text = open(path, encoding="latin1").read()
    rows = []
    for match in re.finditer(r"INSERT INTO `free_bailiwicks` VALUES ", text):
        i = match.end()
        while True:
            i += 1  # opening parenthesis
            values, current, quoted = [], "", False
            while True:
                c = text[i]
                if quoted:
                    if c == "\\":
                        current += text[i + 1]
                        i += 2
                        continue
                    if c == "'":
                        quoted = False
                    else:
                        current += c
                elif c == "'":
                    quoted = True
                elif c == ",":
                    values.append(current)
                    current = ""
                elif c == ")":
                    values.append(current)
                    i += 1
                    break
                else:
                    current += c
                i += 1
            row = dict(zip(COLS, values))
            row["pattern"] = int(row["pattern"])
            row["magnitude"] = float(row["magnitude"])
            row["core"] = json.loads(row["core_point"])
            flag = lambda v: v not in ("", "0", "NULL")
            row["kind"] = ("node" if flag(row["is_node"])
                           else "inline" if flag(row["is_inline"]) else "freeform")
            rows.append(row)
            if text[i] == ",":
                i += 1
                continue
            break
    return rows, text


def rooms_of(row):
    # Entries on the real axis have no reflection; all others bring their mirror image.
    return 1 if row["kind"] in ("inline", "inline node") else 2


def choose(mine, spec):
    """Pick a number's torch-room entries. `mine` is sorted by magnitude, largest first.

    With "target": every main-cardioid node and derived inline node, the largest
    `inline` inline minibrots, at least `freeform_min` freeform entries, then further
    entries by magnitude while the room count stays within `target`.
    Without it: the largest `entries`, plus inline minibrots up to `inline`.
    """
    def top(kind, count):
        return [r for r in mine if r["kind"] == kind][:int(count)]

    if "target" in spec:
        chosen = [r for r in mine if r["kind"] in ("node", "inline node")]
        chosen += top("inline", spec.get("inline", 0)) + top("freeform", spec.get("freeform_min", 0))
        rooms = sum(rooms_of(r) for r in chosen)
        for r in mine:
            if r in chosen:
                continue
            if rooms + rooms_of(r) > int(spec["target"]):
                break
            chosen.append(r)
            rooms += rooms_of(r)
    else:
        chosen = list(mine[:int(spec.get("entries", 0))])
        for r in top("inline", spec.get("inline", 0)):
            if r not in chosen:
                chosen.append(r)
    chosen.sort(key=lambda r: -r["magnitude"])
    return chosen


def table(rows_, mine):
    lines = ["| Rank in number | Name | Kind | Magnitude | Core point (x, y) | Rooms |",
             "| ---: | --- | --- | ---: | --- | ---: |"]
    for r in rows_:
        lines.append(f"| {mine.index(r) + 1} | `{r['name']}` | {r['kind']} | {r['magnitude']:.3g} | "
                     f"{r['core']['x']:.5f}, {abs(r['core']['y']):.5f} | {rooms_of(r)} |")
    return lines


SHAPES = {"node": "circle", "freeform": "diamond", "inline": "square", "inline node": "square"}
PREFIX = {"node": "N", "freeform": "F", "inline": "I", "inline node": "D"}


def wall_slots(chosen):
    """Proposed wall positions for one number's emblems.

    The room's axis stands for the real axis of the map: the challenge door is at
    0 degrees (east), inline entries share the far end at 180 degrees, and each
    mirrored pair sits at +angle (positive-i side) and -angle (its reflection).
    Pairs run from the door westward by magnitude, largest first, which is the
    order in which the rooms are met; the inline rooms come last.
    """
    pairs = sorted((r for r in chosen if rooms_of(r) == 2), key=lambda r: -r["magnitude"])
    singles = sorted((r for r in chosen if rooms_of(r) == 1), key=lambda r: -r["magnitude"])
    counters, slots = {}, []
    def label(r):
        k = PREFIX[r["kind"]]
        counters[k] = counters.get(k, 0) + 1
        return f"{k}{counters[k]}"
    step = 180.0 / (len(pairs) + 1)
    order = 0
    for i, r in enumerate(pairs, 1):
        tag = label(r)
        slots.append({"label": tag, "angle": step * i, "side": "positive-i", "row": r, "mirror": tag + "'", "order": order + 1})
        slots.append({"label": tag + "'", "angle": -step * i, "side": "negative-i (reflection)", "row": r, "mirror": tag, "order": order + 2})
        order += 2
    for level, r in enumerate(singles):
        order += 1
        slots.append({"label": label(r), "angle": 180.0, "side": "axis", "row": r, "mirror": "—", "stack": level, "order": order})
    return slots, step


def world_files(base, tiers, today, key):
    """Markdown and SVG for one torch world: the base number and its octaves."""
    size, mid = 760, 380
    svg = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size + 60}" font-family="sans-serif" font-size="12">',
           f'<rect width="{size}" height="{size + 60}" fill="#ffffff"/>',
           f'<text x="20" y="28" font-size="18" fill="#111111">World {base}: proposed emblem rings (plan view)</text>',
           f'<text x="20" y="46" fill="#555555">Dashed axis = the real line: door at east (right). Rooms are met largest first from the door westward; inline rooms (left) come last.</text>',
           f'<text x="20" y="62" fill="#555555">Upper half = positive-i side; lower half = reflections. Rings outward = octaves, each a raised tier.</text>',
           f'<line x1="20" y1="{mid}" x2="{size - 20}" y2="{mid}" stroke="#999999" stroke-dasharray="6 5"/>']
    gap = 62 if len(tiers) < 2 else min(62, 200 / (len(tiers) - 1))
    ring = lambda level: (130 if len(tiers) < 3 else 100) + gap * level
    md = [f"---\nid: WORLD-{base:02d}\ntitle: World {base} — destinations and emblem rings\ntype: manifest\n"
          f"state: proposed\nexperiences: [torch-room, main-arc]\nlinks: [WORLDS-MANIFEST-{key}, I-0012, I-0013, X-0003]\n"
          f"updated: {today}\n---\n",
          f"# World {base} — destinations and emblem rings\n",
          f"_Generated by `build_manifest.py` from configuration {key}; do not edit by hand. A proposal for "
          "designing the torch rooms; the user decides._\n",
          f"![Plan of the emblem rings](WORLD-{base:02d}.svg)\n",
          "## How to read the layout\n",
          "- The circular room is drawn from above. Its axis stands for the real axis of the map: the door to "
          "the challenge is at 0° (east) and inline entries share the far end at 180° (west), stacked.",
          "- A mirrored pair sits at the same angle on either side of the axis: the positive-i form at +angle, "
          "its reflection at −angle.",
          "- **Order of play:** the rooms are met by magnitude, largest first. The largest pair stands nearest "
          "the door at the east; the order runs westward round the ring and ends with the inline rooms, whose "
          "docents preside. Within a pair the positive-i room is listed first; that choice is a placeholder.",
          "- Each ring is one number. Emblems are floor-standing holograms on pedestals (I-0015). The base "
          "number is the innermost ring; each octave is a further ring on a raised tier, like an amphitheatre.",
          "- Labels: N node, F freeform, I inline minibrot, D derived inline node; a prime (′) marks a reflection. "
          "Shapes repeat the kind: circle, diamond, square.",
          "- The rings rise outward; an octave is the parent of its base. The axis is an aisle through the rings. "
          "Side rooms will be downward staircases between emblems; they are not placed yet.",
          "- In any one torch room, that room's own pedestal is empty (its docent waits there) and its emblem "
          "is shown large above the central plate.\n",
          "## Summary\n",
          "| Ring | Number | Emblems (torch rooms) | Designs | Mirrored pairs | On the axis | Spacing |",
          "| --- | ---: | ---: | ---: | ---: | ---: | ---: |"]
    detail, total_rooms, total_designs = [], 0, 0
    for level, (n, chosen) in enumerate(tiers):
        radius = ring(level)
        svg.append(f'<circle cx="{mid}" cy="{mid}" r="{radius:.0f}" fill="none" stroke="#cccccc"/>')
        svg.append(f'<text x="{mid + radius * math.cos(math.radians(9)) + 4:.0f}" y="{mid - radius * math.sin(math.radians(9)):.0f}" '
                   f'fill="#333333" font-weight="bold" font-size="13">{n}</text>')
        if not chosen:
            md.append(f"| {'base' if level == 0 else 'octave ' + str(level)} | {n} | 1 | 1 | — | — | — |")
            detail += [f"## {n}\n", "The main cardioid itself: the home base, with a single challenge. No table entry.\n"]
            total_rooms += 1
            total_designs += 1
            continue
        slots, step = wall_slots(chosen)
        pairs = sum(1 for r in chosen if rooms_of(r) == 2)
        singles = len(chosen) - pairs
        total_rooms += len(slots)
        total_designs += len(chosen)
        md.append(f"| {'base' if level == 0 else 'octave ' + str(level)} | {n} | {len(slots)} | {len(chosen)} | {pairs} | {singles} | {step:.1f}° |")
        detail += [f"## {n}\n",
                   "| Order | Label | Angle | Side | Name | Kind | Magnitude | Core point (x, y) | Mirror | Thumbnail |",
                   "| ---: | --- | ---: | --- | --- | --- | ---: | --- | --- | --- |"]
        for slot in sorted(slots, key=lambda s_: s_["order"]):
            r = slot["row"]
            y = abs(r["core"]["y"]) * (-1 if slot["angle"] < 0 else 1)
            if slot["side"] == "axis":
                y = 0.0
            thumb = r.get("thumbnail_name") or ""
            thumb = "—" if thumb in ("", "NULL", "undefined") else f"`{thumb}`"
            where = f"{slot['angle']:+.1f}°" + (f" (stack {slot['stack'] + 1})" if slot["side"] == "axis" else "")
            detail.append(f"| {slot['order']} | {slot['label']} | {where} | {slot['side']} | `{r['name']}` | {r['kind']} | "
                          f"{r['magnitude']:.3g} | {r['core']['x']:.5f}, {y:.5f} | {slot['mirror']} | {thumb} |")
            rr = radius - 21 * slot.get("stack", 0) if slot["side"] == "axis" else radius
            x = mid + rr * math.cos(math.radians(slot["angle"]))
            yy = mid - rr * math.sin(math.radians(slot["angle"]))
            shape = SHAPES[r["kind"]]
            fill = "#ffffff" if slot["label"].endswith("'") else "#dddddd"
            if shape == "circle":
                svg.append(f'<circle cx="{x:.1f}" cy="{yy:.1f}" r="11" fill="{fill}" stroke="#222222"/>')
            elif shape == "square":
                svg.append(f'<rect x="{x - 10:.1f}" y="{yy - 10:.1f}" width="20" height="20" fill="{fill}" stroke="#222222"/>')
            else:
                svg.append(f'<polygon points="{x:.1f},{yy - 13:.1f} {x + 13:.1f},{yy:.1f} {x:.1f},{yy + 13:.1f} {x - 13:.1f},{yy:.1f}" fill="{fill}" stroke="#222222"/>')
            svg.append(f'<text x="{x:.1f}" y="{yy + 4:.1f}" text-anchor="middle" font-size="9" fill="#111111">{slot["label"].replace(chr(39), "′")}</text>')
        detail.append("")
    door = ring(len(tiers) - 1) + 34
    svg += [f'<rect x="{mid + door - 7:.0f}" y="{mid - 20}" width="14" height="40" fill="#444444"/>',
            f'<text x="{mid + door:.0f}" y="{mid + 36}" text-anchor="middle" fill="#333333">door</text>',
            f'<circle cx="{mid}" cy="{mid}" r="14" fill="none" stroke="#666666"/>',
            f'<text x="{mid}" y="{mid + 30}" text-anchor="middle" fill="#555555" font-size="10">transport disk</text>',
            f'<circle cx="40" cy="{size + 30}" r="9" fill="#dddddd" stroke="#222222"/><text x="56" y="{size + 34}">node</text>',
            f'<polygon points="120,{size + 19} 131,{size + 30} 120,{size + 41} 109,{size + 30}" fill="#dddddd" stroke="#222222"/><text x="138" y="{size + 34}">freeform</text>',
            f'<rect x="216" y="{size + 21}" width="18" height="18" fill="#dddddd" stroke="#222222"/><text x="242" y="{size + 34}">inline (on the axis)</text>',
            f'<circle cx="392" cy="{size + 30}" r="9" fill="#ffffff" stroke="#222222"/><text x="408" y="{size + 34}">white = reflection (negative-i)</text>',
            "</svg>"]
    md.append(f"\nWorld total: **{total_rooms}** torch rooms from **{total_designs}** designs.\n")
    return md + detail, svg, total_rooms, total_designs


def write(name, lines):
    path = os.path.join(HERE, name)
    open(path, "w", encoding="utf-8", newline="").write("\n".join(lines).replace("\n", "\r\n") + "\r\n")
    return path


def main():
    sel = json.load(open(os.path.join(HERE, "selection.json"), encoding="utf-8"))
    rows, text = parse_dump(os.path.join(ROOT, sel["source"]))
    done = re.search(r"Dump completed on (\S+)", text)
    today = datetime.date.today().isoformat()
    extra = int(sel.get("candidates", 6))
    by_number = {}
    for r in rows:
        by_number.setdefault(r["pattern"], []).append(r)
    for extra_row in sel.get("derived", {}).get("entries", []):
        by_number.setdefault(int(extra_row["pattern"]), []).append(dict(extra_row))
    for mine in by_number.values():
        mine.sort(key=lambda r: -r["magnitude"])
    source = [
        "## Source and limits\n",
        f"- Source: `{sel['source']}`, {len(rows)} rows, dump completed "
        f"{done.group(1) if done else 'unknown'}. **The live `free_bailiwicks` table may have changed since.**",
        "- Entries are ranked by magnitude **within their own number**, never across numbers.",
        "- The table lists positive-i forms only. A node or freeform minibrot counts as **2 rooms** "
        "(itself and its negative-i reflection); an inline minibrot counts as **1**.",
        "- The table holds circular nodes attached directly to the main cardioid, and freeform and "
        "inline minibrots. It has **no rows for 1 or 2**, and none for nodes attached to other "
        "nodes. The inline nodes of the doubling chain on the real axis (2, 4, 8, 16) are **derived**: "
        "their core points were computed, not read from the table (see `selection.json`). "
        "Numbers without entries are given a fixed count.",
        "- Magnitude is the distance from the core point to the first octave: an ordering scale, not a true size.\n",
    ]
    world_index = []
    overview = [f"---\nid: WORLDS-MANIFEST\ntitle: Destination manifest\ntype: manifest\nstate: proposed\n"
                f"experiences: [main-arc, torch-room]\nlinks: [I-0012, I-0013, X-0002, X-0003]\nupdated: {today}\n---\n",
                "# Destination manifest\n",
                "_Generated by `build_manifest.py` from `selection.json`. Do not edit by hand. Every "
                "selection here is a **proposal**; the user decides._\n",
                "Which bailiwicks become torch rooms in the first release, under each configuration "
                "being compared. Rules: [I-0012](../ideas/I-0012-choosing-destinations.md). "
                "Configurations: [I-0013](../ideas/I-0013-torches-one-to-eight.md).\n"] + source
    for key, cfg in sel["configurations"].items():
        detail = [f"---\nid: WORLDS-MANIFEST-{key}\ntitle: Destination manifest, configuration {key}\n"
                  f"type: manifest\nstate: proposed\nexperiences: [main-arc, torch-room]\n"
                  f"links: [WORLDS-MANIFEST, I-0012, I-0013]\nupdated: {today}\n---\n",
                  f"# Configuration {key}: {cfg['title']}\n",
                  "_Generated by `build_manifest.py`; do not edit by hand. Summary and source notes: "
                  "[MANIFEST.md](MANIFEST.md)._\n"]
        summary = ["| Number | Torch | Nodes | Inline | Freeform | Torch rooms | Designs to build | Smallest magnitude taken | Catalogued (node / inline / freeform) |",
                   "| ---: | :---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |"]
        total = builds = 0
        numbers = sorted(set(map(int, cfg.get("fixed", {}))) | set(map(int, cfg["numbers"])))
        for n in numbers:
            torch = "yes" if n in cfg.get("torches", []) else "—"
            if str(n) in cfg.get("fixed", {}):
                count = int(cfg["fixed"][str(n)])
                total += count
                builds += count
                summary.append(f"| {n} | {torch} | — | — | — | **{count}** | {count} | — | not in the table |")
                detail += [f"## {n}\n", f"Not in the table. Fixed at **{count}** torch room(s).\n"]
                continue
            mine = by_number.get(n, [])
            chosen = choose(mine, cfg["numbers"][str(n)])
            rooms = sum(rooms_of(r) for r in chosen)
            total += rooms
            builds += len(chosen)
            group = lambda r: "inline" if r["kind"] == "inline node" else r["kind"]
            c = {k: sum(1 for r in mine if group(r) == k) for k in ("node", "inline", "freeform")}
            s = {k: sum(1 for r in chosen if group(r) == k) for k in ("node", "inline", "freeform")}
            smallest = f"{min(r['magnitude'] for r in chosen):.3g}" if chosen else "—"
            summary.append(f"| {n} | {torch} | {s['node']} | {s['inline']} | {s['freeform']} | **{rooms}** | {len(chosen)} | "
                           f"{smallest} | {c['node']} / {c['inline']} / {c['freeform']} |")
            waiting = [r for r in mine if r not in chosen][:extra]
            detail += [f"## {n}\n",
                       f"Catalogued: {c['node']} nodes, {c['inline']} inline, {c['freeform']} freeform. "
                       f"Selected: {len(chosen)} entries, **{rooms} torch rooms**.\n",
                       "**Selected**\n"] + table(chosen, mine) + ["", "**Next in line**\n"]
            detail += (table(waiting, mine) if waiting else ["None: every catalogued entry is selected."]) + [""]
        overview += [f"## Configuration {key}: {cfg['title']}\n"] + summary + [
            f"\nTotal: **{total}** torch rooms (challenges), from **{builds}** designs to build "
            "(a reflected pair is one design used twice). Detail and next-in-line candidates: "
            f"[MANIFEST-{key}.md](MANIFEST-{key}.md).\n"]
        print("wrote", write(f"MANIFEST-{key}.md", detail), "rooms", total)
        if key == sel.get("layout_configuration"):
            top = max(numbers)
            index = ["## Worlds (emblem-ring layouts)\n",
                     f"From configuration {key}. Each torch world is its base number plus its octaves.\n",
                     "| World | Numbers | Torch rooms | Designs | Layout |", "| ---: | --- | ---: | ---: | --- |"]
            for base in cfg.get("torches", []):
                tiers, n = [], base
                while n <= top:
                    tiers.append((n, choose(by_number.get(n, []), cfg["numbers"][str(n)]) if str(n) in cfg["numbers"] else []))
                    n *= 2
                md, svg, w_rooms, w_designs = world_files(base, tiers, today, key)
                write(f"WORLD-{base:02d}.md", md)
                write(f"WORLD-{base:02d}.svg", svg)
                index.append(f"| {base} | {', '.join(str(t[0]) for t in tiers)} | {w_rooms} | {w_designs} | "
                             f"[WORLD-{base:02d}.md](WORLD-{base:02d}.md) |")
            world_index = index + [""]
    overview += world_index
    print("wrote", write("MANIFEST.md", overview))


if __name__ == "__main__":
    main()
