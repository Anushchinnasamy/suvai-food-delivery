package com.suvai.catalog;

import java.util.List;

/**
 * Seed catalog: 6 Chennai areas x 8 restaurants (one per cuisine type),
 * each with a cuisine-appropriate menu generated from templates.
 * Names differ per area so location switching visibly changes results.
 */
final class SeedData {

    private SeedData() {
    }

    static final List<String> AREAS = List.of(
            "Thoraipakkam", "Perungudi", "Karapakkam",
            "Sholinganallur", "Velachery", "Adyar");

    private static String img(String photoId) {
        return "https://images.unsplash.com/photo-" + photoId
                + "?auto=format&fit=crop&w=900&q=80";
    }

    static final List<CatalogService.CategoryView> CATEGORIES = List.of(
            new CatalogService.CategoryView("Idli & Dosa", "/images/dishes/dosa.jpg"),
            new CatalogService.CategoryView("Biryani", "/images/dishes/biryani-handi.jpg"),
            new CatalogService.CategoryView("Meals", "/images/dishes/meals.jpg"),
            new CatalogService.CategoryView("Parotta", "/images/dishes/parotta.jpg"),
            new CatalogService.CategoryView("Tiffin", "/images/dishes/poori.jpg"),
            new CatalogService.CategoryView("Snacks", "/images/dishes/snacks.jpg"),
            new CatalogService.CategoryView("Desserts", "/images/dishes/payasam.jpg"),
            new CatalogService.CategoryView("Filter Coffee", "/images/dishes/filter-coffee.jpg"));

    /** Brand prefixes per area so every area has its own restaurant names. */
    static final String[][] BRANDS = {
            {"Dindigul Thalappakatti", "Murugan Idli Shop", "Oven Story", "Burger Barn",
                    "Wok Town", "Punjabi Dhaba", "Arabian Nights", "Sweet Truth"},
            {"Ambur Star", "Sangeetha Veg", "Pizza Hut Lane", "Grill House",
                    "China Bowl", "Delhi Darbar", "Shawarma Hub", "Cake Walk"},
            {"Hyderabadi House", "A2B Adyar", "Domino's Corner", "Smash Burger Co",
                    "Dragon Wok", "Tandoori Nights", "Beirut Bites", "Brownie Point"},
            {"Biryani Blues", "Dosa Plaza", "La Pino'z", "Burger Singh",
                    "Hakka House", "Mughlai Darbar", "Rolls King", "Gelato Factory"},
            {"Thalassery Treats", "Idli Factory", "Chicago Pizza", "Burger Farm",
                    "Mainland China", "Kebab Junction", "Wrap Street", "Dessert Room"},
            {"Karaikudi Kitchen", "Mylapore Mami", "Woodfire Pizza", "Burger Theory",
                    "Noodle Bar", "Curry Leaf North", "Falafel House", "Sugar Rush"},
    };

    record Type(String cuisines, String image, boolean pureVeg, int costForTwo) {
    }

    static final Type[] TYPES = {
            new Type("Biryani, North Indian, Kebabs", img("1563379091339-03b21ab4a4f8"), false, 600),
            new Type("South Indian, Dosa, Idli", img("1630383249896-424e482df921"), true, 300),
            new Type("Pizza, Italian, Fast Food", img("1513104890138-7c749659a591"), false, 700),
            new Type("Burgers, Fast Food, Shakes", img("1568901346375-23c9450c58cd"), false, 500),
            new Type("Chinese, Hakka, Momos", img("1585032226651-759b368d7246"), false, 550),
            new Type("North Indian, Mughlai, Tandoor", img("1585937421612-70a008356fbe"), false, 800),
            new Type("Shawarma, Rolls, Arabian", img("1529006557810-274b9b2fc783"), false, 400),
            new Type("Desserts, Cakes, Beverages", img("1551024506-0bccd828d307"), true, 350),
    };

    record DishTemplate(String category, String name, String description, int price, boolean veg) {
    }

    private static DishTemplate d(String cat, String name, String desc, int price, boolean veg) {
        return new DishTemplate(cat, name, desc, price, veg);
    }

