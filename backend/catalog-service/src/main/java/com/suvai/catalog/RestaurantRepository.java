package com.suvai.catalog;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface RestaurantRepository extends JpaRepository<Restaurant, Long> {
    List<Restaurant> findByAreaNameIgnoreCase(String areaName);
    List<Restaurant> findByAreaId(Long areaId);
}
