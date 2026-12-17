from pathlib import Path
import json
import math
from typing import Dict, List, Tuple

import build123d as bd
from OCP.BRepAdaptor import BRepAdaptor_Surface
from OCP.GeomAbs import GeomAbs_Cylinder, GeomAbs_Plane
from OCP.ShapeUpgrade import ShapeUpgrade_UnifySameDomain
from OCP.TopAbs import TopAbs_FACE
from OCP.TopExp import TopExp_Explorer
from OCP.TopoDS import TopoDS
from OCP.GProp import GProp_GProps
from OCP.BRepGProp import BRepGProp


def load_and_heal_step(step_path: str | Path) -> bd.Shape:
    shape = bd.import_step(str(step_path))
    unifier = ShapeUpgrade_UnifySameDomain(shape.wrapped, True, True, False)
    unifier.Build()
    return bd.Shape(unifier.Shape())


def _face_area(ocp_face) -> float:
    props = GProp_GProps()
    BRepGProp.SurfaceProperties_s(ocp_face, props)
    return props.Mass()


def _dominant_plane_normal(shape: bd.Shape) -> Tuple[float, float, float]:
    """Sum area of parallel planar faces (ignoring sign) to find primary machining normal."""
    groups: List[Dict] = []
    exp = TopExp_Explorer(shape.wrapped, TopAbs_FACE)
    while exp.More():
        face = TopoDS.Face(exp.Current())
        surf = BRepAdaptor_Surface(face)
        if surf.GetType() == GeomAbs_Plane:
            gp_dir = surf.Plane().Axis().Direction()
            n = (gp_dir.X(), gp_dir.Y(), gp_dir.Z())
            area = _face_area(face)

            matched = False
            for g in groups:
                gn = g["normal"]
                dot = abs(n[0] * gn[0] + n[1] * gn[1] + n[2] * gn[2])
                if dot > 0.999:
                    g["area"] += area
                    matched = True
                    break
            if not matched:
                groups.append({"normal": n, "area": area})
        exp.Next()

    if not groups:
        return (0.0, 0.0, 1.0)
    groups.sort(key=lambda g: g["area"], reverse=True)
    return groups[0]["normal"]


def _dominant_inplane_normal(shape: bd.Shape) -> Tuple[float, float, float] | None:
    """Find largest-area vertical planar face normal (perpendicular to Z) for XY yaw alignment."""
    groups: List[Dict] = []
    exp = TopExp_Explorer(shape.wrapped, TopAbs_FACE)
    while exp.More():
        face = TopoDS.Face(exp.Current())
        surf = BRepAdaptor_Surface(face)
        if surf.GetType() == GeomAbs_Plane:
            gp_dir = surf.Plane().Axis().Direction()
            if abs(gp_dir.Z()) < 0.01:
                n = (gp_dir.X(), gp_dir.Y(), 0.0)
                length = math.hypot(n[0], n[1])
                if length > 1e-6:
                    n = (n[0] / length, n[1] / length, 0.0)
                    area = _face_area(face)
                    matched = False
                    for g in groups:
                        gn = g["normal"]
                        if abs(n[0] * gn[0] + n[1] * gn[1]) > 0.999:
                            g["area"] += area
                            matched = True
                            break
                    if not matched:
                        groups.append({"normal": n, "area": area})
        exp.Next()

    if not groups:
        return None
    groups.sort(key=lambda g: g["area"], reverse=True)
    return groups[0]["normal"]


def align_to_canonical_z(shape: bd.Shape) -> bd.Shape:
    """Rotate dominant plane normal to +Z, lock XY yaw to +X, and shift bbox min to (0,0,0)."""
    nx, ny, nz = _dominant_plane_normal(shape)
    v = bd.Vector(nx, ny, nz).normalized()
    z_axis = bd.Vector(0, 0, 1)

    dot = v.dot(z_axis)
    if abs(dot) < 0.9999:
        rot_axis = v.cross(z_axis)
        if rot_axis.length > 1e-6:
            rot_axis = rot_axis.normalized()
            angle_deg = math.degrees(math.acos(max(-1.0, min(1.0, dot))))
            shape = shape.rotate(bd.Axis((0, 0, 0), rot_axis), angle_deg)

    # Lock in-plane yaw so the longest/largest side face aligns with +X / +Y
    inplane = _dominant_inplane_normal(shape)
    if inplane is not None:
        yaw_deg = math.degrees(math.atan2(inplane[1], inplane[0]))
        shape = shape.rotate(bd.Axis.Z, -yaw_deg)

    # Shift bbox min corner to origin (0,0,0)
    bb = shape.bounding_box()
    shape = shape.translate((-bb.min.X, -bb.min.Y, -bb.min.Z))
    return shape


