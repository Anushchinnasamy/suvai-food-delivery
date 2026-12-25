package com.suvai.common.security;

/**
 * Platform roles. A customer token can never act as a restaurant owner:
 * the role travels in the JWT and is checked at the gateway and again
 * inside each service.
 */
public enum Role {
    CUSTOMER,
    RESTAURANT,
    DELIVERY,
    ADMIN;

    /** Spring Security authority form, e.g. {@code ROLE_CUSTOMER}. */
    public String authority() {
        return "ROLE_" + name();
    }

    public static Role fromClaim(String claim) {
        if (claim == null) {
            return null;
        }
        try {
            return valueOf(claim.trim().toUpperCase());
        } catch (IllegalArgumentException e) {
            return null;
        }
    }
}
