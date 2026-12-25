-- Meal-of-day tagging for dishes (BREAKFAST,LUNCH,DINNER,SNACKS,DESSERTS,ALL_DAY).
-- Existing rows default to ALL_DAY; CatalogSeeder backfills South Indian
-- dishes with specific meal tags on startup, so no manual data reset is needed.
ALTER TABLE dishes
    ADD COLUMN meal_tags   VARCHAR(120) NOT NULL DEFAULT 'ALL_DAY',
    ADD COLUMN spice_level VARCHAR(20);

CREATE INDEX idx_dishes_meal_tags ON dishes (meal_tags);
