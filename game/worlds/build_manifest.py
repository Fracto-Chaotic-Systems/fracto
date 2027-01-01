"""Rebuild the destination manifests from a free_bailiwicks dump and selection.json.

Usage (from the repository root):  python game/worlds/build_manifest.py
Writes sdk/game/WorldLayouts.js (the layouts as data for the UI), MANIFEST.md
(comparison of the configurations), MANIFEST-<key>.md
(detail for each) and, for the configuration named in "layout_configuration",
one WORLD-NN.md and WORLD-NN.svg per torch world with a proposed emblem-wall
layout. Document tooling only; no game rules live here.
"""
import colorsys
import subprocess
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
        slots.append({"label": tag + "a", "angle": step * i, "side": "positive-i", "row": r, "mirror": tag + "b", "order": order + 1})
        slots.append({"label": tag + "b", "angle": -step * i, "side": "negative-i (reflection)", "row": r, "mirror": tag + "a", "order": order + 2})
        order += 2
    for r in singles:
        order += 1
        slots.append({"label": label(r), "angle": 180.0, "side": "axis", "row": r, "mirror": "—", "order": order})
    return slots, step


# Human scale (user, 2026-12-22): "the Torch 15 room would measure between 6m to 7m across".
# The room's measures are set in metres, at sizes a person can use, and the plan is drawn at
# 13.5 mm per plan unit, so that the 3D models of rooms, pedestals and holograms share one
# measure. The scale and the sizes below are working values, to be confirmed by the user.
METRES_PER_UNIT = 0.0135
units = lambda metres: metres / METRES_PER_UNIT

# Plan-view measures. These rooms are meant to feel like sacred places: when in doubt, err towards expanse.
PEDESTAL_M = 0.50       # diameter of a pedestal (user, 2026-12-24; material torch-room-pedestal, 0.10 m tall)
PERSONAL_M = 0.60       # clear radius kept round every pedestal: to its neighbours, the steps in front, the wall behind
WALKWAY_M = 0.75        # width of the carpeted walking path of an outer ring; it runs to the edge of its tier
AISLE_M = 1.20          # width of the east aisle, from the doorway to the centre floor
WEST_AISLE_M = 0.90     # width of the west aisle, from the centre floor to the back
# The doorway is a lowercase pi, two upright columns under a wide straight lintel, made for docents, 1.22 to 1.37 m
# tall, and for nobody else (user, 2026-12-30). Over the tallest there is as much room as a 2.10 m door leaves a
# person. The opening is a golden rectangle (user), and the rest goes on from it by the same ratio:
# width, height and lintel are as 1 to PHI to PHI squared; a column is as wide as the opening divided by PHI
# squared, the lintel as high as a column is wide divided by PHI.
PHI = (1 + math.sqrt(5)) / 2
DOOR_HEIGHT_M = 1.65    # height of the opening, to the underside of the lintel
DOOR_WIDTH_M = DOOR_HEIGHT_M / PHI
COLUMN_WIDTH_M = DOOR_WIDTH_M / PHI ** 2
DOOR_ELEVATION_M = 0.0  # the threshold is level with the centre floor (user, 2026-12-30): the east aisle is cut through the tiers
DISK_M = 1.20           # diameter of the transport disk
FLOOR_M = 1.80          # least radius of the centre floor: the disk and standing room round it
RISER_M = 0.10          # as high as a pedestal, the best step for docents (user, 2026-12-30); each octave's tier is one step above the tier inside it; the tier's edge is the step. The innermost ring is on the floor
STAIR_TREAD_M = 0.25    # depth of a stair between the way to the door and a walking path more than one step above it (user, 2027-01-01)
# The fan of torches over the lintel is that of the component torch_wall (torch-wall.construction.json, in its
# metres), as many times smaller as this lintel is shorter than that one, torches and flames with it (user,
# 2026-12-30). Only the arch rises higher (user, 2026-12-30): its ends stay, its crown stands above them by half its
# width divided by PHI squared.
LINTEL_LENGTH_M, LINTEL_HEIGHT_M = DOOR_HEIGHT_M * PHI, COLUMN_WIDTH_M / PHI
FAN_SCALE = 5.2 / LINTEL_LENGTH_M
FAN_POINT, FAN_ANGLE, FAN_BOW, FAN_LINTEL_TOP = -5.37, 30.0, (5.0, 1.25, 0.3), 3.0594

PERSONAL, WALKWAY, AISLE, WEST_AISLE = units(PERSONAL_M), units(WALKWAY_M), units(AISLE_M), units(WEST_AISLE_M)
INLINE_GAP = units(WEST_AISLE_M + PEDESTAL_M)  # two inline pedestals as a pair, the west aisle passing between
FLOOR, DOOR_HALF, DISK = units(FLOOR_M), units(DOOR_WIDTH_M / 2), units(DISK_M / 2)
TORCHES = (1, 3, 5, 7, 9, 11, 13, 15)


