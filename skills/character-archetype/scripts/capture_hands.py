"""Records a hand with a RealSense depth camera (D415), to measure how a docent's hand has to bend.

    python capture_hands.py [folder]        (on Windows: capture_hands.bat)

Each take is a short film of one hand: colour, depth, the time of every frame, and the camera's own measures. Two kinds:
  turn   the hand holds a shape while it turns slowly before the camera, so that every side is seen
  move   the hand moves slowly from one shape to another, so that each joint shows its axis
Keys: space starts a take (after a countdown), n and b go to the next and previous one, q ends.
A take that is repeated gets a new number; none is written over.

The films stay on this computer, in captures/hands of the project, which git is told to ignore: they show a person.
Needs pyrealsense2, opencv-python and numpy. Nothing is sent anywhere.
"""
import json
import queue
import sys
import threading
import time
from pathlib import Path

import cv2
import numpy as np

COLOR = (1920, 1080, 30)  # width, height, frames a second
DEPTH = (848, 480, 30)  # at 1280 x 720 the camera sees no depth nearer than some 45 cm; with this, some 30 cm
NEAR, FAR = 0.33, 0.50  # metres: where the hand should be
COUNTDOWN = 3
BLUR = 80  # longest exposure of the colour picture, in 0.1 ms: a turning hand stays sharp
WRITERS = 4
TAKES = [
    # name, kind, seconds, what to do
    ("open", "turn", 10, "Fingers open and relaxed. Turn from palm to back, slowly."),
    ("flat", "turn", 10, "Fingers straight and side by side. Turn from palm to back."),
    ("spread", "turn", 10, "Fingers straight, as far apart as they go. Turn from palm to back."),
    ("fist", "turn", 10, "A fist, thumb across the fingers. Turn from palm to back."),
    ("letter_a", "turn", 10, "Fingerspelled A: fist, thumb upright beside it. Turn."),
    ("hook", "turn", 10, "Knuckles straight, the other joints bent. Turn."),
    ("pinch", "turn", 10, "Tips of thumb and index finger touch, as for an O. Turn."),
    ("point", "turn", 10, "Index finger points, the others are folded. Turn."),
    ("close_palm", "move", 10, "Palm to the camera: from open to a fist and back, twice."),
    ("close_side", "move", 10, "Thumb side to the camera: from open to a fist and back, twice."),
    ("one_by_one", "move", 14, "Palm to the camera: bend one finger after the other."),
    ("fan", "move", 10, "Palm to the camera: spread the straight fingers and close them, twice."),
    ("thumb", "move", 12, "Palm to the camera: move the thumb in a wide circle, then across the palm."),
]


def intrinsics(profile):
    i = profile.as_video_stream_profile().get_intrinsics()
    return {"width": i.width, "height": i.height, "fx": i.fx, "fy": i.fy, "cx": i.ppx, "cy": i.ppy,
            "model": str(i.model), "coeffs": list(i.coeffs)}


