package com.imageflow.shared;

/** SQL helpers. */
public final class Sql {
    private Sql() { }

    /** Case-insensitive "starts with" LIKE pattern; %, _ and \ in user input are matched literally (PostgreSQL default escape is \). */
    public static String likePrefix(String s) {
        return s.toLowerCase().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
    }
}
