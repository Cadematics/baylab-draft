from pathlib import Path
import pytest

from src.geometry.sheet_generator import run_step_to_sheet, check_text_overlaps

STEP_DIR = Path("fixtures/step")
OUT_DIR = Path("outputs")
STEP_FILES = sorted(STEP_DIR.glob("*.step"))


@pytest.mark.parametrize("step_file", STEP_FILES, ids=lambda p: p.name)
def test_sheet_generation_no_overlaps(step_file):
    ir = run_step_to_sheet(step_file, out_dir=OUT_DIR)
    overlaps = check_text_overlaps(ir)
    assert overlaps == [], f"Overlapping dimension labels in {step_file.name}: {overlaps}"

    stem = step_file.stem
    assert (OUT_DIR / f"{stem}_sheet.json").exists()
    assert (OUT_DIR / f"{stem}_sheet.dxf").exists()
    assert (OUT_DIR / f"{stem}_sheet.pdf").exists()
    assert len(ir["hole_table"]) > 0, f"Expected hole table rows for {step_file.name}"
