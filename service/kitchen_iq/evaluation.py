"""Private, explicitly invoked evaluation runner. Never ships photos in the repo."""

import argparse
import asyncio
import json
from pathlib import Path
from time import perf_counter

from .config import get_settings
from .guardrails import ModelGuard
from .images import prepare_image
from .vision import VisionAnalyzer


def measure(expected: list[str], extracted: list[str]) -> dict:
    expected_set = {name.strip().casefold() for name in expected}
    extracted_set = {name.strip().casefold() for name in extracted}
    matches = expected_set & extracted_set
    return {
        "true_positives": len(matches),
        "false_positives": len(extracted_set - expected_set),
        "false_negatives": len(expected_set - extracted_set),
        "precision": len(matches) / len(extracted_set) if extracted_set else 0,
        "recall": len(matches) / len(expected_set) if expected_set else 1,
    }


async def evaluate(manifest: Path, output: Path, resume: bool = False):
    settings = get_settings()
    settings.require_services()
    cases = json.loads(manifest.read_text())
    if not isinstance(cases, list) or not 30 <= len(cases) <= 50:
        raise ValueError("The release evaluation requires 30–50 labeled private photos")
    # A failure stops the run (and its spending); rerun with --resume to continue where it stopped.
    analyzer = VisionAnalyzer(settings, ModelGuard.from_settings(settings))
    results = []
    if resume and output.exists():
        previous = json.loads(output.read_text())
        if previous.get("model") != settings.vision_model:
            raise ValueError("Cannot resume a report made with a different VISION_MODEL")
        results = previous["cases"]
    done = {result["case_id"] for result in results}
    for case in cases:
        if case["id"] in done:
            continue
        start = perf_counter()
        raw = (manifest.parent / case["file"]).read_bytes()
        result = await analyzer.analyze(prepare_image(raw, settings.max_image_bytes))
        results.append(
            {
                "case_id": case["id"],
                "latency_seconds": perf_counter() - start,
                "expected_quality": case["quality"],
                "quality": result.image_quality,
                "quality_correct": case["quality"] == result.image_quality,
                "retake_recommended": result.retake_recommended,
                **measure(case["items"], [item.name for item in result.items]),
                "candidate_count": len(result.items),
            }
        )
        # Keep partial metrics if a later provider call fails.
        output.write_text(
            json.dumps({"model": settings.vision_model, "schema_version": "1", "cases": results}, indent=2)
        )


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("manifest", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--resume", action="store_true", help="skip cases already in the output report")
    args = parser.parse_args()
    asyncio.run(evaluate(args.manifest, args.output, args.resume))


if __name__ == "__main__":
    main()
