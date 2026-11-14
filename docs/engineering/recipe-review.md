# Recipe publication

The eight original AI-assisted recipes in `supabase/catalog/recipes.json` are drafts. The seed migration does not publish them, and the mobile app never reads drafts. Do not label this catalog human-reviewed until that work actually happens.

A reviewer must check each recipe's quantities, servings, preparation time, instructions, ingredient aliases, all nine allergen categories, dietary tags, meal slots, and every substitution's separate metadata. Try the recipe and inspect ingredient package requirements. Verify that no steps rely on unlisted required ingredients. Halal and Kosher compatibility is deliberately not claimed by these seeds because sourcing and preparation requirements have not been reviewed. Certified gluten-free oats are a distinct ingredient, not an alias for ordinary oats.

Record reviewer identity and date through the Supabase SQL editor or a reviewed migration after validation. Example shape (replace both values with reviewed evidence):

```sql
update public.recipes
set status = 'published', reviewed_by = '<actual reviewer>', reviewed_at = now()
where id = '<reviewed recipe id>';
```

Publishing requires both fields in the database. Catalog writes are unavailable to mobile clients. Editing a published recipe requires re-review; retire it while a correction is investigated. The database rechecks publishing state and household restrictions when saving plans. Old plans may still display retired recipe identifiers so users can replace them; recipe detail and recommendations never expose retired content.

Ranking is deterministic after hard filters. Free-form dietary notes and unknown restrictions require clarification rather than speculative filtering. Pantry matches use exact normalized ingredient names or reviewed aliases and matching units; no fuzzy substitutions or package-size assumptions. Weekly shopping consumes measured stock only once across the plan and excludes inventory that expires before a meal. Budget labels are qualitative, not live price estimates. Meals scale equally per household person; age is not used to invent clinical portion requirements.

Local tests publish fixture records only inside an ephemeral PostgreSQL instance. Passing these tests is not human recipe review.