def torch_fan():
    """Where the torches are fixed: (number, metres from the middle along the wall, metres above the lintel, tilt).

    In torch_wall every torch points away from one point far below the floor, by equal angles; each is mounted where
    its line meets an elliptical bow over the lintel. Distances from the middle, tilts and the ends of the arch are
    those; between its ends it is part of a circle.
    """
    half, rise, clear = FAN_BOW
    middle = FAN_LINTEL_TOP + clear - rise - FAN_POINT  # of the bow, above the common point
    bow = []
    for i, number in enumerate(TORCHES):
        tilt = FAN_ANGLE - i * 2 * FAN_ANGLE / (len(TORCHES) - 1)
        s, c = math.sin(math.radians(tilt)), math.cos(math.radians(tilt))
        # (s t / half)^2 + ((c t - middle) / rise)^2 = 1, the farther of the two places
        a, b, d = (s / half) ** 2 + (c / rise) ** 2, -2 * c * middle / rise ** 2, (middle / rise) ** 2 - 1
        t = (-b + math.sqrt(b * b - 4 * a * d)) / (2 * a)
        bow.append((number, s * t / FAN_SCALE, (c * t + FAN_POINT - FAN_LINTEL_TOP) / FAN_SCALE, tilt))
    _, wide, foot, _ = bow[0]
    crown = wide / PHI ** 2
    radius = (wide ** 2 + crown ** 2) / (2 * crown)
    return [(number, along, foot + crown - radius + math.sqrt(radius ** 2 - along ** 2), tilt)
            for number, along, _, tilt in bow]


def room_plan(tiers):
    """Sizes of one world's room, worked out from what its emblems need.

    A number with no emblems of its own (1, the home base) has no ring: the central disk
    stands for it. Each ring's radius is the smallest that (a) lets every pedestal stand
    with its personal space from every other, (b) keeps the pair nearest the door clear of
    the aisle, and (c) leaves room, inside the ring, for its own step and (outer rings) the
    walking path, beyond the personal space of the ring below. Inline pedestals stand on
    the ring at the west: one alone on the axis, two as a pair straddling it, closer
    together than other neighbours. The innermost ring stands on the centre floor, level with
    the carpet round the transport disk (user, 2026-12-24); every further ring stands on its
    own tier, one riser above the tier inside it. The wall stands one personal space behind the outermost ring; the
    doorway is in the wall at the east, with a straight lintel, its threshold level with the
    centre floor: the east aisle is a passage cut through the tiers, whose sides are as high as the
    tier beside them. Outer rings have a walking path from that passage round to the west aisle,
    which does climb the tiers, a step at each.
    """
    rings, below = [], FLOOR
    for n, chosen in tiers:
        if not chosen:
            continue
        slots, step = wall_slots(chosen)
        level = len(rings)
        inline = [s_ for s_ in slots if s_["side"] == "axis"]
        pairs = (len(slots) - len(inline)) // 2
        depth = PERSONAL + (WALKWAY if level else 0)

        def place(radius):
            if len(inline) == 2:  # a pair straddling the axis; the larger on the positive-i side
                offset = math.degrees(math.asin(INLINE_GAP / 2 / radius))
                inline[0]["angle"], inline[1]["angle"] = 180.0 - offset, -(180.0 - offset)
            return [(s_, radius * math.cos(math.radians(s_["angle"])), radius * math.sin(math.radians(s_["angle"])))
                    for s_ in slots]

        def crowded(radius):
            placed = place(radius)
            for i, (one, x1, y1) in enumerate(placed):
                if one["side"] != "axis" and abs(y1) < AISLE / 2 + PERSONAL:
                    return True
                for other, x2, y2 in placed[i + 1:]:
                    least = INLINE_GAP if one["side"] == other["side"] == "axis" else 2 * PERSONAL
                    if math.hypot(x1 - x2, y1 - y2) < least - 1e-6:
                        return True
            return False

        radius = below + depth
        while crowded(radius):
            radius += 0.5
        place(radius)
        walkway = None
        if level:
            path = radius - PERSONAL - WALKWAY / 2
            reach = math.degrees(math.asin(AISLE / 2 / path))
            back = math.degrees(math.asin(WEST_AISLE / 2 / path))
            walkway = {"radius": round(path, 1), "width": round(WALKWAY, 1), "from": round(reach, 2), "to": round(180 - back, 2)}
        rings.append({"number": n, "tier": level + 1, "elevation_m": round(level * RISER_M, 2),
                      "radius": round(radius, 1), "riser": round(radius - depth, 1) if level else None,
                      "walkway": walkway, "step": step, "pairs": pairs, "inline": len(inline), "slots": slots})
        below = radius + PERSONAL
    wall = below
    half = math.degrees(math.asin(DOOR_HALF / wall))
    # The west aisle runs from the centre floor back to the outermost walking path.
    west = rings[-1]["radius"] - PERSONAL if len(rings) > 1 else None
    extent = round(wall + 34)
    return {"rings": rings, "floor": round(rings[0]["radius"] - PERSONAL, 1), "wall": round(wall, 1), "aisle": round(AISLE, 1), "west_aisle": west,
            "west_aisle_width": round(WEST_AISLE, 1), "personal": round(PERSONAL, 2), "inline_gap": round(INLINE_GAP, 2),
            "disk": round(DISK, 1), "metres_per_unit": METRES_PER_UNIT, "extent": extent,
            # Markers and lettering are enlarged in the big rooms so they stay readable; at 1 they are true to scale.
            "marker_scale": round(min(2.0, max(1.0, extent / 420)), 2),
            "riser_m": RISER_M,
            # A walking path ends at the way to the door: one step above it, or by stairs cut into its tier, one
            # for each further step, as deep as this.
            "stair_tread_m": STAIR_TREAD_M if len(rings) > 1 else None,
            "door": {"half_width": round(DOOR_HALF, 2), "half_angle": round(half, 2), "width_m": round(DOOR_WIDTH_M, 4), "height_m": DOOR_HEIGHT_M, "elevation_m": DOOR_ELEVATION_M,
                     "lintel_length_m": round(LINTEL_LENGTH_M, 3), "lintel_height_m": round(LINTEL_HEIGHT_M, 3),
                     "column_width_m": round(COLUMN_WIDTH_M, 3)},
            # The east aisle where it is cut through the tiers: from the first riser to the wall.
            "passage": {"from": rings[1]["riser"], "half_width": round(AISLE / 2, 2)} if len(rings) > 1 else None,
            # Each torch: its angle on the wall, its height above the centre floor, its tilt to the side.
            "torches": [{"number": number, "angle": round(math.degrees(units(along) / wall), 2),
                         "height_m": round(DOOR_ELEVATION_M + DOOR_HEIGHT_M + LINTEL_HEIGHT_M + up, 3), "tilt": round(tilt, 2)}
                        for number, along, up, tilt in torch_fan()],
            # Their size, to that of the library's wall torch.
            "torch_scale": round(1 / FAN_SCALE, 4)}


