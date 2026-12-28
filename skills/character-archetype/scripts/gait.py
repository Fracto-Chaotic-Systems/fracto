"""Walking and running on the spot, on the reference body of the kit. No Blender needed, only numpy.

    python gait.py <populations/docent>

Writes walk and run into `movements/` and lists them there. `idle` must be there: arms, fingers and face
are as at its beginning, before they swing.

What is given (WALK, RUN) is where a foot is under the hips through one cycle, how it is tilted, and how pelvis, trunk and arms go along;
hips and knees are worked out from that, so that a foot on the floor neither slides nor sinks. While a foot stands it goes back at
one speed, `pace`: that is how fast the docent would travel, in metres a second at the height of the reference body. On the spot, the floor goes instead.

In the files: `cycle`, the last frame is the first again; `stage`, where one stands to be looked at, seen from the pedestal
(`at`, metres, and `turn`, degrees to the docent's own left): in the middle of the carpet, along it. It is not a part of the movement, so a script or
a room can put it to use anywhere. The rule `soles_on_floor` says for each frame how high the lowest sole is
(0 but in a run, when both feet are in the air); the game sets the hips of each docent accordingly, whatever its legs are like.
`character_moves.write_all` calls `write` itself.
"""
import base64
import json
import math
import os
import sys

import numpy as np

FPS = 30
STAGE = {"at": [0, -0.975, -0.1], "turn": 90}  # gaze.LANDING; the carpet runs from side to side
TUNIC = {"front": (0.1, 0.45, 0.45), "front_l": (0.08, 0.92, 0), "side_l": (0.25, 0.75, 0), "back_l": (0.45, 0.55, 0),
         "back": (0.4, 0.3, 0.3), "back_r": (0.45, 0, 0.55), "side_r": (0.25, 0, 0.75), "front_r": (0.08, 0, 0.92)}  # as controls.TUNIC
SHUT = 0.92
CLEAR = 0.014  # metres between the sole of a foot that swings and the floor
QUICK = (0.25, 0.75, 1.0, 0.75, 0.35, 0.1)  # a blink, frame by frame

# Of the left foot, over one cycle that begins as it touches the floor; the right one is half a cycle later.
# `stands`: the share of the cycle in which it is on the floor; `lands`, `leaves`: where, in metres before the hips;
# `tilt`: (share of the cycle, degrees, toes up); `swing`: ankle in the air: (share, metres before the hips, above the floor);
# `hips`: how much lower than standing, how far up and down, when lowest (share); `sway`: to the side; `turn`, `drop`: of the pelvis,
# degrees; `lean`: of pelvis and trunk; `arms`: (swing, middle) of the upper arm, (middle, swing) of the elbow, how far the hands go inward
WALK = {
    "name": "walk", "frames": 30, "cycles": 4, "blinks": (47, 101), "apart": 0.072,
    "stands": 0.62, "lands": 0.19, "leaves": -0.185,
    "tilt": ((0, 17), (0.09, 0), (0.36, 0), (0.62, -48), (0.70, -42), (0.84, -4), (0.94, 17)),
    "swing": ((0.74, -0.10, 0.165), (0.86, 0.12, 0.115), (0.95, 0.225, 0.095)),
    "hips": (0.0125, 0.0115, 0.05), "sway": 0.016, "turn": 6, "drop": 2.5, "lean": (2, 1), "arms": ((21, -13), (3, 9), 6),
    "lobes": 5, "meaning": "Walking, upright and unhurried, on the spot.",
}
RUN = {
    "name": "run", "frames": 20, "cycles": 6, "blinks": (52,), "apart": 0.055,
    "stands": 0.36, "lands": 0.15, "leaves": -0.25,
    "tilt": ((0, 5), (0.05, 0), (0.17, 0), (0.36, -56), (0.47, -88), (0.60, -72), (0.76, -22), (0.90, 6)),
    "swing": ((0.47, -0.31, 0.27), (0.60, -0.12, 0.30), (0.74, 0.12, 0.235), (0.86, 0.235, 0.16), (0.94, 0.21, 0.11)),
    "hips": (0.042, 0.025, 0.17), "sway": 0.007, "turn": 8, "drop": 3, "lean": (8, 5), "arms": ((36, -8), (66, 12), 22),
    "lobes": 13, "meaning": "Running, light on the feet, on the spot.",
}
KEEN = {"walk": 0, "run": 0.4}  # how far the ears lie back, of what they do in "withdraw"


