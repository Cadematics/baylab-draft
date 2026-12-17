# Baylabtech Draft — 3D STEP to 2D Manufacturing Drawing Generator

A lean, deterministic, browser-first 2D manufacturing drawing generator built by **Baylabtech LLC** for prismatic CNC and sheet metal parts. Upload a `.STEP`/`.STP` file to automatically generate third-angle orthographic & isometric projections, ordinate dimensions, tagged Hole Tables, and interactive 2D/3D inspection—then edit directly in the browser and export production-ready `.DXF` and vector `.PDF` sheets.

---

## Features

### Geometry & Projection Pipeline (OpenCASCADE / OCP)
* **Automatic Orientation & Healing:** Loads and heals `.STEP`/`.STP` files, aligning the dominant planar face to `+Z` with in-plane yaw locking so axis-aligned bounding boxes and projections stay canonical.
* **Feature Extraction:** Identifies through-holes, blind holes (`DP`), counterbores (`CBORE`), and obround slots with exact X/Y coordinates and sizes.
* **Hidden-Line Removal (HLR):** Uses `HLRBRep_Algo` to project all 6 standard orthographic views (`top`, `bottom`, `front`, `back`, `left`, `right`) plus `iso` with deduplicated visible and dashed hidden polylines.
* **Collision-Free A3 Sheet Layout:** Generates ordinate dimensions from the bottom-left datum `(0, 0)`, de-collides closely spaced text labels with `shapely`, builds a grouped Hole Table (`A1`, `A2`, `B1`...), and renders synchronized `.DXF` (`ezdxf`) and vector `.PDF` (`reportlab`) outputs.

### Interactive 2D Drafting Workspace (React + Vite)
* **DraftAid-Style CAD UI:** Light chrome, hairline borders, monospace coordinate readouts, subtle dot-grid backdrop, and a floating bottom zoom/pan dock (`25%`–`400%` scroll zoom, `Shift + Drag` or middle-mouse pan, `Fit` reset).
* **Direct Manipulation:** Drag any view or ordinate label directly on the sheet; ordinates and `A1`–`A4` callout tags travel automatically with the `TOP` view.
* **Right-Click Context Menu:** Right-click any view to **Scale** (`0.5×`, `1×`, `1.5×`, `2×`), **Duplicate**, or **Delete** it. Right-click any ordinate label to **Duplicate** or **Delete**.
* **On-Demand View Manager:** Remove any view or add missing projections (`BOTTOM`, `BACK`, `LEFT`, etc.) from the sidebar without re-running the entire pipeline.
* **Smart Dimensioning (`+ Measure`):** Hover and click geometry directly in the 2D view—circles produce radius callouts (`R...`), lines produce horizontal/vertical dimensions (`mm`), and custom measurements export straight into `.DXF` and `.PDF`.
* **Live Title Block Editor:** Edit Company, Part Name, Material, Finish, Revision, and Author in real time; changes bake directly into the exported files and download filename.

### Interactive 3D Viewer (Three.js)
* **On-Demand Tessellation:** Serves a clean `.STL` mesh via `GET /api/jobs/{job_id}/model.stl`.
* **Studio Reflections & Materials:** Built-in `RoomEnvironment` PBR lighting with 6 material presets (`Machined Aluminum`, `Brushed Steel`, `Brass`, `Anodized Blue`, `Matte Black`, `Glossy Mirror`) and a **Grid On/Off** toggle.
* **Blender-Style Transform Shortcuts:** Click the part to select, then use **`G`** (Move), **`R`** (Rotate), **`S`** (Scale), **`X`/`Y`/`Z`** (axis lock), and **`Esc`** (deselect).

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Geometry / CAD Kernel** | Python 3.12, OpenCASCADE (`OCP`), `build123d`, `shapely` |
| **Sheet Export** | `ezdxf` (R2010 layered DXF), `reportlab` (A3 vector PDF) |
| **Backend API** | FastAPI, Uvicorn, `python-multipart` |
| **Frontend UI** | React, Vite, SVG 2D Canvas, Three.js (`OrbitControls`, `TransformControls`, `STLLoader`) |
| **Testing** | `pytest`, `httpx` (`TestClient`) |

---

## Project Structure

```text
DraftAid_2d_from_3d_website/
├── fixtures/
│   └── step/                     # Synthetic test corpus (.step files)
├── outputs/
│   └── jobs/                     # Per-job IR JSON, DXF, PDF, and STL artifacts
├── src/
│   ├── api/
│   │   └── main.py               # FastAPI server & endpoints
│   └── geometry/
│       ├── feature_extractor.py  # STEP loading, canonical alignment, feature extraction
│       ├── hlr_projector.py      # HLRBRep 2D view projections (JSON, SVG, DXF)
│       └── sheet_generator.py    # Ordinates, Hole Table, collision-free A3 DXF/PDF
├── tests/
│   ├── test_phase1_features.py   # Feature extraction & rotated-plate alignment tests
│   ├── test_phase2_hlr.py        # HLR projection & export tests
│   ├── test_phase3_sheet.py      # Sheet layout & zero-overlap tests
│   └── test_phase4_api.py        # FastAPI upload/export integration tests
└── frontend/
    └── src/
        ├── App.jsx               # 2D drafting workspace, context menu, smart dimensioning
        ├── ModelViewer3D.jsx     # Blender-style Three.js 3D viewport
        └── index.css             # Precision CAD design tokens & layout styles