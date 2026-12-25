package com.suvai.common.pagination;

import java.util.List;

/** Page envelope for list endpoints. Pages are zero-based. */
public record PageResponse<T>(
        List<T> items,
        int page,
        int size,
        long totalItems,
        int totalPages,
        boolean hasMore
) {
    public static <T> PageResponse<T> of(List<T> items, int page, int size, long totalItems) {
        int safeSize = Math.max(size, 1);
        int totalPages = (int) Math.ceil((double) totalItems / safeSize);
        boolean hasMore = (long) (page + 1) * safeSize < totalItems;
        return new PageResponse<>(List.copyOf(items), page, safeSize, totalItems, totalPages, hasMore);
    }

    /** Clamps client-supplied paging params to safe bounds. */
    public static int clampPage(Integer page) {
        return page == null || page < 0 ? 0 : page;
    }

    public static int clampSize(Integer size) {
        if (size == null || size < 1) {
            return 20;
        }
        return Math.min(size, 100);
    }
}
