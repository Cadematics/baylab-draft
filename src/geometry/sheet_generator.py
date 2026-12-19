from pathlib import Path
import json
from typing import Dict, List, Tuple

import ezdxf
from shapely.geometry import box as shapely_box
from reportlab.lib.pagesizes import landscape, A3
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas

from src.geometry.feature_extractor import extract_features
from src.geometry.hlr_projector import generate_drawing_ir

# Sheet geometry (A3 landscape in mm)
SHEET_W, SHEET_H = 420.0, 297.0
MARGIN = 12.0


def _collect_hole_table(features: Dict) -> List[Dict]:
    """Flatten holes/counterbores/slots into tagged rows (A1, A2, B1...)."""
    raw = []
    for h in features["through_holes"]:
        raw.append(("THRU", h["x"], h["y"], f"Ø{h['diameter_mm']:.1f} THRU", h["diameter_mm"]))
    for h in features["blind_holes"]:
        raw.append(("BLIND", h["x"], h["y"], f"Ø{h['diameter_mm']:.1f} DP {h['depth_mm']:.1f}", h["diameter_mm"]))
    for h in features["counterbores"]:
        raw.append(("CBORE", h["x"], h["y"], f"Ø{h['diameter_mm']:.1f} CBORE Ø{h['cbore_diameter_mm']:.1f}", h["diameter_mm"]))
    for s in features["slots"]:
        raw.append(("SLOT", s["x"], s["y"], f"{s['length_mm']:.1f}×{s['width_mm']:.1f}", s["width_mm"]))

    # Group by (type, callout) for clean tag prefixes A, B, C...
    prefix_map: Dict[Tuple[str, str], str] = {}
    counts: Dict[str, int] = {}
    rows = []
    for ftype, x, y, callout, _ in sorted(raw, key=lambda r: (r[0], r[3], r[1], r[2])):
        key = (ftype, callout)
        if key not in prefix_map:
            prefix = chr(ord("A") + len(prefix_map))
            prefix_map[key] = prefix
            counts[prefix] = 0
        prefix = prefix_map[key]
        counts[prefix] += 1
        rows.append({
            "tag": f"{prefix}{counts[prefix]}",
            "type": ftype,
            "x": round(x, 2),
            "y": round(y, 2),
            "callout": callout,
        })
    return rows


def _decollide_rail(coords: List[float], min_gap: float = 9.0) -> List[Dict]:
    """Place ordinate labels along a 1D rail using Shapely-safe spacing."""
    unique = sorted({round(c, 2) for c in coords})
    items = []
    last_label_pos = -1e9
    for val in unique:
        label_pos = max(val, last_label_pos + min_gap)
        items.append({
            "value": val,
            "anchor": val,
            "label_pos": round(label_pos, 2),
            "text": f"{val:.1f}",
        })
        last_label_pos = label_pos
    return items