def _extract_cylindrical_faces(shape: bd.Shape, z_tol: float = 0.05) -> List[Dict]:
    cyls = []
    exp = TopExp_Explorer(shape.wrapped, TopAbs_FACE)
    while exp.More():
        face = TopoDS.Face(exp.Current())
        surf = BRepAdaptor_Surface(face)
        if surf.GetType() == GeomAbs_Cylinder:
            cyl = surf.Cylinder()
            axis_dir = cyl.Axis().Direction()
            # Keep only cylinders aligned with Z axis for 3-axis vertical features
            if abs(axis_dir.Z()) > 0.99:
                loc = cyl.Location()
                radius = cyl.Radius()
                u_span = abs(surf.LastUParameter() - surf.FirstUParameter())
                v_min, v_max = surf.FirstVParameter(), surf.LastVParameter()
                depth = abs(v_max - v_min)

                # Project face bounding box to get exact Z span
                f_bb = bd.Face(face).bounding_box()
                z_min, z_max = f_bb.min.Z, f_bb.max.Z
                depth = z_max - z_min

                is_full = u_span > (1.8 * math.pi)
                is_half = (0.8 * math.pi) <= u_span <= (1.2 * math.pi)

                cyls.append(
                    {
                        "x": round(loc.X(), 4),
                        "y": round(loc.Y(), 4),
                        "z_min": round(z_min, 4),
                        "z_max": round(z_max, 4),
                        "depth": round(depth, 4),
                        "diameter": round(radius * 2.0, 4),
                        "u_span": round(u_span, 4),
                        "is_full": is_full,
                        "is_half": is_half,
                    }
                )
        exp.Next()
    return cyls


def extract_features(step_path: str | Path) -> Dict:
    shape = load_and_heal_step(step_path)
    shape = align_to_canonical_z(shape)
    bb = shape.bounding_box()
    dims = [round(bb.size.X, 4), round(bb.size.Y, 4), round(bb.size.Z, 4)]
    part_thickness = bb.size.Z

    cyls = _extract_cylindrical_faces(shape)

    # 1. Group coaxial full cylinders -> holes & counterbores
    full_cyls = [c for c in cyls if c["is_full"]]
    clusters: List[List[Dict]] = []
    for c in full_cyls:
        placed = False
        for cl in clusters:
            ref = cl[0]
            if math.hypot(c["x"] - ref["x"], c["y"] - ref["y"]) < 0.05:
                cl.append(c)
                placed = True
                break
        if not placed:
            clusters.append([c])

    through_holes = []
    blind_holes = []
    counterbores = []

    for cl in clusters:
        cx = round(sum(c["x"] for c in cl) / len(cl), 3)
        cy = round(sum(c["y"] for c in cl) / len(cl), 3)
        unique_diams = sorted({round(c["diameter"], 2) for c in cl})

        if len(unique_diams) >= 2:
            # Stepped / counterbored hole
            cbore_d = max(unique_diams)
            thru_d = min(unique_diams)
            counterbores.append(
                {
                    "type": "counterbore",
                    "x": cx,
                    "y": cy,
                    "diameter_mm": thru_d,
                    "cbore_diameter_mm": cbore_d,
                    "confidence": "high",
                }
            )
        else:
            d = unique_diams[0]
            z_span = max(c["z_max"] for c in cl) - min(c["z_min"] for c in cl)
            # Check if it penetrates close to full Z height of a flat plate
            # Or matches a local flange (heuristic: z_span <= part_thickness)
            if abs(z_span - part_thickness) < 0.2:
                through_holes.append(
                    {
                        "type": "through_hole",
                        "x": cx,
                        "y": cy,
                        "diameter_mm": d,
                        "depth_mm": round(z_span, 3),
                        "confidence": "high",
                    }
                )
            else:
                blind_holes.append(
                    {
                        "type": "blind_hole",
                        "x": cx,
                        "y": cy,
                        "diameter_mm": d,
                        "depth_mm": round(z_span, 3),
                        "confidence": "high",
                    }
                )

    # 2. Pair half-cylinders -> obround slots
    half_cyls = [c for c in cyls if c["is_half"]]
    used = set()
    slots = []
    for i, a in enumerate(half_cyls):
        if i in used:
            continue
        for j, b in enumerate(half_cyls):
            if j <= i or j in used:
                continue
            same_d = abs(a["diameter"] - b["diameter"]) < 0.05
            same_z = abs(a["z_min"] - b["z_min"]) < 0.1 and abs(a["z_max"] - b["z_max"]) < 0.1
            dist = math.hypot(a["x"] - b["x"], a["y"] - b["y"])
            if same_d and same_z and dist > a["diameter"] * 0.5:
                used.add(i)
                used.add(j)
                slots.append(
                    {
                        "type": "slot",
                        "x": round((a["x"] + b["x"]) / 2.0, 3),
                        "y": round((a["y"] + b["y"]) / 2.0, 3),
                        "width_mm": round(a["diameter"], 3),
                        "length_mm": round(dist + a["diameter"], 3),
                        "confidence": "high",
                    }
                )
                break

    return {
        "file": Path(step_path).name,
        "bbox_mm": {"x": dims[0], "y": dims[1], "z": dims[2]},
        "bbox_sorted_mm": sorted(dims),
        "counts": {
            "through_holes": len(through_holes),
            "blind_holes": len(blind_holes),
            "counterbores": len(counterbores),
            "slots": len(slots),
        },
        "features": {
            "through_holes": through_holes,
            "blind_holes": blind_holes,
            "counterbores": counterbores,
            "slots": slots,
        },
    }


if __name__ == "__main__":
    import sys
    path = sys.argv[1]
    result = extract_features(path)
    print(json.dumps(result, indent=2))