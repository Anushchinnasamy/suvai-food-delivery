package com.suvai.catalog;

import jakarta.persistence.*;

import java.math.BigDecimal;

@Entity
@Table(name = "dishes")
public class Dish {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "restaurant_id", nullable = false)
    private Restaurant restaurant;

    @Column(nullable = false, length = 80)
    private String category;

    @Column(nullable = false, length = 160)
    private String name;

    @Column(length = 400)
    private String description;

    @Column(nullable = false)
    private int price;

    @Column(nullable = false)
    private boolean veg;

    @Column(nullable = false)
    private boolean bestseller;

    /**
     * Admin soft-deactivate flag (V4). Unavailable dishes are hidden
     * from menus and the dish feed and report closed to cart pricing.
     */
    @Column(name = "available", nullable = false)
    private boolean available = true;

    @Column(precision = 2, scale = 1)
    private BigDecimal rating;

    @Column(name = "image_url", length = 500)
    private String imageUrl;

    /** Comma-separated meal tags: BREAKFAST,LUNCH,DINNER,SNACKS,DESSERTS,ALL_DAY. */
    @Column(name = "meal_tags", nullable = false, length = 120)
    private String mealTags = "ALL_DAY";

    /** MILD, MEDIUM or HOT; null when not classified. */
    @Column(name = "spice_level", length = 20)
    private String spiceLevel;

    /**
     * Estimated nutrition per serving (see NutritionEstimator): rough
     * deterministic estimates for browsing/filtering, NOT measured labels
     * or medical claims. Null until CatalogSeeder backfills them; the API
     * falls back to the estimator so views always carry values.
     */
    @Column(name = "calories")
    private Integer calories;

    @Column(name = "protein_grams")
    private Integer proteinGrams;

    @Column(name = "carbs_grams")
    private Integer carbsGrams;

    /** Heuristic: mild and not oversized; not a guarantee for any child. */
    @Column(name = "kids_friendly", nullable = false)
    private boolean kidsFriendly;

    /**
     * Heuristic only (lower estimated carbs, not a sweet dish).
     * Never present as medical advice.
     */
    @Column(name = "diabetic_friendly", nullable = false)
    private boolean diabeticFriendly;

    protected Dish() {
    }

    public Dish(Restaurant restaurant, String category, String name, String description,
                int price, boolean veg, boolean bestseller, BigDecimal rating, String imageUrl) {
        this(restaurant, category, name, description, price, veg, bestseller, rating,
                imageUrl, "ALL_DAY", null);
    }

    public Dish(Restaurant restaurant, String category, String name, String description,
                int price, boolean veg, boolean bestseller, BigDecimal rating, String imageUrl,
                String mealTags, String spiceLevel) {
        this.restaurant = restaurant;
        this.category = category;
        this.name = name;
        this.description = description;
        this.price = price;
        this.veg = veg;
        this.bestseller = bestseller;
        this.rating = rating;
        this.imageUrl = imageUrl;
        this.mealTags = (mealTags == null || mealTags.isBlank()) ? "ALL_DAY" : mealTags;
        this.spiceLevel = spiceLevel;
    }

    public Long getId() { return id; }
    public Restaurant getRestaurant() { return restaurant; }
    public String getCategory() { return category; }
    public String getName() { return name; }
    public String getDescription() { return description; }
    public int getPrice() { return price; }
    public boolean isVeg() { return veg; }
    public boolean isBestseller() { return bestseller; }
    public boolean isAvailable() { return available; }
    public BigDecimal getRating() { return rating; }
    public String getImageUrl() { return imageUrl; }
    public String getMealTags() { return mealTags; }
    public String getSpiceLevel() { return spiceLevel; }
    public Integer getCalories() { return calories; }
    public Integer getProteinGrams() { return proteinGrams; }
    public Integer getCarbsGrams() { return carbsGrams; }
    public boolean isKidsFriendly() { return kidsFriendly; }
    public boolean isDiabeticFriendly() { return diabeticFriendly; }

    /** True once estimated nutrition has been backfilled onto this row. */
    public boolean hasNutrition() { return calories != null; }

    public void setNutrition(Integer calories, Integer proteinGrams, Integer carbsGrams,
                             boolean kidsFriendly, boolean diabeticFriendly) {
        this.calories = calories;
        this.proteinGrams = proteinGrams;
        this.carbsGrams = carbsGrams;
        this.kidsFriendly = kidsFriendly;
        this.diabeticFriendly = diabeticFriendly;
    }

    /** Apply a NutritionEstimator estimate (used by CatalogSeeder backfill). */
    public void applyNutrition(NutritionEstimator.Estimate estimate) {
        setNutrition(estimate.calories(), estimate.proteinGrams(), estimate.carbsGrams(),
                estimate.kidsFriendly(), estimate.diabeticFriendly());
    }

    // Setters for catalog admin edits (CatalogAdminService validates
    // before applying; entities stay dumb).
    public void setRestaurant(Restaurant restaurant) { this.restaurant = restaurant; }
    public void setCategory(String category) { this.category = category; }
    public void setName(String name) { this.name = name; }
    public void setDescription(String description) { this.description = description; }
    public void setPrice(int price) { this.price = price; }
    public void setVeg(boolean veg) { this.veg = veg; }
    public void setBestseller(boolean bestseller) { this.bestseller = bestseller; }
    public void setRating(BigDecimal rating) { this.rating = rating; }
    public void setAvailable(boolean available) { this.available = available; }

    public void setImageUrl(String imageUrl) { this.imageUrl = imageUrl; }

    public void setMealTags(String mealTags) {
        this.mealTags = (mealTags == null || mealTags.isBlank()) ? "ALL_DAY" : mealTags;
    }

    public void setSpiceLevel(String spiceLevel) { this.spiceLevel = spiceLevel; }
}
