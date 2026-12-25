package com.suvai.catalog;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.LocalDate;
import java.time.MonthDay;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * Meal intelligence for the home banner: what meal it is right now in
 * Chennai (Asia/Kolkata), whether it is tiffin time, any festival today,
 * and fasting-friendly suggestion tags when the user is fasting.
 *
 * <p>Festival calendar: fixed-date festivals recur every year (Pongal
 * Jan 14-17, Tamil New Year Apr 14, Christmas Dec 25, New Year Jan 1).
 * Deepavali moves with the lunar calendar, so it is listed only for
 * years with a known date (2026-11-08) rather than guessed annually —
 * add future years to {@link #DEEPAVALI_DATES} when confirmed.
 */
@Service
public class MealContextService {

    static final ZoneId ZONE = ZoneId.of("Asia/Kolkata");

    /** Known Deepavali dates by year; do not extrapolate to other years. */
    static final Map<Integer, LocalDate> DEEPAVALI_DATES = Map.of(
            2026, LocalDate.of(2026, 11, 8));

    private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("HH:mm");

    public record FestivalView(String name, String startDate, String endDate,
                               String greeting, String subtitle,
                               List<String> suggestedTags,
                               List<String> suggestedSearches) {
    }

    /**
     * @param currentMeal     BREAKFAST/LUNCH/SNACKS/DINNER for the current
     *                        Asia/Kolkata time (always a valid dish meal tag)
     * @param recommendedMeal meal tag the UI should browse by default
     * @param tiffinTime      true during morning (05:00-10:59) and evening
     *                        (16:00-18:59) South Indian tiffin hours
     * @param fasting         echo of the request flag
     * @param festival        today's festival, or null
     * @param suggestedTags   tags for the current context (meal + festival)
     * @param fastingSuggestions tags describing the fasting filter; always
     *                        present so the UI can explain the toggle
     */
    public record MealContextView(String timezone, String date, String localTime,
                                  String dayOfWeek, String currentMeal,
                                  String recommendedMeal, boolean tiffinTime,
                                  boolean fasting, String bannerTitle,
                                  String bannerSubtitle, FestivalView festival,
                                  List<String> suggestedTags,
                                  List<String> fastingSuggestions) {
    }

    private final Clock clock;

    @Autowired
    public MealContextService() {
        this(Clock.system(ZONE));
    }

    MealContextService(Clock clock) {
        this.clock = clock;
    }

    public MealContextView context(boolean fasting) {
        return contextAt(ZonedDateTime.now(clock).withZoneSameInstant(ZONE), fasting);
    }

    MealContextView contextAt(ZonedDateTime now, boolean fasting) {
        ZonedDateTime local = now.withZoneSameInstant(ZONE);
        int hour = local.getHour();
        String meal = mealForHour(hour);
        boolean tiffinTime = (hour >= 5 && hour < 11) || (hour >= 16 && hour < 19);
        FestivalView festival = festivalOn(local.toLocalDate());

        List<String> suggestedTags = new ArrayList<>();
        suggestedTags.add(meal);
        if (tiffinTime) {
            suggestedTags.add("TIFFIN");
        }
        if (festival != null) {
            festival.suggestedTags().forEach(tag -> {
                if (!suggestedTags.contains(tag)) {
                    suggestedTags.add(tag);
                }
            });
        }
        List<String> fastingSuggestions = List.of(
                "FASTING", "VEG", "MILD", "LIGHT", "NO_ONION_GARLIC");
        if (fasting) {
            fastingSuggestions.forEach(tag -> {
                if (!suggestedTags.contains(tag)) {
                    suggestedTags.add(tag);
                }
            });
        }

        String[] banner = banner(local, meal, festival, fasting);
        return new MealContextView(
                ZONE.getId(),
                local.toLocalDate().toString(),
                local.format(TIME),
                local.getDayOfWeek().name(),
                meal,
                meal,
                tiffinTime,
                fasting,
                banner[0],
                banner[1],
                festival,
                List.copyOf(suggestedTags),
                fastingSuggestions);
    }

    /**
     * Meal tag by local hour. Late night (23:00-04:59) still maps to
     * DINNER so the value is always usable as a dishes {@code meal} filter.
     */
    static String mealForHour(int hour) {
        if (hour >= 5 && hour < 11) {
            return "BREAKFAST";
        }
        if (hour >= 11 && hour < 16) {
            return "LUNCH";
        }
        if (hour >= 16 && hour < 19) {
            return "SNACKS";
        }
        return "DINNER";
    }

    private static String[] banner(ZonedDateTime local, String meal,
                                   FestivalView festival, boolean fasting) {
        if (fasting) {
            String subtitle = "Light, mild vegetarian picks without onion or garlic"
                    + (festival != null
                            ? " — gentle options for " + festival.name() + " too."
                            : ", gentle on a fasting day.");
            return new String[]{"Fasting-friendly " + mealLabel(meal), subtitle};
        }
        if (festival != null) {
            return new String[]{festival.greeting(), festival.subtitle()};
        }
        int hour = local.getHour();
        return switch (meal) {
            case "BREAKFAST" -> new String[]{
                    "Good morning, Chennai",
                    "Hot idli, crisp dosa and filter coffee to start the day"};
            case "LUNCH" -> new String[]{
                    "Lunch time",
                    "Banana-leaf meals, biryani and variety rice near you"};
            case "SNACKS" -> new String[]{
                    "Evening tiffin time",
                    "Bajji, bonda, sundal and a strong filter coffee"};
            default -> hour >= 23 || hour < 5
                    ? new String[]{"Late-night cravings?",
                            "Dinner favourites still open near you"}
                    : new String[]{"Dinner time",
                            "Parotta, kothu, dosa and Chettinad curries tonight"};
        };
    }

    private static String mealLabel(String meal) {
        return switch (meal) {
            case "BREAKFAST" -> "breakfast";
            case "LUNCH" -> "lunch";
            case "SNACKS" -> "tiffin";
            default -> "dinner";
        };
    }

    /** Festival on the given date, or null. Fixed dates recur yearly. */
    static FestivalView festivalOn(LocalDate date) {
        MonthDay md = MonthDay.from(date);
        int year = date.getYear();

        if (!md.isBefore(MonthDay.of(1, 14)) && !md.isAfter(MonthDay.of(1, 17))) {
            return new FestivalView("Pongal",
                    LocalDate.of(year, 1, 14).toString(),
                    LocalDate.of(year, 1, 17).toString(),
                    "Pongal Vazhthukkal!",
                    "Sakkarai pongal, ven pongal and festive meals for Thai Pongal",
                    List.of("FESTIVAL", "PONGAL", "BREAKFAST", "LUNCH"),
                    List.of("sakkarai pongal", "ven pongal", "meals"));
        }
        if (md.equals(MonthDay.of(4, 14))) {
            return new FestivalView("Tamil New Year",
                    date.toString(), date.toString(),
                    "Puthandu Vazhthukkal!",
                    "Festive meals, payasam and sweets for Tamil New Year",
                    List.of("FESTIVAL", "TAMIL_NEW_YEAR", "LUNCH", "DESSERTS"),
                    List.of("meals", "payasam", "kesari"));
        }
        LocalDate deepavali = DEEPAVALI_DATES.get(year);
        if (date.equals(deepavali)) {
            return new FestivalView("Deepavali",
                    date.toString(), date.toString(),
                    "Deepavali Vazhthukkal!",
                    "Sweets, snacks and festive specials for Deepavali",
                    List.of("FESTIVAL", "DEEPAVALI", "SNACKS", "DESSERTS"),
                    List.of("mysore pak", "jangiri", "murukku"));
        }
        if (md.equals(MonthDay.of(12, 25))) {
            return new FestivalView("Christmas",
                    date.toString(), date.toString(),
                    "Merry Christmas!",
                    "Cakes, festive meals and sweet treats for Christmas",
                    List.of("FESTIVAL", "CHRISTMAS", "DESSERTS", "DINNER"),
                    List.of("cake", "biryani", "falooda"));
        }
        if (md.equals(MonthDay.of(1, 1))) {
            return new FestivalView("New Year",
                    date.toString(), date.toString(),
                    "Happy New Year!",
                    "Start the year with your favourite meals and sweets",
                    List.of("FESTIVAL", "NEW_YEAR", "LUNCH", "DESSERTS"),
                    List.of("biryani", "meals", "payasam"));
        }
        return null;
    }
}
