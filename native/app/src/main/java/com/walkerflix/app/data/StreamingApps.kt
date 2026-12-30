package com.walkerflix.app.data

import android.content.Context
import android.content.Intent

/** An app on this TV, by the name it has there, and what opens it. */
class StreamingApp(val name: String, val open: Intent)

/**
 * Which of the services a title streams on have their app on this TV. TMDB only gives a service's name,
 * so it's matched with the names of the apps there: that covers every country's without a list of them.
 */
object StreamingApps {
    /** Which plan it is, or which device it's for, isn't part of the name. */
    private val EXTRA = setOf("plus", "tv", "the", "app", "amazon", "standard", "basic", "premium", "essential", "free", "ads", "kids")

    private fun words(s: String) = s.lowercase().replace("+", " plus ").split(Regex("[^\\p{L}\\p{N}]+")).filter { it.isNotEmpty() }
    /** "Netflix Standard with Ads" and "Netflix" are the same, and so are "Disney Plus" and "Disney+". */
    internal fun nameOf(s: String): Set<String> = words(s.substringBefore(" with ")).toSet().let { all -> (all - EXTRA).ifEmpty { all } }
    /** A channel somebody else sells is watched in their app. */
    internal fun soldIn(provider: String) = when {
        provider.contains("Amazon Channel", true) -> "Prime Video"
        provider.contains("Apple TV Channel", true) -> "Apple TV"
        else -> provider
    }

    /** The one of `apps` (by name) for this service: the very same name first, then one that only differs in those extras. */
    internal fun <T> match(provider: String, apps: List<Pair<String, T>>): T? {
        val name = soldIn(provider)
        return (apps.find { words(it.first) == words(name) } ?: nameOf(name).let { n -> apps.find { nameOf(it.first) == n } })?.second
    }

    /** The services' apps, for the ones that are here. Asks Android about every app, so not on the main thread. */
    fun on(ctx: Context, services: List<Provider>): Map<Int, StreamingApp> {
        val pm = ctx.packageManager
        val apps = listOf(Intent.CATEGORY_LEANBACK_LAUNCHER, Intent.CATEGORY_LAUNCHER)
            .flatMap { runCatching { pm.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(it), 0) }.getOrDefault(emptyList()) }
            .map { it.activityInfo.packageName }.distinct().filter { it != ctx.packageName }
            .mapNotNull { p -> runCatching { pm.getApplicationLabel(pm.getApplicationInfo(p, 0)).toString().let { it to (it to p) } }.getOrNull() }
        return services.mapNotNull { s ->
            val (name, p) = match(s.name, apps) ?: return@mapNotNull null
            (pm.getLeanbackLaunchIntentForPackage(p) ?: pm.getLaunchIntentForPackage(p))?.let { s.id to StreamingApp(name, it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
        }.toMap()
    }
}
