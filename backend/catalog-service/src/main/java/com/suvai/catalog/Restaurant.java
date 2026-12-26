package com.suvai.catalog;

import jakarta.persistence.*;

import java.math.BigDecimal;

@Entity
@Table(name = "restaurants", uniqueConstraints = @UniqueConstraint(columnNames = {"area_id", "name"}))
public class Restaurant {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "area_id", nullable = false)
    private Area area;

    @Column(nullable = false, length = 160)
    private String name;

    @Column(nullable = false, length = 200)
    private String cuisines;

    @Column(nullable = false, precision = 2, scale = 1)
    private BigDecimal rating;

    @Column(name = "rating_count", nullable = false)
    private int ratingCount;

    @Column(name = "delivery_time_min", nullable = false)
    private int deliveryTimeMin;

    @Column(name = "delivery_time_max", nullable = false)
    private int deliveryTimeMax;

    @Column(name = "cost_for_two", nullable = false)
    private int costForTwo;

    @Column(name = "offer_text", length = 120)
    private String offerText;

    @Column(name = "offer_percent", nullable = false)
    private int offerPercent;

    @Column(name = "pure_veg", nullable = false)
    private boolean pureVeg;

    @Column(name = "open_now", nullable = false)
    private boolean openNow = true;

    /**
     * Admin soft-deactivate flag (V4). Inactive restaurants are hidden
     * from every public catalog read; deactivating also clears openNow.
     */
    @Column(name = "active", nullable = false)
    private boolean active = true;

    @Column(name = "distance_km", nullable = false, precision = 4, scale = 1)
    private BigDecimal distanceKm;

    @Column(name = "image_url", nullable = false, length = 500)
    private String imageUrl;

    protected Restaurant() {
    }

    public Restaurant(Area area, String name, String cuisines, BigDecimal rating, int ratingCount,
                      int deliveryTimeMin, int deliveryTimeMax, int costForTwo, String offerText,
                      int offerPercent, boolean pureVeg, BigDecimal distanceKm, String imageUrl) {
        this.area = area;
        this.name = name;
        this.cuisines = cuisines;
        this.rating = rating;
        this.ratingCount = ratingCount;
        this.deliveryTimeMin = deliveryTimeMin;
        this.deliveryTimeMax = deliveryTimeMax;
        this.costForTwo = costForTwo;
        this.offerText = offerText;
        this.offerPercent = offerPercent;
        this.pureVeg = pureVeg;
        this.distanceKm = distanceKm;
        this.imageUrl = imageUrl;
    }

    public Long getId() { return id; }
    public Area getArea() { return area; }
    public String getName() { return name; }
    public String getCuisines() { return cuisines; }
    public BigDecimal getRating() { return rating; }
    public int getRatingCount() { return ratingCount; }
    public int getDeliveryTimeMin() { return deliveryTimeMin; }
    public int getDeliveryTimeMax() { return deliveryTimeMax; }
    public int getCostForTwo() { return costForTwo; }
    public String getOfferText() { return offerText; }
    public int getOfferPercent() { return offerPercent; }
    public boolean isPureVeg() { return pureVeg; }
    public boolean isOpenNow() { return openNow; }
    public boolean isActive() { return active; }
    public BigDecimal getDistanceKm() { return distanceKm; }
    public String getImageUrl() { return imageUrl; }

    // Setters for catalog admin edits (CatalogAdminService validates
    // before applying; entities stay dumb).
    public void setArea(Area area) { this.area = area; }
    public void setName(String name) { this.name = name; }
    public void setCuisines(String cuisines) { this.cuisines = cuisines; }
    public void setRating(BigDecimal rating) { this.rating = rating; }
    public void setRatingCount(int ratingCount) { this.ratingCount = ratingCount; }
    public void setDeliveryTimeMin(int deliveryTimeMin) { this.deliveryTimeMin = deliveryTimeMin; }
    public void setDeliveryTimeMax(int deliveryTimeMax) { this.deliveryTimeMax = deliveryTimeMax; }
    public void setCostForTwo(int costForTwo) { this.costForTwo = costForTwo; }
    public void setOfferText(String offerText) { this.offerText = offerText; }
    public void setOfferPercent(int offerPercent) { this.offerPercent = offerPercent; }
    public void setPureVeg(boolean pureVeg) { this.pureVeg = pureVeg; }
    public void setOpenNow(boolean openNow) { this.openNow = openNow; }
    public void setActive(boolean active) { this.active = active; }
    public void setDistanceKm(BigDecimal distanceKm) { this.distanceKm = distanceKm; }
    public void setImageUrl(String imageUrl) { this.imageUrl = imageUrl; }
}