# -- turns, as (x, y, z, w), many at once: the last axis is the four numbers
def times(a, b):
    a, b = np.broadcast_arrays(np.asarray(a, float), np.asarray(b, float))
    ax, ay, az, aw = np.moveaxis(a, -1, 0)
    bx, by, bz, bw = np.moveaxis(b, -1, 0)
    return np.stack([aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx,
                     aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz], -1)


def back(q):
    return np.asarray(q) * (-1, -1, -1, 1)


def about(axis, degrees):
    half = np.radians(np.asarray(degrees, float)) / 2
    out = np.zeros((*half.shape, 4))
    out[..., "xyz".index(axis)], out[..., 3] = np.sin(half), np.cos(half)
    return out


def matrix(q):
    x, y, z, w = np.moveaxis(np.asarray(q, float), -1, 0)
    return np.stack([np.stack([1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], -1),
                     np.stack([2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], -1),
                     np.stack([2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)], -1)], -2)


def turn_of(m):
    """The turn of one matrix; what is not a turn in it is left out."""
    u, _, v = np.linalg.svd(m)
    m = u @ v
    w = math.sqrt(max(0, 1 + m[0, 0] + m[1, 1] + m[2, 2])) / 2
    if w > 0.1:
        return np.array([(m[2, 1] - m[1, 2]), (m[0, 2] - m[2, 0]), (m[1, 0] - m[0, 1]), 4 * w * w]) / (4 * w)
    k = int(np.argmax(np.diag(m)))
    i, j = (k + 1) % 3, (k + 2) % 3
    s = 2 * math.sqrt(max(1e-12, 1 + m[k, k] - m[i, i] - m[j, j]))
    q = np.zeros(4)
    q[k], q[i], q[j], q[3] = s / 4, (m[i, k] + m[k, i]) / s, (m[j, k] + m[k, j]) / s, (m[j, i] - m[i, j]) / s
    return q


def carry(q, v):
    return np.einsum("...ij,...j->...i", matrix(q), np.asarray(v, float))


def through(keys, at, round_=1.0):
    """A smooth line through (place, value), that goes round and never overshoots."""
    x, y = np.array(keys, float).T
    x, y = np.concatenate([x - round_, x, x + round_]), np.concatenate([y, y, y])
    h, d = np.diff(x), np.diff(y) / np.diff(x)
    m = np.zeros(len(x))
    for i in range(1, len(x) - 1):
        if d[i - 1] * d[i] > 0:
            a, b = 2 * h[i] + h[i - 1], h[i] + 2 * h[i - 1]
            m[i] = (a + b) / (a / d[i - 1] + b / d[i])
    return hermite(x, y, m, np.mod(at, round_))


def hermite(x, y, m, at):
    i = np.clip(np.searchsorted(x, at, "right") - 1, 0, len(x) - 2)
    h = x[i + 1] - x[i]
    t = (at - x[i]) / h
    return ((1 + 2 * t) * (1 - t) ** 2 * y[i] + t * (1 - t) ** 2 * h * m[i] + t * t * (3 - 2 * t) * y[i + 1] + t * t * (t - 1) * h * m[i + 1])


