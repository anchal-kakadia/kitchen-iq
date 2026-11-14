"""Deterministic recommendations. User text and model output cannot relax hard filters."""

from datetime import date
from typing import Literal

from pydantic import Field

from .schemas import StrictModel

ALLERGENS = {"Milk", "Eggs", "Fish", "Shellfish", "Tree nuts", "Peanuts", "Wheat", "Soy", "Sesame"}
DIETS = {"Vegetarian", "Vegan", "Pescatarian", "Halal", "Kosher", "Gluten-free"}


class RecommendationRequest(StrictModel):
    meal_slot: Literal["breakfast", "lunch", "dinner"] = "dinner"
    date: date
    exclude_ids: list[str] = Field(default_factory=list, max_length=21)


def restrictions(profile: dict) -> tuple[set[str], set[str], str | None]:
    allergens: set[str] = set()
    diets = set(profile.get("dietaryPatterns", []))
    if not profile.get("members"):
        return allergens, diets, "Complete your household preferences before requesting recipes."
    for person in profile["members"]:
        allergens.update(person["allergens"])
        diets.update(person["dietaryPatterns"])
        if person.get("notes", "").strip():
            return (
                allergens,
                diets,
                "Your household has free-form dietary notes. Clarify these in the supported diet and allergen selections before requesting automated recommendations.",
            )
    if allergens - ALLERGENS or diets - DIETS:
        return (
            allergens,
            diets,
            "A household restriction is not yet supported. Please clarify it before requesting recipes.",
        )
    return allergens, diets, None


def normalize(name: str) -> str:
    # Deliberately conservative: no fuzzy matches such as almond milk == milk.
    return " ".join(name.casefold().strip().split())


def recommend(
    recipes: list[dict], pantry: list[dict], profile: dict, plans: list[dict], request: RecommendationRequest
) -> dict:
    allergens, diets, clarification = restrictions(profile)
    if clarification:
        return {"schema_version": "1", "clarification": clarification, "recommendations": []}
    recent = [entry["recipe_id"] for plan in plans for entry in plan["entries"]]
    available = [
        item
        for item in pantry
        if item["status"] == "active"
        and (not item["expiry_date"] or date.fromisoformat(item["expiry_date"]) >= request.date)
    ]
    people = len(profile["members"])
    results = []
    for recipe in recipes:
        if (
            recipe["status"] != "published"
            or not recipe.get("reviewed_at")
            or request.meal_slot not in recipe["meal_slots"]
            or recipe["id"] in request.exclude_ids
            or allergens.intersection(recipe["allergen_tags"])
            or not diets.issubset(recipe["diet_tags"])
        ):
            continue
        score = 0
        matches, missing, substitutes = [], [], []
        soon = 0
        scale = people / recipe["servings"]
        for ingredient in recipe["ingredients"]:
            if ingredient.get("optional"):
                continue
            required = ingredient["quantity"] * scale
            names = {normalize(ingredient["name"]), *map(normalize, ingredient.get("aliases", []))}
            found = [
                item
                for item in available
                if normalize(item["name"]) in names
                and normalize(item.get("unit") or "") == normalize(ingredient["unit"])
                and item.get("quantity") is not None
            ]
            amount = sum(item["quantity"] for item in found)
            if amount > 0:
                matches.append(ingredient["name"])
                score += 10 * min(1, amount / required)
                if any(
                    item["expiry_date"] and (date.fromisoformat(item["expiry_date"]) - request.date).days <= 3
                    for item in found
                ):
                    soon += 1
                    score += 15
            if amount < required:
                missing.append(
                    {
                        "name": ingredient["name"],
                        "quantity": round(required - amount, 3),
                        "unit": ingredient["unit"],
                    }
                )
            for alternative in ingredient.get("substitutions", []):
                if not allergens.intersection(alternative["allergen_tags"]) and diets.issubset(
                    alternative["diet_tags"]
                ):
                    substitutes.append({"ingredient": ingredient["name"], **alternative})
        reasons = [f"{len(matches)} ingredient matches", f"Quantities scaled for {people} people"]
        if soon:
            reasons.append(f"Uses {soon} ingredients due soon")
        if recipe["cuisine"] in [*profile["cuisines"], profile.get("customCuisine", "")]:
            score += 12
            reasons.append("Matches a preferred cuisine")
        if recipe["prep_minutes"] <= profile["prepTime"]["maximumMinutes"]:
            score += 10
            reasons.append("Fits your preparation time")
        if recipe["servings"] == people:
            score += 3
        if profile.get("budgetWeekly") is not None and recipe["cost_band"] == "low":
            score += 8
            reasons.append("Lower-cost ingredients; prices are estimates")
        if recipe["id"] not in recent:
            score += 8
            reasons.append("Adds variety to recent plans")
        if request.date.strftime("%A") in profile.get("cheatDays", []):
            reasons.append("Flexible day; dietary restrictions still apply")
        results.append(
            {
                "recipe": recipe,
                "score": round(score, 2),
                "reasons": reasons,
                "matches": matches,
                "missing": missing,
                "substitutions": substitutes,
                "servings": people,
            }
        )
    results.sort(key=lambda result: (-result["score"], result["recipe"]["id"]))
    return {"schema_version": "1", "clarification": None, "recommendations": results[:20]}
