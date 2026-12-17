from pathlib import Path
import json
import math
from typing import Dict, List, Tuple

import ezdxf
from OCP.BRepAdaptor import BRepAdaptor_Curve
from OCP.BRepLib import BRepLib
from OCP.GCPnts import GCPnts_UniformDeflection
from OCP.gp import gp_Ax2, gp_Dir, gp_Pnt
from OCP.HLRAlgo import HLRAlgo_Projector
from OCP.HLRBRep import HLRBRep_Algo, HLRBRep_HLRToShape
from OCP.TopAbs import TopAbs_EDGE
from OCP.TopExp import TopExp_Explorer
from OCP.TopoDS import TopoDS

from src.geometry.feature_extractor import load_and_heal_step, align_to_canonical_z

# All standard projection directions: (camera_dir, x_dir)
VIEW_SPECS = {
    "top":    ((0.0, 0.0, 1.0),   (1.0, 0.0, 0.0)),
    "bottom": ((0.0, 0.0, -1.0),  (1.0, 0.0, 0.0)),
    "front":  ((0.0, -1.0, 0.0),  (1.0, 0.0, 0.0)),
    "back":   ((0.0, 1.0, 0.0),   (-1.0, 0.0, 0.0)),
    "right":  ((1.0, 0.0, 0.0),   (0.0, 1.0, 0.0)),
    "left":   ((-1.0, 0.0, 0.0),  (0.0, -1.0, 0.0)),
    "iso":    ((1.0, -1.0, 1.0),  (1.0, 1.0, 0.0)),
}

DEFAULT_VIEWS = ["top", "front", "right", "iso"]


def _extract_polylines(compound, deflection: float = 0.05) -> List[List[Tuple[float, float]]]:
    """Convert an HLR TopoDS compound into 2D polylines, deduplicating exact overlaps."""
    if compound.IsNull():
        return []

    polylines: List[List[Tuple[float, float]]] = []
    seen = set()

    exp = TopExp_Explorer(compound, TopAbs_EDGE)
    while exp.More():
        edge = TopoDS.Edge(exp.Current())
        BRepLib.BuildCurve3d_s(edge) if hasattr(BRepLib, "BuildCurve3d_s") else BRepLib.BuildCurve3d(edge)
        curve = BRepAdaptor_Curve(edge)
        disc = GCPnts_UniformDeflection(curve, deflection)

        pts: List[Tuple[float, float]] = []
        if disc.IsDone() and disc.NbPoints() >= 2:
            for i in range(1, disc.NbPoints() + 1):
                p = disc.Value(i)
                pts.append((round(p.X(), 3), round(p.Y(), 3)))
        else:
            p0 = curve.Value(curve.FirstParameter())
            p1 = curve.Value(curve.LastParameter())
            pts = [(round(p0.X(), 3), round(p0.Y(), 3)), (round(p1.X(), 3), round(p1.Y(), 3))]

        # Deduplicate degenerate or exact reverse-duplicate segments
        if len(pts) >= 2:
            key = (tuple(pts) if pts[0] <= pts[-1] else tuple(reversed(pts)))
            if key not in seen:
                seen.add(key)
                polylines.append(pts)
        exp.Next()

    return polylines


def _compute_bounds(polylines: List[List[Tuple[float, float]]]) -> Tuple[float, float, float, float]:
    xs = [p[0] for pl in polylines for p in pl]
    ys = [p[1] for pl in polylines for p in pl]
    if not xs:
        return (0.0, 0.0, 0.0, 0.0)
    return (min(xs), min(ys), max(xs), max(ys))


def project_view(shape, view_name: str, cam_dir, x_dir) -> Dict:
    algo = HLRBRep_Algo()
    algo.Add(shape.wrapped)

    ax2 = gp_Ax2(gp_Pnt(0.0, 0.0, 0.0), gp_Dir(*cam_dir), gp_Dir(*x_dir))
    projector = HLRAlgo_Projector(ax2)
    algo.Projector(projector)
    algo.Update()
    algo.Hide()

    hlr_shapes = HLRBRep_HLRToShape(algo)
    visible = _extract_polylines(hlr_shapes.VCompound()) + _extract_polylines(hlr_shapes.Rg1LineVCompound())
    hidden = _extract_polylines(hlr_shapes.HCompound())

    # Shift view so its local min corner sits at (0, 0)
    all_lines = visible + hidden
    min_x, min_y, max_x, max_y = _compute_bounds(all_lines)
    shift = lambda pl: [[round(x - min_x, 3), round(y - min_y, 3)] for x, y in pl]

    return {
        "name": view_name,
        "width": round(max_x - min_x, 3),
        "height": round(max_y - min_y, 3),
        "visible": [shift(pl) for pl in visible],
        "hidden": [shift(pl) for pl in hidden],
    }


