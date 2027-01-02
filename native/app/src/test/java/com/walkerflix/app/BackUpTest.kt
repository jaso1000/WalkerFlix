package com.walkerflix.app

import androidx.compose.ui.input.key.Key
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.isFocused
import androidx.test.core.app.ApplicationProvider
import coil3.annotation.DelicateCoilApi
import com.walkerflix.app.ui.Screen
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import kotlin.math.abs

/** TV: down through a page and back up again is the same way back, whatever is as wide as the page in between. */
@OptIn(ExperimentalTestApi::class, DelicateCoilApi::class)
abstract class BackUp : Screens() {
    private val words = SemanticsMatcher("has words") { it.config.getOrNull(SemanticsProperties.Text) != null }

    /** What has the focus, by the words in it, or else the ones right under it. */
    protected fun on(): String {
        val f = ui.onAllNodes(isFocused(), useUnmergedTree = true).fetchSemanticsNodes().firstOrNull() ?: return "nothing"
        fun said(n: SemanticsNode): List<String> = (n.config.getOrNull(SemanticsProperties.ContentDescription) ?: emptyList()) + (n.config.getOrNull(SemanticsProperties.Text)?.map { it.text } ?: emptyList()) + n.children.flatMap(::said)
        val own = said(f).filter { it.isNotBlank() && it.any(Char::isLetterOrDigit) }
        val b = f.boundsInRoot
        val under = ui.onAllNodes(words, useUnmergedTree = true).fetchSemanticsNodes().filter { it.boundsInRoot.let { w -> abs(w.left - b.left) < 30 && w.top - b.bottom in -20f..40f } }.minByOrNull { it.boundsInRoot.top }
        return (own + listOfNotNull(under?.let { said(it).firstOrNull() })).joinToString(" ").take(40).ifEmpty { "unnamed at ${b.left.toInt()}" }
    }

    private fun id() = ui.onAllNodes(isFocused(), useUnmergedTree = true).fetchSemanticsNodes().firstOrNull()?.id

    /** `grids`: straight up and down a column, so only from the first one. */
    protected fun walk(vararg pages: Pair<String, Screen>, grids: Set<String> = emptySet()) {
        assumeTrue(BuildConfig.TV); server.wheel("w1", "Film night", listOf(1, 3)); open(TV)
        val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        val wrong = StringBuilder(); var bad = 0
        for ((name, page) in pages) for (along in if (name in grids) listOf(0) else listOf(0, 1, 2)) {
            app.external.value = page; settle(2500)
            val way = mutableListOf<String>()
            // As far as it goes, or far enough for what was at the top to be long gone.
            while (true) {
                if (along > 0) key(Key.DirectionRight, along)
                way += on(); val was = id()
                if (way.size == 12) break
                key(Key.DirectionDown); if (id() == was) break
            }
            val back = mutableListOf(on())
            while (back.size < way.size) { key(Key.DirectionUp); back += on() }
            back.reverse()
            val off = way.indices.filter { way[it] != back[it] }; bad += off.size
            off.forEach { wrong.append("WRONG $name along $along row $it: ${way[it]} -> ${back[it]} (below: ${way.getOrNull(it + 1)})\n") }
            wrong.append("WALKED $name along $along: ${way.joinToString(" > ") { it.take(16) }}\n")
            shot("walk-$name-$along"); back(); settle(600)
        }
        java.io.File("build/shots/walk-${javaClass.simpleName}.txt").apply { parentFile?.mkdirs() }.writeText(wrong.toString())
        check(bad == 0) { wrong.lines().filter { it.startsWith("WRONG") }.joinToString("\n") }
    }
}

@RunWith(RobolectricTestRunner::class) @Config(sdk = [35])
class BackUpTitlesTest : BackUp() {
    @Test fun backUpTitles() = walk("film" to Screen.Detail("movie", 3), "show" to Screen.Detail("tv", 1), "episode" to Screen.Episode(1, 1, 2), "person" to Screen.Person(5), grids = setOf("person"))

    /** Down from the buttons stops at the seasons, however far along they were. */
    @Test fun seasonsNext() {
        assumeTrue(BuildConfig.TV); open(TV); ApplicationProvider.getApplicationContext<WalkerFlixApp>().state.external.value = Screen.Detail("tv", 1); settle(2500)
        key(Key.DirectionRight, 4); key(Key.DirectionDown); check(on().startsWith("Season")) { on() }
        key(Key.DirectionDown); check("Episode" in on()) { on() }; key(Key.DirectionRight, 7); key(Key.DirectionUp); check(on().startsWith("Season")) { on() }
    }
}

@RunWith(RobolectricTestRunner::class) @Config(sdk = [35])
class BackUpSectionsTest : BackUp() {
    @Test fun backUpSections() = walk("home" to Screen.Section("home"), "shows" to Screen.Section("shows"), "movies" to Screen.Section("movies"), "franchises" to Screen.Section("franchises"), "search" to Screen.Search())
}

@RunWith(RobolectricTestRunner::class) @Config(sdk = [35])
class BackUpOthersTest : BackUp() {
    @Test fun backUpOthers() = walk("franchise" to Screen.Franchise("marvel"), "category" to Screen.Category("trending"), "spin" to Screen.Section("spin"), "wheel" to Screen.Wheel("w1"), "wheeledit" to Screen.WheelEdit("w1"), "stats" to Screen.Section("stats"), "infinidysk" to Screen.Section("infinidysk"), "settings" to Screen.Section("settings"), grids = setOf("category"))

    /** Right at the end of a line stays there. */
    @Test fun endOfALine() {
        assumeTrue(BuildConfig.TV); server.wheel("w1", "Film night", listOf(1, 3)); open(TV)
        ApplicationProvider.getApplicationContext<WalkerFlixApp>().state.external.value = Screen.WheelEdit("w1"); settle(2500)
        key(Key.DirectionDown, 4); key(Key.DirectionRight); val last = on(); key(Key.DirectionRight, 3); check(on() == last && last != "Save") { "$last -> ${on()}" }
        key(Key.DirectionUp); key(Key.DirectionRight, 4); check(on() == "All titles") { on() }
    }
}
