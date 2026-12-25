package com.suvai.catalog;

import java.util.Locale;

/**
 * Deterministic nutrition <em>estimation</em> for catalog dishes.
 *
 * <p>Values are rough per-serving estimates derived only from the dish
 * name, category, veg flag and spice level (same input always gives the
 * same output; no randomness, no per-restaurant variation). They power
 * browsing filters such as "under 450 kcal", "high protein",
 * "kids friendly" and "diabetic friendly".
 *
 * <p>These are <b>not</b> measured nutrition labels and <b>not</b> medical
 * claims. In particular {@code diabeticFriendly} is a simple heuristic
 * (lower estimated carbs, moderate calories, not a sweet dish) and must
 * never be presented to users as medical advice. UI copy should say
 * "estimated" wherever these numbers are shown.
 */
final class NutritionEstimator {

    private NutritionEstimator() {
    }

    /** Estimated nutrition for one serving. */
    record Estimate(int calories, int proteinGrams, int carbsGrams,
                    boolean kidsFriendly, boolean diabeticFriendly) {
    }

    static Estimate estimate(Dish dish) {
        return estimate(dish.getName(), dish.getCategory(), dish.getDescription(),
                dish.isVeg(), dish.getSpiceLevel());
    }

    static Estimate estimate(String name, String category, String description,
                             boolean veg, String spiceLevel) {
        String n = lower(name);
        String c = lower(category);
        String text = n + " " + c;

        int[] base = baseValues(n, c, veg); // calories, protein, carbs
        int calories = base[0];
        int protein = base[1];
        int carbs = base[2];

        // Small deterministic adjustments for rich ingredients named in the dish.
        if (n.contains("ghee")) {
            calories += 40;
        }
        if (n.contains("cheese") || n.contains("cheesy")) {
            calories += 60;
            protein += 3;
        }
        if (n.contains("butter")) {
            calories += 40;
        }
        if (n.contains("coconut milk")) {
            calories += 50;
            carbs += 4;
        }
        if (text.contains("mini idli")) {
            calories += 40;
            carbs += 8;
        }

        boolean sweet = isSweet(n, c);
        boolean caffeinated = n.contains("coffee") || n.contains(" tea")
                || n.startsWith("tea");
        boolean mild = spiceLevel != null && spiceLevel.equalsIgnoreCase("MILD");
        // Unclassified dishes only count as mild when they are clearly
        // sweet/beverage items; otherwise spice is unknown, not mild.
        boolean effectivelyMild = mild
                || (spiceLevel == null && (sweet || isBeverage(n, c)));

        boolean kidsFriendly = effectivelyMild && calories <= 600 && !caffeinated;
        boolean diabeticFriendly = !sweet && carbs <= 40 && calories <= 550
                && (protein >= 6 || carbs <= 15);

        return new Estimate(calories, protein, carbs, kidsFriendly, diabeticFriendly);
    }

    private static boolean isSweet(String n, String c) {
        return c.contains("dessert") || c.contains("sweet") || c.contains("cake")
                || c.contains("pastry") || c.contains("pastries")
                || c.contains("ice cream")
                || containsAny(n, "payasam", "kesari", "halwa", "jamun", "jangiri",
                        "mysore pak", "jigarthanda", "falooda", "sakkarai",
                        "rose milk", "sweet", "honey", "jaggery", "brownie",
                        "ice cream", "kulfi", "laddu", "ladoo");
    }

    private static boolean isBeverage(String n, String c) {
        return c.contains("beverage") || c.contains("coffee") || c.contains("shake")
                || containsAny(n, "coffee", "tea", "buttermilk", "sarbath",
                        "rose milk", "juice", "lassi", "milkshake", "shake");
    }

