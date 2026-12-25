package com.suvai.catalog;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.util.List;

public interface DishRepository extends JpaRepository<Dish, Long> {
    List<Dish> findByRestaurantIdOrderByCategoryAscIdAsc(Long restaurantId);

    /** All dishes with restaurant + area fetched, for meal-tagged dish cards. */
    @Query("select d from Dish d join fetch d.restaurant r join fetch r.area")
    List<Dish> findAllWithRestaurantAndArea();
}