def spline(x, y, first, last, at):
    """The softest line through points that begins and ends with given slopes."""
    x, y = np.asarray(x, float), np.asarray(y, float)
    h, n = np.diff(x), len(x)
    a, b = np.eye(n), np.zeros(n)
    b[0], b[-1] = first, last
    for i in range(1, n - 1):
        a[i, i - 1:i + 2] = 1 / h[i - 1], 2 / h[i - 1] + 2 / h[i], 1 / h[i]
        b[i] = 3 * ((y[i] - y[i - 1]) / h[i - 1] ** 2 + (y[i + 1] - y[i]) / h[i] ** 2)
    return hermite(x, y, np.linalg.solve(a, b), at)


class Body:
    def __init__(self, folder):
        with open(os.path.join(folder, "..", "kit", "kit.json"), encoding="utf-8") as f:
            joints = json.load(f)["skeleton"]
        self.names = [j["name"] for j in joints]
        self.up = {j["name"]: self.names[j["parent"]] if j["parent"] >= 0 else None for j in joints}
        self.head = {j["name"]: np.array(j["head"], float) for j in joints}
        self.rest = {j["name"]: np.array(j["rest"], float) for j in joints}


def soles(body, side):
    """Three points of a sole at rest: heel, ball and toes, each with the joint it goes with."""
    foot, ball, toe = (body.head[f"{n}_{side}"] for n in ("foot", "ball", "toe_middle_02"))
    size = (foot[1] - ball[1]) / 0.127
    return [(f"foot_{side}", np.array([foot[0], foot[1] + 0.038 * size, 0])),
            (f"foot_{side}", np.array([ball[0], ball[1], 0])),
            (f"ball_{side}", np.array([toe[0], toe[1] - 0.018 * size, 0]))]


def foot_path(gait, body, u):
    """For shares of the cycle: ankle before the hips, above the floor, tilt of the foot, tilt of the toes."""
    heel, ball = (p for _, p in soles(body, "l")[:2])
    ankle = body.head["foot_l"]
    stands, lands, leaves = gait["stands"], gait["lands"], gait["leaves"]
    speed = (leaves - lands) / stands  # per cycle

    def standing(v, tilt):
        flat = lands + speed * v
        up = np.radians(tilt)
        out = []
        for pivot, on in ((heel, tilt > 0), (ball, tilt <= 0)):
            ahead, high = -(ankle[1] - pivot[1]), ankle[2]
            # the foot turns about the edge it stands on; toes up is backward for what is above it
            s = -(pivot[1] - ankle[1]) + ahead * np.cos(up) - high * np.sin(up)
            h = ahead * np.sin(up) + high * np.cos(up)
            out.append((np.where(on, flat + s, 0), np.where(on, h, 0)))
        return out[0][0] + out[1][0], out[0][1] + out[1][1]

    tilt = through(gait["tilt"], u)
    s, h = standing(u, tilt)
    e = 1e-3
    edge = {}
    for name, v in (("off", stands), ("on", 1.0)):
        now = [standing(x if name == "off" else x - 1, through(gait["tilt"], np.array(x))) for x in (v, v - e if name == "off" else v + e)]
        sign = -1 if name == "off" else 1
        edge[name] = [(float(now[0][k]), float((now[1][k] - now[0][k]) / (sign * e))) for k in (0, 1)]
    air = u > stands
    x = [stands, *(k[0] for k in gait["swing"]), 1.0]
    for k, line in ((0, s), (1, h)):
        y = [edge["off"][k][0], *(p[k + 1] for p in gait["swing"]), edge["on"][k][0]]
        line[air] = spline(x, y, edge["off"][k][1], edge["on"][k][1], u[air])
    # the toes stay flat as the heel comes up, and are straight again soon after they leave
    toes = np.where(tilt < 0, -tilt * np.clip(1 - (u - stands) / 0.12, 0, 1) ** 2, 0.0)
    # large feet: in the air the ankle goes higher where the toes would touch the floor
    share = np.clip((u - stands) / (1 - stands), 0, 1)
    room = CLEAR * np.minimum(1, 5 * np.minimum(share, 1 - share))
    for _ in range(3):
        short = np.where(air, np.maximum(0, room - lowest(body, "l", h, tilt, toes)), 0)
        wide = np.maximum.reduce([np.roll(short, k) * (1 - abs(k) / 4) for k in range(-3, 4)])
        h = h + np.where(air, wide * np.minimum(1, 8 * np.minimum(share, 1 - share) + (short > 0)), 0)
    return s, h, tilt, toes


