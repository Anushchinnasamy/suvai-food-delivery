package com.suvai.catalog;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.Optional;

public interface RestaurantRepository extends JpaRepository<Restaurant, Long> {
    List<Restaurant> findByAreaNameIgnoreCase(String areaName);
    List<Restaurant> findByAreaId(Long areaId);

    /** All restaurants (incl. inactive) with area fetched, for admin lists. */
    @Query("select r from Restaurant r join fetch r.area")
    List<Restaurant> findAllWithArea();

    /**
     * Case-insensitive twin of the (area_id, name) unique constraint, so
     * admin create/edit can report a clean 409 instead of a DB error.
     */
    Optional<Restaurant> findByAreaIdAndNameIgnoreCase(Long areaId, String name);

    long countByActiveTrue();

    /**
     * Restaurant counts (all, incl. inactive) per area for admin
     * stats, busiest area first. Rows are {areaName, count}.
     */
    @Query("select r.area.name, count(r) from Restaurant r "
            + "group by r.area.name order by count(r) desc, r.area.name asc")
    List<Object[]> countGroupedByAreaName();
}
