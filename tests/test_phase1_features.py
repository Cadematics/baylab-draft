import json
from pathlib import Path
import pytest

from src.geometry.feature_extractor import extract_features

STEP_DIR = Path("fixtures/step")
GROUND_TRUTH = json.loads((STEP_DIR / "ground_truth.json").read_text())


@pytest.mark.parametrize("gt", GROUND_TRUTH, ids=lambda g: g["file"])
def test_feature_extraction_matches_ground_truth(gt):
    step_file = STEP_DIR / gt["file"]
    assert step_file.exists(), f"Missing {step_file}"

    res = extract_features(step_file)

    # Bounding box check (sorted to be axis-permutation invariant)
    for got, exp in zip(res["bbox_sorted_mm"], gt["bbox_sorted_mm"]):
        assert abs(got - exp) < 0.05, f"BBox mismatch for {gt['file']}: {res['bbox_sorted_mm']} vs {gt['bbox_sorted_mm']}"

    # Feature count checks
    assert res["counts"]["through_holes"] == gt["through_holes"], f"through_holes mismatch on {gt['file']}"
    assert res["counts"]["blind_holes"] == gt["blind_holes"], f"blind_holes mismatch on {gt['file']}"
    assert res["counts"]["counterbores"] == gt["counterbores"], f"counterbores mismatch on {gt['file']}"
    assert res["counts"]["slots"] == gt["slots"], f"slots mismatch on {gt['file']}"