    /** Menu templates per cuisine type (same order as TYPES), 14 dishes each. */
    static final List<List<DishTemplate>> MENUS = List.of(
            // Biryani
            List.of(
                    d("Biryani", "Chicken Dum Biryani", "Seeraga samba rice, tender chicken, mirchi ka salan and raita", 289, false),
                    d("Biryani", "Mutton Biryani", "Slow-cooked mutton layered with fragrant rice", 379, false),
                    d("Biryani", "Egg Biryani", "Masala eggs over dum rice with onion raita", 199, false),
                    d("Biryani", "Veg Biryani", "Garden vegetables, saffron rice, mint raita", 189, true),
                    d("Biryani", "Prawn Biryani", "Coastal prawns tossed in pepper masala rice", 349, false),
                    d("Starters", "Chicken 65", "Fiery deep-fried chicken with curry leaves", 229, false),
                    d("Starters", "Gobi 65", "Crisp cauliflower in chilli-garlic batter", 169, true),
                    d("Starters", "Pepper Chicken Dry", "Black pepper and curry leaf toss", 249, false),
                    d("Kebabs", "Chicken Tikka Kebab", "Char-grilled, mint chutney", 259, false),
                    d("Kebabs", "Paneer Tikka", "Smoky paneer, capsicum and onion", 239, true),
                    d("Breads", "Butter Naan", "Tandoor naan brushed with butter", 59, true),
                    d("Breads", "Rumali Roti (2 pc)", "Handkerchief-thin soft rotis", 69, true),
                    d("Desserts", "Gulab Jamun (4 pc)", "Warm khoya dumplings in syrup", 99, true),
                    d("Beverages", "Sweet Lassi", "Thick curd, cardamom", 89, true)),
            // South Indian
            List.of(
                    d("Dosa", "Masala Dosa", "Crisp dosa, spiced potato, coconut chutney and sambar", 119, true),
                    d("Dosa", "Ghee Roast Dosa", "Golden, ghee-laced and shatter-crisp", 149, true),
                    d("Dosa", "Onion Rava Dosa", "Semolina crepe with onion and green chilli", 139, true),
                    d("Dosa", "Podi Dosa", "Gunpowder podi and sesame oil", 129, true),
                    d("Idli & Vada", "Idli Sambar (4 pc)", "Pillow-soft idlis with hot sambar", 79, true),
                    d("Idli & Vada", "Medu Vada (2 pc)", "Crisp outside, fluffy inside", 69, true),
                    d("Idli & Vada", "Mini Idli (14 pc)", "Soaked in sambar, ghee on top", 109, true),
                    d("Meals", "South Indian Meals", "Rice, sambar, rasam, poriyal, kootu, appalam", 179, true),
                    d("Meals", "Curd Rice", "Tempered curd rice with pomegranate", 99, true),
                    d("Meals", "Lemon Rice", "Tangy lemon, peanuts and curry leaves", 109, true),
                    d("Tiffin", "Ven Pongal", "Ghee, pepper and cumin rice-lentil mash", 99, true),
                    d("Tiffin", "Poori Masala (3 pc)", "Puffed pooris with potato masala", 119, true),
                    d("Beverages", "Filter Coffee", "Strong decoction, frothed milk", 49, true),
                    d("Beverages", "Buttermilk", "Spiced neer mor", 39, true)),
            // Pizza
            List.of(
                    d("Pizza", "Margherita Pizza", "San Marzano tomato, mozzarella, basil", 249, true),
                    d("Pizza", "Farm House Pizza", "Capsicum, onion, mushroom, sweet corn", 349, true),
                    d("Pizza", "Pepperoni Pizza", "Loaded pepperoni, mozzarella, oregano", 449, false),
                    d("Pizza", "Chicken Tikka Pizza", "Tikka chunks, onion, mint drizzle", 399, false),
                    d("Pizza", "Paneer Makhani Pizza", "Creamy makhani base, paneer, capsicum", 379, true),
                    d("Pizza", "BBQ Chicken Pizza", "Smoky BBQ sauce, grilled chicken", 429, false),
                    d("Sides", "Garlic Breadsticks", "Buttery, herbed, cheese dip", 149, true),
                    d("Sides", "Cheesy Garlic Bread", "Stuffed with mozzarella", 179, true),
                    d("Sides", "Peri Peri Fries", "Fries dusted with peri peri spice", 129, true),
                    d("Pasta", "White Sauce Pasta", "Creamy alfredo, exotic veggies", 249, true),
                    d("Pasta", "Arrabbiata Pasta", "Spicy tomato basil sauce", 229, true),
                    d("Pasta", "Chicken Alfredo Pasta", "Grilled chicken in parmesan cream", 299, false),
                    d("Desserts", "Choco Lava Cake", "Molten chocolate centre", 109, true),
                    d("Beverages", "Cold Coffee", "Blended, chocolate drizzle", 129, true)),
            // Burger
            List.of(
                    d("Burgers", "Classic Chicken Burger", "Crispy chicken, house sauce, brioche bun", 179, false),
                    d("Burgers", "Smash Beef Burger", "Double smashed patty, cheddar, pickles", 299, false),
                    d("Burgers", "Paneer Crunch Burger", "Crisp paneer patty, mint mayo", 169, true),
                    d("Burgers", "Veggie Delight Burger", "Garden veg patty, chipotle mayo", 139, true),
                    d("Burgers", "BBQ Chicken Burger", "Smoky BBQ glaze, caramelised onion", 219, false),
                    d("Burgers", "Cheese Blast Burger", "Molten cheese core chicken patty", 249, false),
                    d("Sides", "French Fries", "Golden, sea-salted", 99, true),
                    d("Sides", "Cheesy Fries", "Cheese sauce and jalapenos", 149, true),
                    d("Sides", "Chicken Wings (6 pc)", "Choice of hot or BBQ glaze", 229, false),
                    d("Sides", "Onion Rings", "Beer-batter style, crisp", 119, true),
                    d("Wraps", "Chicken Wrap", "Grilled strips, garlic sauce, fries inside", 199, false),
                    d("Wraps", "Paneer Wrap", "Tandoori paneer, mint chutney", 179, true),
                    d("Shakes", "KitKat Shake", "Chocolate wafer shake", 169, true),
                    d("Shakes", "Oreo Shake", "Cookies and cream", 169, true)),
            // Chinese
            List.of(
                    d("Noodles", "Hakka Noodles Veg", "Wok-tossed, crunchy veggies", 179, true),
                    d("Noodles", "Chicken Hakka Noodles", "Smoky wok hei, egg and chicken", 219, false),
                    d("Noodles", "Schezwan Noodles", "Fiery schezwan sauce toss", 209, true),
                    d("Rice", "Veg Fried Rice", "Burnt garlic fried rice", 179, true),
                    d("Rice", "Chicken Fried Rice", "Egg, chicken, spring onion", 219, false),
                    d("Rice", "Schezwan Fried Rice", "Spicy, smoky, street-style", 199, true),
                    d("Starters", "Gobi Manchurian", "Crisp gobi in manchurian glaze", 189, true),
                    d("Starters", "Chicken Manchurian", "Classic Indo-Chinese favourite", 249, false),
                    d("Starters", "Chilli Chicken Dry", "Wok chillies, peppers, soy glaze", 259, false),
                    d("Starters", "Crispy Corn", "Salt and pepper crispy corn", 179, true),
                    d("Momos", "Veg Steamed Momos (8 pc)", "Spicy red chutney", 149, true),
                    d("Momos", "Chicken Momos (8 pc)", "Juicy, with chilli chutney", 179, false),
                    d("Soups", "Hot and Sour Soup", "Peppery, tangy, warming", 129, true),
                    d("Soups", "Sweet Corn Soup", "Creamy corn and veg", 119, true)),
            // North Indian
            List.of(
                    d("Main Course", "Butter Chicken", "Tomato-makhani gravy, charcoal chicken", 329, false),
                    d("Main Course", "Paneer Butter Masala", "Rich, creamy, kasuri methi", 289, true),
                    d("Main Course", "Dal Makhani", "Black dal simmered overnight", 249, true),
                    d("Main Course", "Chicken Curry", "Home-style onion tomato curry", 299, false),
                    d("Main Course", "Mutton Rogan Josh", "Slow-braised mutton, Kashmiri chilli", 399, false),
                    d("Main Course", "Palak Paneer", "Spinach gravy, soft paneer", 269, true),
                    d("Main Course", "Veg Kolhapuri", "Fiery mixed vegetables", 239, true),
                    d("Tandoor", "Tandoori Chicken Half", "Overnight marinade, clay oven roasted", 349, false),
                    d("Tandoor", "Chicken Malai Kebab", "Cream cheese marinade, melt in mouth", 299, false),
                    d("Tandoor", "Hara Bhara Kebab", "Spinach, peas and potato patties", 219, true),
                    d("Breads", "Butter Naan", "Pillow soft, butter brushed", 59, true),
                    d("Breads", "Garlic Naan", "Garlic and coriander topping", 79, true),
                    d("Breads", "Lachha Paratha", "Flaky whole-wheat layers", 69, true),
                    d("Rice", "Jeera Rice", "Basmati tempered with cumin ghee", 159, true)),
            // Shawarma
            List.of(
                    d("Shawarma", "Chicken Shawarma Roll", "Garlic sauce, pickles, fries inside", 149, false),
                    d("Shawarma", "Spl Chicken Shawarma", "Extra meat, cheese, house sauce", 199, false),
                    d("Shawarma", "Paneer Shawarma", "Charred paneer, tahini drizzle", 159, true),
                    d("Shawarma", "Falafel Roll", "Crisp falafel, hummus, salad", 139, true),
                    d("Plates", "Shawarma Plate", "Open plate with pita, hummus and salad", 279, false),
                    d("Plates", "Grilled Chicken Plate", "Charcoal chicken, garlic dip, pita", 329, false),
                    d("Rolls", "Egg Roll", "Flaky paratha, masala egg, onion", 99, false),
                    d("Rolls", "Chicken Tikka Roll", "Tikka strips, mint chutney", 179, false),
                    d("Rolls", "Paneer Tikka Roll", "Smoky paneer, onion, chutney", 169, true),
                    d("Sides", "Hummus with Pita", "Silky hummus, warm pita", 179, true),
                    d("Sides", "French Fries", "With garlic mayo dip", 99, true),
                    d("Sides", "Chicken Strips (6 pc)", "Crisp fried, house dip", 219, false),
                    d("Beverages", "Mint Lime Cooler", "Fresh mint and lime soda", 79, true),
                    d("Beverages", "Cold Coffee", "Blended cold coffee", 119, true)),
            // Desserts
            List.of(
                    d("Cakes", "Chocolate Truffle Cake 500g", "Dark chocolate ganache layers", 549, true),
                    d("Cakes", "Red Velvet Cake 500g", "Cream cheese frosting", 599, true),
                    d("Cakes", "Black Forest Cake 500g", "Cherries and chocolate shavings", 499, true),
                    d("Pastries", "Choco Lava Pastry", "Warm molten centre", 119, true),
                    d("Pastries", "Blueberry Cheesecake Slice", "Baked cheesecake, berry compote", 179, true),
                    d("Pastries", "Tiramisu Cup", "Coffee-soaked, mascarpone cream", 199, true),
                    d("Ice Cream", "Vanilla Bean Scoop", "Madagascar vanilla", 99, true),
                    d("Ice Cream", "Belgian Chocolate Scoop", "Intense dark chocolate", 129, true),
                    d("Ice Cream", "Mango Sorbet", "Alphonso mango, dairy-free", 119, true),
                    d("Indian Sweets", "Gulab Jamun (4 pc)", "Warm, syrup-soaked", 99, true),
                    d("Indian Sweets", "Rasmalai (2 pc)", "Saffron milk, soft discs", 129, true),
                    d("Indian Sweets", "Mysore Pak 250g", "Ghee-rich gram flour sweet", 199, true),
                    d("Beverages", "Cold Coffee", "Blended with ice cream", 149, true),
                    d("Beverages", "Virgin Mojito", "Mint, lime, soda sparkle", 119, true)));
}
