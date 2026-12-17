# Baylabtech Draft

Automated 2D manufacturing drawing generator that converts 3D `.STEP` files into clean, dimensioned `.DXF` and `.PDF` sheets right in the browser.

Built with a **deterministic geometry kernel** (`OpenCASCADE` / `build123d`) so dimensions and projections are exact math—never hallucinated by generative AI.

## Features

- **STEP Ingestion & Auto-Alignment:** Automatically heals imported geometry and aligns the dominant machining face to `+Z`.
- **Feature Recognition:** Detects through-holes, blind holes, counterbores, and obround slots.
- **2D Projections (HLR):** Generates third-angle orthographic views (`Top`, `Front`, `Right`, `Iso`) with dashed hidden lines.
- **Ordinate Dimensioning & Hole Table:** Adds collision-free ordinate dimensions from `(0, 0)` and a tagged Hole Table on an A3 sheet with title block.
- **Interactive Browser Editor:** Upload a `.STEP` file, drag/delete ordinate dimensions, and export updated `.DXF` and `.PDF` files.

## Tech Stack

- **Geometry Engine:** Python, `build123d`, `OCP` (OpenCASCADE `HLRBRep`), `shapely`, `ezdxf`, `reportlab`
- **Backend API:** `FastAPI`, `Uvicorn`
- **Frontend UI:** `React`, `Vite`

## Project Structure

```text
├── fixtures/step/          # Synthetic test .STEP files & ground_truth.json
├── src/
│   ├── api/main.py         # FastAPI endpoints (upload, drawing IR, export)
│   └── geometry/           # Corpus generator, feature extractor, HLR projector, sheet builder
├── frontend/               # React + Vite interactive 2D SVG editor
└── tests/                  # pytest verification suite (Phases 1–4)# baylab-draft
```