def build_sheet_ir(step_path: str | Path) -> Dict:
    features_data = extract_features(step_path)
    proj_ir = generate_drawing_ir(step_path)
    views = proj_ir["views"]
    bbox = features_data["bbox_mm"]

    # Third-angle layout positioned cleanly on the left/center of A3 sheet
    gap = 32.0
    origin_x, origin_y = 42.0, 52.0
    f_v, t_v, r_v = views["front"], views["top"], views["right"]

    offsets = {
        "front": [origin_x, origin_y],
        "top":   [origin_x, origin_y + f_v["height"] + gap],
        "right": [origin_x + f_v["width"] + gap, origin_y],
        "iso":   [origin_x + max(f_v["width"], t_v["width"]) + gap, origin_y + f_v["height"] + gap],
    }

    hole_table = _collect_hole_table(features_data["features"])

    # Ordinate X & Y values on the Top view
    x_vals = [0.0, bbox["x"]] + [r["x"] for r in hole_table]
    y_vals = [0.0, bbox["y"]] + [r["y"] for r in hole_table]

    ord_x = _decollide_rail(x_vals, min_gap=11.0)
    ord_y = _decollide_rail(y_vals, min_gap=7.5)

    # Record text bounding boxes for automated overlap test
    tx, ty = offsets["top"]
    text_boxes = []
    for d in ord_x:
        lx = tx + d["label_pos"]
        ly = ty - 14.0
        text_boxes.append({"text": d["text"], "bounds": [lx - 4.0, ly - 1.8, lx + 4.0, ly + 1.8]})
    for d in ord_y:
        lx = tx - 14.0
        ly = ty + d["label_pos"]
        text_boxes.append({"text": d["text"], "bounds": [lx - 4.5, ly - 1.8, lx + 4.5, ly + 1.8]})

    return {
        "file": Path(step_path).name,
        "title_block": {
            "company": "BAYLABTECH LLC",
            "part_name": Path(step_path).name,
            "material": "6061-T6 AL",
            "finish": "AS MACHINED",
            "revision": "A",
            "author": "Baylabtech",
        },
        "sheet": {"name": "A3", "width_mm": SHEET_W, "height_mm": SHEET_H, "margin_mm": MARGIN},
        "bbox_mm": bbox,
        "offsets": offsets,
        "views": views,
        "ordinates": {
            "top_x": ord_x,
            "top_y": ord_y,
            "front_z": _decollide_rail([0.0, bbox["z"]], min_gap=7.5),
        },
        "hole_table": hole_table,
        "text_boxes": text_boxes,
    }


def check_text_overlaps(ir: Dict) -> List[Tuple[str, str]]:
    """Return any pairs of overlapping dimension text boxes."""
    polys = [(tb["text"], shapely_box(*tb["bounds"])) for tb in ir["text_boxes"]]
    overlaps = []
    for i in range(len(polys)):
        for j in range(i + 1, len(polys)):
            if polys[i][1].intersects(polys[j][1]):
                overlaps.append((polys[i][0], polys[j][0]))
    return overlaps