def hue(n):
    return int(360 * (math.log2(n) % 1))


def emblem_views(slot):
    """Where an emblem's destination is on the map, for the UI's detail renderings.

    `core` is the core point; `view` is the stored display window (focal point and scope),
    or a window round the core point when none is stored. A reflection has both mirrored
    in the real axis.
    """
    row, sign = slot["row"], -1 if slot["label"].endswith("b") else 1
    core = {"x": row["core"]["x"], "y": sign * abs(row["core"]["y"])}
    if slot["side"] == "axis":
        core["y"] = 0.0
    # The derived doubling chain runs west along the real axis.
    if row["kind"] == "inline node":
        octave = {"x": core["x"] - row["magnitude"], "y": 0.0}
    else:
        octave = json.loads(row["octave_point"])
        octave = {"x": octave["x"], "y": sign * abs(octave["y"]) if core["y"] else 0.0}
    view = {"x": core["x"], "y": core["y"], "scope": round(max(row["magnitude"] * 6, 1e-9), 12)}
    try:
        stored = json.loads(row.get("display_settings") or "")
        focal, scope = stored["focal_point"], float(stored["scope"])
        if scope > 0:
            view = {"x": float(focal["x"]), "y": sign * abs(float(focal["y"])) if core["y"] else float(focal["y"]),
                    "scope": scope}
    except (ValueError, KeyError, TypeError):
        pass
    return {"core": core, "octave": octave, "view": view}


def hsl(h, saturation, lightness):
    """Hex colour, so the drawing does not depend on a viewer's support for hsl()."""
    r, g, b = colorsys.hls_to_rgb(h / 360, lightness / 100, saturation / 100)
    return f"#{round(r * 255):02x}{round(g * 255):02x}{round(b * 255):02x}"