def lowest(body, side, high, tilt, toes):
    """How high the lowest point of a sole is, with its ankle so high."""
    foot, ball = body.head[f"foot_{side}"], body.head[f"ball_{side}"]
    turn, bent = about("x", -tilt), about("x", -tilt - toes)
    heel, under, toe = (p for _, p in soles(body, side))
    return high + np.min([carry(turn, heel - foot)[..., 2], carry(turn, under - foot)[..., 2],
                          (carry(turn, ball - foot) + carry(bent, toe - ball))[..., 2]], 0)


def leg(hip, ankle, rest_hip, rest_knee, rest_ankle, out):
    """Turns of thigh and shin (as change from rest) that bring the ankle there, the knee ahead and `out` a little."""
    a, b = np.linalg.norm(rest_knee - rest_hip), np.linalg.norm(rest_ankle - rest_knee)
    way = ankle - hip
    long = np.linalg.norm(way)
    if long > 0.998 * (a + b):
        way, long = way * 0.998 * (a + b) / long, 0.998 * (a + b)
    n = way / long
    bend = np.array([out, -1.0, 0])
    bend = bend - n * (bend @ n)
    bend /= np.linalg.norm(bend)
    along = (a * a - b * b + long * long) / (2 * long)
    knee = hip + n * along + bend * math.sqrt(max(0, a * a - along * along))

    def frame(d, forward):
        d = d / np.linalg.norm(d)
        f = forward - d * (forward @ d)
        f /= np.linalg.norm(f)
        return np.stack([d, f, np.cross(d, f)], 1)

    ahead = np.array([0, -1.0, 0])
    turn = lambda to, was: turn_of(frame(to, bend) @ frame(was, ahead).T)
    return turn(knee - hip, rest_knee - rest_hip), turn(hip + way - knee, rest_ankle - rest_knee)


