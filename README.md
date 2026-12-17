Baylabtech Draft — 3D STEP to 2D Manufacturing Drawing Generator


Replace this placeholder with your recorded looping GIF (see Creating Looping Demo GIFs below).

A browser-first, deterministic 3D .STEP → 2D manufacturing drawing generator built by Baylabtech LLC. Powered by OpenCASCADE/OCP B-Rep geometry math, ezdxf / ReportLab exports, FastAPI, and a React + Three.js interactive CAD workspace.

Features

Geometry & Projection Engine (Phases 1–3)

Deterministic .STEP / .STP Ingestion: Automatic healing, canonical +Z normal alignment, and in-plane XY yaw locking so rotated parts still project cleanly.

B-Rep Feature Extraction: Detects through-holes, blind holes, counterbores, and obround slots with exact coordinates and dimensions.

HLR 2D Projections: OpenCASCADE HLRBRep engine generating 6 orthographic views (top, bottom, front, back, left, right) plus iso with distinct visible and dashed hidden edges.

Automated Sheet Layout: Third-angle projection layout on A3 landscape (420 × 297 mm) with:

Ordinate dimensions (X/Y) anchored to the TOP view datum.

Grouped Hole Table (A1, A2, B1, …) with ASCII-safe CAD callouts (DP, CBORE).

Collision-free dimension label spacing via shapely.

Synchronized vector .DXF (layered: VISIBLE, HIDDEN, DIM, TEXT, TITLEBLOCK) and .PDF export.

Interactive 2D Drafting Workspace (Phase 5)

Precision CAD UI: Light dot-grid blueprint canvas, hairline panels, monospace coordinate readouts, and a floating zoom/pan dock (−, %, +, Fit).

Drag-to-Move Views: Reposition any view directly on the sheet; ordinate rails and A1/A2 callout tags travel automatically with the TOP view.

Right-Click Context Menu: Right-click any view or ordinate label to Duplicate, Delete, or change per-view Scale (0.5×, 1×, 1.5×, 2×).

Add / Delete Views on Demand: Drop any missing orthographic or isometric view onto the sheet from the sidebar dropdown without re-running the pipeline.

Smart Dimensioning (+ Measure): Hover any visible edge to highlight it—click a circle to drop a radius callout (R...) or click a line to drop a horizontal/vertical dimension. All custom dimensions export directly to .DXF and .PDF.

Editable Title Block: Live-edit Company, Part Name, Material, Finish, Revision, and Author right in the sidebar.

Blender-Style 3D Viewer

2D Sheet / 3D View Tab Switcher: Inspect the uploaded .STEP model tessellated to .STL on the backend.

Studio Reflections: Built-in Three.js RoomEnvironment lighting with live material presets (Anodized Blue, Machined Aluminum, Brushed Steel, Brass, Matte Black, Glossy Mirror).

Grid Toggle: Show or hide the ground reference grid from the floating HUD.

Blender Shortcuts: Click to select the part, then press:

G — Grab / Move

R — Rotate

S — Scale

X / Y / Z — Lock transform axis

Esc — Deselect

Architecture

├── fixtures/step/          # Synthetic STEP test corpus (plates, L-bracket, slots, rotated plate)
├── src/
│   ├── geometry/
│   │   ├── feature_extractor.py   # B-Rep healing, canonical alignment, hole/slot extraction
│   │   ├── hlr_projector.py       # HLRBRep 6-view + ISO projection to JSON/SVG/DXF
│   │   └── sheet_generator.py     # Canonical A3 Sheet IR, ordinate rails, DXF & PDF export
│   └── api/
│       └── main.py                # FastAPI service (/api/jobs, /views, /model.stl, /export)
├── tests/                  # Automated pytest suite (Phases 1–4)
├── frontend/               # React + Vite + Three.js interactive editor
└── outputs/                # Generated JSON IR, SVG, DXF, PDF, and per-job artifacts


Quick Start

1. Start the FastAPI Backend

From the project root (with your Python 3.12 virtualenv active):

uvicorn src.api.main:app --reload --port 8000


2. Start the React Frontend

In a second terminal:

cd frontend
npm install
npm run dev


Open the Vite URL (usually http://localhost:5173), drop any .STEP file from fixtures/step/, edit your 2D sheet or inspect in 3D, and click Export PDF or Export DXF.

3. Run Automated Tests

python -m pytest -v tests/
