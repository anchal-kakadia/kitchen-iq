import json
from copy import deepcopy
from datetime import date
from pathlib import Path

from kitchen_iq.meals import RecommendationRequest, recommend


def fixtures():
    recipes = json.loads((Path(__file__).parents[2] / "supabase/catalog/recipes.json").read_text())
    for recipe in recipes:
        recipe["status"] = "published"
        recipe["reviewed_at"] = "2026-10-26T00:00:00Z"
    profile = {
        "members": [{"allergens": [], "dietaryPatterns": [], "notes": ""}],
        "dietaryPatterns": [],
        "cuisines": ["Indian"],
        "prepTime": {"maximumMinutes": 30},
        "budgetWeekly": 50,
        "cheatDays": [],
    }
    return recipes, profile


def test_hard_filters_include_every_member_and_never_relax_on_cheat_day():
    recipes, profile = fixtures()
    profile["members"].append({"allergens": ["Eggs"], "dietaryPatterns": ["Vegan"], "notes": ""})
    profile["cheatDays"] = ["Monday"]
    result = recommend(recipes, [], profile, [], RecommendationRequest(date=date(2026, 10, 26)))
    assert result["recommendations"]
    assert all("Vegan" in value["recipe"]["diet_tags"] for value in result["recommendations"])
    assert all("Eggs" not in value["recipe"]["allergen_tags"] for value in result["recommendations"])


def test_unknown_restrictions_and_notes_require_clarification():
    recipes, profile = fixtures()
    for field, value in [
        ("notes", "avoid all legumes"),
        ("allergens", ["unlisted allergy"]),
        ("dietaryPatterns", ["unlisted diet"]),
    ]:
        changed = deepcopy(profile)
        changed["members"][0][field] = value
        result = recommend(recipes, [], changed, [], RecommendationRequest(date=date.today()))
        assert result["clarification"]
        assert result["recommendations"] == []


def test_drafts_retired_wrong_slots_and_excluded_recipes_are_never_returned():
    recipes, profile = fixtures()
    recipes[0]["status"] = "draft"
    recipes[1]["status"] = "retired"
    recipes[2]["reviewed_at"] = None
    result = recommend(
        recipes,
        [],
        profile,
        [],
        RecommendationRequest(date=date.today(), meal_slot="breakfast", exclude_ids=["tomato-eggs"]),
    )
    assert [value["recipe"]["id"] for value in result["recommendations"]] == ["banana-porridge"]


def test_pantry_matches_are_unit_aware_expiry_aware_and_quantity_scaled():
    recipes, profile = fixtures()
    profile["members"] *= 2
    pantry = [
        {"name": "RICE", "quantity": 100, "unit": "g", "status": "active", "expiry_date": "2026-10-28"},
        {"name": "rice", "quantity": 100, "unit": "bag", "status": "active", "expiry_date": None},
        {"name": "rice", "quantity": 200, "unit": "g", "status": "consumed", "expiry_date": None},
        {"name": "rice", "quantity": 200, "unit": "g", "status": "active", "expiry_date": "2026-10-25"},
    ]
    result = recommend(recipes[:1], pantry, profile, [], RecommendationRequest(date=date(2026, 10, 26)))[
        "recommendations"
    ][0]
    assert result["matches"] == ["rice"]
    assert next(item for item in result["missing"] if item["name"] == "rice")["quantity"] == 50
    assert "Uses 1 ingredients due soon" in result["reasons"]


def test_substitution_metadata_is_checked_independently():
    recipes, profile = fixtures()
    profile["members"][0]["allergens"] = ["Soy"]
    recipes[0]["ingredients"][2]["substitutions"][0]["allergen_tags"] = ["Soy"]
    result = recommend(recipes[:1], [], profile, [], RecommendationRequest(date=date.today()))
    assert result["recommendations"][0]["substitutions"] == []


def test_original_seeds_are_unpublished_and_have_complete_content():
    recipes = json.loads((Path(__file__).parents[2] / "supabase/catalog/recipes.json").read_text())
    assert len(recipes) >= 8
    assert len({recipe["id"] for recipe in recipes}) == len(recipes)
    for recipe in recipes:
        assert recipe["status"] == "draft"
        assert recipe["instructions"] and recipe["ingredients"] and recipe["source"]
        for ingredient in recipe["ingredients"]:
            assert ingredient["quantity"] > 0 and ingredient["unit"]
