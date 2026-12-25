package com.suvai.catalog;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Voice/typed search normalisation: the reported failure was saying
 * "chicken biriyani" and getting no results because the menu spells
 * it "biryani".
 */
class SearchTextTest {

    @Test
    void biriyaniVariantsNormaliseToBiryani() {
        assertEquals("chicken biryani", SearchText.normalize("Chicken biriyani!"));
        assertEquals("biryani", SearchText.normalize("briyani"));
        assertEquals("biryani", SearchText.normalize("biryaani"));
        assertEquals("mutton biryani", SearchText.normalize("muttan biriyani"));
    }

    @Test
    void tamilVoiceTranscriptNormalises() {
        assertEquals("chicken biryani", SearchText.normalize("சிக்கன் பிரியாணி"));
        assertEquals("chicken biryani", SearchText.normalize("எனக்கு சிக்கன் பிரியாணி வேண்டும்"));
        assertEquals("dosa", SearchText.normalize("தோசை"));
        assertEquals("filter coffee", SearchText.normalize("filter kaapi"));
    }

    @Test
    void fillerAndDuplicatesAreRemoved() {
        assertEquals("chicken biryani",
                SearchText.normalize("please show me chicken biriyani near me"));
        assertEquals("biryani", SearchText.normalize("biryani biryani"));
        assertEquals("", SearchText.normalize("  "));
        assertEquals("", SearchText.normalize(null));
    }

    @Test
    void dishTokenMatchFindsChickenBiryani() {
        assertTrue(SearchText.matches("Chicken Dum Biryani Biryani", "chicken biriyani"));
        assertTrue(SearchText.matches("Chicken Biryani", "சிக்கன் பிரியாணி"));
        assertTrue(SearchText.matches("Masala Dosa Idli & Dosa", "masala dosai"));
        assertFalse(SearchText.matches("Veg Biryani", "chicken biriyani"));
        assertTrue(SearchText.matches("anything", ""));
        assertFalse(SearchText.matches(null, "biryani"));
    }

    @Test
    void restaurantMatchSurfacesBiryaniKitchens() {
        // Dish query rarely appears verbatim in name/cuisines.
        assertTrue(SearchText.matchesAnyToken("Ambur Biryani House Biryani, Chettinad",
                "chicken biriyani"));
        assertTrue(SearchText.matchesAnyToken("Sri Tiffin House Tiffin, Dosa", "dosai"));
        assertFalse(SearchText.matchesAnyToken("Sri Tiffin House Tiffin, Dosa",
                "chicken biriyani"));
        assertTrue(SearchText.matchesAnyToken("anything", ""));
    }
}
