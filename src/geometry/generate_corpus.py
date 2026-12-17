from pathlib import Path
import json
import build123d as bd

OUT_DIR = Path("fixtures/step")
OUT_DIR.mkdir(parents=True, exist_ok=True)


def make_plate_through_holes():
    L, W, T = 120.0, 80.0, 10.0
    hole_d = 6.6
    centers = [(-45.0, -25.0), (45.0, -25.0), (45.0, 25.0), (-45.0, 25.0)]

    with bd.BuildPart() as p:
        bd.Box(L, W, T)
        top = p.faces().sort_by(bd.Axis.Z)[-1]
        with bd.Locations(top):
            with bd.Locations(*centers):
                bd.Hole(radius=hole_d / 2, depth=T)

    path = OUT_DIR / "01_plate_through_holes.step"
    bd.export_step(p.part, str(path))
    return {
        "file": path.name,
        "bbox_sorted_mm": sorted([L, W, T]),
        "through_holes": 4,
        "blind_holes": 0,
        "counterbores": 0,
        "slots": 0,
        "hole_diameter_mm": hole_d,
        "off_axis": False,
    }


def make_l_bracket_cbore():
    L, W, H, T = 100.0, 60.0, 50.0, 8.0
    cb_centers = [(-30.0, 0.0), (30.0, 0.0)]

    with bd.BuildPart() as p:
        # Base flange
        bd.Box(L, W, T, align=(bd.Align.CENTER, bd.Align.CENTER, bd.Align.MIN))
        # Vertical flange
        with bd.Locations((0.0, -W / 2 + T / 2, T)):
            bd.Box(L, T, H - T, align=(bd.Align.CENTER, bd.Align.CENTER, bd.Align.MIN))
        # Counterbored holes on base flange top face (Z = T)
        with bd.Locations((0.0, 4.0, T)):
            with bd.Locations(*cb_centers):
                bd.CounterBoreHole(
                    radius=6.6 / 2,
                    counter_bore_radius=11.0 / 2,
                    counter_bore_depth=5.0,
                    depth=T,
                )

    path = OUT_DIR / "02_l_bracket_cbore.step"
    bd.export_step(p.part, str(path))
    return {
        "file": path.name,
        "bbox_sorted_mm": sorted([L, W, H]),
        "through_holes": 0,
        "blind_holes": 0,
        "counterbores": 2,
        "slots": 0,
        "hole_diameter_mm": 6.6,
        "counterbore_diameter_mm": 11.0,
        "off_axis": False,
    }


def make_plate_slots_blind():
    L, W, T = 150.0, 100.0, 12.0
    slot_len, slot_w = 30.0, 8.0
    blind_d, blind_depth = 8.0, 6.0

    with bd.BuildPart() as p:
        bd.Box(L, W, T)
        top = p.faces().sort_by(bd.Axis.Z)[-1]
        with bd.BuildSketch(top):
            with bd.Locations((-40.0, 20.0), (-40.0, -20.0)):
                bd.SlotOverall(slot_len, slot_w)
        bd.extrude(amount=-T, mode=bd.Mode.SUBTRACT)

        with bd.Locations(top):
            with bd.Locations((40.0, 20.0), (40.0, -20.0)):
                bd.Hole(radius=blind_d / 2, depth=blind_depth)

    path = OUT_DIR / "03_plate_slots_blind.step"
    bd.export_step(p.part, str(path))
    return {
        "file": path.name,
        "bbox_sorted_mm": sorted([L, W, T]),
        "through_holes": 0,
        "blind_holes": 2,
        "counterbores": 0,
        "slots": 2,
        "blind_diameter_mm": blind_d,
        "blind_depth_mm": blind_depth,
        "slot_width_mm": slot_w,
        "off_axis": False,
    }


def make_rotated_plate():
    L, W, T = 120.0, 80.0, 10.0
    hole_d = 6.6
    centers = [(-45.0, -25.0), (45.0, -25.0), (45.0, 25.0), (-45.0, 25.0)]

    with bd.BuildPart() as p:
        bd.Box(L, W, T)
        top = p.faces().sort_by(bd.Axis.Z)[-1]
        with bd.Locations(top):
            with bd.Locations(*centers):
                bd.Hole(radius=hole_d / 2, depth=T)

    rotated = p.part.rotate(bd.Axis.X, 35).rotate(bd.Axis.Y, 22).rotate(bd.Axis.Z, 48)
    path = OUT_DIR / "04_rotated_plate.step"
    bd.export_step(rotated, str(path))
    return {
        "file": path.name,
        "bbox_sorted_mm": sorted([L, W, T]),
        "through_holes": 4,
        "blind_holes": 0,
        "counterbores": 0,
        "slots": 0,
        "hole_diameter_mm": hole_d,
        "off_axis": True,
    }


def main():
    meta = [
        make_plate_through_holes(),
        make_l_bracket_cbore(),
        make_plate_slots_blind(),
        make_rotated_plate(),
    ]
    gt_path = OUT_DIR / "ground_truth.json"
    gt_path.write_text(json.dumps(meta, indent=2))
    print(f"Generated {len(meta)} STEP files in {OUT_DIR}/")
    for m in meta:
        print(f"  - {m['file']} (bbox={m['bbox_sorted_mm']})")


if __name__ == "__main__":
    main()
