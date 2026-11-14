from datetime import date
from enum import Enum
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Category(str, Enum):
    vegetables = "vegetables"
    fruit = "fruit"
    dairy = "dairy"
    meat_seafood = "meat_seafood"
    grains = "grains"
    pantry_staples = "pantry_staples"
    frozen = "frozen"
    beverages = "beverages"
    snacks = "snacks"
    other = "other"


class Candidate(StrictModel):
    name: str = Field(min_length=1, max_length=160)
    category: Category
    quantity: float | None = Field(ge=0.01, lt=100000000)
    unit: str | None = Field(max_length=32)
    confidence: float = Field(ge=0, le=1)
    needs_review: bool
    expiry_date: date | None
    expiry_source: Literal["printed_label", "ai_inferred"] | None
    expiry_assumption: str | None = Field(max_length=300)

    @model_validator(mode="after")
    def validate_expiry(self):
        if not self.name.strip():
            raise ValueError("Item name cannot be blank")
        if (self.expiry_date is None) != (self.expiry_source is None):
            raise ValueError("Date and source must occur together")
        if self.expiry_source == "ai_inferred" and not (self.expiry_assumption or "").strip():
            raise ValueError("Inferred dates require a storage assumption")
        return self


class VisionResult(StrictModel):
    image_quality: Literal["acceptable", "blurry", "poor_lighting", "obstructed", "ambiguous"]
    retake_recommended: bool
    retake_reason: str | None = Field(max_length=300)
    items: list[Candidate] = Field(max_length=50)


class ScanRequest(StrictModel):
    scan_id: UUID
    household_id: UUID
    task_id: UUID
    attempt_number: int = Field(ge=1, le=3)


class ScanResponse(StrictModel):
    scan_id: UUID
    status: Literal["ready", "confirmed"]
    schema_version: Literal["1"] = "1"
    result: VisionResult


def apply_scan_policy(result: VisionResult) -> VisionResult:
    """Never let model optimism bypass the quality/confidence review rules."""
    items = [
        item.model_copy(update={"needs_review": item.needs_review or item.confidence < 0.8})
        for item in result.items
    ]
    must_retake = result.image_quality != "acceptable" or not any(item.confidence >= 0.5 for item in items)
    return result.model_copy(
        update={
            "items": items,
            "retake_recommended": result.retake_recommended or must_retake,
            "retake_reason": result.retake_reason
            or ("Try a brighter, sharper photo with the groceries visible." if must_retake else None),
        }
    )


class EvaluationRequest(StrictModel):
    scan_id: UUID
    household_id: UUID
    expected_items: list[str] = Field(min_length=1, max_length=50)
    expected_quality: Literal["acceptable", "blurry", "poor_lighting", "obstructed", "ambiguous"]
