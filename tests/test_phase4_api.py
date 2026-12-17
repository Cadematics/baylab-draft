from pathlib import Path
from fastapi.testclient import TestClient

from src.api.main import app

client = TestClient(app)
SAMPLE_STEP = Path("fixtures/step/01_plate_through_holes.step")


def test_health():
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"


def test_rejects_non_step_file():
    r = client.post("/api/jobs", files={"file": ("notes.txt", b"hello", "text/plain")})
    assert r.status_code == 400


def test_upload_and_export_roundtrip():
    with SAMPLE_STEP.open("rb") as f:
        r = client.post("/api/jobs", files={"file": (SAMPLE_STEP.name, f, "application/octet-stream")})
    assert r.status_code == 200
    data = r.json()
    job_id = data["job_id"]
    ir = data["drawing"]
    assert len(ir["hole_table"]) == 4

    # Fetch stored IR
    r_get = client.get(f"/api/jobs/{job_id}/drawing")
    assert r_get.status_code == 200

    # Export DXF & PDF
    r_dxf = client.post(f"/api/jobs/{job_id}/export?fmt=dxf")
    assert r_dxf.status_code == 200
    assert len(r_dxf.content) > 1000

    r_pdf = client.post(f"/api/jobs/{job_id}/export?fmt=pdf", json=ir)
    assert r_pdf.status_code == 200
    assert r_pdf.content.startswith(b"%PDF")
