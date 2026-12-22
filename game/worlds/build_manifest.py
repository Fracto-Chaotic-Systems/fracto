"""Rebuild the destination manifests from a free_bailiwicks dump and selection.json.

Usage (from the repository root):  python game/worlds/build_manifest.py
Writes MANIFEST.md (comparison of the configurations) and MANIFEST-<key>.md
(detail for each). Document tooling only; no game rules live here.
"""
import json, os, re, datetime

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
    return 1 if row["kind"] == "inline" else 2


def choose(mine, spec):
    """Largest `entries` by magnitude, plus the largest inline ones up to `inline`."""
    chosen = list(mine[:int(spec.get("entries", 0))])
    need = int(spec.get("inline", 0)) - sum(1 for r in chosen if r["kind"] == "inline")
    for r in mine:
        if need <= 0:
            break
        if r["kind"] == "inline" and r not in chosen:
            chosen.append(r)
            need -= 1
    chosen.sort(key=lambda r: -r["magnitude"])
    return chosen


def table(rows_, mine):
    lines = ["| Rank in number | Name | Kind | Magnitude | Core point (x, y) | Rooms |",
             "| ---: | --- | --- | ---: | --- | ---: |"]
    for r in rows_:
        lines.append(f"| {mine.index(r) + 1} | `{r['name']}` | {r['kind']} | {r['magnitude']:.3g} | "
                     f"{r['core']['x']:.5f}, {abs(r['core']['y']):.5f} | {rooms_of(r)} |")
    return lines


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
        "nodes (the doubling chain 2, 4, 8, 16 on the real axis). Numbers without rows are given a fixed count.",
        "- Magnitude is the distance from the core point to the first octave: an ordering scale, not a true size.\n",
    ]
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
        summary = ["| Number | Torch | Nodes | Inline | Freeform | Torch rooms | Smallest magnitude taken | Catalogued (node / inline / freeform) |",
                   "| ---: | :---: | ---: | ---: | ---: | ---: | ---: | --- |"]
        total = 0
        numbers = sorted(set(map(int, cfg.get("fixed", {}))) | set(map(int, cfg["numbers"])))
        for n in numbers:
            torch = "yes" if n in cfg.get("torches", []) else "—"
            if str(n) in cfg.get("fixed", {}):
                count = int(cfg["fixed"][str(n)])
                total += count
                summary.append(f"| {n} | {torch} | — | — | — | **{count}** | — | not in the table |")
                detail += [f"## {n}\n", f"Not in the table. Fixed at **{count}** torch room(s).\n"]
                continue
            mine = by_number.get(n, [])
            chosen = choose(mine, cfg["numbers"][str(n)])
            rooms = sum(rooms_of(r) for r in chosen)
            total += rooms
            c = {k: sum(1 for r in mine if r["kind"] == k) for k in ("node", "inline", "freeform")}
            s = {k: sum(1 for r in chosen if r["kind"] == k) for k in ("node", "inline", "freeform")}
            smallest = f"{min(r['magnitude'] for r in chosen):.3g}" if chosen else "—"
            summary.append(f"| {n} | {torch} | {s['node']} | {s['inline']} | {s['freeform']} | **{rooms}** | "
                           f"{smallest} | {c['node']} / {c['inline']} / {c['freeform']} |")
            waiting = [r for r in mine if r not in chosen][:extra]
            detail += [f"## {n}\n",
                       f"Catalogued: {c['node']} nodes, {c['inline']} inline, {c['freeform']} freeform. "
                       f"Selected: {len(chosen)} entries, **{rooms} torch rooms**.\n",
                       "**Selected**\n"] + table(chosen, mine) + ["", "**Next in line**\n"]
            detail += (table(waiting, mine) if waiting else ["None: every catalogued entry is selected."]) + [""]
        overview += [f"## Configuration {key}: {cfg['title']}\n"] + summary + [
            f"\nTotal: **{total}** torch rooms (challenges). Detail and next-in-line candidates: "
            f"[MANIFEST-{key}.md](MANIFEST-{key}.md).\n"]
        print("wrote", write(f"MANIFEST-{key}.md", detail), "rooms", total)
    print("wrote", write("MANIFEST.md", overview))


if __name__ == "__main__":
    main()
