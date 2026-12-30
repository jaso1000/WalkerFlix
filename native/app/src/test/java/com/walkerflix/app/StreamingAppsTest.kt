package com.walkerflix.app

import com.walkerflix.app.data.StreamingApps
import org.junit.Assert.assertEquals
import org.junit.Test

class StreamingAppsTest {
    private val apps = listOf("Netflix", "Prime Video", "Disney+", "Apple TV", "Apple Music", "Paramount+", "HBO Max", "Stan", "BINGE", "ABC iview", "SBS On Demand", "YouTube", "YouTube TV", "YouTube Music", "Tubi", "Plex", "TV", "Video", "Settings").map { it to it }

    @Test fun findsTheApp() {
        mapOf(
            "Netflix" to "Netflix", "Netflix Standard with Ads" to "Netflix", "Netflix Kids" to "Netflix", "Amazon Prime Video" to "Prime Video", "Amazon Prime Video with Ads" to "Prime Video", "Disney Plus" to "Disney+",
            "Apple TV+" to "Apple TV", "Apple TV" to "Apple TV", "Paramount Plus" to "Paramount+", "Paramount Plus Essential" to "Paramount+", "Paramount+ Amazon Channel" to "Prime Video", "Paramount Plus Apple TV Channel " to "Apple TV",
            "HBO Max" to "HBO Max", "Stan" to "Stan", "Binge" to "BINGE", "ABC iview" to "ABC iview", "SBS On Demand" to "SBS On Demand", "YouTube Premium" to "YouTube", "YouTube TV" to "YouTube TV", "Tubi TV" to "Tubi",
            // Close, but something else.
            "Plex Channel" to null, "Disney Channel" to null, "Hulu" to null, "Stan Lee Presents" to null, "Foxtel Now" to null, "Britbox" to null,
        ).forEach { (service, app) -> assertEquals(service, app, StreamingApps.match(service, apps)) }
    }
}