def export_sheet_dxf(ir: Dict, out_path: str | Path) -> Path:
    doc = ezdxf.new("R2010")
    if "DASHED" not in doc.linetypes:
        doc.linetypes.add("DASHED", pattern=[6.0, 4.0, -2.0])

    for name, color, lt in [
        ("VISIBLE", 7, "CONTINUOUS"),
        ("HIDDEN", 8, "DASHED"),
        ("DIM", 3, "CONTINUOUS"),
        ("TEXT", 7, "CONTINUOUS"),
        ("TITLEBLOCK", 7, "CONTINUOUS"),
    ]:
        if name not in doc.layers:
            doc.layers.add(name, color=color, linetype=lt)

    msp = doc.modelspace()
    sw, sh, m = ir["sheet"]["width_mm"], ir["sheet"]["height_mm"], ir["sheet"]["margin_mm"]

    # Sheet border
    msp.add_lwpolyline([(m, m), (sw - m, m), (sw - m, sh - m), (m, sh - m), (m, m)],
                       dxfattribs={"layer": "TITLEBLOCK"})

    # Views
    for vname, view in ir["views"].items():
        ox, oy = ir["offsets"][vname]
        sc = float(view.get("scale", 1.0))
        for pl in view["visible"]:
            msp.add_lwpolyline([(ox + x * sc, oy + y * sc) for x, y in pl], dxfattribs={"layer": "VISIBLE"})
        for pl in view["hidden"]:
            msp.add_lwpolyline([(ox + x * sc, oy + y * sc) for x, y in pl], dxfattribs={"layer": "HIDDEN"})
        label = vname.upper() if abs(sc - 1.0) < 1e-3 else f"{vname.upper()} ({sc:g}:1)"
        msp.add_text(label, dxfattribs={"layer": "TEXT", "height": 3.2}).set_placement(
            (ox + (view["width"] * sc) / 2.0, oy - 6.0)
        )

    # Top view ordinate dimensions
    tx, ty = ir["offsets"]["top"]
    tsc = float(ir["views"]["top"].get("scale", 1.0))
    for d in ir["ordinates"]["top_x"]:
        ax = tx + d["anchor"] * tsc
        lx = tx + d["label_pos"] * tsc
        msp.add_line((ax, ty), (ax, ty - 9.0), dxfattribs={"layer": "DIM"})
        msp.add_line((ax, ty - 9.0), (lx, ty - 11.5), dxfattribs={"layer": "DIM"})
        msp.add_text(d["text"], dxfattribs={"layer": "DIM", "height": 2.6}).set_placement((lx, ty - 14.5))

    for d in ir["ordinates"]["top_y"]:
        ay = ty + d["anchor"] * tsc
        ly = ty + d["label_pos"] * tsc
        msp.add_line((tx, ay), (tx - 9.0, ay), dxfattribs={"layer": "DIM"})
        msp.add_line((tx - 9.0, ay), (tx - 11.5, ly), dxfattribs={"layer": "DIM"})
        msp.add_text(d["text"], dxfattribs={"layer": "DIM", "height": 2.6}).set_placement((tx - 19.0, ly - 1.0))

    # Hole table (top right)
    tbl_x, tbl_y = sw - m - 115.0, sh - m - 22.0
    msp.add_text("HOLE TABLE", dxfattribs={"layer": "TEXT", "height": 3.2}).set_placement((tbl_x, tbl_y + 3.0))
    for idx, row in enumerate(ir["hole_table"]):
        y = tbl_y - idx * 6.5
        line = f"{row['tag']:<4} X:{row['x']:<6.1f} Y:{row['y']:<6.1f} {row['callout']}"
        msp.add_text(line, dxfattribs={"layer": "TEXT", "height": 2.4}).set_placement((tbl_x, y))

    # Hole callout tags on Top view
    if "top" in ir["views"] and "top" in ir["offsets"]:
        tx, ty = ir["offsets"]["top"]
        tsc = float(ir["views"]["top"].get("scale", 1.0))
        for row in ir["hole_table"]:
            hx, hy = tx + row["x"] * tsc, ty + row["y"] * tsc
            msp.add_line((hx, hy), (hx + 4.5, hy + 4.5), dxfattribs={"layer": "DIM"})
            msp.add_text(row["tag"], dxfattribs={"layer": "TEXT", "height": 2.4}).set_placement((hx + 5.0, hy + 4.5))

    # Title block (bottom right)
    tb = ir.get("title_block", {})
    tb_x, tb_y, tb_w, tb_h = sw - m - 115.0, m, 115.0, 32.0
    msp.add_lwpolyline([(tb_x, tb_y), (tb_x + tb_w, tb_y), (tb_x + tb_w, tb_y + tb_h),
                        (tb_x, tb_y + tb_h), (tb_x, tb_y)], dxfattribs={"layer": "TITLEBLOCK"})
    msp.add_text(tb.get("company", "BAYLABTECH LLC"), dxfattribs={"layer": "TEXT", "height": 3.6}).set_placement((tb_x + 4, tb_y + 24))
    msp.add_text(f"PART: {tb.get('part_name', ir['file'])}", dxfattribs={"layer": "TEXT", "height": 2.5}).set_placement((tb_x + 4, tb_y + 16.5))
    msp.add_text(f"MATL: {tb.get('material', 'TBD')}  |  FIN: {tb.get('finish', 'TBD')}", dxfattribs={"layer": "TEXT", "height": 2.2}).set_placement((tb_x + 4, tb_y + 10.5))
    msp.add_text(f"REV: {tb.get('revision', 'A')}  |  BY: {tb.get('author', '')}  |  MM  |  3RD ANGLE", dxfattribs={"layer": "TEXT", "height": 2.0}).set_placement((tb_x + 4, tb_y + 4.5))

    # Custom user-added measurements
    for cd in ir.get("custom_dims", []):
        x1, y1 = cd["x1"], cd["y1"]
        x2, y2 = cd["x2"], cd["y2"]
        mx, my = (x1 + x2) / 2.0, (y1 + y2) / 2.0
        msp.add_line((x1, y1), (x2, y2), dxfattribs={"layer": "DIM"})
        msp.add_text(cd.get("overrideText") or cd.get("label") or f"{cd['value']:.1f}", dxfattribs={"layer": "DIM", "height": 2.6}).set_placement((mx, my + 1.5))

    out = Path(out_path)
    doc.saveas(str(out))
    return out