    /**
     * Base {calories, proteinGrams, carbsGrams} by dish family. Checked
     * most-specific first so e.g. "Chicken Kothu Parotta" is not treated as
     * a plain parotta and "Egg Biryani" is not treated as generic egg.
     */
    private static int[] baseValues(String n, String c, boolean veg) {
        // ---- Beverages ----
        if (n.contains("buttermilk") || n.contains("neer mor")) {
            return v(60, 3, 8);
        }
        if (n.contains("filter coffee") || n.contains("coffee")) {
            return v(90, 3, 12);
        }
        if (n.contains("masala tea") || n.endsWith(" tea") || n.startsWith("tea")) {
            return v(80, 2, 12);
        }
        if (n.contains("sarbath") || n.contains("juice")) {
            return v(110, 1, 26);
        }
        if (n.contains("rose milk") || n.contains("lassi") || n.contains("shake")) {
            return v(220, 6, 36);
        }

        // ---- Biryani / fried rice / noodles ----
        if (n.contains("biryani")) {
            if (n.contains("mutton")) return v(780, 36, 82);
            if (n.contains("chicken")) return v(680, 32, 78);
            if (n.contains("prawn")) return v(650, 30, 76);
            if (n.contains("fish")) return v(640, 32, 76);
            if (n.contains("egg")) return v(600, 18, 80);
            return v(550, 12, 84); // veg / paneer / mushroom biryani
        }
        if (n.contains("fried rice")) {
            return veg ? v(520, 10, 78) : v(580, 20, 76);
        }
        if (n.contains("noodles") || n.contains("hakka")) {
            return veg ? v(500, 11, 72) : v(560, 20, 70);
        }

        // ---- Parotta family ----
        if (n.contains("kothu")) {
            if (n.contains("mutton")) return v(680, 32, 62);
            if (n.contains("chicken")) return v(620, 28, 60);
            if (n.contains("egg")) return v(540, 16, 62);
            return v(480, 10, 64);
        }
        if (n.contains("parotta")) {
            if (n.contains("salna")) return v(580, 24, 58);
            if (n.contains("kurma")) return v(520, 11, 60);
            if (n.contains("bun")) return v(380, 8, 52);
            return v(340, 7, 48);
        }

        // ---- Meals / rice plates ----
        if (n.contains("sadya")) return v(780, 18, 110);
        if (n.contains("special meals")) return v(750, 20, 102);
        if (n.contains("south indian meals") || n.equals("meals")
                || n.contains("thali")) {
            return v(650, 16, 92);
        }
        if (n.contains("curry meals") || n.contains("kuzhambu with rice")) {
            if (n.contains("mutton")) return v(760, 36, 78);
            if (n.contains("chicken")) return v(700, 34, 76);
            if (n.contains("fish") || n.contains("meen")) return v(680, 32, 76);
            if (n.contains("egg")) return v(620, 20, 78);
            return v(640, 18, 84);
        }
        if (n.contains("curd rice")) return v(350, 8, 52);
        if (n.contains("bisibelebath")) return v(480, 12, 68);
        if (containsAny(n, "sambar rice", "rasam rice", "lemon rice", "tomato rice",
                "coconut rice", "puliyodharai", "tamarind rice", "kara kuzhambu rice",
                "mor kuzhambu rice", "variety rice")) {
            return v(420, 9, 66);
        }

        // ---- Tiffin: idli / dosa / pongal / vada / upma / appam ----
        if (n.contains("idli")) {
            if (n.contains("rava")) return v(200, 6, 34);
            if (n.contains("kanchipuram")) return v(220, 7, 36);
            return v(180, 6, 32);
        }
        if (n.contains("dosa")) {
            if (n.contains("kari dosa")) return v(480, 22, 52);
            if (n.contains("egg")) return v(380, 12, 48);
            if (n.contains("masala")) return v(360, 8, 54);
            if (n.contains("rava")) return v(340, 7, 50);
            if (n.contains("set dosa") || n.contains("kal dosa")) return v(300, 7, 46);
            return v(320, 7, 48);
        }
        if (n.contains("adai")) return v(340, 16, 42);
        if (n.contains("pesarattu")) return v(320, 14, 40);
        if (n.contains("appam") || n.contains("idiyappam")) {
            if (n.contains("chicken")) return v(460, 26, 48);
            if (n.contains("stew") || n.contains("kurma") || n.contains("curry")) {
                return v(400, 10, 52);
            }
            return v(260, 5, 44);
        }
        if (n.contains("pongal")) {
            return n.contains("sakkarai") ? v(420, 7, 68) : v(380, 9, 55);
        }
        if (n.contains("puttu")) return v(380, 13, 58);
        if (n.contains("poori")) return v(420, 8, 56);
        if (n.contains("upma")) return v(260, 6, 42);
        if (n.contains("vada") || n.contains("vadai")) {
            return n.contains("sambar") ? v(220, 6, 30) : v(190, 5, 24);
        }

        // ---- Curries / fries / starters (standalone, no rice) ----
        if (n.contains("chicken 65") || n.contains("chilli chicken")
                || n.contains("chicken pakoda")) {
            return v(430, 30, 18);
        }
        if (n.contains("gobi 65") || n.contains("gobi manchurian")) return v(300, 7, 32);
        if (n.contains("fish fry") || n.contains("nethili")) return v(320, 28, 10);
        if (n.contains("paneer")) return v(420, 18, 16);
        if (n.contains("mushroom")) return v(260, 8, 18);
        if (n.contains("egg curry") || n.contains("egg masala")) return v(320, 16, 14);
        if (n.contains("egg bonda")) return v(240, 9, 20);
        if (n.contains("mutton")) return v(480, 36, 12);
        if (n.contains("prawn")) return v(380, 28, 14);
        if (n.contains("chicken")) return v(420, 34, 12);
        if (n.contains("fish") || n.contains("meen")) return v(400, 30, 14);
        if (c.contains("kebab") || c.contains("tandoor") || n.contains("tikka")) {
            return v(420, 34, 12);
        }
        if (c.contains("curries") || c.contains("main course")) {
            return veg ? v(340, 11, 26) : v(440, 30, 16);
        }

        // ---- Snacks ----
        if (n.contains("sundal")) return v(180, 9, 24);
        if (n.contains("bajji")) return v(220, 4, 30);
        if (n.contains("bonda")) return v(240, 5, 32);
        if (n.contains("samosa")) return v(260, 5, 34);
        if (n.contains("murukku")) return v(300, 5, 38);
        if (n.contains("momos")) return veg ? v(300, 9, 42) : v(340, 14, 40);
        if (n.contains("soup")) return veg ? v(140, 5, 18) : v(180, 12, 14);
        if (n.contains("salad")) return v(180, 6, 16);

        // ---- Desserts / sweets ----
        if (isSweet(n, c)) {
            if (n.contains("jigarthanda") || n.contains("falooda")) return v(380, 7, 58);
            if (n.contains("payasam")) return v(300, 6, 48);
            if (n.contains("mysore pak") || n.contains("halwa")) return v(360, 5, 50);
            return v(320, 5, 52);
        }

        // ---- Other cuisines ----
        if (n.contains("pizza") || c.contains("pizza")) return v(750, 28, 88);
        if (n.contains("pasta") || c.contains("pasta")) {
            return veg ? v(600, 18, 78) : v(660, 28, 76);
        }
        if (n.contains("burger") || c.contains("burgers")) {
            return veg ? v(560, 16, 62) : v(660, 26, 58);
        }
        if (n.contains("shawarma") || n.contains("wrap") || n.contains("roll")) {
            return veg ? v(460, 14, 54) : v(540, 26, 50);
        }
        if (c.contains("breads") || n.contains("naan") || n.contains("roti")
                || n.contains("chapati")) {
            return v(200, 6, 34);
        }
        if (c.contains("snacks") || c.contains("sides") || c.contains("starters")) {
            return veg ? v(280, 7, 36) : v(400, 24, 22);
        }
        if (c.contains("tiffin")) return v(320, 8, 48);
        if (c.contains("meals") || c.contains("rice") || c.contains("plates")) {
            return veg ? v(560, 14, 82) : v(660, 28, 76);
        }
        if (isBeverage(n, c)) return v(120, 3, 20);

        // ---- Fallback by veg flag ----
        return veg ? v(380, 10, 48) : v(480, 26, 30);
    }

    private static int[] v(int calories, int protein, int carbs) {
        return new int[]{calories, protein, carbs};
    }

    private static boolean containsAny(String text, String... needles) {
        for (String needle : needles) {
            if (text.contains(needle)) {
                return true;
            }
        }
        return false;
    }

    private static String lower(String s) {
        return s == null ? "" : s.toLowerCase(Locale.ROOT).trim();
    }
}
