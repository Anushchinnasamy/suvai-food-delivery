package com.suvai.catalog;

import java.util.List;

/**
 * South Indian expansion data: all 20 Chennai delivery areas and a
 * comprehensive veg + non-veg South Indian dish catalogue tagged by meal
 * (BREAKFAST, LUNCH, DINNER, SNACKS, DESSERTS). Applied idempotently by
 * {@link CatalogSeeder} on top of the original {@link SeedData} seed, so an
 * already-seeded database picks this up on restart with no manual reset.
 *
 * <p>Images are local frontend paths under {@code /images/dishes/}.
 */
final class SouthIndianData {

    private SouthIndianData() {
    }

    /** All 20 Chennai areas; the first six match {@link SeedData#AREAS}. */
    static final List<String> AREAS = List.of(
            "Thoraipakkam", "Perungudi", "Karapakkam", "Sholinganallur",
            "Velachery", "Adyar", "Anna Nagar", "T. Nagar", "Nungambakkam",
            "Mylapore", "Besant Nagar", "Porur", "Tambaram", "Chromepet",
            "Guindy", "Kodambakkam", "Kilpauk", "Egmore", "Triplicane",
            "Royapettah");

    /**
     * One South Indian dish template. {@code mealTags} is a comma-separated
     * list from BREAKFAST,LUNCH,DINNER,SNACKS,DESSERTS,ALL_DAY;
     * {@code spiceLevel} is MILD, MEDIUM or HOT; {@code imageKey} is a local
     * {@code /images/dishes/*.jpg} path.
     */
    record DishTemplate(String name, String category, String description, int price,
                        boolean veg, String mealTags, String spiceLevel, String imageKey) {
    }

    private static DishTemplate t(String name, String category, String description, int price,
                                  boolean veg, String mealTags, String spiceLevel, String imageKey) {
        return new DishTemplate(name, category, description, price, veg, mealTags, spiceLevel,
                "/images/dishes/" + imageKey + ".jpg");
    }