def plan_svg(base, plan):
    """The plan of one world's room as SVG lines."""
    e, top = plan["extent"], 44
    cx, cy = e, top + e
    pt = lambda r, deg: (cx + r * math.cos(math.radians(deg)), cy - r * math.sin(math.radians(deg)))
    def arc(r, a0, a1):  # counter-clockwise on the page from a0 to a1 (degrees, a1 > a0)
        (x0, y0), (x1, y1) = pt(r, a0), pt(r, a1)
        return f"M{x0:.1f},{y0:.1f} A{r:.1f},{r:.1f} 0 {1 if a1 - a0 > 180 else 0} 0 {x1:.1f},{y1:.1f}"
    rings, wall, half = plan["rings"], plan["wall"], plan["door"]["half_angle"]
    world_hue = hue(base)
    svg = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {2 * e} {top + 2 * e + 48}" font-family="sans-serif" font-size="12">',
           f'<rect width="{2 * e}" height="{top + 2 * e + 48}" fill="#ffffff"/>',
           f'<text x="20" y="28" font-size="18" fill="#111111">World {base}: proposed torch room (plan view)</text>']

    # Tiers, outermost first, so each lower tier is painted over the one above it.
    for ring in reversed(rings):
        outer = wall if ring is rings[-1] else rings[ring["tier"]]["riser"]  # tier k is rings[k - 1]
        svg.append(f'<circle cx="{cx}" cy="{cy}" r="{outer:.1f}" fill="{hsl(0, 0, max(84, 99 - 3 * ring["tier"]))}"/>')
    svg.append(f'<circle cx="{cx}" cy="{cy}" r="{plan["floor"]:.1f}" fill="{hsl(world_hue, 60, 78)}"/>')  # the basin is carpet
    k = plan["marker_scale"]
    carpet, carpet_edge = hsl(world_hue, 60, 78), hsl(world_hue, 55, 42)
    # Carpet, in the world's colour: the basin (centre floor) round the transport disk, the walking path
    # of each outer ring, laid to the edge of its tier, and the aisles: the east one level all the way to
    # the door, the west one laid over the tier edges, stepping up with them. A lone inline pedestal stands on the west aisle.
    for ring in rings:
        w = ring["walkway"]
        if w:
            for a0, a1 in ((w["from"], w["to"]), (-w["to"], -w["from"])):
                svg.append(f'<path d="{arc(w["radius"], a0, a1)}" fill="none" stroke="{carpet}" stroke-width="{w["width"]}"/>')
    x0, x1 = cx + plan["floor"], cx + wall * math.cos(math.radians(half))
    h = plan["aisle"] / 2
    svg.append(f'<rect x="{x0:.1f}" y="{cy - h:.1f}" width="{x1 - x0:.1f}" height="{2 * h:.1f}" fill="{carpet}"/>')
    west = plan["west_aisle"]
    if west:
        hw = plan["west_aisle_width"] / 2
        svg.append(f'<rect x="{cx - west:.1f}" y="{cy - hw:.1f}" width="{west - plan["floor"]:.1f}" height="{2 * hw:.1f}" fill="{carpet}"/>')
    # The edge of each tier is the one step up to it, drawn over the west aisle's carpet, because that
    # rises with the tier. At the passage to the door the edges turn and run along it to the wall.
    # The innermost ring has none: it is on the floor.
    for ring in rings[1:]:
        gap = math.degrees(math.asin(h / ring["riser"]))
        svg.append(f'<path d="{arc(ring["riser"], gap, 360 - gap)}" fill="none" stroke="#555555" stroke-width="2.2"/>')
    if plan["passage"]:
        x0, x1 = (cx + math.sqrt(r * r - h * h) for r in (plan["passage"]["from"], wall))
        for y in (cy - h, cy + h):
            svg.append(f'<line x1="{x0:.1f}" y1="{y:.1f}" x2="{x1:.1f}" y2="{y:.1f}" stroke="#555555" stroke-width="2.2"/>')
    # The stairs from that way up to the walking paths that lie more than one step above it: their edges, and
    # the side of the tier beside them.
    for ring in rings[2:]:
        inner, outer = ring["riser"], ring["walkway"]["radius"] + ring["walkway"]["width"] / 2
        deep = [h + step * units(STAIR_TREAD_M) for step in range(1, ring["tier"] - 1)]
        for sign in (1, -1):
            for z in deep:
                x0, x1 = (cx + math.sqrt(r * r - z * z) for r in (inner, outer))
                svg.append(f'<line x1="{x0:.1f}" y1="{cy - sign * z:.1f}" x2="{x1:.1f}" y2="{cy - sign * z:.1f}" stroke="#555555" stroke-width="1.4"/>')
            a0, a1 = (math.degrees(math.asin(z / outer)) for z in (h, deep[-1]))
            svg.append(f'<path d="{arc(outer, *((a0, a1) if sign > 0 else (-a1, -a0)))}" fill="none" stroke="#555555" stroke-width="1.4"/>')
    # The line a docent keeps to: the middle of each walking path. (The axis line marks the middle of the aisles.)
    for ring in rings:
        w = ring["walkway"]
        if w:
            for a0, a1 in ((w["from"], w["to"]), (-w["to"], -w["from"])):
                svg.append(f'<path d="{arc(w["radius"], a0, a1)}" fill="none" stroke="{carpet_edge}" stroke-width="0.8" stroke-dasharray="5 4"/>')
    svg.append(f'<line x1="6" y1="{cy}" x2="{2 * e - 6}" y2="{cy}" stroke="#999999" stroke-dasharray="6 5"/>')
    # Wall, doorway with a straight lintel, and the arc of torches on the curved wall.
    svg.append(f'<path d="{arc(wall, half, 360 - half)}" fill="none" stroke="#444444" stroke-width="5"/>')
    (dx, dy0), (_, dy1) = pt(wall, half), pt(wall, -half)
    svg.append(f'<line x1="{dx:.1f}" y1="{dy0:.1f}" x2="{dx:.1f}" y2="{dy1:.1f}" stroke="#444444" stroke-width="2" stroke-dasharray="7 3"/>')
    svg.append(f'<text x="{cx + wall + 8:.1f}" y="{cy - 6:.1f}" fill="#333333" font-size="{12 * k:.0f}">door</text>')
    for torch in plan["torches"]:
        x, y = pt(wall - 8 * k, torch["angle"])
        svg.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{4.5 * k:.1f}" fill="{hsl(hue(torch["number"]), 80, 50)}" stroke="#222222" stroke-width="0.6"><title>torch {torch["number"]}</title></circle>')
    for ring in rings:
        r = ring["radius"]
        svg.append(f'<circle cx="{cx}" cy="{cy}" r="{r:.1f}" fill="none" stroke="{hsl(world_hue, 55, 45)}" stroke-width="1.2" stroke-dasharray="2 4"/>')
        x, y = pt(r, ring["step"] / 2 if ring["pairs"] else 24)
        svg.append(f'<text x="{x:.1f}" y="{y + 4:.1f}" text-anchor="middle" font-weight="bold" font-size="{13 * k:.0f}" fill="#222222" stroke="#ffffff" stroke-width="3" paint-order="stroke">{ring["number"]}</text>')
        for slot in ring["slots"]:
            x, y = pt(r, slot["angle"])
            if slot["angle"] != 180.0:  # the docent's step off the pedestal, towards the centre
                target = ring["walkway"]["radius"] if ring["walkway"] else plan["floor"]
                (sx, sy), (tx, ty) = pt(r - 13 * k, slot["angle"]), pt(target, slot["angle"])
                svg.append(f'<line x1="{sx:.1f}" y1="{sy:.1f}" x2="{tx:.1f}" y2="{ty:.1f}" stroke="{carpet_edge}" stroke-dasharray="2 3"/>')
            shape = SHAPES[slot["row"]["kind"]]
            fill = "#ffffff" if slot["label"].endswith("b") else "#dddddd"
            if shape == "circle":
                svg.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{11 * k:.1f}" fill="{fill}" stroke="#222222"/>')
            elif shape == "square":
                svg.append(f'<rect x="{x - 10 * k:.1f}" y="{y - 10 * k:.1f}" width="{20 * k:.1f}" height="{20 * k:.1f}" fill="{fill}" stroke="#222222"/>')
            else:
                d = 13 * k
                svg.append(f'<polygon points="{x:.1f},{y - d:.1f} {x + d:.1f},{y:.1f} {x:.1f},{y + d:.1f} {x - d:.1f},{y:.1f}" fill="{fill}" stroke="#222222"/>')
            svg.append(f'<text x="{x:.1f}" y="{y + 3.5 * k:.1f}" text-anchor="middle" font-size="{9 * k:.1f}" fill="#111111">{slot["label"]}</text>')
    ly = top + 2 * e + 24
    svg += [f'<circle cx="{cx}" cy="{cy}" r="{plan["disk"]}" fill="#ffffff" stroke="#666666"/>',
            f'<text x="{cx}" y="{cy + plan["disk"] + 14 * k:.0f}" text-anchor="middle" fill="#555555" font-size="{10 * k:.0f}">transport disk</text>',
            f'<circle cx="30" cy="{ly}" r="9" fill="#dddddd" stroke="#222222"/><text x="46" y="{ly + 4}">node</text>',
            f'<polygon points="100,{ly - 11} 111,{ly} 100,{ly + 11} 89,{ly}" fill="#dddddd" stroke="#222222"/><text x="118" y="{ly + 4}">freeform</text>',
            f'<rect x="186" y="{ly - 9}" width="18" height="18" fill="#dddddd" stroke="#222222"/><text x="212" y="{ly + 4}">inline (on the axis)</text>',
            f'<circle cx="340" cy="{ly}" r="9" fill="#ffffff" stroke="#222222"/><text x="356" y="{ly + 4}">white = reflection (negative-i)</text>',
            "</svg>"]
    return svg