class Camera:
    def __init__(self, rs):
        self.rs = rs
        self.pipe, config = rs.pipeline(), rs.config()
        config.enable_stream(rs.stream.color, *COLOR[:2], rs.format.bgr8, COLOR[2])
        config.enable_stream(rs.stream.depth, *DEPTH[:2], rs.format.z16, DEPTH[2])
        self.profile = self.pipe.start(config)
        device = self.profile.get_device()
        self.depth_sensor, self.color_sensor = device.first_depth_sensor(), device.first_color_sensor()
        self.unit = self.depth_sensor.get_depth_scale()
        self.name = device.get_info(rs.camera_info.name)
        try:  # the maker's own settings for hands
            self.depth_sensor.set_option(rs.option.visual_preset, int(rs.rs400_visual_preset.hand))
        except Exception as error:
            print("The setting for hands is not available:", error)

    def frames(self):
        got = self.pipe.wait_for_frames(5000)
        color, depth = got.get_color_frame(), got.get_depth_frame()
        if not color or not depth:
            return None
        # copies: the camera uses its own memory again
        return (np.asanyarray(color.get_data()).copy(), np.asanyarray(depth.get_data()).copy(),
                color.get_timestamp(), depth.get_timestamp())

    def hold_light(self):
        """Keeps exposure and white balance as they are, so that all sides of the hand have one colour."""
        option, sensor = self.rs.option, self.color_sensor
        exposure, gain = sensor.get_option(option.exposure), sensor.get_option(option.gain)
        short = min(exposure, BLUR)
        most = sensor.get_option_range(option.gain).max
        sensor.set_option(option.enable_auto_exposure, 0)
        sensor.set_option(option.exposure, short)
        sensor.set_option(option.gain, min(most, gain * exposure / short))
        white = sensor.get_option(option.white_balance)
        sensor.set_option(option.enable_auto_white_balance, 0)
        sensor.set_option(option.white_balance, white)
        return {"exposure_0.1ms": short, "gain": sensor.get_option(option.gain), "white_balance": white,
                "too_dark_by": round(gain * exposure / short / most, 2) if gain * exposure / short > most else 0}

    def free_light(self):
        self.color_sensor.set_option(self.rs.option.enable_auto_exposure, 1)
        self.color_sensor.set_option(self.rs.option.enable_auto_white_balance, 1)

    def measures(self):
        color, depth = (self.profile.get_stream(s) for s in (self.rs.stream.color, self.rs.stream.depth))
        way = depth.get_extrinsics_to(color)
        return {"camera": self.name, "depth_unit_m": self.unit, "color": intrinsics(color), "depth": intrinsics(depth),
                "depth_to_color": {"rotation_by_columns": list(way.rotation), "translation_m": list(way.translation)}}

    def close(self):
        self.pipe.stop()