def export_sheet_pdf(ir: Dict, out_path: str | Path) -> Path:
    out = Path(out_path)
    c = canvas.Canvas(str(out), pagesize=landscape(A3))
    sw, sh, m = ir["sheet"]["width_mm"], ir["sheet"]["height_mm"], ir["sheet"]["margin_mm"]

    # Border
    c.setStrokeColorRGB(0.1, 0.1, 0.1)
    c.setLineWidth(0.5 * mm)
    c.rect(m * mm, m * mm, (sw - 2 * m) * mm, (sh - 2 * m) * mm)

    # Views
    for vname, view in ir["views"].items():
        ox, oy = ir["offsets"][vname]
        sc = float(view.get("scale", 1.0))
        # Hidden lines
        c.setStrokeColorRGB(0.55, 0.55, 0.55)
        c.setLineWidth(0.2 * mm)
        c.setDash(2.2 * mm, 1.4 * mm)
        for pl in view["hidden"]:
            p = c.beginPath()
            p.moveTo((ox + pl[0][0] * sc) * mm, (oy + pl[0][1] * sc) * mm)
            for x, y in pl[1:]:
                p.lineTo((ox + x * sc) * mm, (oy + y * sc) * mm)
            c.drawPath(p)

        # Visible lines
        c.setDash()
        c.setStrokeColorRGB(0.05, 0.05, 0.05)
        c.setLineWidth(0.35 * mm)
        for pl in view["visible"]:
            p = c.beginPath()
            p.moveTo((ox + pl[0][0] * sc) * mm, (oy + pl[0][1] * sc) * mm)
            for x, y in pl[1:]:
                p.lineTo((ox + x * sc) * mm, (oy + y * sc) * mm)
            c.drawPath(p)

        c.setFont("Helvetica-Bold", 8)
        label = vname.upper() if abs(sc - 1.0) < 1e-3 else f"{vname.upper()} ({sc:g}:1)"
        c.drawCentredString((ox + (view["width"] * sc) / 2.0) * mm, (oy - 6.5) * mm, label)

    # Ordinate dimensions on Top view
    tx, ty = ir["offsets"]["top"]
    c.setStrokeColorRGB(0.05, 0.45, 0.25)
    c.setFillColorRGB(0.05, 0.45, 0.25)
    c.setLineWidth(0.18 * mm)
    c.setFont("Helvetica", 6.5)
    tsc = float(ir["views"]["top"].get("scale", 1.0))
    for d in ir["ordinates"]["top_x"]:
        ax, lx = tx + d["anchor"] * tsc, tx + d["label_pos"] * tsc
        c.line(ax * mm, ty * mm, ax * mm, (ty - 9.0) * mm)
        c.line(ax * mm, (ty - 9.0) * mm, lx * mm, (ty - 11.5) * mm)
        c.drawCentredString(lx * mm, (ty - 14.8) * mm, d["text"])

    for d in ir["ordinates"]["top_y"]:
        ay, ly = ty + d["anchor"] * tsc, ty + d["label_pos"] * tsc
        c.line(tx * mm, ay * mm, (tx - 9.0) * mm, ay * mm)
        c.line((tx - 9.0) * mm, ay * mm, (tx - 11.5) * mm, ly * mm)
        c.drawRightString((tx - 12.8) * mm, (ly - 1.0) * mm, d["text"])

    # Hole Table
    c.setFillColorRGB(0.1, 0.1, 0.1)
    c.setStrokeColorRGB(0.1, 0.1, 0.1)
    tbl_x, tbl_y = sw - m - 115.0, sh - m - 22.0
    c.setFont("Helvetica-Bold", 8.5)
    c.drawString(tbl_x * mm, (tbl_y + 3.0) * mm, "HOLE TABLE")
    c.setFont("Helvetica", 7)
    for idx, row in enumerate(ir["hole_table"]):
        y = tbl_y - idx * 6.5
        c.drawString(tbl_x * mm, y * mm, f"{row['tag']}   X: {row['x']:.1f}   Y: {row['y']:.1f}   {row['callout']}")

    # Hole callout tags on Top view
    if "top" in ir["views"] and "top" in ir["offsets"]:
        tx, ty = ir["offsets"]["top"]
        c.setStrokeColorRGB(0.05, 0.45, 0.25)
        c.setFillColorRGB(0.05, 0.45, 0.25)
        c.setLineWidth(0.18 * mm)
        c.setFont("Helvetica-Bold", 6.5)
        tsc = float(ir["views"]["top"].get("scale", 1.0))
        for row in ir["hole_table"]:
            hx, hy = tx + row["x"] * tsc, ty + row["y"] * tsc
            c.line(hx * mm, hy * mm, (hx + 4.5) * mm, (hy + 4.5) * mm)
            c.drawString((hx + 5.0) * mm, (hy + 4.5) * mm, row["tag"])

    # Title block
    tb = ir.get("title_block", {})
    c.setFillColorRGB(0.1, 0.1, 0.1)
    c.setStrokeColorRGB(0.1, 0.1, 0.1)
    tb_x, tb_y, tb_w, tb_h = sw - m - 115.0, m, 115.0, 32.0
    c.setLineWidth(0.35 * mm)
    c.rect(tb_x * mm, tb_y * mm, tb_w * mm, tb_h * mm)
    c.setFont("Helvetica-Bold", 10)
    c.drawString((tb_x + 4) * mm, (tb_y + 23.5) * mm, tb.get("company", "BAYLABTECH LLC"))
    c.setFont("Helvetica", 7.8)
    c.drawString((tb_x + 4) * mm, (tb_y + 16.5) * mm, f"PART: {tb.get('part_name', ir['file'])}")
    c.setFont("Helvetica", 6.8)
    c.drawString((tb_x + 4) * mm, (tb_y + 10.5) * mm, f"MATL: {tb.get('material', 'TBD')}   |   FIN: {tb.get('finish', 'TBD')}")
    c.drawString((tb_x + 4) * mm, (tb_y + 4.8) * mm, f"REV: {tb.get('revision', 'A')}   |   BY: {tb.get('author', '')}   |   UNITS: MM   |   3RD ANGLE")

    # Custom user-added measurements
    if ir.get("custom_dims"):
        c.setStrokeColorRGB(0.05, 0.45, 0.25)
        c.setFillColorRGB(0.05, 0.45, 0.25)
        c.setLineWidth(0.22 * mm)
        c.setFont("Helvetica-Bold", 6.8)
        for cd in ir.get("custom_dims", []):
            x1, y1, x2, y2 = cd["x1"], cd["y1"], cd["x2"], cd["y2"]
            mx, my = (x1 + x2) / 2.0, (y1 + y2) / 2.0
            c.line(x1 * mm, y1 * mm, x2 * mm, y2 * mm)
            c.drawCentredString(mx * mm, (my + 1.8) * mm, cd.get("overrideText") or cd.get("label") or f"{cd['value']:.1f}")

    c.showPage()
    c.save()
    return out


def run_step_to_sheet(step_path: str | Path, out_dir: str | Path = "outputs") -> Dict:
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    stem = Path(step_path).stem

    ir = build_sheet_ir(step_path)
    (out_dir / f"{stem}_sheet.json").write_text(json.dumps(ir, indent=2))
    export_sheet_dxf(ir, out_dir / f"{stem}_sheet.dxf")
    export_sheet_pdf(ir, out_dir / f"{stem}_sheet.pdf")
    return ir