def world_files(base, tiers, today, key):
    """Markdown and SVG for one torch world: the base number and its octaves."""
    plan = room_plan(tiers)
    svg = plan_svg(base, plan)
    md = [f"---\nid: WORLD-{base:02d}\ntitle: World {base} — destinations and emblem rings\ntype: manifest\n"
          f"state: proposed\nexperiences: [torch-room, main-arc]\nlinks: [WORLDS-MANIFEST-{key}, I-0012, I-0013, I-0015, X-0003]\n"
          f"updated: {today}\n---\n",
          f"# World {base} — destinations and emblem rings\n",
          f"_Generated by `build_manifest.py` from configuration {key}; do not edit by hand. A proposal for "
          "designing the torch rooms; the user decides._\n",
          f"![Plan of the torch room](WORLD-{base:02d}.svg)\n",
          "## How to read the layout\n",
          "- The circular room is drawn from above. Its axis stands for the real axis of the map: the door to "
          "the challenge is in the outer wall at 0° (east) and inline entries stand at the far end, 180° (west): "
          "one alone on the axis, two as a pair straddling it, closer together than other neighbours.",
          "- A mirrored pair sits at the same angle on either side of the axis: the positive-i form at +angle, "
          "its reflection at −angle.",
          "- **Order of play:** the rooms are met by magnitude, largest first. The largest pair stands nearest "
          "the door at the east; the order runs westward round the ring and ends with the inline rooms, whose "
          "docents preside. Within a pair the positive-i room is listed first; that choice is a placeholder.",
          "- Each ring is one number. Emblems are floor-standing holograms on pedestals (I-0015). The base "
          "number is the innermost ring; each octave is a further ring. An octave is the parent of its base.",
          "- **Tiers:** the innermost ring stands on the centre floor, level with the circle of carpet round the "
          "transport disk; there is no step between them. Every further ring stands on its own tier, one step above "
          "the tier inside it. The edge of the tier is that step; a line marks it. A room with one ring is all on one level.",
          "- **Sizes come from the emblems, not from a common formula:** a ring is as large as its pedestals need "
          "to stand with the same personal space all round, clear of the aisle, and with room in "
          "front for its step and walking path. The measures are at the top of `room_plan` in `build_manifest.py`.",
          "- **Wall and doorway:** the wall stands one personal space behind the outermost ring. The doorway is in "
          "the wall, its threshold level with the centre floor; it has the shape of a lowercase pi, for docents to walk through and not larger, and its opening is a golden rectangle; its lintel is straight, while the arc of eight torches is fixed to the curved wall above it.",
          "- **The way to the door** is level: the east aisle is cut through the tiers, from the centre floor to the threshold. "
          "Its sides are as high as the tier beside them, one step more at each riser.",
          "- **Walking paths:** a docent steps off the pedestal towards the centre. From an outer ring the docent "
          "then follows the carpeted path in front of that ring, which runs to the edge of its tier, round to the "
          "west aisle, whose carpet runs over each tier edge, stepping up with it. The west aisle leads to the centre from the back. "
          "A pedestal that stands alone on the axis stands on the west aisle and closes it: out of respect nobody steps on, over or around another's pedestal, and the others find another way (user, 2027-01-01).",
          f"- **Steps and stairs at the way to the door** (user, 2027-01-01): there every walking path comes down to it, and its carpet with it. "
          f"The first tier is one step above the way; to each further tier stairs are cut into the tier, every step {RISER_M:.2f} m high and {STAIR_TREAD_M:.2f} m deep.",
          "- **Carpet and the docents' rule:** the basin round the transport disk, the aisles and the walking paths "
          "are carpet in the world's colour. Docents walk only on the carpet, along the middle of the path "
          "(dashed), turning tightly where paths meet; they never cut between the emblems (C-0003).",
          "- **Expanse:** these are sacred places; the measures are generous on purpose, and the centre floor is "
          "as wide as the innermost ring makes it.",
          "- **Drawing key:** dashed line = the axis; unbroken line = the edge of a tier, one step up, and along the way to the door the side of the tiers, with the stairs beside it; the world's colour = carpet (basin, aisles and walking paths), with the docents' line dashed; "
          "dotted spoke = a docent's hop from the pedestal to the nearest carpet; thick line = the wall; dashed chord = the lintel; "
          "coloured dots = the torches (1 at the positive-i end of the arc, 15 at the other).",
          "- **Codes** (ADR-0030): W world (the ring's own number), then N node, F freeform, I inline minibrot or D derived "
          "inline node with its count, then a above or b below the axis. `W5-N2b` is the second node of World 5, below the "
          "axis. What stands on the axis has no last letter. The plan leaves out the world, which is written on the ring. "
          "Shapes repeat the kind: circle, diamond, square.",
          "- Side rooms will be downward staircases between emblems; they are not placed yet.",
          "- In any one torch room, that room's own pedestal is empty (its docent waits there) and its emblem "
          "is shown large above the central plate.\n",
          "## Summary\n",
          f"Room diameter, wall to wall: **{2 * plan['wall'] * METRES_PER_UNIT:.1f} m**. Centre floor diameter "
          f"{2 * plan['floor'] * METRES_PER_UNIT:.1f} m.\n",
          "Measures common to every room (working values at human scale, to be confirmed):\n",
          "| Measure | Size |", "| --- | ---: |",
          f"| Pedestal diameter | {PEDESTAL_M:.2f} m |",
          "| Pedestal height | 0.10 m |",
          f"| Personal space round a pedestal (radius) | {PERSONAL_M:.2f} m |",
          f"| Pedestal to pedestal, at the least | {2 * PERSONAL_M:.2f} m |",
          f"| Inline pair, centre to centre | {WEST_AISLE_M + PEDESTAL_M:.2f} m |",
          f"| East aisle width | {AISLE_M:.2f} m |",
          f"| Threshold of the door above the centre floor | {DOOR_ELEVATION_M:.2f} m |",
          f"| West aisle width | {WEST_AISLE_M:.2f} m |",
          f"| Walking path width | {WALKWAY_M:.2f} m |",
          f"| Doorway, a lowercase pi: clear width × height, a golden rectangle | {DOOR_WIDTH_M:.2f} m × {DOOR_HEIGHT_M:.2f} m |",
          f"| Step up to each tier after the first (the tier's edge) | {RISER_M:.2f} m |",
          f"| Stairs beside the way to the door, depth of a step | {STAIR_TREAD_M:.2f} m |",
          f"| Transport disk diameter | {DISK_M:.2f} m |",
          f"| Its lintel, long × high | {LINTEL_LENGTH_M:.2f} m × {LINTEL_HEIGHT_M:.2f} m |",
          f"| Its columns, wide | {COLUMN_WIDTH_M:.2f} m |",
          "| Torches of the arc, apart along the wall | {:.2f} to {:.2f} m |".format(*(sorted(a[1] - b[1] for a, b in zip(torch_fan(), torch_fan()[1:]))[k] for k in (0, -1))),
          f"| Drawing scale | {METRES_PER_UNIT * 1000:.1f} mm per plan unit |\n",
          "| Ring | Number | Tier | Height above the centre floor | Diameter | Emblems (torch rooms) | Designs | Mirrored pairs | On the axis | Spacing |",
          "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |"]
    detail, total_rooms, total_designs = [], 0, 0
    for level, (n, chosen) in enumerate(tiers):
        ring = next((r_ for r_ in plan["rings"] if r_["number"] == n), None)
        name = "base" if level == 0 else "octave " + str(level)
        if not chosen:
            md.append(f"| {name} | {n} | floor | 0 m | — | 1 | 1 | — | — | — |")
            detail += [f"## {n}\n", "The main cardioid itself: the home base, with a single challenge. No table entry and no "
                       "ring: the central disk stands for it.\n"]
            total_rooms += 1
            total_designs += 1
            continue
        slots, step = ring["slots"], ring["step"]
        total_rooms += len(slots)
        total_designs += len(chosen)
        md.append(f"| {name} | {n} | {ring['tier']} | {ring['elevation_m']:.2f} m | {2 * ring['radius'] * METRES_PER_UNIT:.1f} m | {len(slots)} | {len(chosen)} | {ring['pairs']} | {ring['inline']} | {step:.1f}° |")
        detail += [f"## {n}\n",
                   "| Order | Code | Angle | Side | Name | Kind | Magnitude | Core point (x, y) | Mirror | Thumbnail |",
                   "| ---: | --- | ---: | --- | --- | --- | ---: | --- | --- | --- |"]
        for slot in sorted(slots, key=lambda s_: s_["order"]):
            r = slot["row"]
            y = abs(r["core"]["y"]) * (-1 if slot["angle"] < 0 else 1)
            if slot["side"] == "axis":
                y = 0.0
            thumb = r.get("thumbnail_name") or ""
            thumb = "—" if thumb in ("", "NULL", "undefined") else f"`{thumb}`"
            where = f"{slot['angle']:+.1f}°"
            detail.append(f"| {slot['order']} | W{n}-{slot['label']} | {where} | {slot['side']} | `{r['name']}` | {r['kind']} | "
                          f"{r['magnitude']:.3g} | {r['core']['x']:.5f}, {y:.5f} | {slot['mirror'] if slot['mirror'] == '—' else 'W%d-%s' % (n, slot['mirror'])} | {thumb} |")
        detail.append("")
    md.append(f"\nWorld total: **{total_rooms}** torch rooms from **{total_designs}** designs.\n")
    return md + detail, svg, total_rooms, total_designs, plan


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
            layout_worlds = []
            index = ["## Worlds (emblem-ring layouts)\n",
                     f"From configuration {key}. Each torch world is its base number plus its octaves.\n",
                     "| World | Numbers | Torch rooms | Designs | Layout |", "| ---: | --- | ---: | ---: | --- |"]
            for base in cfg.get("torches", []):
                tiers, n = [], base
                while n <= top:
                    tiers.append((n, choose(by_number.get(n, []), cfg["numbers"][str(n)]) if str(n) in cfg["numbers"] else []))
                    n *= 2
                md, svg, w_rooms, w_designs, plan = world_files(base, tiers, today, key)
                layout_worlds.append({
                    "world": base,
                    "numbers": [n_ for n_, _ in tiers], "rooms": w_rooms,
                    "plan": {k: plan[k] for k in ("floor", "wall", "aisle", "west_aisle", "west_aisle_width", "disk", "personal", "inline_gap",
                                                  "metres_per_unit", "marker_scale", "riser_m", "stair_tread_m", "extent", "door", "passage", "torches", "torch_scale")},
                    "rings": [{
                        "number": ring["number"], "tier": ring["tier"], "elevation_m": ring["elevation_m"], "radius": ring["radius"],
                        "riser": ring["riser"], "walkway": ring["walkway"],
                        "emblems": [{
                            "order": slot["order"], "code": f"W{ring['number']}-{slot['label']}", "label": slot["label"], "kind": slot["row"]["kind"],
                            "angle": round(slot["angle"], 3), "side": slot["side"],
                            "name": slot["row"]["name"], "magnitude": slot["row"]["magnitude"],
                            **emblem_views(slot),
                            "mirror": None if slot["mirror"] == "—" else slot["mirror"],
                        } for slot in sorted(ring["slots"], key=lambda s_: s_["order"])],
                    } for ring in plan["rings"]],
                })
                write(f"WORLD-{base:02d}.md", md)
                write(f"WORLD-{base:02d}.svg", svg)
                index.append(f"| {base} | {', '.join(str(t[0]) for t in tiers)} | {w_rooms} | {w_designs} | "
                             f"[WORLD-{base:02d}.md](WORLD-{base:02d}.md) |")
            world_index = index + [""]
            module = ("// Generated by game/worlds/build_manifest.py from game/worlds/selection.json.\n"
                      "// Do not edit by hand: change the selection and run the script.\n"
                      "// Proposed torch-room layouts per torch world: one ring per number (the base, then\n"
                      "// its octaves) with its tier, radius, riser and walking path, and each emblem with its\n"
                      "// order of play, angle in degrees (0 = the door at the east, positive = the positive-i\n"
                      "// side), core and octave points and display window on the map. `numbers` lists the world's numbers; one with no ring (1) is the central disk.\n"
                      "// `plan` holds the room: centre floor, wall, east and west aisles, doorway and the arc\n"
                      "// of torches. Lengths are drawing units; `plan.metres_per_unit` is the working scale.\n"
                      f"export const WORLD_LAYOUTS_CONFIGURATION = {json.dumps(key)};\n"
                      "export const WORLD_LAYOUTS = Object.freeze(\n"
                      + json.dumps(layout_worlds, indent=2, ensure_ascii=False) + ",\n);\n")
            sdk_path = os.path.join(ROOT, "sdk", "game", "WorldLayouts.js")
            open(sdk_path, "w", encoding="utf-8", newline="").write(module)
            print("wrote", sdk_path)
            prettier = os.path.join(ROOT, "node_modules", "prettier", "bin", "prettier.cjs")
            try:  # keep the generated module in the project's code style
                subprocess.run(["node", prettier, "--write", sdk_path], check=True, capture_output=True)
            except (OSError, subprocess.CalledProcessError) as error:
                print("not formatted (run Prettier on it):", error)
    overview += world_index
    print("wrote", write("MANIFEST.md", overview))


if __name__ == "__main__":
    main()
