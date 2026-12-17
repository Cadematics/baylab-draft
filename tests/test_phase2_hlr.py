import time
from pathlib import Path
import pytest

from src.geometry.hlr_projector import run_step_to_views

STEP_DIR = Path("fixtures/step")
OUT_DIR = Path("outputs")
STEP_FILES = sorted(STEP_DIR.glob("*.step"))


@pytest.mark.parametrize("step_file", STEP_FILES, ids=lambda p: p.name)
def test_hlr_projection_exports_svg_and_dxf(step_file):
    t0 = time.perf_counter()
    ir = run_step_to_views(step_file, out_dir=OUT_DIR)
    elapsed = time.perf_counter() - t0

    assert elapsed < 10.0, f"HLR took too long on {step_file.name}: {elapsed:.2f}s"
    assert set(ir["views"].keys()) == {"top", "front", "right", "iso"}

    for name, view in ir["views"].items():
        assert len(view["visible"]) > 0, f"No visible edges in {name} for {step_file.name}"

    stem = step_file.stem
    assert (OUT_DIR / f"{stem}_views.json").exists()
    assert (OUT_DIR / f"{stem}_views.svg").exists()
    assert (OUT_DIR / f"{stem}_views.dxf").exists()

