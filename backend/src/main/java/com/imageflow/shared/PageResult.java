package com.imageflow.shared;

import java.util.List;

/** Standard paginated response: {items, page, size, totalItems, totalPages}. */
public record PageResult<T>(List<T> items, int page, int size, long totalItems, int totalPages) {
    public static <T> PageResult<T> of(List<T> items, int page, int size, long total) {
        return new PageResult<>(items, page, size, total, (int) Math.ceil(total / (double) Math.max(size, 1)));
    }

    public static int size(Integer s) { return s == null ? 25 : Math.max(1, Math.min(100, s)); }
    public static int page(Integer p) { return p == null ? 0 : Math.max(0, p); }
}
