-- Estimated nutrition for dishes (Phase A: nutrition filters).
--
-- IMPORTANT: these values are rough, deterministic ESTIMATES derived by
-- CatalogSeeder/NutritionEstimator from the dish name, category, veg flag
-- and spice level. They exist so customers can browse/filter (lighter
-- options, higher protein, kids/diabetic-friendly heuristics). They are
-- NOT measured nutrition labels and NOT medical claims: in particular
-- diabetic_friendly is only a heuristic flag for "lower estimated carbs,
-- not a sweet dish" and must never be presented as medical advice.
-- Existing rows stay NULL here; the seeder backfills estimates on startup,
-- and the API falls back to the same estimator when a row is not yet filled.
ALTER TABLE dishes
    ADD COLUMN calories          INT,
    ADD COLUMN protein_grams     INT,
    ADD COLUMN carbs_grams       INT,
    ADD COLUMN kids_friendly     BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN diabetic_friendly BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX idx_dishes_calories ON dishes (calories);
CREATE INDEX idx_dishes_kids_friendly ON dishes (kids_friendly);
CREATE INDEX idx_dishes_diabetic_friendly ON dishes (diabetic_friendly);
