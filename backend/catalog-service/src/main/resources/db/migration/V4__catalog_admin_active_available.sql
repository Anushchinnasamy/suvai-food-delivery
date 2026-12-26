-- Catalog admin: soft-deactivate flags.
--
-- restaurants.active = FALSE hides the restaurant from every public
-- catalog read (list, detail, menu, dish feed, area counts) and makes
-- the internal dish-info report restaurantOpen = FALSE. Deactivating
-- also sets open_now = FALSE in the service layer; reactivating via
-- PUT active = TRUE does not reopen it unless openNow is sent too.
-- dishes.available = FALSE hides the dish from menus and the dish
-- feed and likewise closes it for cart pricing (restaurantOpen).
-- Existing rows stay visible: both columns default to TRUE.
ALTER TABLE restaurants
    ADD COLUMN active BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE dishes
    ADD COLUMN available BOOLEAN NOT NULL DEFAULT TRUE;

CREATE INDEX idx_restaurants_active ON restaurants (active);
CREATE INDEX idx_restaurants_area_active ON restaurants (area_id, active);
CREATE INDEX idx_dishes_available ON dishes (available);
CREATE INDEX idx_dishes_restaurant_available ON dishes (restaurant_id, available);
