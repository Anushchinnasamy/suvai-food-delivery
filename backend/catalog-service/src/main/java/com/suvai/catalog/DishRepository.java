package com.suvai.catalog;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.util.List;

public interface DishRepository extends JpaRepository<Dish, Long> {
    List<Dish> findByRestaurantIdOrderByCategoryAscIdAsc(Long restaurantId);

    /** All dishes with restaurant + area fetched, for meal-tagged dish cards. */
    @Query("select d from Dish d join fetch d.restaurant r join fetch r.area")
    List<Dish> findAllWithRestaurantAndArea();

    /** Dish count (incl. unavailable) for one restaurant, admin views. */
    long countByRestaurantId(Long restaurantId);

    long countByAvailableTrue();

    /**
     * Dish counts (incl. unavailable) per restaurant in one query, for
     * admin restaurant lists. Rows are {restaurantId, count}.
     */
    @Query("select d.restaurant.id, count(d) from Dish d group by d.restaurant.id")
    List<Object[]> countGroupedByRestaurantId();

    /**
     * Available-dish counts per veg flag for admin stats.
     * Rows are {veg, count}; a flag with no dishes has no row.
     */
    @Query("select d.veg, count(d) from Dish d where d.available = true group by d.veg")
    List<Object[]> countAvailableGroupedByVeg();

    /**
     * Available-dish counts per stored meal-tag token for admin stats.
     * meal_tags is comma-separated, so tokens are unnested in
     * PostgreSQL: a BREAKFAST,DINNER dish counts under both tags,
     * while ALL_DAY counts only under ALL_DAY (never expanded into
     * the other meals). Rows are {mealTag, count}.
     */
    @Query(value = "select upper(trim(tag)) as meal, count(*) as dishes "
            + "from dishes d "
            + "cross join lateral unnest(string_to_array(d.meal_tags, ',')) as tag "
            + "where d.available = true and trim(tag) <> '' "
            + "group by upper(trim(tag))",
            nativeQuery = true)
    List<Object[]> countAvailableGroupedByMealTag();
}
