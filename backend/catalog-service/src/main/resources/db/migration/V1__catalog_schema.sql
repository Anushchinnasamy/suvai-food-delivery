CREATE TABLE areas (
    id   BIGSERIAL PRIMARY KEY,
    name VARCHAR(80) NOT NULL UNIQUE,
    city VARCHAR(80) NOT NULL DEFAULT 'Chennai'
);

CREATE TABLE restaurants (
    id                BIGSERIAL PRIMARY KEY,
    area_id           BIGINT NOT NULL REFERENCES areas (id),
    name              VARCHAR(160) NOT NULL,
    cuisines          VARCHAR(200) NOT NULL,
    rating            NUMERIC(2,1) NOT NULL,
    rating_count      INT NOT NULL DEFAULT 0,
    delivery_time_min INT NOT NULL,
    delivery_time_max INT NOT NULL,
    cost_for_two      INT NOT NULL,
    offer_text        VARCHAR(120),
    offer_percent     INT NOT NULL DEFAULT 0,
    pure_veg          BOOLEAN NOT NULL DEFAULT FALSE,
    open_now          BOOLEAN NOT NULL DEFAULT TRUE,
    distance_km       NUMERIC(4,1) NOT NULL DEFAULT 1.0,
    image_url         VARCHAR(500) NOT NULL,
    UNIQUE (area_id, name)
);
CREATE INDEX idx_restaurants_area ON restaurants (area_id);

CREATE TABLE dishes (
    id            BIGSERIAL PRIMARY KEY,
    restaurant_id BIGINT NOT NULL REFERENCES restaurants (id) ON DELETE CASCADE,
    category      VARCHAR(80) NOT NULL,
    name          VARCHAR(160) NOT NULL,
    description   VARCHAR(400),
    price         INT NOT NULL,
    veg           BOOLEAN NOT NULL DEFAULT TRUE,
    bestseller    BOOLEAN NOT NULL DEFAULT FALSE,
    rating        NUMERIC(2,1),
    image_url     VARCHAR(500)
);
CREATE INDEX idx_dishes_restaurant ON dishes (restaurant_id);