    static final List<DishTemplate> DISHES = List.of(
            // ---- Breakfast: idli, dosa, pongal, vada, upma, poori, appam ----
            t("Idli Sambar (4 pc)", "Idli & Dosa", "Pillow-soft idlis with hot sambar and coconut chutney", 79, true, "BREAKFAST,DINNER", "MILD", "idli"),
            t("Mini Idli (14 pc)", "Idli & Dosa", "Bite-size idlis soaked in sambar with a spoon of ghee", 109, true, "BREAKFAST,DINNER", "MILD", "idli"),
            t("Rava Idli", "Idli & Dosa", "Steamed semolina idli with cashew, curry leaves and ginger", 89, true, "BREAKFAST", "MILD", "idli"),
            t("Kanchipuram Idli", "Idli & Dosa", "Pepper-cumin temple-style idli steamed in banana leaf", 99, true, "BREAKFAST", "MEDIUM", "idli"),
            t("Masala Dosa", "Idli & Dosa", "Crisp dosa, spiced potato masala, coconut chutney and sambar", 119, true, "BREAKFAST,DINNER", "MEDIUM", "dosa"),
            t("Ghee Roast Dosa", "Idli & Dosa", "Golden, ghee-laced and shatter-crisp dosa", 149, true, "BREAKFAST,DINNER", "MILD", "dosa"),
            t("Onion Rava Dosa", "Idli & Dosa", "Lacy semolina crepe with onion and green chilli", 139, true, "BREAKFAST,DINNER", "MEDIUM", "dosa"),
            t("Podi Dosa", "Idli & Dosa", "Gunpowder podi and sesame oil spread inside a crisp dosa", 129, true, "BREAKFAST,DINNER", "HOT", "dosa"),
            t("Mysore Masala Dosa", "Idli & Dosa", "Fiery red garlic chutney, potato masala, crisp dosa", 149, true, "BREAKFAST,DINNER", "HOT", "dosa"),
            t("Set Dosa", "Idli & Dosa", "Soft spongy dosas served with vegetable sagu", 119, true, "BREAKFAST,DINNER", "MILD", "dosa"),
            t("Kal Dosa", "Idli & Dosa", "Thick, soft stone-cooked dosa with chutney and sambar", 109, true, "BREAKFAST,DINNER", "MILD", "dosa"),
            t("Egg Dosa", "Idli & Dosa", "Dosa topped with beaten egg, onion and pepper", 139, false, "BREAKFAST,DINNER", "MEDIUM", "egg"),
            t("Egg Kal Dosa", "Idli & Dosa", "Soft kal dosa with a peppery egg layer", 149, false, "BREAKFAST,DINNER", "MEDIUM", "egg"),
            t("Ven Pongal", "Tiffin", "Ghee, pepper and cumin rice-lentil mash with cashews", 99, true, "BREAKFAST", "MILD", "meals"),
            t("Sakkarai Pongal", "Tiffin", "Sweet pongal with jaggery, ghee and roasted cashew", 99, true, "BREAKFAST,DESSERTS", "MILD", "kesari"),
            t("Medu Vada (2 pc)", "Tiffin", "Crisp outside, fluffy inside urad dal vadas", 69, true, "BREAKFAST,SNACKS", "MILD", "snacks"),
            t("Sambar Vada", "Tiffin", "Medu vada soaked in hot sambar with chopped onion", 89, true, "BREAKFAST,SNACKS", "MILD", "snacks"),
            t("Rava Upma", "Tiffin", "Roasted semolina upma with vegetables and curry leaves", 89, true, "BREAKFAST", "MILD", "meals"),
            t("Semiya Upma", "Tiffin", "Vermicelli upma with peas, carrot and cashew", 89, true, "BREAKFAST", "MILD", "noodles"),
            t("Poori Masala (3 pc)", "Tiffin", "Puffed pooris with spiced potato masala", 119, true, "BREAKFAST", "MILD", "poori"),
            t("Appam with Coconut Milk", "Idli & Dosa", "Lacy-edged appam with sweetened coconut milk", 129, true, "BREAKFAST,DINNER", "MILD", "dosa"),
            t("Idiyappam with Coconut Milk", "Idli & Dosa", "Steamed rice string hoppers with coconut milk", 119, true, "BREAKFAST,DINNER", "MILD", "noodles"),
            t("Pesarattu", "Idli & Dosa", "Green moong dosa with ginger and green chilli", 129, true, "BREAKFAST,DINNER", "MEDIUM", "dosa"),
            t("Adai Aviyal", "Idli & Dosa", "Protein-rich lentil adai with mixed vegetable aviyal", 139, true, "BREAKFAST,DINNER", "MEDIUM", "dosa"),
            t("Puttu Kadala Curry", "Tiffin", "Steamed rice puttu with black chickpea curry", 149, true, "BREAKFAST", "MEDIUM", "meals"),
            t("Filter Coffee", "Filter Coffee", "Strong decoction frothed with hot milk, davara style", 49, true, "BREAKFAST,SNACKS", "MILD", "filter-coffee"),
            t("Masala Tea", "Beverages", "Kadak tea brewed with ginger and spices", 39, true, "BREAKFAST,SNACKS", "MILD", "tea"),
            t("Buttermilk", "Beverages", "Spiced neer mor with curry leaves and ginger", 39, true, "BREAKFAST,LUNCH,SNACKS", "MILD", "cooler"),

            // ---- Lunch: meals, sadya, biryani, variety rice, curry meals ----
            t("South Indian Meals", "Meals", "Banana-leaf style rice, sambar, rasam, poriyal, kootu and appalam", 179, true, "LUNCH", "MILD", "meals"),
            t("Special Meals", "Meals", "Full meals with sweet, vadai, two poriyals and curd rice", 229, true, "LUNCH", "MEDIUM", "thali"),
            t("Kerala Sadya", "Meals", "Festive sadya with avial, thoran, olan, pachadi and payasam", 349, true, "LUNCH", "MILD", "thali"),
            t("Chicken Dum Biryani", "Biryani", "Seeraga samba rice, tender chicken, mirchi ka salan and raita", 289, false, "LUNCH,DINNER", "MEDIUM", "biryani"),
            t("Mutton Biryani", "Biryani", "Slow-cooked mutton layered with fragrant dum rice", 379, false, "LUNCH,DINNER", "HOT", "biryani-handi"),
            t("Egg Biryani", "Biryani", "Masala eggs over dum rice with onion raita", 199, false, "LUNCH,DINNER", "MEDIUM", "biryani-plate"),
            t("Veg Biryani", "Biryani", "Garden vegetables and saffron rice with mint raita", 189, true, "LUNCH,DINNER", "MEDIUM", "biryani-plate"),
            t("Prawn Biryani", "Biryani", "Coastal prawns tossed in pepper masala rice", 349, false, "LUNCH,DINNER", "HOT", "biryani"),
            t("Fish Biryani", "Biryani", "Seer fish pieces layered with spiced seeraga samba rice", 329, false, "LUNCH,DINNER", "MEDIUM", "biryani-plate"),
            t("Curd Rice", "Meals", "Tempered curd rice with pomegranate and curry leaves", 99, true, "LUNCH,DINNER", "MILD", "meals"),
            t("Sambar Rice", "Meals", "Rice mixed with hot sambar, ghee and appalam", 129, true, "LUNCH", "MEDIUM", "meals"),
            t("Rasam Rice", "Meals", "Peppery tomato rasam rice with roasted appalam", 119, true, "LUNCH", "MEDIUM", "meals"),
            t("Lemon Rice", "Meals", "Tangy lemon rice with peanuts and curry leaves", 109, true, "LUNCH,DINNER", "MEDIUM", "lemon-rice"),
            t("Tomato Rice", "Meals", "Tangy tomato masala rice with mint", 119, true, "LUNCH,DINNER", "MEDIUM", "fried-rice"),
            t("Coconut Rice", "Meals", "Fresh coconut rice tempered with cashew and urad dal", 119, true, "LUNCH", "MILD", "lemon-rice"),
            t("Puliyodharai (Tamarind Rice)", "Meals", "Temple-style tamarind rice with sesame and peanuts", 119, true, "LUNCH", "MEDIUM", "lemon-rice"),
            t("Fish Curry Meals", "Meals", "Rice with tangy meen kuzhambu, fish fry and poriyal", 299, false, "LUNCH", "HOT", "curry"),
            t("Chicken Curry Meals", "Meals", "Rice, country chicken curry, rasam and appalam", 279, false, "LUNCH", "MEDIUM", "curry"),
            t("Mutton Curry Meals", "Meals", "Rice with spicy mutton kuzhambu and egg poriyal", 349, false, "LUNCH", "HOT", "curry"),
            t("Egg Curry Meals", "Meals", "Rice, egg curry, sambar and vegetable poriyal", 199, false, "LUNCH", "MEDIUM", "egg"),
            t("Bisibelebath", "Meals", "Karnataka rice-lentil dish with vegetables and ghee", 149, true, "LUNCH", "MEDIUM", "meals"),
            t("Kara Kuzhambu Rice", "Meals", "Spicy tamarind kara kuzhambu over rice with appalam", 139, true, "LUNCH", "HOT", "curry"),
            t("Mor Kuzhambu Rice", "Meals", "Buttermilk mor kuzhambu with vendakkai over rice", 139, true, "LUNCH", "MILD", "curry"),

            // ---- Dinner: parotta, kothu, appam stew, Chettinad curries ----
            t("Chicken Kari Dosa", "Idli & Dosa", "Madurai-style dosa layered with spicy chicken kari", 199, false, "DINNER", "HOT", "dosa"),
            t("Bun Parotta", "Parotta", "Soft layered bun parotta with vegetable salna", 99, true, "DINNER", "MILD", "parotta"),
            t("Veechu Parotta", "Parotta", "Hand-stretched flaky parotta with kurma", 79, true, "DINNER", "MILD", "parotta"),
            t("Kothu Parotta Veg", "Parotta", "Shredded parotta tossed with vegetables and salna", 159, true, "DINNER", "MEDIUM", "parotta"),
            t("Egg Kothu Parotta", "Parotta", "Shredded parotta scrambled with egg and onion", 179, false, "DINNER", "MEDIUM", "parotta"),
            t("Chicken Kothu Parotta", "Parotta", "Shredded parotta with chicken, egg and spicy salna", 229, false, "DINNER", "HOT", "parotta"),
            t("Mutton Kothu Parotta", "Parotta", "Shredded parotta tossed with mutton pieces and salna", 279, false, "DINNER", "HOT", "parotta"),
            t("Appam with Vegetable Stew", "Curries", "Soft appam with coconut-milk vegetable stew", 169, true, "DINNER,BREAKFAST", "MILD", "curry"),
            t("Appam with Chicken Stew", "Curries", "Soft appam with mild coconut chicken stew", 229, false, "DINNER", "MEDIUM", "curry"),
            t("Idiyappam with Chicken Curry", "Curries", "String hoppers with spicy chicken curry", 219, false, "DINNER", "MEDIUM", "curry"),
            t("Idiyappam with Vegetable Kurma", "Curries", "String hoppers with coconut vegetable kurma", 159, true, "DINNER,BREAKFAST", "MEDIUM", "curry"),
            t("Chilli Chicken", "Curries", "Wok-tossed chicken with chillies, peppers and soy glaze", 259, false, "DINNER,SNACKS", "HOT", "fried-chicken"),
            t("Pepper Chicken Fry", "Curries", "Black pepper and curry leaf chicken fry", 249, false, "DINNER,SNACKS", "HOT", "fried-chicken"),
            t("Pepper Mutton Fry", "Curries", "Mutton pieces fried with crushed black pepper", 329, false, "DINNER", "HOT", "nonveg-platter"),
            t("Egg Curry", "Curries", "Eggs simmered in onion-tomato masala", 179, false, "DINNER,LUNCH", "MEDIUM", "egg"),
            t("Chicken Chettinad", "Curries", "Chettinad chicken in roasted spice and coconut masala", 289, false, "DINNER,LUNCH", "HOT", "curry"),
            t("Mutton Sukka", "Curries", "Dry mutton fry with shallots and curry leaves", 329, false, "DINNER", "HOT", "nonveg-platter"),
            t("Meen Kuzhambu with Rice", "Curries", "Tangy fish kuzhambu served with steamed rice", 289, false, "DINNER,LUNCH", "HOT", "curry"),
            t("Prawn Masala", "Curries", "Prawns in spicy onion-tomato masala", 319, false, "DINNER", "HOT", "prawn-curry"),
            t("Mushroom Pepper Fry", "Curries", "Mushrooms tossed with black pepper and curry leaves", 199, true, "DINNER,SNACKS", "HOT", "curry"),
            t("Paneer Chettinad", "Curries", "Paneer in Chettinad roasted spice masala", 249, true, "DINNER,LUNCH", "HOT", "paneer-curry"),
            t("Vegetable Kurma with Parotta", "Parotta", "Flaky parotta with coconut vegetable kurma", 179, true, "DINNER", "MEDIUM", "parotta"),
            t("Chicken Salna with Parotta", "Parotta", "Flaky parotta with spicy chicken salna", 229, false, "DINNER", "HOT", "parotta"),

            // ---- Snacks: bajji, bonda, sundal, chicken 65, fish fry ----
            t("Onion Bajji", "Snacks", "Crisp onion fritters with coconut chutney", 79, true, "SNACKS", "MEDIUM", "snacks"),
            t("Vazhakkai Bajji", "Snacks", "Raw banana fritters, crisp and golden", 89, true, "SNACKS", "MILD", "snacks"),
            t("Milagai Bajji", "Snacks", "Stuffed chilli fritters with tamarind filling", 89, true, "SNACKS", "HOT", "snacks"),
            t("Masala Bonda", "Snacks", "Spiced potato bonda in crisp besan batter", 79, true, "SNACKS", "MEDIUM", "snacks"),
            t("Mysore Bonda", "Snacks", "Fluffy maida-curd bonda with coconut chutney", 89, true, "SNACKS", "MILD", "snacks"),
            t("Sundal", "Snacks", "Tempered chickpea sundal with coconut and mango", 69, true, "SNACKS", "MILD", "chaat"),
            t("Murukku", "Snacks", "Crunchy rice-flour murukku with sesame", 99, true, "SNACKS", "MEDIUM", "snacks"),
            t("Vegetable Samosa", "Snacks", "Flaky samosa with spiced potato-pea filling", 59, true, "SNACKS", "MEDIUM", "chaat"),
            t("Chicken 65", "Snacks", "Fiery deep-fried chicken with curry leaves", 229, false, "SNACKS,DINNER", "HOT", "chicken-65"),
            t("Gobi 65", "Snacks", "Crisp cauliflower in chilli-garlic batter", 169, true, "SNACKS,DINNER", "HOT", "snacks"),
            t("Fish Fry", "Snacks", "Seer fish fry with chilli, turmeric and curry leaves", 249, false, "SNACKS,DINNER", "HOT", "grill"),
            t("Nethili Fry", "Snacks", "Crisp anchovy fry tossed with pepper", 199, false, "SNACKS", "HOT", "grill"),
            t("Masala Vadai", "Snacks", "Crunchy chana dal vadai with onion and fennel", 69, true, "SNACKS,BREAKFAST", "MEDIUM", "snacks"),
            t("Keerai Vadai", "Snacks", "Spinach and dal vadai, crisp outside", 69, true, "SNACKS", "MILD", "snacks"),
            t("Chicken Pakoda", "Snacks", "Bite-size chicken pakoda with onion and curry leaves", 199, false, "SNACKS", "MEDIUM", "fried-chicken"),
            t("Egg Bonda", "Snacks", "Boiled egg in spiced besan batter, deep fried", 89, false, "SNACKS", "MEDIUM", "egg"),
            t("Rose Milk", "Beverages", "Chilled rose milk with basil seeds", 79, true, "SNACKS,DESSERTS", "MILD", "cooler"),
            t("Nannari Sarbath", "Beverages", "Cooling nannari root sarbath with lemon", 69, true, "SNACKS", "MILD", "cooler"),

            // ---- Desserts: payasam, kesari, jigarthanda, mysore pak ----
            t("Pal Payasam", "Desserts", "Slow-cooked milk and rice payasam", 99, true, "DESSERTS", "MILD", "payasam"),
            t("Semiya Payasam", "Desserts", "Vermicelli payasam with cardamom and cashew", 99, true, "DESSERTS", "MILD", "payasam"),
            t("Paruppu Payasam", "Desserts", "Moong dal and jaggery payasam with coconut milk", 109, true, "DESSERTS", "MILD", "payasam"),
            t("Elaneer Payasam", "Desserts", "Tender coconut payasam, served chilled", 139, true, "DESSERTS", "MILD", "payasam"),
            t("Rava Kesari", "Desserts", "Ghee-roasted semolina kesari with saffron", 89, true, "DESSERTS,BREAKFAST", "MILD", "kesari"),
            t("Gulab Jamun (4 pc)", "Desserts", "Warm khoya dumplings soaked in rose syrup", 99, true, "DESSERTS", "MILD", "sweets"),
            t("Jigarthanda", "Desserts", "Madurai jigarthanda with almond gum and ice cream", 149, true, "DESSERTS", "MILD", "falooda"),
            t("Falooda", "Desserts", "Rose falooda with vermicelli, basil seeds and ice cream", 169, true, "DESSERTS", "MILD", "falooda"),
            t("Mysore Pak", "Desserts", "Ghee-rich gram flour mysore pak", 129, true, "DESSERTS", "MILD", "sweets"),
            t("Jangiri", "Desserts", "Juicy urad dal jangiri soaked in syrup", 99, true, "DESSERTS", "MILD", "sweets"),
            t("Badam Halwa", "Desserts", "Rich almond halwa with ghee and saffron", 149, true, "DESSERTS", "MILD", "kesari"),
            t("Ashoka Halwa", "Desserts", "Moong dal halwa with ghee and cardamom", 119, true, "DESSERTS", "MILD", "kesari"));
}