def distance(depth, unit):
    """How far the nearest thing in the middle of the picture is, in metres; None if nothing is seen."""
    h, w = depth.shape
    middle = depth[h // 5 : h * 4 // 5, w // 5 : w * 4 // 5]
    seen = middle[middle > 0] * unit
    seen = seen[seen < 1.2]
    return float(np.percentile(seen, 10)) if seen.size > 0.01 * middle.size else None


class Writer:
    """Saves pictures while the camera goes on."""

    def __init__(self, folder):
        self.folder, self.jobs, self.failed = folder, queue.Queue(maxsize=120), []
        self.threads = [threading.Thread(target=self.work, daemon=True) for _ in range(WRITERS)]
        for t in self.threads:
            t.start()

    def work(self):
        while (job := self.jobs.get()) is not None:
            name, picture, how = job
            ok, data = cv2.imencode(name[-4:], picture, how)
            try:
                if not ok:
                    raise OSError("not encoded")
                (self.folder / name).write_bytes(data.tobytes())
            except OSError as error:
                self.failed.append(f"{name}: {error}")

    def add(self, n, color, depth):
        self.jobs.put((f"color_{n:04d}.jpg", color, [cv2.IMWRITE_JPEG_QUALITY, 95]))
        self.jobs.put((f"depth_{n:04d}.png", depth, [cv2.IMWRITE_PNG_COMPRESSION, 1]))

    def close(self):
        for _ in self.threads:
            self.jobs.put(None)
        for t in self.threads:
            t.join()
        return self.failed


def show(color, lines, far, red=False):
    view = cv2.resize(color, (960, 540))
    view = cv2.flip(view, 1)  # as in a mirror; the films are not
    good = far is not None and NEAR <= far <= FAR
    where = "no hand seen" if far is None else f"{far * 100:.0f} cm" + ("" if good else "  come closer" if far > FAR else "  go back")
    cv2.rectangle(view, (0, 0), (960, 74), (30, 30, 30), -1)
    for k, line in enumerate(lines):
        cv2.putText(view, line, (14, 28 + 32 * k), cv2.FONT_HERSHEY_SIMPLEX, 0.75, (255, 255, 255), 1, cv2.LINE_AA)
    cv2.putText(view, where, (14, 525), cv2.FONT_HERSHEY_SIMPLEX, 0.9, (90, 220, 90) if good else (60, 140, 255), 2, cv2.LINE_AA)
    if red:
        cv2.circle(view, (925, 100), 14, (40, 40, 230), -1)
    cv2.imshow("Hands", view)
    return cv2.waitKey(1) & 0xFF


def free_folder(root, name):
    n = 1
    while (root / f"{name}_{n:02d}").exists():
        n += 1
    folder = root / f"{name}_{n:02d}"
    folder.mkdir(parents=True)
    return folder


def record(camera, root, take):
    name, kind, seconds, what = take
    end, far = time.monotonic() + COUNTDOWN, None
    while (left := end - time.monotonic()) > 0:
        if got := camera.frames():
            far = distance(got[1], camera.unit)
            show(got[0], [what, f"Starts in {int(left) + 1}"], far)
    light = camera.hold_light()
    for _ in range(5):  # until the light is as told
        camera.frames()
    folder = free_folder(root, name)
    writer, times, fars = Writer(folder), [], []
    begin = time.monotonic()
    while (gone := time.monotonic() - begin) < seconds:
        if not (got := camera.frames()):
            continue
        color, depth, at_color, at_depth = got
        writer.add(len(times), color, depth)
        times.append([at_color, at_depth])
        far = distance(depth, camera.unit)
        fars.append(far)
        if len(times) % 3 == 0:  # the camera comes first
            show(color, [what, f"{seconds - gone:.0f} s"], far, red=True)
    camera.free_light()
    failed = writer.close()
    steps = np.diff([t[0] for t in times])
    usual = 1000 / COLOR[2]
    told = {
        "schema": "fracto-hand-take/1", "name": name, "kind": kind, "what": what, "frames": len(times),
        "times_ms": times, "light": light, **camera.measures(),
        "frames_missed": int(np.round(steps / usual - 1).clip(0).sum()) if len(steps) else 0,
        "in_reach": round(float(np.mean([f is not None and NEAR <= f <= FAR for f in fars])), 2) if fars else 0,
        "failed": failed,
    }
    (folder / "take.json").write_text(json.dumps(told, indent=1), encoding="utf-8")
    notes = []
    if told["in_reach"] < 0.8:
        notes.append("the hand was too near or too far")
    if told["frames_missed"] > 0.1 * len(times):
        notes.append("frames were missed (a USB 3 port?)")
    if light["too_dark_by"]:
        notes.append("more light, please")
    if failed:
        notes.append("not all was saved")
    print(folder.name, len(times), "frames;", "; ".join(notes) or "good")
    return "Again? " + "; ".join(notes) if notes else "Good. Saved as " + folder.name


def main(root, rs):
    root.mkdir(parents=True, exist_ok=True)
    ignore = root / ".gitignore"
    if not ignore.exists():
        ignore.write_text("*\n", encoding="utf-8")
    camera, at, said = Camera(rs), 0, "space: start   n: next   b: back   q: end"
    print(camera.name, "->", root)
    try:
        while True:
            if not (got := camera.frames()):
                continue
            take = TAKES[at]
            key = show(got[0], [f"{at + 1}/{len(TAKES)}  {take[3]}", said], distance(got[1], camera.unit))
            if key == ord(" "):
                said = record(camera, root, take)
            elif key == ord("n"):
                at = min(at + 1, len(TAKES) - 1)
            elif key == ord("b"):
                at = max(at - 1, 0)
            elif key in (ord("q"), 27):
                return
    finally:
        camera.close()
        cv2.destroyAllWindows()


if __name__ == "__main__":
    import pyrealsense2

    here = Path(__file__).resolve()
    main(Path(sys.argv[1]) if len(sys.argv) > 1 else here.parents[3] / "captures" / "hands", pyrealsense2)