def make(gait, body, folder):
    read = lambda name: json.load(open(os.path.join(folder, name + ".json"), encoding="utf-8"))
    numbers = lambda text, n: np.frombuffer(base64.b64decode(text), "<i2").reshape(-1, n) / 32767
    idle, shy = read("idle"), read("withdraw")
    N = gait["frames"]
    u = np.arange(N) / N
    wave = lambda k, at=0.0: np.cos(2 * np.pi * k * (u - at))  # k times a cycle, highest at a share of it
    # -- change of every joint from rest, in the character's own axes: x left, -y ahead, z up
    own = {n: numbers(t, 4)[0] for n, t in idle["turns"].items()}
    change = {}
    for n in body.names:
        above = change[body.up[n]] if body.up[n] else np.array([[0, 0, 0, 1.0]])
        r = body.rest[n]
        change[n] = np.broadcast_to(times(above, times(times(r, own.get(n, (0, 0, 0, 1.0))), back(r))), (N, 4)).copy()
    still = dict(change)
    lean, more = gait["lean"]
    lower, bob, low = gait["hips"]
    yaw, roll = -gait["turn"] * wave(1), -gait["drop"] * wave(1, 0.2)  # the hip of the foot ahead is ahead; the free side drops
    change["pelvis"] = times(about("z", yaw), times(about("y", roll), about("x", lean)))
    places = {"pelvis": body.head["pelvis"] + np.stack([gait["sway"] * wave(1, 0.27), np.zeros(N), -lower - bob * wave(2, low)], -1)}
    spine = ("spine_01", "spine_02", "spine_03")
    for i, n in enumerate(spine, 1):  # the shoulders go against the hips
        t = i / 3
        change[n] = times(about("z", yaw * (1 - 2.1 * t)), times(about("y", roll * (1 - 1.2 * t)), about("x", lean + more * t)))
    change["neck_01"] = times(about("z", -0.5 * yaw), about("x", 0.5 * (lean + more)))
    change["head"] = times(about("z", 0.12 * yaw), about("x", 1.2 * wave(2, low + 0.05) * bob / 0.01))  # nearly level
    # -- arms: against the legs, late by a little
    (far, middle), (elbow, flick), inward = gait["arms"]
    for side, x, late in (("l", 1, 0.5), ("r", -1, 0.0)):
        ahead = far * wave(1, late + 0.03) + middle
        bent = elbow + flick * wave(1, late + 0.08)
        change[f"clavicle_{side}"] = times(change["spine_03"], about("z", -x * 0.12 * ahead))
        upper = times(change[f"clavicle_{side}"], times(about("x", -ahead), still[f"upperarm_{side}"]))
        change[f"upperarm_{side}"] = upper
        lower_arm = times(change[f"clavicle_{side}"], times(about("z", -x * inward), times(about("x", -ahead - bent), still[f"lowerarm_{side}"])))
        change[f"lowerarm_{side}"] = change[f"lowerarm_twist_01_{side}"] = lower_arm
    # -- legs
    joint_at = lambda n, up: places[up] + carry(change[up], body.head[n] - body.head[up])
    for side, x, late in (("l", 1, 0.0), ("r", -1, 0.5)):
        s, h, tilt, toes = foot_path(gait, body, np.mod(u - late, 1))
        hip = joint_at(f"thigh_{side}", "pelvis")
        rest = [body.head[f"{n}_{side}"] for n in ("thigh", "calf", "foot")]
        ankle = np.stack([np.full(N, x * gait["apart"]), rest[2][1] - s, h], -1)
        both = [leg(hip[i], ankle[i], *rest, 0.12 * x) for i in range(N)]
        change[f"thigh_{side}"], change[f"calf_{side}"] = (np.array([b[k] for b in both]) for k in (0, 1))
        change[f"foot_{side}"] = about("x", -tilt)
        change[f"ball_{side}"] = about("x", -tilt - toes)
    # -- whatever has no motion of its own goes along with what it hangs on
    set_ = {"pelvis", *spine, "neck_01", "head", *(f"{n}_{s}" for s in "lr" for n in ("clavicle", "upperarm", "lowerarm", "lowerarm_twist_01", "thigh", "calf", "foot", "ball"))}
    ears = {n: numbers(t, 4)[shy["hold"][0]] for n, t in shy["turns"].items() if n.startswith("ear_")}
    for n in body.names:
        if n in set_ or not body.up[n]:
            continue
        r, turn = body.rest[n], np.broadcast_to(own.get(n, np.array([0, 0, 0, 1.0])), (N, 4))
        if n.startswith("ear_"):
            part = ears.get(n, np.array([0, 0, 0, 1.0])) * np.array([KEEN[gait["name"]]] * 3 + [1])
            turn = np.broadcast_to(part / np.linalg.norm(part), (N, 4))
        change[n] = times(change[body.up[n]], times(times(r, turn), back(r)))
        if n.startswith("ear_lobe"):  # they bounce with every step, the ends later and further
            k = int(n.split("_")[2])
            change[n] = times(about("x", gait["lobes"] * k / 4 * wave(2, low + 0.05 + 0.045 * k)), change[n])
    # -- the skirt lies on hips and thighs
    for n, weights in TUNIC.items():
        name = f"tunic_{n}_01"
        if name not in body.names:
            continue
        turned, moved = np.zeros((N, 3, 3)), np.zeros((N, 3))
        for j, w in zip(("pelvis", "thigh_l", "thigh_r"), weights):
            at = places["pelvis"] if j == "pelvis" else joint_at(j, "pelvis")
            turned += w * matrix(change[j])
            moved += w * (at + carry(change[j], body.head[name] - body.head[j]))
        change[name] = np.array([turn_of(m) for m in turned])
        places[name] = moved
        change[f"tunic_{n}_02"] = change[name].copy()
    # -- how high the lowest sole is
    where = {"pelvis": places["pelvis"]}
    for side in "lr":
        for n in ("thigh", "calf", "foot", "ball"):
            n = f"{n}_{side}"
            up = body.up[n]
            where[n] = where[up] + carry(change[up], body.head[n] - body.head[up])
    low_ = np.min([(where[j] + carry(change[j], p - body.head[j]))[:, 2] for side in "lr" for j, p in soles(body, side)], 0)
    clear = np.where(low_ < 0.004, 0, low_)
    # -- as the game reads it
    count = N * gait["cycles"] + 1
    again = np.arange(count) % N
    code = lambda a: base64.b64encode(np.round(np.asarray(a) * 32767).astype("<i2").tobytes()).decode()
    doc = {"schema": "fracto-movement/1", "name": gait["name"], "fps": FPS, "frames": count, "cycle": True, "stage": STAGE,
           "pace": round((gait["lands"] - gait["leaves"]) / gait["stands"] * FPS / N, 3), "meaning": gait["meaning"],
           "rules": [{"rule": "hands_follow_arms"}, {"rule": "soles_on_floor", "high": [round(float(x), 4) for x in clear[again]]}],
           "turns": {}, "places": {}, "values": {}}
    for n in body.names:
        above = change[body.up[n]] if body.up[n] else np.array([0, 0, 0, 1.0])
        r = body.rest[n]
        q = times(back(r), times(times(back(above), change[n]), r))
        for i in range(1, N):
            if q[i] @ q[i - 1] < 0:
                q[i] = -q[i]
        if q[0][3] < 0:
            q = -q
        if np.abs(q[:, :3]).max() > 8e-4:
            doc["turns"][n] = code(q[:1] if np.abs(q - q[0]).max() < 3e-4 else q[again])
    for n, p in places.items():
        up = body.up[n]
        turned = body.rest[up]
        if up == "Root":
            moved = p - body.head[n]
            local = carry(back(times(back(turned), body.rest[n])), carry(back(turned), moved))
        else:
            here = carry(back(times(change[up], turned)), p - places[up])
            local = carry(back(times(back(turned), body.rest[n])), here - carry(back(turned), body.head[n] - body.head[up]))
        top = max(1e-6, np.abs(local).max())
        doc["places"][n] = {"data": code(local[again] / top), "scale": top / 32767}
    lids = np.zeros(count)
    for at in gait["blinks"]:
        lids[at:at + len(QUICK)] = np.array(QUICK) * SHUT
    doc["values"]["eyeBlinkLeft"] = doc["values"]["eyeBlinkRight"] = base64.b64encode(np.round(lids * 10000).astype("<i2").tobytes()).decode()
    if gait["name"] == "run":  # the air
        doc["values"]["hairWrap"] = base64.b64encode(np.full(count, 3500, "<i2").tobytes()).decode()
    return doc


def write(folder):
    """Writes them beside the others; returns their names."""
    body, out = Body(folder), []
    for gait in (WALK, RUN):
        doc = make(gait, body, folder)
        with open(os.path.join(folder, gait["name"] + ".json"), "w", encoding="utf-8", newline="\n") as f:
            json.dump(doc, f, separators=(",", ":"))
        out.append(gait["name"])
    return out


if __name__ == "__main__":
    folder = os.path.join(sys.argv[1], "movements")
    index = os.path.join(folder, "index.json")
    names = write(folder)
    with open(index, encoding="utf-8") as f:
        doc = json.load(f)
    doc["movements"] += [n for n in names if n not in doc["movements"]]
    with open(index, "w", encoding="utf-8", newline="\n") as f:
        json.dump(doc, f, indent=1)
    print("written:", ", ".join(names))
