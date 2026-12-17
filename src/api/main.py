from pathlib import Path
import json
import shutil
import uuid
from typing import Any, Dict, Optional

from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

from src.geometry.feature_extractor import align_to_canonical_z, load_and_heal_step
from src.geometry.hlr_projector import VIEW_SPECS, project_view
from src.geometry.sheet_generator import (
    build_sheet_ir,
    export_sheet_dxf,
    export_sheet_pdf,
)

JOBS_DIR = Path("outputs/jobs")
JOBS_DIR.mkdir(parents=True, exist_ok=True)
MAX_FILE_BYTES = 25 * 1024 * 1024  # 25 MB limit

app = FastAPI(title="Baylabtech Draft API", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
def health():
    return {"status": "ok", "service": "baylabtech-draft"}


@app.post("/api/jobs")
async def create_job(file: UploadFile = File(...)):
    filename = file.filename or ""
    if not filename.lower().endswith((".step", ".stp")):
        raise HTTPException(status_code=400, detail="Only .STEP / .STP files are supported.")

    job_id = uuid.uuid4().hex[:12]
    job_dir = JOBS_DIR / job_id
    job_dir.mkdir(parents=True, exist_ok=True)
    step_path = job_dir / Path(filename).name

    # Save upload with size guard
    size = 0
    with step_path.open("wb") as out:
        while chunk := await file.read(1024 * 1024):
            size += len(chunk)
            if size > MAX_FILE_BYTES:
                shutil.rmtree(job_dir, ignore_errors=True)
                raise HTTPException(status_code=413, detail="File exceeds 25 MB limit.")
            out.write(chunk)

    try:
        ir = build_sheet_ir(step_path)
    except Exception as exc:
        shutil.rmtree(job_dir, ignore_errors=True)
        raise HTTPException(status_code=422, detail=f"Failed to parse STEP geometry: {exc}")

    (job_dir / "sheet.json").write_text(json.dumps(ir, indent=2))
    export_sheet_dxf(ir, job_dir / "drawing.dxf")
    export_sheet_pdf(ir, job_dir / "drawing.pdf")

    return {"job_id": job_id, "drawing": ir}


@app.get("/api/jobs/{job_id}/drawing")
def get_drawing(job_id: str):
    ir_path = JOBS_DIR / job_id / "sheet.json"
    if not ir_path.exists():
        raise HTTPException(status_code=404, detail="Job not found.")
    return {"job_id": job_id, "drawing": json.loads(ir_path.read_text())}


@app.post("/api/jobs/{job_id}/export")
def export_drawing(
    job_id: str,
    fmt: str = Query("pdf", pattern="^(pdf|dxf)$"),
    edited_ir: Optional[Dict[str, Any]] = None,
):
    job_dir = JOBS_DIR / job_id
    ir_path = job_dir / "sheet.json"
    if not ir_path.exists():
        raise HTTPException(status_code=404, detail="Job not found.")

    ir = edited_ir if edited_ir is not None else json.loads(ir_path.read_text())
    if edited_ir is not None:
        (job_dir / "sheet_edited.json").write_text(json.dumps(edited_ir, indent=2))

    if fmt == "dxf":
        out_path = job_dir / "drawing_export.dxf"
        export_sheet_dxf(ir, out_path)
        return FileResponse(out_path, media_type="application/dxf", filename=f"{job_id}.dxf")

    out_path = job_dir / "drawing_export.pdf"
    export_sheet_pdf(ir, out_path)
    return FileResponse(out_path, media_type="application/pdf", filename=f"{job_id}.pdf")


@app.get("/api/views/available")
def list_available_views():
    return {"views": list(VIEW_SPECS.keys())}


@app.post("/api/jobs/{job_id}/views/{view_name}")
def add_view(job_id: str, view_name: str):
    if view_name not in VIEW_SPECS:
        raise HTTPException(
            status_code=400,
            detail=f"Unknown view '{view_name}'. Available: {list(VIEW_SPECS.keys())}",
        )
    job_dir = JOBS_DIR / job_id
    if not job_dir.exists():
        raise HTTPException(status_code=404, detail="Job not found.")

    step_files = [f for f in job_dir.iterdir() if f.is_file() and f.suffix.lower() in (".step", ".stp")]
    if not step_files:
        raise HTTPException(status_code=404, detail="STEP file missing for job.")

    shape = align_to_canonical_z(load_and_heal_step(step_files[0]))
    cam_dir, x_dir = VIEW_SPECS[view_name]
    view_data = project_view(shape, view_name, cam_dir, x_dir)
    return {"view_name": view_name, "view": view_data}


def _ensure_model_stl(job_dir: Path) -> Path:
    stl_path = job_dir / "model.stl"
    if stl_path.exists():
        return stl_path
    step_files = [f for f in job_dir.iterdir() if f.is_file() and f.suffix.lower() in (".step", ".stp")]
    if not step_files:
        raise HTTPException(status_code=404, detail="STEP file missing for job.")
    from OCP.BRepMesh import BRepMesh_IncrementalMesh
    from OCP.StlAPI import StlAPI_Writer
    shape = align_to_canonical_z(load_and_heal_step(step_files[0]))
    BRepMesh_IncrementalMesh(shape.wrapped, 0.25, False, 0.5, True)
    writer = StlAPI_Writer()
    writer.Write(shape.wrapped, str(stl_path))
    return stl_path


@app.get("/api/jobs/{job_id}/model.stl")
def get_model_stl(job_id: str):
    job_dir = JOBS_DIR / job_id
    if not job_dir.exists():
        raise HTTPException(status_code=404, detail="Job not found.")
    stl_path = _ensure_model_stl(job_dir)
    return FileResponse(stl_path, media_type="model/stl", filename=f"{job_id}.stl")
