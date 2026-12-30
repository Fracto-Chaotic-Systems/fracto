"""Makes the forearms of a finished kit wider and takes the hair off its arms and hands, in seconds instead of a rebuild.

    python forearms.py <kit folder> <width>

`width`: how wide a forearm is, to what it was when the kit was built (gene `forearm.width`, a constant of the species). It can be run
again with another width. The form is `forearm` in shape_fields.py, which the builder uses too. Needs numpy, not Blender.

By Claude Opus 5.6 (claude-opus-5-6).
"""
import sys

import numpy as np

import refit_skin as rs
import shape_fields as sf

ARM = ("upperarm", "lowerarm", "hand", "thumb", "index", "middle", "ring", "pinky")


def main(folder, width):
    kit = rs.read(folder)
    names = [j["name"] for j in kit["skeleton"]]
    head = {j["name"]: np.array(j["head"], float) for j in kit["skeleton"]}
    body, hair = kit["parts"]["body"], kit["parts"]["bodyhair"]
    n = body["count"]
    W = np.zeros((n, len(names)))
    np.add.at(W, (np.repeat(np.arange(n), 4), body["joints"][0].astype(int)), body["weights"][0] / 255)
    at = rs.numbers(body["position"]).reshape(-1, 3)
    now, before = at.copy(), kit["constants"].get("forearm.width", 1.0)
    for side in "lr":
        on = np.nonzero(W[:, [i for i, x in enumerate(names) if x.startswith(ARM) and x.endswith("_" + side)]].sum(1) > 0.5)[0]
        elbow, wrist = head["lowerarm_" + side], head["hand_" + side]
        # the form widens across the arm only, so an earlier width is undone by its own inverse
        step = lambda k: sf.forearm(at[on], elbow, wrist, k) - at[on]
        plain = at[on]
        if before != 1:
            full = step(2.0)  # across, times how much
            t = np.linalg.norm(full, axis=1) / np.maximum(np.linalg.norm(across(at[on], elbow, wrist), axis=1), 1e-12)
            plain = at[on] - across(at[on], elbow, wrist) * (1 - 1 / (1 + (before - 1) * t))[:, None]
        now[on] = sf.forearm(plain, elbow, wrist, width)
    far = np.linalg.norm(now - at, axis=1)
    print(f"skin: {(far > 1e-6).sum()} points moved, at most {far.max() * 1000:.1f} mm")
    body["position"] = (now.astype(np.float32).reshape(-1), None)
    kit["constants"]["forearm.width"] = width

    # hair: strands of `strand` points each, rooted on the skin
    each, root = hair["strand"], hair["root"][0].astype(int)
    place = rs.numbers(hair["position"]).reshape(-1, 3) + (now - at)[root]
    arm = W[:, [i for i, x in enumerate(names) if x.startswith(ARM)]].sum(1)
    keep = np.repeat((arm[root].reshape(-1, each) < 0.25).all(1), each)
    # `source`: the point of each drawn corner; `index`: the corners of each face
    source, new = hair["source"][0].astype(int), np.cumsum(keep) - 1
    stays, corner = keep[source], np.cumsum(keep[source]) - 1
    index = hair["index"][0].reshape(-1, 3)
    index = corner[index[stays[index].all(1)]]
    print(f"hair: {len(keep) // each} strands, {keep.sum() // each} stay")
    hair["count"] = int(keep.sum())
    hair["position"] = (place[keep].astype(np.float32).reshape(-1), None)
    hair["root"] = (hair["root"][0][keep], None)
    hair["source"] = (new[source[stays]].astype(np.uint16), None)
    hair["index"] = (index.astype(np.uint16).reshape(-1), None)
    hair["masks"] = {m: (a[keep] if a.size == len(keep) else a.reshape(len(keep), -1)[keep].reshape(-1), scale) for m, (a, scale) in hair["masks"].items()}
    rs.save(folder, kit)


def across(P, elbow, wrist):
    axis = (wrist - elbow) / np.linalg.norm(wrist - elbow)
    return P - elbow - ((P - elbow) @ axis)[:, None] * axis


if __name__ == "__main__":
    main(sys.argv[1], float(sys.argv[2]))
