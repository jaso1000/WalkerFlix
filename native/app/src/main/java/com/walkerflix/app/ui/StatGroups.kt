package com.walkerflix.app.ui

/**
 * Stats for nerds and the details in Watch Stats, under headings.
 * The web's are in src/lib/statGroups.ts: change them together.
 */
private val GROUPS = listOf(
    "File" to listOf("File", "Release", "Size", "Coming from", "Container", "Video", "Bit rate", "Tracks", "Chapters"),
    "Playing" to listOf("Delivery", "Playing on", "Audio", "Audio out", "Passthrough", "Subtitles", "Position", "Ends at", "Speed", "Skip intro"),
    "Device" to emptyList(), // and anything not named here
    "Connection" to listOf("Buffered ahead", "Started in", "Downloading", "Stalls", "Connection", "Server", "Server sending", "Limited to", "Address"),
)

internal class StatGroup(val name: String, val rows: List<Pair<String, String>>)

/** The rows by heading, in each heading's own order. Headings with nothing under them are left out. */
internal fun statGroups(rows: List<Pair<String, String>>): List<StatGroup> {
    val named = GROUPS.flatMap { it.second }.toSet()
    return GROUPS.map { (name, keys) -> StatGroup(name, if (keys.isEmpty()) rows.filter { it.first !in named } else keys.flatMap { k -> rows.filter { it.first == k } }) }.filter { it.rows.isNotEmpty() }
}

/** In two columns: the file and what's playing, then the device and its connection. */
internal fun statColumns(rows: List<Pair<String, String>>, two: Boolean): List<List<StatGroup>> {
    val all = statGroups(rows)
    val (left, right) = all.partition { it.name == "File" || it.name == "Playing" }
    return if (two && left.isNotEmpty() && right.isNotEmpty()) listOf(left, right) else listOf(all)
}