def generate_drawing_ir(step_path: str | Path) -> Dict:
    shape = align_to_canonical_z(load_and_heal_step(step_path))
    views = {}
    for name in DEFAULT_VIEWS:
        cam_dir, x_dir = VIEW_SPECS[name]
        views[name] = project_view(shape, name, cam_dir, x_dir)

    return {
        "file": Path(step_path).name,
        "views": views,
    }


def _layout_offsets(views: Dict, gap: float = 30.0) -> Dict[str, Tuple[float, float]]:
    """Arrange Front, Top, Right, Iso in third-angle layout."""
    f = views["front"]
    t = views["top"]
    return {
        "front": (0.0, 0.0),
        "top":   (0.0, f["height"] + gap),
        "right": (f["width"] + gap, 0.0),
        "iso":   (max(f["width"], t["width"]) + gap, f["height"] + gap),
    }


def export_svg(ir: Dict, out_path: str | Path, gap: float = 30.0, pad: float = 20.0) -> Path:
    views = ir["views"]
    offsets = _layout_offsets(views, gap=gap)

    max_x = max(offsets[k][0] + views[k]["width"] for k in views)
    max_y = max(offsets[k][1] + views[k]["height"] for k in views)
    total_w = max_x + 2 * pad
    total_h = max_y + 2 * pad

    lines = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {total_w:.2f} {total_h:.2f}" '
        f'width="{total_w:.2f}mm" height="{total_h:.2f}mm">',
        '  <rect width="100%" height="100%" fill="#ffffff"/>',
    ]

    for name, view in views.items():
        ox, oy = offsets[name]
        # Flip Y for SVG screen coordinates
        for pl in view["hidden"]:
            pts = " ".join(f"{pad + ox + x:.3f},{pad + (max_y - (oy + y)):.3f}" for x, y in pl)
            lines.append(
                f'  <polyline points="{pts}" fill="none" stroke="#888888" '
                f'stroke-width="0.35" stroke-dasharray="2.5,1.5"/>'
            )
        for pl in view["visible"]:
            pts = " ".join(f"{pad + ox + x:.3f},{pad + (max_y - (oy + y)):.3f}" for x, y in pl)
            lines.append(
                f'  <polyline points="{pts}" fill="none" stroke="#111111" stroke-width="0.55"/>'
            )
        # View label
        lx = pad + ox + view["width"] / 2.0
        ly = pad + (max_y - (oy - 8.0))
        lines.append(
            f'  <text x="{lx:.2f}" y="{ly:.2f}" font-family="sans-serif" font-size="4.5" '
            f'text-anchor="middle" fill="#333333">{name.upper()}</text>'
        )

    lines.append("</svg>")
    out = Path(out_path)
    out.write_text("\n".join(lines))
    return out


def export_dxf(ir: Dict, out_path: str | Path, gap: float = 30.0) -> Path:
    doc = ezdxf.new("R2010")
    if "DASHED" not in doc.linetypes:
        doc.linetypes.add("DASHED", pattern=[6.0, 4.0, -2.0])
    doc.layers.add("VISIBLE", color=7)
    doc.layers.add("HIDDEN", color=8, linetype="DASHED")
    msp = doc.modelspace()

    views = ir["views"]
    offsets = _layout_offsets(views, gap=gap)

    for name, view in views.items():
        ox, oy = offsets[name]
        for pl in view["visible"]:
            msp.add_lwpolyline([(ox + x, oy + y) for x, y in pl], dxfattribs={"layer": "VISIBLE"})
        for pl in view["hidden"]:
            msp.add_lwpolyline([(ox + x, oy + y) for x, y in pl], dxfattribs={"layer": "HIDDEN"})

    out = Path(out_path)
    doc.saveas(str(out))
    return out


def run_step_to_views(step_path: str | Path, out_dir: str | Path = "outputs") -> Dict:
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    stem = Path(step_path).stem

    ir = generate_drawing_ir(step_path)
    (out_dir / f"{stem}_views.json").write_text(json.dumps(ir, indent=2))
    export_svg(ir, out_dir / f"{stem}_views.svg")
    export_dxf(ir, out_dir / f"{stem}_views.dxf")
    return ir


if __name__ == "__main__":
    import sys
    run_step_to_views(sys.argv[1])

