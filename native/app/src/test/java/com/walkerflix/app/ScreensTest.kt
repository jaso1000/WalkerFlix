package com.walkerflix.app

import com.walkerflix.app.data.googleCast
import com.walkerflix.app.ui.canHide
import kotlinx.coroutines.launch
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Looper
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.unit.dp
import com.walkerflix.app.data.PlayRequest
import com.walkerflix.app.ui.LocalTv
import com.walkerflix.app.ui.StillWatching
import com.walkerflix.app.ui.UpNextCard
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.platform.ViewRootForTest
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.test.*
import coil3.SingletonImageLoader
import coil3.asImage
import coil3.annotation.DelicateCoilApi
import coil3.request.allowHardware
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.After
import org.junit.Assume.assumeFalse
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.io.File

/** Opens the app's main screens at each size and with the remote, and saves a picture of each. */
@OptIn(ExperimentalTestApi::class, DelicateCoilApi::class)
abstract class Screens {
    @get:Rule val ui = createEmptyComposeRule()
    protected val server = FakeServer()
    protected var scenario: ActivityScenario<MainActivity>? = null

    /** Every picture is a flat colour made on the spot: the simulator can't decode real ones. */
    protected val pictures = java.util.concurrent.ConcurrentLinkedQueue<String>()
    private val flat = coil3.intercept.Interceptor { chain ->
        val url = chain.request.data.toString().also { pictures += it }
        // As on a real device: no SVGs, and a picture that isn't there.
        if (url.endsWith(".svg") || url.endsWith("/broken.png")) return@Interceptor coil3.request.ErrorResult(null, chain.request, IllegalStateException("can't draw $url"))
        val img = Bitmap.createBitmap(60, if (url.contains("/b") || url.contains("/s")) 34 else 90, Bitmap.Config.ARGB_8888)
        img.eraseColor(android.graphics.Color.HSVToColor(floatArrayOf((url.hashCode() and 255) * 360 / 255f, 0.5f, 0.55f)))
        coil3.request.SuccessResult(img.asImage(), chain.request, coil3.decode.DataSource.MEMORY)
    }

    @Before fun before() { server.start() }
    @After fun after() { scenario?.close(); server.web.shutdown() }

    /** A TV asks who's watching first; `pick` chooses the first profile, as nearly every test wants. */
    protected fun open(qualifiers: String, signedIn: Boolean = true, pick: Boolean = true) {
        RuntimeEnvironment.setQualifiers(qualifiers)
        // A TV is never in touch mode; in it, nothing takes focus.
        InstrumentationRegistry.getInstrumentation().setInTouchMode(!BuildConfig.TV)
        val app = ApplicationProvider.getApplicationContext<Context>()
        server.fakeImages()
        // Never the real GitHub.
        (app as WalkerFlixApp).state.updates.let { if (it.source == com.walkerflix.app.data.Updates.RELEASES) it.source = "http://127.0.0.1:1/" }
        // Pictures the software canvas below can draw.
        SingletonImageLoader.setUnsafe((app as WalkerFlixApp).newImageLoader(app).newBuilder().components { add(flat) }.allowHardware(false).eventListener(object : coil3.EventListener() { override fun onError(request: coil3.request.ImageRequest, result: coil3.request.ErrorResult) = println("image failed: ${request.data} ${result.throwable}") }).build())
        if (signedIn) app.getSharedPreferences("session", 0).edit().putString("server", server.web.url("/").toString().trimEnd('/')).putString("token", "t").putString("username", "sam").putString("profile", "default").commit()
        app.getSharedPreferences("device", 0).edit().putString("region", "US").commit()
        ui.mainClock.autoAdvance = false
        scenario = ActivityScenario.launch(MainActivity::class.java)
        settle(if (BuildConfig.TV && signedIn) 1500 else 3000)
        if (BuildConfig.TV && signedIn && pick && found("Who’s watching?")) { key(Key.DirectionCenter); settle(3000) }
    }

    /** What the phone last buzzed for. */
    fun felt(): Int = shadowOf((ui.onAllNodes(isRoot())[0].fetchSemanticsNode().root as ViewRootForTest).view).lastHapticFeedbackPerformed()

    /** Spinners never go idle, so time moves by hand while the fake server answers for real. */
    protected fun settle(ms: Long = 1200) = repeat((ms / 50).toInt()) { Thread.sleep(15); shadowOf(Looper.getMainLooper()).idle(); ui.mainClock.advanceTimeBy(50) }

    protected fun shot(name: String) {
        val flavor = if (BuildConfig.TV) "tv" else "phone"
        val views = ui.onAllNodes(isRoot()).fetchSemanticsNodes().map { (it.root as ViewRootForTest).view.rootView }.distinct()
        val bmp = Bitmap.createBitmap(views[0].width, views[0].height, Bitmap.Config.ARGB_8888)
        ui.runOnUiThread { views.forEach { it.draw(Canvas(bmp)) } }
        File(System.getProperty("shots")!!).apply { mkdirs() }.resolve("$flavor-$name.png").outputStream().use { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    /** Presses the thing with this label, or an icon described by it. */
    protected fun tap(text: String) {
        see(text)
        val words = ui.onAllNodesWithText(text)
        (if (words.fetchSemanticsNodes().isNotEmpty()) words else ui.onAllNodesWithContentDescription(text)).onFirst().performClick()
        settle()
    }
    /** Swipes the page until the text shows up (the built-in helper never ends with the clock stopped). */
    protected fun scrollTo(text: String, up: Boolean = false) {
        repeat(25) {
            val height = ui.onAllNodes(isRoot())[0].fetchSemanticsNode().size.height
            if (ui.onAllNodesWithText(text).fetchSemanticsNodes().any { it.boundsInRoot.top > height * 0.1f && it.boundsInRoot.bottom < height * 0.88f }) return
            ui.onAllNodes(isRoot())[0].performTouchInput { if (up) swipeDown(height * 0.35f, height * 0.7f, 400) else swipeUp(height * 0.7f, height * 0.35f, 400) }
            settle(500)
        }
        shot("FAILED-" + text.filter { it.isLetterOrDigit() })
        error("'$text' never scrolled into view")
    }
    protected fun found(text: String) = (ui.onAllNodesWithText(text, substring = true).fetchSemanticsNodes() + ui.onAllNodesWithContentDescription(text).fetchSemanticsNodes()).isNotEmpty()
    /** What Android tells the app when Home is pressed (and not for a screensaver). */
    protected fun homeKey() { scenario!!.onActivity { a -> android.app.Activity::class.java.getDeclaredMethod("onUserLeaveHint").apply { isAccessible = true }.invoke(a) } }
    /** Waits a while for it: a busy computer can be slow to answer. */
    protected fun see(text: String) { repeat(20) { if (!found(text)) settle(500) }; if (!found(text)) { shot("FAILED-" + text.filter { it.isLetterOrDigit() }); error("'$text' isn't on screen") } }
    /** A See all page really filled up (its spinner went away and there are cards). */
    protected fun titles() {
        settle(1500)
        if (FakeServer.NAMES.none { found(it) }) { shot("FAILED-titles"); error("no titles loaded") }
    }
    protected fun back() { scenario!!.onActivity { it.onBackPressedDispatcher.onBackPressed() }; settle() }
    protected fun key(k: Key, times: Int = 1) = repeat(times) { ui.onAllNodes(isRoot())[0].performKeyInput { pressKey(k) }; settle(250) }
    /** The same, in a menu on top of the page. */
    protected fun menuKey(k: Key, times: Int = 1) = repeat(times) { ui.onAllNodes(isRoot()).onLast().performKeyInput { pressKey(k) }; settle(250) }

    /** A list long enough to scroll: three shows for every letter but Q, and one that starts with a number. */
    protected fun longList() {
        server.more = ('A'..'Z').filter { it != 'Q' }.flatMap { l -> (1..3).map { "$l-show $it" } } + "9 Lives" + "The Éclair"
    }
    protected fun focusedOn(text: String) { ui.onNode(isFocused()).assert(hasAnyDescendant(hasContentDescription(text)) or hasContentDescription(text) or hasText(text) or hasAnyDescendant(hasText(text))) }

    protected companion object {
        const val TV = "w960dp-h540dp-land-television-xhdpi"
        /** Marvel up to Thor: The Dark World but for Iron Man 3, and part-way through the next. */
        val MARVEL_SEEN = listOf(1726, 1724, 10138, 10195, 1771, 24428, 76338).joinToString("") { """"movie:$it":{"tmdbId":$it,"type":"movie","title":"Seen","position":0,"duration":0,"updatedAt":1700000000000,"watched":true},""" } +
            """"movie:100402":{"tmdbId":100402,"type":"movie","title":"Captain America: The Winter Soldier","position":2700,"duration":8160,"updatedAt":1766000000000,"watched":false},"""
    }
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
@OptIn(ExperimentalTestApi::class)
class PhoneScreensTest : Screens() {
    @Test fun phoneScreens() {
        assumeFalse(BuildConfig.TV)
        open("w360dp-h780dp-port-xhdpi")
        see("Continue Watching"); shot("home")
        scrollTo("Trending"); check(ui.onAllNodesWithText("My List").fetchSemanticsNodes().isEmpty()); shot("home-lower")
        tap("TV Shows"); see("TV Shows in My List"); see("7"); see("A–Z"); see("2 seasons"); check(ui.onAllNodesWithText("Continue Watching").fetchSemanticsNodes().isEmpty()); shot("shows")
        tap("Filters"); see("WATCHED"); shot("shows-filters"); back()
        tap("Movies"); see("Movies in My List"); see("7"); see("A–Z"); shot("movies")
        tap("Home"); scrollTo("Continue Watching", up = true); tap(FakeServer.NAMES[4]); settle(); shot("player")
        back(); see("Continue Watching")
    }

    @Test fun releasedOnly() {
        assumeFalse(BuildConfig.TV)
        server.unreleased = true
        open("w344dp-h800dp-port-xhdpi") // a small one, with the longest sort name
        tap("Movies"); see("Movies in My List"); settle(1500); see("7"); check(ui.onAllNodesWithText("Still in Cinemas").fetchSemanticsNodes().isEmpty()); tap("A–Z"); see("Recently released"); shot("sort-released"); tap("Recently released"); tap("Newest"); see("Recently added"); shot("released")
        ui.onNode(hasSetTextAction()).performTextInput("still in"); settle(); see("Nothing here is out yet. Turn off Released to see what’s coming."); shot("released-hides"); back()
        tap("Released"); see("8"); shot("small-movies"); tap("Released"); see("7")
    }

    @Test fun haptics() {
        assumeFalse(BuildConfig.TV)
        longList(); open("w360dp-h780dp-port-xhdpi"); check(felt() == -1) { "${felt()}" }
        tap("TV Shows"); check(felt() == android.view.HapticFeedbackConstants.CONTEXT_CLICK) { "tab ${felt()}" }
        val strip = ui.onNodeWithTag("letters")
        strip.performTouchInput { down(Offset(width / 2f, height * 13.5f / 27)) }; settle(300); check(felt() == android.view.HapticFeedbackConstants.SEGMENT_FREQUENT_TICK) { "letters ${felt()}" }
        strip.performTouchInput { up() }; settle(300)
        ApplicationProvider.getApplicationContext<WalkerFlixApp>().state.external.value = com.walkerflix.app.ui.Screen.Detail("movie", 40); settle(2000)
        tap("My List"); check(felt() == android.view.HapticFeedbackConstants.CONFIRM) { "added ${felt()}" }
        tap("My List"); check(felt() == android.view.HapticFeedbackConstants.CONTEXT_CLICK) { "taken off ${felt()}" }
    }

    private fun letters(size: String, name: String) {
        longList(); open(size)
        tap("TV Shows"); see("84"); see("9 Lives"); shot(name)
        val strip = ui.onNodeWithTag("letters")
        strip.performTouchInput { down(Offset(width / 2f, height * 13.5f / 27)) }; settle(400); see("M-show 1"); shot("$name-held")
        strip.performTouchInput { moveTo(Offset(width / 2f, height * 17.5f / 27)) }; settle(400); see("A Quiet Town")
        strip.performTouchInput { moveTo(Offset(width / 2f, height * 26.5f / 27)); up() }; settle(400); see("Z-show 3")
        tap("A–Z"); check(ui.onAllNodesWithTag("letters").fetchSemanticsNodes().isEmpty())
    }
    @Test fun lettersPhone() { assumeFalse(BuildConfig.TV); letters("w360dp-h780dp-port-xhdpi", "letters") }
    @Test fun lettersFold() { assumeFalse(BuildConfig.TV); letters("w700dp-h840dp-port-xhdpi", "letters-fold") }

    /** Making a wheel, spinning it, opening what came up, and changing it. */
    private fun wheels(size: String, name: String) {
        open(size)
        tap("Spin"); see("New wheel"); shot("$name-empty")
        tap("New wheel"); see("On the wheel · 0"); see("Add all 14"); shot("$name-new")
        tap("Movies & TV"); tap("Add all 7"); see("On the wheel · 7"); shot("$name-added")
        tap("On the wheel · 7"); settle(500)
        ui.onAllNodesWithContentDescription("Harbour Lights").onFirst().performClick(); settle(400); see("On the wheel · 6")
        tap("Save"); see("My wheel"); see("6 titles"); shot("$name-list")
        pictures.clear(); tap("My wheel"); settle(1500); shot("$name-ready")
        ui.onAllNodesWithText("Spin").onLast().performClick(); settle(); shot("$name-spinning"); settle(6500); see("Spin again"); shot("$name-landed")
        // On a big screen it fills most of it, in sight, with pictures sharp enough for that.
        val button = ui.onAllNodesWithText("Spin again").onFirst().fetchSemanticsNode().boundsInRoot; val all = ui.onAllNodes(isRoot()).onFirst().fetchSemanticsNode().size.height
        if (name != "spin") check(button.bottom in all * 0.75f..all * 0.97f && pictures.any { "/w780/p" in it }) { "$button of $all" }
        val saved = server.wheels.values.single(); check("6 titles" !in saved && "removeAfterSpin\":false" in saved)
        tap("Open"); settle(1500); see("Choose release"); back(); see("Spin again")
        back(); see("6 titles")
        tap("More for My wheel"); see("Delete"); tap("Delete"); see("will be gone for good"); ui.onAllNodesWithText("Delete").onLast().performClick(); settle(); see("New wheel"); check(server.wheels.isEmpty())
    }
    /** My List offers what's out to begin with, and the rest when asked. */
    @Test fun wheelReleased() {
        server.unreleased = true; server.wheel("w1", "Film night", listOf(1, 3))
        val tv = BuildConfig.TV; open(if (tv) TV else "w360dp-h780dp-port-xhdpi")
        val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state; app.prefs.setRegion("US")
        app.external.value = com.walkerflix.app.ui.Screen.WheelEdit("w1"); settle(1500)
        tap("My List"); settle(1500); see("Add all 12"); shot("spin-released")
        tap("Released only"); see("Add all 13"); shot("spin-released-off")
        tap("Released only"); see("Add all 12")
    }
    @Test fun wheelPhone() { assumeFalse(BuildConfig.TV); wheels("w360dp-h780dp-port-xhdpi", "spin") }
    @Test fun wheelCover() { assumeFalse(BuildConfig.TV); wheels("w360dp-h980dp-port-xhdpi", "spin-cover") }
    @Test fun wheelFold() { assumeFalse(BuildConfig.TV); wheels("w700dp-h840dp-port-xhdpi", "spin-fold") }
    @Test fun wheelTablet() { assumeFalse(BuildConfig.TV); wheels("w1200dp-h800dp-land-xhdpi", "spin-tablet") }

    /** Changes go to the server a moment after they're made. */
    private fun sent(ok: Collection<String>.() -> Boolean) = repeat(40) { if (!server.watchOps.ok()) { shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofMillis(100)); settle(200) } }
    private fun franchises(size: String, name: String) {
        server.alsoSeen = MARVEL_SEEN
        open(size)
        if (!found("Franchises")) tap("More")
        tap("Franchises"); see("Carry on"); see("7 of 61 watched"); settle(1500); shot("$name-list")
        tap("Marvel Cinematic Universe"); see("Up next"); see("Captain America: The Winter Soldier"); see("Coming next"); see("12 days"); settle(1500); shot(name)
        scrollTo("Phase One"); settle(600); shot("$name-road"); scrollTo("Phase Two"); settle(); shot("$name-road2")
        ui.onAllNodesWithText("Iron Man 3").onLast().performTouchInput { longClick() }; settle(); see("Mark watched"); shot("$name-menu"); tap("Mark watched"); see("2013–2015 · 2 of 6 watched"); sent { any { "68721" in it } }
        check(server.watchOps.any { "68721" in it && "\"watched\":true" in it }) { server.watchOps.toString() }
        scrollTo("Story order", up = true); tap("Story order"); scrollTo("Before the Avengers"); scrollTo("Story order", up = true)
        val add = "Add all to My List"; scrollTo(add, up = true); tap(add); see("All in My List"); sent { any { "Avengers: Secret Wars" in it } }
        check(server.watchOps.sumOf { Regex("list-add").findAll(it).count() } == 59) { server.watchOps.map { it.take(300) }.toString() }
        tap("All in My List"); see("Take these off My List?"); tap("Cancel")
        tap("Play"); settle(1500); check(!found("Story order")); back(); see("Story order")
    }
    /** What a kids profile may not see is greyed out, and does nothing. */
    private fun kidsFranchises(size: String, name: String) {
        server.kidsLevel = "older"
        open(size)
        fun there(label: String) = ui.onAllNodes(hasContentDescription(label, substring = true)).fetchSemanticsNodes().isNotEmpty()
        if (BuildConfig.TV) { key(Key.DirectionLeft); settle(); shot("$name-nav"); tap("Franchises"); settle(2500); shot("$name-list") }
        else { if (!found("Franchises")) tap("More"); tap("Franchises"); settle(1500) }
        see("4 to watch"); shot("$name-list")
        if (BuildConfig.TV) { key(Key.DirectionDown); settle(); shot("$name-list2"); key(Key.DirectionCenter); settle(1500); see("Not for kids profiles"); check(!found("Release order")); key(Key.DirectionUp); settle(); key(Key.DirectionCenter) }
        else { scrollTo("Marvel Cinematic Universe"); see("Not for kids profiles"); shot("$name-list2"); tap("Marvel Cinematic Universe"); settle(1500); see("Marvel Cinematic Universe"); check(!found("Release order")); scrollTo("Toy Story", up = true); tap("Toy Story") }
        settle(2000); see("0 of 4 watched"); shot(name)
        if (BuildConfig.TV) {
            key(Key.DirectionDown); settle(); var n = 0
            while (!focusIs("Toy Story 4") && n++ < 8) key(if (n == 1) Key.DirectionDown else Key.DirectionRight)
            settle(); shot("$name-row"); key(Key.DirectionCenter)
        } else { scrollTo("Toy Story 4"); settle(); shot("$name-row"); tap("Toy Story 4") }
        settle(1500); check(there("Toy Story 4, not for kids profiles")); check(!found("Choose release")) { "it opened" }
    }
    /** A film that's part of a collection says so, and it opens as a franchise does. */
    private fun collection(size: String, name: String) {
        open(size)
        val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        fun film() { app.external.value = com.walkerflix.app.ui.Screen.Detail("movie", FakeServer.IN_SET); settle(2500) }
        film()
        if (BuildConfig.TV) {
            fun there() = ui.onAllNodes(isFocused() and (hasText("Part of the Lighthouse Collection") or hasAnyDescendant(hasText("Part of the Lighthouse Collection")))).fetchSemanticsNodes().isNotEmpty()
            repeat(5) { if (!there()) key(Key.DirectionDown) }
            check(there()) { "the remote never got to it" }; settle(); shot("$name-banner")
            key(Key.DirectionDown); settle(); see("US${'$'}180M"); see("US${'$'}855.3M"); shot("$name-details")
            key(Key.DirectionUp); settle(); check(there()) { "up again" }; key(Key.DirectionCenter)
        } else {
            scrollTo("US${'$'}180M"); see("US${'$'}855.3M"); shot("$name-details")
            scrollTo("Part of the Lighthouse Collection"); settle(); shot("$name-banner"); tap("Part of the Lighthouse Collection")
        }
        settle(2000); see("4 films"); see("In release order"); see("A keeper, a boat and a radio that won’t stop talking."); see("Coming next"); shot(name)
        back(); see("Part of the Lighthouse Collection")
    }
    @Test fun collectionTv() { assumeTrue(BuildConfig.TV); collection(TV, "collection") }
    @Test fun collectionPhone() { assumeFalse(BuildConfig.TV); collection("w360dp-h780dp-port-xhdpi", "collection") }
    private fun focusIs(words: String) = ui.onAllNodes(isFocused() and hasContentDescription(words, substring = true)).fetchSemanticsNodes().isNotEmpty()
    @Test fun kidsFranchisesTv() { assumeTrue(BuildConfig.TV); kidsFranchises(TV, "kids-franchise") }
    @Test fun kidsFranchisesPhone() { assumeFalse(BuildConfig.TV); kidsFranchises("w360dp-h780dp-port-xhdpi", "kids-franchise") }
    @Test fun franchisesPhone() { assumeFalse(BuildConfig.TV); franchises("w360dp-h780dp-port-xhdpi", "franchise") }
    @Test fun franchisesTablet() { assumeFalse(BuildConfig.TV); franchises("w840dp-h1100dp-port-xhdpi", "franchise-tablet") }

    /** Picked titles come off the saved wheel, and leaving with changes asks first. */
    @Test fun wheelRemoves() {
        assumeFalse(BuildConfig.TV)
        server.wheel("w1", "Film night", listOf(1, 3), remove = true)
        open("w740dp-h360dp-land-xhdpi"); tap("Spin"); tap("Film night"); settle(1000); shot("spin-side")
        tap("Spin"); settle(6500); see("Spin again"); shot("spin-side-landed")
        check(Regex("\"tmdbId\"").findAll(server.wheels["w1"]!!).count() == 1) { server.wheels["w1"]!! }
        tap("Spin again"); settle(6500); check(Regex("\"tmdbId\"").findAll(server.wheels["w1"]!!).count() == 0)
        tap("Spin again"); see("Every title on this wheel has come up")
        back(); tap("Film night"); see("nothing left on this wheel"); tap("Add titles"); tap("Remove titles once picked"); back(); see("Save this wheel?"); shot("spin-leave"); tap("Don’t save"); see("nothing left on this wheel")
    }

    @Test fun phoneTitle() {
        assumeFalse(BuildConfig.TV)
        open("w360dp-h780dp-port-xhdpi")
        tap("TV Shows")
        scrollTo(FakeServer.NAMES[2])
        tap(FakeServer.NAMES[2]); see("Season 1"); see(com.walkerflix.app.data.longDate(java.time.LocalDate.now().minusDays(53).toString())!!); shot("show")
        scrollTo("Cast & Crew"); shot("show-lower")
        scrollTo("Actor 3"); tap("Actor 1"); see("Alex Actor"); shot("person"); back()
        scrollTo("Releases", up = true)
        tap("Choose release"); see("Best for this device"); shot("releases")
    }

    @Test fun markSeasonAndSeries() {
        assumeFalse(BuildConfig.TV)
        open("w360dp-h780dp-port-xhdpi")
        val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        fun seen() = app.watch.state.value.progress.values.filter { it.type == "tv" && it.tmdbId == 2 && it.watched }.groupingBy { it.season }.eachCount()
        app.external.value = com.walkerflix.app.ui.Screen.Detail("tv", 2); settle(2000)
        // One you're halfway through, and (from TMDB) one with no air date: neither is left out.
        app.watch.setProgress(com.walkerflix.app.data.Progress(tmdbId = 2, type = "tv", title = "x", season = 1, episode = 5, position = 900.0, duration = 2700.0)); settle(500)
        tap("Mark watched"); see("Mark Season 1 watched"); see("8 episodes"); see("2 seasons, 15 episodes"); shot("mark-watched")
        tap("Mark Season 1 watched"); settle(1500); check(seen() == mapOf<Int?, Int>(1 to 8)) { "${seen()}" }; see("Next S2 E1")
        tap("Mark watched"); tap("Mark whole series watched"); settle(1500); check(seen()[2]!! >= 7) { "${seen()}" }; see("Watched"); shot("series-watched")
        tap("Watched"); tap("Mark whole series unwatched"); see("unwatched?"); shot("mark-unwatched"); check(seen().isNotEmpty())
        tap("Mark unwatched"); check(seen().isEmpty()) { "${seen()}" }
        // A very long show goes to the server in lots it accepts (500 at most).
        fun sent() = server.requests.count { it == "POST /api/watch/default/ops" }
        app.watch.flushNow(); settle(2000); val before = sent(); app.watch.markAllWatched((1..1200).map { com.walkerflix.app.data.Progress(99, "tv", "Long", season = 1, episode = it) }); app.watch.flushNow(); settle(4000); check(sent() - before == 3) { "${sent() - before} lots" }
    }

    private fun seeMark(s: String) = check(ui.onAllNodesWithContentDescription(s).fetchSemanticsNodes().isNotEmpty()) { "no $s" }

    @Test fun episodePage() {
        assumeFalse(BuildConfig.TV)
        open("w360dp-h780dp-port-xhdpi")
        ApplicationProvider.getApplicationContext<WalkerFlixApp>().state.external.value = com.walkerflix.app.ui.Screen.Detail("tv", 2); settle(2000)
        scrollTo("2. Episode name 2"); tap("2. Episode name 2"); see("Season 1"); see("Episode 2"); seeMark("TMDB 7.2"); seeMark("Rated TV-MA"); seeMark("IMDb 9.2"); see("Dana Director"); shot("episode")
        tap("Mark watched"); see("Watched")
        scrollTo("Next episode"); shot("episode-lower"); tap("Next episode"); see("Episode 3"); seeMark("Rated TV-14"); check(ui.onAllNodesWithContentDescription("IMDb", substring = true).fetchSemanticsNodes().isEmpty()) // none of its own: the show's
        back(); see("Season 2"); tap("Play episode 1"); check(ui.onAllNodesWithText("Season 2").fetchSemanticsNodes().isEmpty()) // the picture plays
    }

    /** A soundbar without DTS: set per device, and told to the server with Play. */
    @Test fun avoidDts() {
        open(if (BuildConfig.TV) TV else "w360dp-h780dp-port-xhdpi")
        val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        fun play() { app.external.value = com.walkerflix.app.ui.Screen.Player(PlayRequest("movie", 3, "x")); settle(2000); back(); settle(800) }
        play(); check("\"dts\":true" in server.starts.last()) { server.starts.last() }
        app.external.value = com.walkerflix.app.ui.Screen.Settings("playback"); settle(1500)
        if (BuildConfig.TV) { repeat(6) { if (runCatching { focusedOn("Avoid DTS") }.isFailure) key(Key.DirectionDown) }; focusedOn("Avoid DTS"); key(Key.DirectionCenter) } else { scrollTo("Avoid DTS"); tap("Avoid DTS") }
        settle(); see("Dolby and TrueHD sound"); shot("avoid-dts"); check(app.prefs.noDts); check(com.walkerflix.app.data.DevicePrefs(ApplicationProvider.getApplicationContext()).noDts)
        play(); check("\"dts\":false" in server.starts.last() && "\"trueHd\":true" in server.starts.last()) { server.starts.last() }
        // Turned on by the admin instead: the same, and it can't be turned off here.
        app.prefs.setNoDts(false); check(!app.prefs.noDts); server.adminLimits = "0,0,0,0"; server.noDts = true; play(); play(); check("\"dts\":false" in server.starts.last()) { server.starts.last() }
        app.external.value = com.walkerflix.app.ui.Screen.Settings("playback"); settle(1500); scrollTo("Avoid DTS"); see("Set by the admin")
        // The other way round: on here, and the admin says no. Then up to the device again.
        app.prefs.setNoDts(true); server.noDts = false; play(); play(); check("\"dts\":true" in server.starts.last()) { server.starts.last() }
        server.noDts = null; play(); play(); check("\"dts\":false" in server.starts.last()) { server.starts.last() }
        check("\"noDts\":true" in server.owns.last()) { server.owns.toString() }
    }

    /** The admin's limits for this device are used instead of its own, which the server is told about. */
    @Test fun adminLimits() {
        onWifi(true); open(if (BuildConfig.TV) TV else "w360dp-h780dp-port-xhdpi")
        val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        app.player.setHere(com.walkerflix.app.data.HereLimits(maxHeight = 720, maxMbps = 10, cellHeight = 720)); settle(2500)
        check("\"default\":{\"maxHeight\":720,\"maxMbps\":10,\"cellHeight\":720}" in server.owns.last()) { server.owns.toString() }
        check(app.player.limits.maxHeight == 720 && app.player.limits.maxMbps == 10)
        fun now(limits: String) { server.adminLimits = limits; kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.Dispatchers.IO).launch { app.api.raw("GET", "/api/profiles") }; settle(1500) }
        now("1080,0,0,0"); app.player.limits.let { check(it.maxHeight == 1080 && it.maxMbps == 10 && it.cellHeight == 720) { "$it" } }
        // Its own for mobile data still counts there, until the admin sets one for away from home.
        onWifi(false); app.player.limits.let { check(it.maxHeight == 720 && it.maxMbps == 10) { "$it" } }
        now("1080,0,1,0"); app.player.limits.let { check(it.maxHeight == 1080) { "$it" } }; onWifi(true); now("1080,0,0,0")
        app.external.value = com.walkerflix.app.ui.Screen.Settings("playback"); settle(1500); see("Set by the admin"); see("1080p"); see("10 Mbps"); shot("admin-limits")
        now("480,3,1,1"); app.player.limits.let { check(it.maxHeight == 480 && it.maxMbps == 3 && it.cellHeight == -1 && it.cellMbps == -1) { "$it" } }
        check(com.walkerflix.app.data.DevicePrefs(ApplicationProvider.getApplicationContext()).admin.value.maxHeight == 480)
        now("0,0,0,0"); app.player.limits.let { check(it.maxHeight == 720 && it.maxMbps == 10) { "$it" } }
    }

    /** Settings > Admin: who's watching, the devices, and what's set for one. */
    @Test fun adminPage() {
        val tv = BuildConfig.TV
        open(if (tv) TV else "w400dp-h860dp-port-xxhdpi"); val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        app.external.value = com.walkerflix.app.ui.Screen.Settings("admin"); settle(1500)
        see("Harbour Lights · S1 E2"); see("DEVICES (4)"); see("Lounge TV"); see("Prefers 25 Mbps · Avoids DTS"); check(!found("Firefox on Linux")); shot("admin")
        if (tv) { focusedOn("Lounge TV"); key(Key.DirectionCenter) } else { scrollTo("12 titles · 82.9 GB free · 2 to save · 1 stuck"); shot("admin-more"); tap("Show 1 not used this week"); see("Firefox on Linux"); scrollTo("Lounge TV", up = true); tap("Lounge TV") }
        settle(800); see("Highest quality"); see("720p (its own)"); see("SET ON THE DEVICE"); shot("admin-device")
        if (tv) { key(Key.DirectionDown); key(Key.DirectionCenter) } else tap("Highest quality")
        settle(600); if (tv) { menuKey(Key.DirectionDown, 3); menuKey(Key.DirectionCenter) } else tap("720p"); settle(800)
        see("720p and 10 Mbps, 5 Mbps on mobile data"); see("If only bigger is found")
        check("PATCH d1" in server.deviceCalls.last() && "\"maxHeight\":720" in server.deviceCalls.last() && "\"maxMbps\":25" in server.deviceCalls.last()) { server.deviceCalls.toString() }
        if (!tv) {
            tap("If only bigger is found"); settle(500); tap("Shrink it to fit"); settle(600); check(server.deviceCalls.last() == "PATCH d1 {\"prefer\":false}") { server.deviceCalls.last() }
            scrollTo("Avoid DTS"); tap("Avoid DTS"); settle(500); tap("Up to the device"); settle(600); check(server.deviceCalls.last() == "PATCH d1 {\"noDts\":null}") { server.deviceCalls.last() }
            scrollTo("Turn off playing"); tap("Turn off playing"); settle(600); check(server.deviceCalls.last() == "PATCH d1 {\"blocked\":true}") { server.deviceCalls.last() }
            scrollTo("Lock to a profile"); tap("Lock to a profile"); settle(500); ui.onAllNodesWithText("Robin").onLast().performClick(); settle(600); check(server.deviceCalls.last() == "PATCH d1 {\"lock\":\"p2\"}") { server.deviceCalls.last() }
            tap("Lock to a profile"); settle(500); ui.onAllNodesWithText("Off").onLast().performClick(); settle(600); check(server.deviceCalls.last() == "PATCH d1 {\"lock\":null}") { server.deviceCalls.last() }
            scrollTo("Sign out"); tap("Sign out"); settle(500); see("Sign out Lounge TV?"); ui.onAllNodesWithText("Sign out").onLast().performClick(); settle(800); check(server.deviceCalls.last().startsWith("DELETE d1")) { server.deviceCalls.last() }
        }
        if (tv) back(); settle(600); see("WATCHING NOW")
        if (tv) { focusedOn("Lounge TV"); key(Key.DirectionDown); key(Key.DirectionCenter); settle(600) } else { scrollTo("Phone app - Pixel 8"); see("This device · sam · Sam"); tap("Phone app - Pixel 8"); settle(600) }
        "You’re using this one, so it can’t be locked or signed out here.".let { if (tv) see(it) else scrollTo(it) }; check(!found("Sign out") && !found("Turn off playing")); if (!tv) scrollTo("AWAY FROM HOME", up = true); shot("admin-here")
        if (!tv) { ui.onAllNodesWithText("Highest quality").onLast().performClick(); settle(500); tap("720p"); settle(600); check(server.deviceCalls.last().startsWith("PATCH d2 {\"awayLimits\":{\"maxHeight\":720")) { server.deviceCalls.last() } }
        // One that never said what it is isn't counted or listed, and goes with the other old ones.
        back(); settle(600); check(!found("Unknown device")); val clear = "Sign out 2 old sign-ins"
        if (tv) { repeat(8) { if (runCatching { focusedOn(clear) }.isFailure) key(Key.DirectionDown) }; focusedOn(clear); key(Key.DirectionCenter) } else { scrollTo(clear); tap(clear) }
        settle(600); see("$clear?"); shot("admin-old"); if (tv) { menuKey(Key.DirectionDown); menuKey(Key.DirectionCenter) } else ui.onAllNodesWithText("Sign out").onLast().performClick()
        settle(900); check(server.deviceCalls.last().startsWith("DELETE old")) { server.deviceCalls.last() }; check(!found(clear))
        if (tv) { key(Key.DirectionUp); check(ui.onAllNodes(androidx.compose.ui.test.isFocused()).fetchSemanticsNodes().isNotEmpty()) { "nothing to move from" }; shot("admin-cleared") }
    }

    /** Admin > Backups, as on the web: the list, one now, nightly, the second folder's password, and going back to one. */
    @Test fun backups() {
        val tv = BuildConfig.TV
        open(if (tv) TV else "w400dp-h860dp-port-xxhdpi"); val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        val asks = server.deviceCalls
        fun press(text: String) { ui.onAllNodes(hasClickAction() and (hasText(text) or hasAnyDescendant(hasText(text)))).onLast().performSemanticsAction(androidx.compose.ui.semantics.SemanticsActions.OnClick); settle(700) }
        fun type(text: String, then: String) { settle(300); ui.onAllNodes(hasSetTextAction()).onLast().performTextInput(text); press(then) }
        server.onWindows = server.WINDOWS
        app.external.value = com.walkerflix.app.ui.Screen.Settings("admin"); settle(1500); see("DEVICES (4)")
        if (tv) { key(Key.DirectionDown, 12); key(Key.DirectionUp, 1) } else scrollTo("Check for updates")
        see("WINDOWS SERVER (BETA)"); see("Backups"); shot("admin-windows"); press("Check for updates"); see("0.9.0 is out"); check(asks.last().startsWith("POST look")) { asks.last() }
        press("Update to 0.9.0"); see("Someone is watching, and it will stop for them."); press("Update"); check(asks.last().startsWith("POST update")) { asks.last() }
        app.external.value = com.walkerflix.app.ui.Screen.Settings("backups"); settle(1200)
        see("BACKUPS (3)"); see("Before an update · 793 KB"); see("Set a password to turn it on"); check(found("Restore from a file") == !tv); shot("backups")
        if (tv) { focusedOn("Back up every night"); key(Key.DirectionCenter); settle(600) } else tap("Back up every night")
        check(asks.last() == "PUT/auto {\"on\":false}") { asks.last() }
        if (tv) { key(Key.DirectionDown, 2); key(Key.DirectionCenter); settle(600) } else tap("Back up now")
        see("BACKUPS (4)"); check(asks.last().startsWith("POST ")) { asks.last() }
        press("Save a copy in the second folder"); see("Choose a password"); type("short", "Next"); see("Use a password of at least 8 characters.")
        press("Save a copy in the second folder"); type("a good long one", "Next"); see("Type it again"); shot("backups-password"); type("a good lnog one", "Turn on"); see("Those passwords weren’t the same. Try again.")
        check(asks.none { it.startsWith("PUT/second") }) { asks.toString() }
        press("Save a copy in the second folder"); type("a good long one", "Next"); type("a good long one", "Turn on"); see("Locked with your password"); check(asks.last() == "PUT/second {\"password\":\"a good long one\"}") { asks.last() }
        press("Before an update · 793 KB"); check(found("Save to this device") == !tv); shot("backups-menu"); press("Delete"); see("This can’t be undone."); press("Delete"); see("BACKUPS (3)"); check(asks.last().startsWith("DELETE/u1")) { asks.last() }
        // A locked one: the wrong password, then the right one. Everyone's signed out after.
        press("Made by you · 793 KB · Second folder · Needs its password"); press("Restore"); see("Everyone has to sign in again"); shot("backups-restore"); press("Restore"); see("This backup’s password"); type("nope", "Restore"); see("Wrong password, or the file is damaged.")
        press("Made by you · 793 KB · Second folder · Needs its password"); press("Restore"); press("Restore"); type("right one", "Restore"); settle(1500)
        check(!app.session.signedIn && !found("BACKUPS (3)")) { "still signed in" }
    }
    /** A backup's bytes, out of the server and back into it. */
    @Test fun backupFiles() {
        open(if (BuildConfig.TV) TV else "w400dp-h860dp-port-xxhdpi"); val s = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state.server
        val out = java.io.ByteArrayOutputStream()
        kotlinx.coroutines.runBlocking { s.downloadBackup("f1", null, out); check(out.toString() == "locked file") { out.toString() }; val r = s.uploadBackup("a file".toByteArray()); check(r.id == "x1" && r.list.size == 4) { "$r" } }
        check(server.deviceCalls.last() == "POST/upload a file") { server.deviceCalls.last() }
    }

    /** Settings > Sort titles into profiles. */
    @Test fun sortTitles() {
        val tv = BuildConfig.TV
        open(if (tv) TV else "w400dp-h860dp-port-xxhdpi"); val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        app.external.value = com.walkerflix.app.ui.Screen.Section("settings"); settle(1200); see("Sort titles into profiles"); shot("settings-sort"); ui.onAllNodesWithText("Sort titles into profiles").onLast().performClick(); settle(1200)
        see("Pick who each title belongs to."); check(ui.onAllNodesWithText("Apply").fetchSemanticsNodes().isNotEmpty())
        if (tv) { focusedOn("All"); key(Key.DirectionDown); key(Key.DirectionRight); key(Key.DirectionCenter); settle(600) } else { ui.onAllNodesWithText("Robin").onFirst().performClick(); settle(600) }
        see("1 of"); see("Apply 1"); shot("sort")
        ui.onAllNodesWithText("Still to do").onLast().performClick(); settle(600); ui.onAllNodesWithText("Picked").onLast().performClick(); settle(600); check(ui.onAllNodesWithText("Robin").fetchSemanticsNodes().size == 1) { "not just the one" }
        ui.onAllNodesWithText("Apply 1").onLast().performClick(); settle(600); see("Sort 1 title?"); see("1 will leave Sam."); shot("sort-apply"); ui.onAllNodesWithText("Apply").onLast().performClick(); settle(1500)
        see("1 moved, and 1 kept in Sam too."); check(server.deviceCalls.last().let { it.startsWith("move {") && "\"to\":[\"p2\"]" in it }) { server.deviceCalls.last() }
    }

    /** Settings > Lock this device to a profile, and out again with the password. */
    @Test fun lockHere() {
        open(if (BuildConfig.TV) TV else "w400dp-h860dp-port-xxhdpi"); val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        fun press(text: String) { ui.onAllNodes(hasClickAction() and (hasText(text) or hasAnyDescendant(hasText(text)))).onLast().performSemanticsAction(androidx.compose.ui.semantics.SemanticsActions.OnClick); settle(700) }
        app.external.value = com.walkerflix.app.ui.Screen.Section("settings"); settle(1500); if (!BuildConfig.TV) scrollTo("Lock this device to a profile")
        press("Lock this device to a profile"); see("Lock this device to who?"); press("Robin"); see("Lock to Robin?"); shot("lock-device"); press("Lock this device")
        repeat(30) { if (app.profile.value?.id != "p2") settle(500) }; settle(1000); check(app.profile.value?.id == "p2" && server.deviceCalls.last() == "lock {\"profileId\":\"p2\"}") { server.deviceCalls.toString() }
        app.external.value = com.walkerflix.app.ui.Screen.Section("settings"); settle(1500); if (!BuildConfig.TV) scrollTo("Unlock this device")
        press("Unlock this device"); ui.onAllNodes(hasSetTextAction()).onLast().performTextInput("nope"); press("Unlock"); see("That password isn’t right."); shot("unlock-device")
        ui.onAllNodes(hasSetTextAction()).onLast().performTextClearance(); ui.onAllNodes(hasSetTextAction()).onLast().performTextInput("right"); press("Unlock"); settle(1500)
        see("Who’s watching?"); see("Sam"); see("Robin")
    }

    /** The admin turned playing off, or locked this device to a profile, while it was in use. */
    @Test fun changedFromAfar() {
        open(if (BuildConfig.TV) TV else "w360dp-h780dp-port-xhdpi"); val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        server.stop = "The admin has turned off playing on this device."
        app.external.value = com.walkerflix.app.ui.Screen.Player(PlayRequest("movie", 3, "x")); settle(8000); see(server.stop!!); shot("turned-off"); server.stop = null; back(); settle(800)
        server.lock = "p2"; app.external.value = com.walkerflix.app.ui.Screen.Detail("movie", 4); settle(1500); runCatching { app.external.value = com.walkerflix.app.ui.Screen.Player(PlayRequest("movie", 4, "y")) }
        repeat(30) { if (app.profile.value?.id != "p2") settle(500) }; settle(1000)
        check(app.profile.value?.id == "p2") { "still ${app.profile.value?.name}" }
        app.external.value = com.walkerflix.app.ui.Screen.Section("settings"); settle(1500); see("This device is locked to Robin."); see("Unlock this device"); check(!found("Switch profile") && !found("InfiniDysk (streaming)") && !found("SERVICES") && !found("Change Password") && !found("Import My List & History")); shot("locked-settings")
    }

    /** Play skips releases without this language: the profile's, and told to the server with Play. */
    @Test fun audioLanguage() {
        open(if (BuildConfig.TV) TV else "w360dp-h780dp-port-xhdpi")
        val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        fun pick(l: String, to: Key) {
            app.external.value = com.walkerflix.app.ui.Screen.Settings("playback"); settle(1500)
            if (BuildConfig.TV) { repeat(6) { if (runCatching { focusedOn("Audio language") }.isFailure) key(Key.DirectionDown) }; focusedOn("Audio language"); key(Key.DirectionCenter) } else tap("Audio language")
            settle(); shot("audio-language")
            if (BuildConfig.TV) { val there = { ui.onAllNodes(isFocused()).onLast().assert(hasText(l) or hasAnyDescendant(hasText(l))) }
                repeat(30) { if (runCatching { there() }.isFailure) menuKey(to) }; there(); shot("audio-language-on"); menuKey(Key.DirectionCenter) } else {
                val menu = ui.onAllNodes(isRoot()).onLast()
                repeat(12) { if (runCatching { ui.onNodeWithText(l).assertIsDisplayed() }.isFailure) { menu.performTouchInput { if (to == Key.DirectionUp) swipeDown(height * 0.5f, height * 0.75f, 400) else swipeUp(height * 0.75f, height * 0.5f, 400) }; settle(500) } }
                tap(l)
            }
            settle()
        }
        fun asked(): String { app.external.value = com.walkerflix.app.ui.Screen.Player(PlayRequest("movie", 3, "x")); settle(2000); back(); settle(800); return Regex("\"needAudio\":\"(\\w+)\"").find(server.starts.last())!!.groupValues[1] }
        check(asked() == "en"); pick("Japanese", Key.DirectionDown); see("without Japanese audio"); shot("audio-language-ja"); check(app.player.value.value.audioLang == "ja"); check(asked() == "ja")
        pick("Any (don’t check)", Key.DirectionUp); see("Plays whatever language is found."); check(asked() == "any")
    }

    @Test fun homeAddressPage() {
        val home = FakeServer().apply { start() }
        open(if (BuildConfig.TV) TV else "w360dp-h780dp-port-xhdpi")
        val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        app.external.value = com.walkerflix.app.ui.Screen.Settings("connection"); settle(1500)
        onWifi(true); see("Primary Connection Address"); if (BuildConfig.TV) key(Key.DirectionCenter) else tap("Local Connection Switching"); see("Not set")
        ui.onNode(hasSetTextAction()).performTextInput("127.0.0.1:${home.web.port}"); settle(); see("Not checked yet"); shot("connection-new"); if (BuildConfig.TV) { key(Key.DirectionDown); key(Key.DirectionCenter) } else ui.onAllNodesWithText("Test Connection").onFirst().performClick()
        settle(1500)
        see("Using the local address"); check(app.routes.atHome.value); if (BuildConfig.TV) focusedOn("Test Connection"); shot("connection"); home.web.shutdown()
    }

    @Test fun login() { open(if (BuildConfig.TV) TV else "w360dp-h780dp-port-xhdpi", signedIn = false); see("Sign in to your WalkerFlix server"); shot("login") }
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
@OptIn(ExperimentalTestApi::class)
class PhoneMoreTest : Screens() {
    @Test fun phonePlayer() {
        assumeFalse(BuildConfig.TV)
        open("w780dp-h360dp-land-xhdpi")
        shot("home-land")
        tap("Second Orbit")
        ui.onAllNodesWithContentDescription("Settings").onLast().performClick(); settle(400)
        see("Player settings"); see("Subtitle size: Normal"); shot("player-settings")
        tap("Subtitle size: Normal"); see("Subtitle size: Large")
        tap("Stats for nerds: Off"); see("Buffered ahead"); see("CONNECTION"); shot("player-stats")
    }

    /** Double-tapping a side with the controls hidden shows the TV's slim line, not all the controls. */
    @Test fun phoneSkip() {
        assumeFalse(BuildConfig.TV)
        open("w780dp-h360dp-land-xhdpi")
        tap("Second Orbit"); settle(800)
        fun at(x: Float, times: Int) { ui.onAllNodes(isRoot())[0].performTouchInput { repeat(times) { click(Offset(width * x, height * 0.25f)) } }; settle(600) }
        fun up() = found("Pause")
        if (up()) at(0.4f, 1)
        check(!up() && !found("Position"))
        at(0.75f, 2); check(found("Position") && found("+30s") && !up()) { "the line, on its own" }; shot("player-skip")
        settle(4000); check(!found("Position")) { "the line should go away" }
        at(0.4f, 1); check(up()); at(0.2f, 2); check(up() && !found("Position")) { "the controls have their own" }
    }

    @Test fun pictureInPicture() {
        assumeFalse(BuildConfig.TV)
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature(android.content.pm.PackageManager.FEATURE_PICTURE_IN_PICTURE, true)
        open("w360dp-h780dp-port-xhdpi")
        tap("Second Orbit")
        see("Picture in picture")
        ui.onNodeWithContentDescription("Picture in picture").performClick(); settle(400); shot("pip")
        scenario!!.onActivity { check(it.isInPictureInPictureMode) { "didn't enter picture-in-picture" } }
    }

    /** A swipe to another tab feels the same as pressing it, and there's nothing where there's nowhere to go. */
    @Test fun swipesFeelLikeTabs() {
        assumeFalse(BuildConfig.TV)
        open("w700dp-h840dp-port-xhdpi"); tap("InfiniDysk"); see("Streaming now")
        val view = (ui.onAllNodes(isRoot())[0].fetchSemanticsNode().root as ViewRootForTest).view
        val click = android.view.HapticFeedbackConstants.CONTEXT_CLICK
        fun clear() { ui.runOnIdle { view.performHapticFeedback(android.view.HapticFeedbackConstants.VIRTUAL_KEY) }; check(felt() != click) }
        fun swipe(from: Float, to: Float) { ui.onAllNodes(isRoot())[0].performTouchInput { val y = height * 0.6f; swipe(Offset(width * from, y), Offset(width * to, y), 250) }; settle() }
        clear(); swipe(0.3f, 0.8f); see("Streaming now"); check(felt() != click) { "nothing before the first" }
        swipe(0.8f, 0.2f); see("Nothing streamed in the last 24 hours."); check(felt() == click) { "swipe ${felt()}" }
        clear(); swipe(0.3f, 0.8f); see("Streaming now"); check(felt() == click) { "swipe back ${felt()}" }
        clear(); tap("Recent"); see("Nothing streamed in the last 24 hours."); check(felt() == click) { "tab ${felt()}" }
    }

    @Test fun infiniDyskTabs() {
        assumeFalse(BuildConfig.TV)
        open("w700dp-h840dp-port-xhdpi")
        tap("InfiniDysk"); see("Streaming now")
        fun swipe(left: Boolean) { ui.onAllNodes(isRoot())[0].performTouchInput { val y = height * 0.6f; if (left) swipe(Offset(width * 0.8f, y), Offset(width * 0.2f, y), 250) else swipe(Offset(width * 0.3f, y), Offset(width * 0.9f, y), 250) }; settle() }
        swipe(true); see("Nothing streamed in the last 24 hours."); shot("dysk-recent")
        swipe(true); see("Nothing needs attention.")
        swipe(false); see("Nothing streamed in the last 24 hours.")
        tap("Now"); see("Streaming now")
    }

    @Test fun phoneSettings() {
        assumeFalse(BuildConfig.TV)
        open("w360dp-h780dp-port-xhdpi")
        tap("More"); shot("more")
        tap("Settings"); see("Switch profile"); shot("settings")
        tap("Manage profiles"); see("Add profile"); shot("profiles")
        tap("Sam").also { ui.onAllNodesWithContentDescription("x") }; back()
    }
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
@OptIn(ExperimentalTestApi::class)
class WideScreensTest : Screens() {
    @Test fun holdRelatedAndPerson() {
        assumeFalse(BuildConfig.TV)
        open("w360dp-h780dp-port-xhdpi")
        val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        fun hold(name: String) {
            ui.onAllNodes(SemanticsMatcher.keyIsDefined(androidx.compose.ui.semantics.SemanticsActions.OnLongClick)).onLast().performSemanticsAction(androidx.compose.ui.semantics.SemanticsActions.OnLongClick)
            settle(); see("Add to My List"); shot(name)
            val before = app.watch.state.value.list.size
            tap("Add to My List"); check(app.watch.state.value.list.size == before + 1); settle()
        }
        app.external.value = com.walkerflix.app.ui.Screen.Detail("movie", 4)
        settle(2000)
        repeat(8) { if (!found("More Like This")) { ui.onAllNodes(isRoot())[0].performTouchInput { swipeUp(height * 0.7f, height * 0.35f, 400) }; settle(600) } }
        see("More Like This"); ui.onAllNodes(isRoot())[0].performTouchInput { swipeUp(height * 0.7f, height * 0.35f, 400) }; settle()
        hold("related-menu")
        app.external.value = com.walkerflix.app.ui.Screen.Person(5)
        settle(2000); see("Known for"); hold("person-menu")
    }

    @Test fun reorderProfiles() {
        assumeFalse(BuildConfig.TV)
        open("w360dp-h780dp-port-xhdpi")
        val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        app.external.value = com.walkerflix.app.ui.Screen.Who(true); settle(1500); see("Manage profiles")
        tap("Little one"); shot("edit-menu"); tap("Name & picture"); tap("Change order"); see("Where should Little one go?"); shot("order-menu")
        tap("First"); settle()
        check(app.profiles.value.map { it.id } == listOf("p3", "default", "p2")) { "${app.profiles.value.map { it.id }}" }
        shot("reordered")
        tap("Sam"); tap("Name & picture"); tap("Change order"); tap("After Robin"); settle()
        check(app.profiles.value.map { it.id } == listOf("p3", "p2", "default")) { "${app.profiles.value.map { it.id }}" }
    }

    /** The streaming services' logos: the one that's installed comes first and opens. */
    @Test fun opensStreamingApps() = streamingApps(null)
    /** What's in there isn't kept to a kids profile's limits. */
    @Test fun kidsDontOpenStreamingApps() = streamingApps("teens")
    private fun streamingApps(kids: String?) {
        assumeTrue(BuildConfig.TV)
        server.kidsLevel = kids
        val ctx = ApplicationProvider.getApplicationContext<WalkerFlixApp>()
        val name = android.content.ComponentName("com.example.netflix", "com.example.netflix.Main")
        shadowOf(ctx.packageManager).run {
            installPackage(android.content.pm.PackageInfo().apply { packageName = name.packageName; applicationInfo = android.content.pm.ApplicationInfo().apply { packageName = name.packageName; nonLocalizedLabel = "Netflix" } })
            addActivityIfNotPresent(name)
            addIntentFilterForActivity(name, android.content.IntentFilter(android.content.Intent.ACTION_MAIN).apply { addCategory(android.content.Intent.CATEGORY_LEANBACK_LAUNCHER) })
        }
        open("w960dp-h540dp-land-xhdpi")
        ctx.state.prefs.setRegion("US")
        fun logos() = ui.onAllNodes(hasContentDescription("Netflix", substring = true) or hasContentDescription("Disney Plus")).fetchSemanticsNodes().sortedBy { it.boundsInRoot.left }.map { it.config[androidx.compose.ui.semantics.SemanticsProperties.ContentDescription][0] }.distinct()
        fun opened() = shadowOf(ctx).nextStartedActivity?.component
        for ((type, id) in listOf("movie" to 40, "tv" to 44)) {
            ctx.state.external.value = com.walkerflix.app.ui.Screen.Detail(type, id); settle(2500)
            see(if (type == "tv") "Also on" else "Also streaming on"); check(logos() == if (kids == null) listOf("Netflix Standard with Ads", "Disney Plus") else listOf("Disney Plus", "Netflix Standard with Ads", "Netflix")) { "${logos()}" }; shot("streaming-$type")
            if (kids != null) { if (type == "movie") key(Key.DirectionDown) else key(Key.DirectionRight, 5); check(runCatching { focusedOn("Disney Plus") }.isFailure && runCatching { focusedOn("Netflix") }.isFailure) { "a kids profile can open it" }; continue }
            while (opened() != null) Unit
            if (type == "movie") key(Key.DirectionDown) else key(Key.DirectionRight, 5)
            focusedOn("Netflix Standard with Ads"); check(ui.onAllNodesWithText("Open Netflix").fetchSemanticsNodes().isNotEmpty()); shot("streaming-$type-on"); key(Key.DirectionCenter)
            check(opened() == name) { "didn't open it" }
            key(Key.DirectionRight); focusedOn("Netflix Standard with Ads") // the other isn't here
            key(Key.DirectionLeft); if (type == "tv") focusedOn("More")
        }
    }

    @Test fun onlyInTheatres() {
        assumeFalse(BuildConfig.TV)
        open("w360dp-h780dp-port-xhdpi")
        val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        app.external.value = com.walkerflix.app.ui.Screen.Detail("movie", IN_THEATRES); settle(2000)
        see("Only in theatres"); see("Digital from"); see("In cinemas since"); shot("theatres")
        app.external.value = com.walkerflix.app.ui.Screen.Detail("movie", 4); settle(2000)
        see("Choose release"); check(!found("Only in theatres"))
    }

    @Test fun backClearsSearch() {
        assumeFalse(BuildConfig.TV)
        open("w360dp-h780dp-port-xhdpi")
        fun type(s: String) { ui.onAllNodes(hasSetTextAction()).onFirst().performTextInput(s); settle(2500) }
        /** Whether the app itself uses the next Back, instead of Android leaving the app. */
        fun usesBack(): Boolean { var on = false; scenario!!.onActivity { on = it.onBackPressedDispatcher.hasEnabledCallbacks() }; return on }
        type("night"); check(ui.onAllNodesWithText("Continue Watching").fetchSemanticsNodes().isEmpty()); shot("search")
        tap("Night Shift"); see("Choose release"); back() // from a title: back to the results
        check(ui.onAllNodesWithText("night").fetchSemanticsNodes().isNotEmpty())
        check(usesBack()); back(); see("Continue Watching"); see("Search movies, shows & people"); shot("search-cleared")
        tap("Movies"); type("zzz"); see("No movies match."); back(); see("Search movies"); see("Movies in My List"); see("7")
        back(); see("Search movies, shows & people") // then Home, and only then out of the app
        check(!usesBack())
    }

    @Test fun nineSettingsPages() {
        assumeFalse(BuildConfig.TV)
        open("w700dp-h840dp-port-xhdpi"); shot("fold-home")
        ui.onAllNodesWithContentDescription("Settings").onFirst().performClick(); settle(); see("Switch profile"); shot("fold-settings")
        for ((row, expect) in listOf("Playback & Quality" to "Highest resolution", "Section Order" to "Opens when the app starts", "Import My List & History" to "RADARR", "Admin" to "WATCHING NOW", "InfiniDysk" to "Use InfiniDysk", "TMDB (Discover)" to "Your region", "Change Password" to "Current password")) {
            if (row != "Playback & Quality") scrollTo(row); ui.onAllNodesWithText(row).onLast().performClick(); settle(); see(expect); shot("page-" + row.take(8).replace(Regex("\\W"), "")); back()
        }
    }

    /** An episode's own buttons, its season, and choosing which release of it (or of a season) is saved on the server. */
    @Test fun episodeKeep() {
        val tv = BuildConfig.TV; server.keepOn = true
        open(if (tv) TV else "w360dp-h780dp-port-xhdpi")
        val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        fun press(what: String) { if (!tv) return tap(what); var n = 0; while (!focusOn(what) && n++ < 9) if (ui.onAllNodes(isRoot()).fetchSemanticsNodes().size > 1) menuKey(Key.DirectionDown) else key(Key.DirectionRight); if (!focusOn(what)) { shot("FAILED-press"); error("never reached $what") }; if (ui.onAllNodes(isRoot()).fetchSemanticsNodes().size > 1) menuKey(Key.DirectionCenter) else key(Key.DirectionCenter); settle(900) }
        app.external.value = com.walkerflix.app.ui.Screen.Episode(200, 1, 2); settle(2500); see("Episode name 2"); check(!found("My List")) { "it is for whole shows" }; shot("epkeep-page")
        see("Go to Season 1"); press("Keep on server"); see("Keep this episode"); check(!found("Keep Season 1")); shot("epkeep-menu")
        press("Choose a release to keep"); settle(1200); see("Harbour.Lights.S01E02.2160p.WEB-DL-BIG"); see("Choose the one to save on the server."); check(!found("Best for this device")); shot("epkeep-choose")
        if (tv) key(Key.DirectionCenter) else tap("Harbour.Lights.S01E02.2160p.WEB-DL-BIG")
        settle(1500); see("Episode name 2"); val c = server.keeps.last(); check(c.startsWith("POST tv:200/choose") && "-BIG" in c && "\"season\":1" in c && "\"episode\":2" in c) { c }; check(server.starts.isEmpty()) { "it played" }
        server.badChoice = true; app.external.value = com.walkerflix.app.ui.Screen.Episode(200, 1, 2); settle(2500)
        press(if (tv) "On the server" else "Kept on the server"); see("Missing pieces. Choose another."); see("Now: Harbour.Lights"); shot("epkeep-stopped"); press("Let WalkerFlix choose"); settle(); check("release" !in server.keeps.last().substringAfter("choose")) { server.keeps.last() }
        server.badChoice = false; press(if (tv) "On the server" else "Kept on the server"); press("Stop keeping it"); see("Stop keeping Night Shift S1 E2?"); press("Delete the files too"); check(server.keeps.last().let { it.startsWith("DELETE tv:200?files=1") && "season=1" in it && "episode=2" in it }) { server.keeps.last() }
        if (tv) { key(Key.DirectionLeft, 7); press("Go to Season 1") } else tap("Go to Season 1"); settle(1500); see("Season 2"); see("Episode name 3"); if (tv) see("My List"); shot("epkeep-season")
        app.external.value = com.walkerflix.app.ui.Screen.Detail("tv", 200); settle(2000)
        if (!tv) { tap("More options"); tap("Keep on server"); tap("Choose a release for Season 1"); settle(1200); see("These have the whole season"); tap("Harbour.Lights.S01.1080p.WEB-DL-PACK"); settle(1200); check("PACK" in server.keeps.last() && "\"episode\"" !in server.keeps.last()) { server.keeps.last() } }
    }
    private fun focusOn(words: String) = ui.onAllNodes(isFocused() and (hasContentDescription(words) or hasText(words) or hasAnyDescendant(hasText(words)) or hasAnyDescendant(hasContentDescription(words)))).fetchSemanticsNodes().isNotEmpty()

    /** A kids profile with only its My List: nothing to search or browse, and no adding. */
    @Test fun kidsListOnly() {
        val tv = BuildConfig.TV; server.kidsLevel = "teens"; server.listOnly = true
        open(if (tv) TV else "w400dp-h880dp-xhdpi"); settle(1500)
        val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state; val all = FakeServer.NAMES
        see("TV Shows"); if (!tv) see("Continue Watching"); shot("listonly-home"); check(!found("Search movies, shows & people") && !found("Trending") && !found("Popular") && !found("Genres")) { "there's more than the list" }
        if (tv) { key(Key.DirectionLeft); settle(); shot("listonly-rail"); check(!found("Search") && !found("Franchises")); key(Key.DirectionRight) }
        app.external.value = com.walkerflix.app.ui.Screen.Search("lights"); settle(1500); check(!found("Results") && ui.onAllNodes(hasSetTextAction()).fetchSemanticsNodes().isEmpty()) { "search opened" }
        app.external.value = com.walkerflix.app.ui.Screen.Detail("tv", 4); settle(2500); see(all[4]); check(!found("My List")) { "can take it off or add it" }; shot("listonly-show")
        app.external.value = com.walkerflix.app.ui.Screen.Episode(4, 2, 3); settle(2500); see("Episode name 3"); check(!found("My List")); shot("listonly-episode")
        app.external.value = com.walkerflix.app.ui.Screen.Detail("movie", 101); settle(2500); see("This isn’t on your list. Ask a grown-up to add it."); shot("listonly-no")
    }
    /** An empty one says who to ask. */
    @Test fun kidsListEmpty() {
        server.kidsLevel = "teens"; server.listOnly = true; server.empty = true
        open(if (BuildConfig.TV) TV else "w400dp-h880dp-xhdpi"); settle(1500); see("Ask a grown-up to add something to your list."); shot("listonly-empty")
    }
    /** Turning it on, on Edit profile. */
    @Test fun kidsListSetting() {
        assumeFalse(BuildConfig.TV); open("w400dp-h880dp-xhdpi")
        ApplicationProvider.getApplicationContext<WalkerFlixApp>().state.external.value = com.walkerflix.app.ui.Screen.Who(true); settle(1500)
        tap("Little one"); tap("Kids settings"); see("Anything for their age"); shot("listonly-edit"); tap("What they can watch"); see("No search. You add titles for them."); shot("listonly-setting"); tap("Only what’s on their My List"); settle(1200); see("Only what’s on their My List")
        check(server.savedProfiles?.contains("\"listOnly\":true") == true) { "${server.savedProfiles}" }
    }

    /** Spin and Franchises can be taken away from a kids profile. */
    @Test fun kidsSections() {
        val tv = BuildConfig.TV; server.kidsLevel = "teens"; server.without = "\"noSpin\":true,\"noFranchises\":true,"
        open(if (tv) TV else "w400dp-h880dp-xhdpi"); settle(1500)
        val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state; val seen = app.sections.value.visible(app.profile.value)
        check("library" in seen && "movies" in seen && "spin" !in seen && "franchises" !in seen) { "$seen" }
        if (tv) { key(Key.DirectionLeft); settle(); see("Movies") } else if (found("More")) tap("More")
        settle(); shot("kidsections-menu"); check(!found("Spin") && !found("Franchises")) { "still in the menu" }
    }
    @Test fun kidsSectionsSetting() {
        assumeFalse(BuildConfig.TV); open("w400dp-h880dp-xhdpi")
        ApplicationProvider.getApplicationContext<WalkerFlixApp>().state.external.value = com.walkerflix.app.ui.Screen.Who(true); settle(1500)
        tap("Little one"); tap("Kids settings"); shot("kidsections-edit"); tap("Spin"); see("Spin for Little one"); shot("kidsections-spin"); tap("Remove it"); settle(1200); see("Removed")
        check(server.savedProfiles?.contains("\"noSpin\":true") == true && "noFranchises\":true" !in server.savedProfiles!!) { "${server.savedProfiles}" }
        tap("Franchises"); tap("Remove it"); settle(1200); check("\"noFranchises\":true" in server.savedProfiles!!) { "${server.savedProfiles}" }
    }

    /** A pretend Chromecast: the living room's, with two sound tracks and subtitles. */
    private class FakeCast : com.walkerflix.app.data.CastLink {
        override val found = kotlinx.coroutines.flow.MutableStateFlow<List<com.walkerflix.app.data.CastTo>>(emptyList())
        override val connected = kotlinx.coroutines.flow.MutableStateFlow<String?>(null)
        override var onChange: () -> Unit = {}
        override var small = false
        var awake = 0; var looking = false; var refuse = 0; var now: com.walkerflix.app.data.CastStatus? = null
        val loads = mutableListOf<com.walkerflix.app.data.CastFilm>(); val picks = mutableListOf<List<Long>>()
        private fun list(on: List<Long>) = listOf(com.walkerflix.app.data.CastTrack(1, true, "jpn", "jpn", 1L in on), com.walkerflix.app.data.CastTrack(2, true, "eng", "eng", 2L in on), com.walkerflix.app.data.CastTrack(3, false, "eng", "eng", 3L in on))
        override fun wake() { awake++ }
        override fun look(on: Boolean) { looking = on; if (on) found.value = listOf(com.walkerflix.app.data.CastTo("a", "Living Room"), com.walkerflix.app.data.CastTo("b", "Bedroom")) }
        override fun connect(to: com.walkerflix.app.data.CastTo): Boolean { connected.value = to.name; return true }
        override fun load(film: com.walkerflix.app.data.CastFilm, onResult: (Boolean) -> Unit) {
            loads += film
            if (refuse > 0) { refuse--; return onResult(false) }
            now = com.walkerflix.app.data.CastStatus(film.address, "playing", null, film.at, 2700.0, list(listOf(1))); onResult(true); onChange()
        }
        fun change(f: (com.walkerflix.app.data.CastStatus) -> com.walkerflix.app.data.CastStatus) { now = now?.let(f); onChange() }
        override fun status() = now
        override fun play() = change { it.copy(state = "playing") }
        override fun pause() = change { it.copy(state = "paused") }
        override fun seek(to: Double) = change { it.copy(position = to) }
        override fun tracks(ids: List<Long>) { picks += ids; change { it.copy(tracks = list(ids)) } }
        override fun disconnect() { now = null; connected.value = null }
    }
    private fun casting(before: (Context) -> Unit = {}): FakeCast = FakeCast().also { c ->
        val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>(); before(app)
        com.walkerflix.app.data.Casting.link = { c }; app.state = com.walkerflix.app.data.AppState(app); com.walkerflix.app.data.Casting.link = ::googleCast
    }
    private val castNow get() = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state.casting.state.value

    /** Beside Resume, for a film, a show and an episode: played from the beginning. */
    @Test fun startOver() {
        open(if (BuildConfig.TV) TV else "w360dp-h800dp-xhdpi"); val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        fun go(s: com.walkerflix.app.ui.Screen) { app.external.value = s; settle(2500) }
        /** Where the player says it is, as it opens. */
        fun at(label: String): Double {
            server.nowReports.clear(); tap(label); repeat(20) { if (server.nowReports.isEmpty()) settle(500) }
            val told = server.nowReports.toList().first(); back(); settle(800)
            return Regex("\"position\":([\\d.]+)").find(told)!!.groupValues[1].toDouble()
        }
        val film = com.walkerflix.app.ui.Screen.Detail("movie", 3); go(film); see("Resume"); shot("startover-film")
        check(at("Start over") < 60) { server.nowReports.toList() }
        go(com.walkerflix.app.ui.Screen.Detail("movie", 5)); check(!found("Start over")) { "offered for one that's finished" }
        fun half() { app.watch.setProgress(com.walkerflix.app.data.Progress(tmdbId = 2, type = "tv", title = "x", season = 1, episode = 5, position = 900.0, duration = 2700.0)); settle(500) }
        half(); go(com.walkerflix.app.ui.Screen.Detail("tv", 2)); shot("startover-show"); check(at("Start over") < 60) { server.nowReports.toList() }
        half(); go(com.walkerflix.app.ui.Screen.Episode(2, 1, 5)); see("Resume"); shot("startover-episode"); check(at("Resume") > 800) { server.nowReports.toList() }
        half(); go(com.walkerflix.app.ui.Screen.Episode(2, 1, 5)); check(at("Start over") < 60) { server.nowReports.toList() }
    }

    /** Every score with its mark, the age rating and what it means, and the reviews. None of it leads out of a kids profile. */
    @Test fun scoresAndReviews() {
        val tv = BuildConfig.TV; open(if (tv) TV else "w360dp-h800dp-xhdpi"); val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        fun go(s: com.walkerflix.app.ui.Screen) { app.external.value = s; settle(2500) }
        fun marked(s: String) = ui.onAllNodesWithContentDescription(s).fetchSemanticsNodes().isNotEmpty()
        listOf("tv" to 2, "movie" to 3).forEach { (type, id) ->
            go(com.walkerflix.app.ui.Screen.Detail(type, id)); shot("scores-$type")
            listOf("IMDb 8.1", "Rotten Tomatoes critics 91%", "Rotten Tomatoes audience 88%", "Metacritic 74").forEach { check(marked(it)) { "$type: no $it" } }
        }
        ui.onAllNodesWithContentDescription("Rated PG-13").onFirst().performClick(); settle(1200); see("under 13"); see("Common Sense Media"); shot("scores-age"); check(marked("QR code") == tv); tap("Close")
        if (tv) { go(com.walkerflix.app.ui.Screen.Detail("movie", 3)); key(Key.DirectionUp); shot("scores-up") }
        // Down to the reviews the way a person gets there.
        fun here() = if (tv) focusOn("jamie") else ui.onAllNodesWithText("Lovely. Short and sweet.").let { n -> n.fetchSemanticsNodes().isNotEmpty() && runCatching { n.onFirst().assertIsDisplayed() }.isSuccess }
        repeat(10) { if (!here()) { if (tv) key(Key.DirectionDown) else ui.onAllNodes(isRoot())[0].performTouchInput { swipeUp(height * 0.7f, height * 0.35f, 400) }; settle(600) } }
        check(here()) { "never got to the reviews" }; shot("scores-reviews")
        if (tv) key(Key.DirectionCenter) else ui.onAllNodes(hasText("It goes on", substring = true)).onFirst().performClick()
        settle(1000); see("Close")
        // A remote steps down through a long one.
        if (tv) { menuKey(Key.DirectionDown, 2); shot("scores-reading"); menuKey(Key.DirectionDown, 4) }
        if (tv) check(ui.onAllNodes(isFocused() and hasAnyDescendant(hasText("And that is the end."))).fetchSemanticsNodes().isNotEmpty() || ui.onAllNodes(isFocused() and hasText("And that is the end.")).fetchSemanticsNodes().isNotEmpty() || focusOn("Close")) { "the remote can’t get down a long review" }
        shot("scores-review"); back(); settle(); check(!found("Close"))
        check(server.requests.none { "/omdb" in it })
    }
    /** TV: past a row and back up is on whoever you were on, or the first if you never went along it, not whoever is nearest. */
    @Test fun backUpToARow() {
        if (!BuildConfig.TV) return
        open(TV); val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        /** Whose picture has the focus: the name right under it. */
        fun on(): String {
            val f = ui.onAllNodes(isFocused()).fetchSemanticsNodes().firstOrNull()?.boundsInRoot ?: return "nothing"
            return (1..9).map { "Actor $it" }.plus("Dana Director").firstOrNull { n -> ui.onAllNodesWithText(n).fetchSemanticsNodes().any { it.boundsInRoot.let { b -> kotlin.math.abs(b.left - f.left) < 30 && b.top - f.bottom in -20f..40f } } } ?: "no one"
        }
        val said = StringBuilder()
        listOf(0, 1, 2, 7).forEach { along -> listOf(1, 2, 3).forEach { past ->
            app.external.value = com.walkerflix.app.ui.Screen.Detail("movie", 3); settle(2500)
            repeat(8) { if (on() == "no one" || on() == "nothing") { key(Key.DirectionDown); settle(300) } }
            if (along > 0) { key(Key.DirectionRight, along); settle(300) }
            val was = on(); key(Key.DirectionDown, past); settle(500); val below = on(); key(Key.DirectionUp, past); settle(500)
            if (was != on() || was == below || was == "no one") said.append("along $along past $past: $was, $below, ${on()}\n")
            if (past == 1 && along < 2) shot("backup-$along")
            back(); settle(500)
        } }
        check(said.isEmpty()) { said }
    }
    @Test fun scoresForKids() {
        server.kidsLevel = "teens"; open(if (BuildConfig.TV) TV else "w360dp-h800dp-xhdpi"); val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        app.external.value = com.walkerflix.app.ui.Screen.Detail("movie", 3); settle(2500)
        ui.onAllNodesWithContentDescription("Rated PG-13").onFirst().performClick(); settle(800); check(!found("Common Sense Media")) { "a way out to the web" }
        check(server.requests.none { "/reviews" in it }) { "asked for reviews" }
    }

    /** From the player to the living room, the remote, the next episode by itself, and stopping. */
    @Test fun castFromPlayer() {
        if (BuildConfig.TV) { open(TV); check(!ApplicationProvider.getApplicationContext<WalkerFlixApp>().state.casting.possible); return }
        val c = casting(); open("w400dp-h880dp-xhdpi"); val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        check(c.awake == 0) { "looked for Chromecasts before anything was playing" }
        app.external.value = com.walkerflix.app.ui.Screen.Player(PlayRequest("tv", 1, "Boat Show", season = 1, episode = 1, startAt = 900.0)); settle(2500)
        check(c.looking); if (!found("Cast to a TV")) { ui.onAllNodes(isRoot())[0].performTouchInput { click(center) }; settle(700) }; shot("cast-button")
        tap("Cast to a TV"); see("Bedroom"); shot("cast-which"); tap("Living Room"); settle(2500)
        check(!found("Pause") || found("On Living Room")); see("On Living Room"); shot("cast-bar"); check(!c.looking) { "still looking" }
        val l = c.loads.single(); check(l.address == server.web.url("/api/cast/tok1/master.m3u8").toString()) { l.address }; check(l.at in 880.0..960.0) { "${l.at}" }; check(l.film.season == 1 && l.film.episode == 1)
        check("Some.Title.mkv" in server.casts.single()) { server.casts.single() }; check(c.picks.last() == listOf(2L, 3L)) { "sound and subtitles: ${c.picks}" }
        tap("On Living Room"); see("Stop casting"); see("Next episode"); shot("cast-remote")
        tap("Subtitles"); tap("Off"); check(c.picks.last() == listOf(2L)) { "${c.picks}" }; check(app.player.value.value.subs == "off")
        val at = castNow.position; tap("Forward 30 seconds"); check(castNow.position - at in 29.0..32.0) { "${castNow.position}" }
        ui.onAllNodesWithContentDescription("Pause").onLast().performClick(); settle(); check(castNow.state == "paused"); ui.onAllNodesWithContentDescription("Play").onLast().performClick(); settle(); check(castNow.state == "playing")
        tap("Close"); c.change { it.copy(position = 1500.0) }; check(server.starts.size == 1)
        // With the phone locked it's this that keeps going, with the same buttons.
        check(generateSequence { shadowOf(app.context as android.app.Application).nextStartedService }.any { it.component?.className == CastService::class.java.name })
        val service = org.robolectric.Robolectric.buildService(CastService::class.java, android.content.Intent()).create().startCommand(0, 1); settle(500)
        fun note() = shadowOf(service.get()).lastForegroundNotification
        check(note().extras.getString("android.title") == "Boat Show · S1 E1" && note().extras.getString("android.text") == "On Living Room") { "${note().extras}" }; check(note().actions.map { it.title } == listOf("Pause", "Stop casting"))
        service.get().onStartCommand(android.content.Intent().setAction(CastService.TOGGLE), 0, 2); settle(300); check(castNow.state == "paused"); service.get().onStartCommand(android.content.Intent().setAction(CastService.TOGGLE), 0, 3); settle(300)
        // The end of it: the next one starts there by itself.
        settle(1500); c.change { it.copy(state = "idle", ended = "finished") }; settle(4000)
        check(server.starts.size == 2 && c.loads.size == 2 && c.loads[1].film.episode == 2 && c.loads[1].at == 0.0) { "${server.starts.size} ${c.loads.map { it.film.episode }}" }
        check("tok1" in server.castsEnded); check(app.watch.state.value.progress["tv:1:1:1"]?.watched == true); see("S1 E2")
        // Connected, so whatever's played next goes there too.
        app.external.value = com.walkerflix.app.ui.Screen.Player(PlayRequest("movie", 3, "Another Film")); settle(4000); check(c.loads.size == 3 && c.loads[2].film.type == "movie") { "${c.loads.size}" }; check(!found("Skip intro")); see("Another Film")
        tap("On Living Room"); tap("Stop casting"); settle(1500); check(shadowOf(service.get()).isStoppedBySelf) { "service still running" }; service.destroy(); check(c.connected.value == null && castNow.request == null); check(server.castsEnded.size == 3) { "${server.castsEnded}" }; check(!found("On Living Room"))
    }
    /** The app was closed while casting: it's the remote again. And what happens when it can't be played. */
    @Test fun castAgain() {
        if (BuildConfig.TV) return
        val c = casting { it.getSharedPreferences("cast", 0).edit().putString("now", """{"token":"tok9","services":"default","profile":"default","film":{"tmdbId":1,"type":"tv","title":"Boat Show","season":1,"episode":1}}""").commit() }
        check(c.awake == 1); open("w1200dp-h800dp-xhdpi"); val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        c.now = com.walkerflix.app.data.CastStatus("http://x/api/cast/tok9/master.m3u8", "paused", null, 1234.0, 2700.0, emptyList()); c.connected.value = "Living Room"; settle(1500)
        see("Boat Show · S1 E1"); shot("cast-again-wide"); check(castNow.position == 1234.0 && c.loads.isEmpty())
        // Somebody else puts something on: theirs is left alone.
        c.now = c.now!!.copy(address = "http://other/film", state = "playing"); c.onChange(); settle(1500); check(castNow.request == null && c.connected.value != null)
        c.refuse = 9; app.casting.play(PlayRequest("movie", 3, "Another Film")); settle(3000); see("couldn’t play it"); shot("cast-failed"); tap("OK"); check(castNow.request == null && castNow.error == null)
        // Another profile picked meanwhile: nothing is saved for them.
        c.refuse = 0; app.casting.play(PlayRequest("movie", 4, "Third Film")); settle(3000); val other = app.profiles.value.first { it.id != "default" && it.pin == null }
        kotlinx.coroutines.runBlocking { app.switchTo(other) }; c.change { it.copy(position = 2000.0) }; app.casting.stop(); check(app.watch.state.value.progress["movie:4"]?.position != 2000.0)
    }

    /** A Nest Hub: 720p at once when it's known to be one, otherwise once 1080p has failed. */
    @Test fun castSmaller() {
        if (BuildConfig.TV) return
        val c = casting(); open("w400dp-h880dp-xhdpi"); val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        fun small() = server.casts.map { "\"small\":true" in it }
        c.connect(com.walkerflix.app.data.CastTo("k", "Kitchen")); c.refuse = 1; app.casting.play(PlayRequest("movie", 3, "Another Film")); settle(3500)
        check(small() == listOf(false, true)) { "${server.casts}" }; check(castNow.state == "playing" && castNow.error == null && c.loads.last().address.contains("tok2"))
        app.casting.play(PlayRequest("movie", 4, "Third Film")); settle(3000); check(small() == listOf(false, true, true)) { "asked for 1080p again: ${server.casts}" }
        app.casting.stop(); settle(500); c.connect(com.walkerflix.app.data.CastTo("l", "Lounge")); app.casting.play(PlayRequest("movie", 5, "Fourth Film")); settle(3000); check(!small().last())
        // Took it, then gave up before showing anything.
        c.change { it.copy(state = "idle", ended = "error") }; settle(3000); check(small().size == 5 && small().last() && castNow.state == "playing" && castNow.error == null) { "${server.casts} $castNow" }
        c.change { it.copy(state = "idle", ended = "error") }; settle(1500); check(small().size == 5); see("stopped playing it"); tap("OK")
        app.casting.stop(); settle(500); c.connect(com.walkerflix.app.data.CastTo("h", "Hub")); c.small = true; app.casting.play(PlayRequest("movie", 6, "Fifth Film")); settle(3000); check(small().size == 6 && small().last())
    }

    /** Hiding a title from a kids profile, and showing it again on Edit profile. */
    @Test fun hideFromKids() {
        val tv = BuildConfig.TV; open(if (tv) TV else "w400dp-h880dp-xhdpi"); val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        app.external.value = com.walkerflix.app.ui.Screen.Detail("movie", 1); settle(2000); tap(if (tv) "More" else "More options"); settle(600); see("They won’t see it anywhere"); shot("hide-more")
        tap("Hide from kids"); settle(800); see("Little kids"); tap("Little one"); settle(800); see("to show it again"); shot("hide-who"); check(server.hidFrom.keys == setOf("1")) { "${server.hidFrom}" }
        tap(if (tv) "Done" else "Cancel"); settle(500)
        if (tv) return
        app.external.value = com.walkerflix.app.ui.Screen.Who(true); settle(1500); tap("Little one"); settle(500); tap("Kids settings"); tap("Hidden titles"); settle(800); see(FakeServer.NAMES[1]); shot("hide-manage")
        tap(FakeServer.NAMES[1]); settle(800); see("Nothing."); check(server.hidFrom.isEmpty())
    }
    /** The kid's side: not in lists, and its page won't open. */
    @Test fun hiddenFromMe() {
        server.kidsLevel = "teens"; server.hidden = "movie:2"
        open(if (BuildConfig.TV) TV else "w400dp-h880dp-xhdpi"); settle(1500); val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        check(app.kids.hides("movie", 2) && !app.kids.hides("tv", 2)); check(!app.canHide) { "a kids profile can hide things" }
        val left = kotlinx.coroutines.runBlocking { app.kids.filter(listOf(2, 3).map { com.walkerflix.app.data.TmdbItem(it, mediaType = "movie") }, app.tmdb) }.map { it.id }; check(left == listOf(3)) { "$left" }
        app.external.value = com.walkerflix.app.ui.Screen.Detail("movie", 2); settle(2500); see("This isn’t available on a kids profile."); shot("hidden-no")
        app.external.value = com.walkerflix.app.ui.Screen.Detail("movie", 3); settle(2500); check(!found("This isn’t available on a kids profile.")); check(!found("Hide from kids"))
    }

    /** Home in the nav bar empties the search box, also from a title found with it. Back to it doesn't. */
    @Test fun homeClearsSearch() {
        assumeFalse(BuildConfig.TV); open("w400dp-h880dp-xhdpi"); settle(1500); val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        val gone = { ui.onAllNodesWithText("harbour").fetchSemanticsNodes().isEmpty() }
        fun type() { ui.onAllNodes(hasSetTextAction()).onFirst().performTextInput("harbour"); settle(1500); check(!gone()) }
        // The button in the bar, not the page's heading.
        fun home() { ui.onAllNodesWithContentDescription("Home").onLast().performClick(); settle() }
        type(); home(); check(gone()) { "still searching" }; shot("home-cleared")
        type(); app.external.value = com.walkerflix.app.ui.Screen.Detail("movie", 1); settle(1500); back(); settle(800); check(!gone()) { "Back lost the search" }
        app.external.value = com.walkerflix.app.ui.Screen.Detail("movie", 1); settle(1500); home(); settle(800); check(gone()) { "still searching after a title" }
    }

    /** Quality limits for this device only: kept here, not saved to the profile, and used by Play. */
    @Test fun limitsHere() {
        open(if (BuildConfig.TV) TV else "w400dp-h880dp-xhdpi"); settle(1500); val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        app.external.value = com.walkerflix.app.ui.Screen.Settings("playback"); settle(1500); val profile = app.player.value.value.maxMbps
        tap("Use these limits on"); shot("limits-where"); tap("This device only"); see("This device only"); tap("Bitrate limit"); tap("5 Mbps (720p, mobile data)"); see("5 Mbps"); shot("limits-here")
        check(app.player.limits.maxMbps == 5 && app.player.value.value.maxMbps == profile) { "${app.player.limits} ${app.player.value.value}" }
        kotlinx.coroutines.runBlocking { app.player.load(app.profile.value!!.id) }; check(app.player.limits.maxMbps == 5) { "forgotten" }
        tap("Use these limits on"); tap("All your devices"); check(app.player.here.value == null && app.player.limits.maxMbps == profile)
        tap("Bitrate limit"); tap("20 Mbps (1080p Blu-ray encodes)"); check(app.player.value.value.maxMbps == 20)
    }

    /** A kids profile has no Settings: its limits for this device are on Edit profile. */
    @Test fun kidsLimitsHere() {
        open(if (BuildConfig.TV) TV else "w400dp-h880dp-xhdpi"); val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        app.external.value = com.walkerflix.app.ui.Screen.Who(true); settle(1500); if (BuildConfig.TV) { key(Key.DirectionRight, 2); key(Key.DirectionCenter) } else tap("Little one")
        settle(500); shot("kidlimits-edit"); tap("Quality on this device"); see("Little one on this device"); tap("Highest resolution"); tap("720p"); see("720p"); tap("Bitrate limit"); shot("kidlimits-rate"); tap("5 Mbps (720p, mobile data)"); see("5 Mbps"); shot("kidlimits")
        check(app.player.hereFor("p3") == com.walkerflix.app.data.HereLimits(720, 5) && app.player.here.value == null) { "${app.player.hereFor("p3")} ${app.player.here.value}" }
        kotlinx.coroutines.runBlocking { app.player.load("p3") }; check(app.player.limits.maxHeight == 720 && app.player.limits.maxMbps == 5) { "not used" }
        tap("Bitrate limit"); tap("Same as their other devices"); check(app.player.hereFor("p3") == com.walkerflix.app.data.HereLimits(720, null))
    }

    /** Other limits on mobile data: Play goes by them there only, and what it picks for them isn't carried on with on Wi-Fi. */
    @Test fun mobileDataLimits() {
        assumeFalse(BuildConfig.TV); onWifi(true); open("w400dp-h880dp-xhdpi"); settle(1500); val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        app.external.value = com.walkerflix.app.ui.Screen.Settings("playback"); settle(1500)
        check(ui.onAllNodesWithText("Same as Wi-Fi").fetchSemanticsNodes().size == 2)
        tap("Resolution on mobile data"); tap("720p"); see("720p"); tap("Bitrate on mobile data"); shot("mobile-rate"); tap("5 Mbps (720p, mobile data)"); see("5 Mbps"); shot("mobile-limits")
        check(app.player.value.value.let { it.cellHeight == 720 && it.cellMbps == 5 && it.maxMbps == 0 }) { "${app.player.value.value}" }
        val big = com.walkerflix.app.data.Release("indexer1", "x", "Film.2160p.REMUX", 60_000_000_000, "l"); val got = big.copy(title = "Film.720p")
        fun asked(r: com.walkerflix.app.data.PlayRequest): String { server.starts.clear(); kotlinx.coroutines.runBlocking { runCatching { app.find(r) } }; return server.starts.last() }
        val film = com.walkerflix.app.data.PlayRequest("movie", 1, "Film", release = big)
        asked(film).let { check("\"fit\":false" in it && "maxMbps" !in it && "2160p" in it) { it } }; check(app.toKeep(film, got) == got)
        onWifi(false); asked(film).let { check("\"fit\":true" in it && "\"maxMbps\":5" in it) { it } }
        check(app.toKeep(film, got) == big) { "lost the good one" }
        val small = app.toKeep(film.copy(release = null), got); check(small?.small == true) { "$small" }; check("720p" in asked(film.copy(release = small))) { "not carried on with" }
        onWifi(true); check("Film.720p" !in asked(film.copy(release = small))) { "carried on with the small one on Wi-Fi" }
        tap("Use these limits on"); tap("This device only"); check(app.player.here.value == com.walkerflix.app.data.HereLimits(0, 0, 720, 5)) { "${app.player.here.value}" }
    }

    /** Settings > App Updates, from a made-up GitHub, as far as handing it to Android. */
    @Test fun appUpdates() {
        val github = okhttp3.mockwebserver.MockWebServer(); val apk = ByteArray(300_000) { (it % 251).toByte() }; var bytes = apk; var tag = "v9.1.0"
        val sum = java.security.MessageDigest.getInstance("SHA-256").digest(apk).joinToString("") { "%02x".format(it) }
        github.dispatcher = object : okhttp3.mockwebserver.Dispatcher() { override fun dispatch(request: okhttp3.mockwebserver.RecordedRequest): okhttp3.mockwebserver.MockResponse {
            check(request.getHeader("Authorization") == null) { "sent our sign-in to GitHub" }
            return if (request.path == "/latest") okhttp3.mockwebserver.MockResponse().setBody("""{"tag_name":"$tag","body":"## New\n- **Mobile data** limits\n- [Docs](https://x.y)","assets":[${listOf("Phone", "TV").joinToString(",") { """{"name":"WalkerFlix-$it.apk","size":${apk.size},"digest":"sha256:$sum","browser_download_url":"${github.url("/get-$it")}"}""" }}]}""")
            else okhttp3.mockwebserver.MockResponse().setBody(okio.Buffer().write(bytes)) } }
        github.start(); val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state; app.updates.source = github.url("/latest").toString()
        val pm = ApplicationProvider.getApplicationContext<Context>().packageManager; shadowOf(pm).setCanRequestPackageInstalls(true)
        try {
            open(if (BuildConfig.TV) TV else "w400dp-h880dp-xhdpi"); app.external.value = com.walkerflix.app.ui.Screen.Settings("updates"); settle(2000)
            see("Update to 9.1.0"); see("• Mobile data limits"); shot("updates")
            // Damaged on the way: not installed.
            bytes = apk.copyOf().also { it[5] = 99 }; tap("Update to 9.1.0"); see("The download was damaged. Try again."); check(pm.packageInstaller.mySessions.isEmpty()); shot("updates-damaged")
            bytes = apk; tap("Try again"); see("WalkerFlix closes to update."); shot("updates-asking")
            check(pm.packageInstaller.mySessions.single().appPackageName == app.context.packageName); check(github.takeRequest().path == "/latest")
            app.updates.answered("Android couldn’t install the update."); see("Android couldn’t install the update.")
            app.external.value = com.walkerflix.app.ui.Screen.Section("settings"); settle(1500); scrollTo("New update available: 9.1.0"); shot("updates-row")
            tag = "v" + BuildConfig.VERSION_NAME; kotlinx.coroutines.runBlocking { check(app.updates.check() == null) }
        } finally { github.shutdown() }
    }
    /** Settings > Notifications on a phone: on from now, shown by the hourly look, and pressed. */
    @Test fun notifications() {
        assumeFalse(BuildConfig.TV); val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>(); shadowOf(app).grantPermissions(android.Manifest.permission.POST_NOTIFICATIONS)
        val notes = shadowOf(app.getSystemService(android.app.NotificationManager::class.java)); val jobs = app.getSystemService(android.app.job.JobScheduler::class.java)
        open("w400dp-h880dp-xhdpi"); val st = app.state; fun look() = kotlinx.coroutines.runBlocking { check(st.notices.look()) }
        look(); check(server.noticeAsks.isEmpty()) { "asked while off" }
        st.external.value = com.walkerflix.app.ui.Screen.Settings("notices"); settle(1500); see("New seasons"); tap("Notifications on this device"); see("Send a test"); shot("notices")
        check(server.noticeAsks.single().endsWith("/new")) { server.noticeAsks }; check(jobs.allPendingJobs.single { it.id == com.walkerflix.app.data.Notices.JOB }.let { it.isPeriodic && it.isPersisted })
        tap("Cinema releases"); check("\"cinema\":false" in server.noticePrefs.values.single().toString()) { server.noticePrefs }
        tap("Send a test"); check(notes.size() == 1); notes.allNotifications.clear()
        server.newNotices = """{"last":9,"notices":[{"id":8,"at":1,"kind":"seasons","title":"Harbour Lights","body":"Season 2 has started","type":"tv","tmdbId":200,"season":2,"poster":"/a.jpg"},{"id":9,"at":1,"kind":"home","title":"Some Film","body":"Out now to watch at home","type":"movie","tmdbId":4}]}"""
        look(); check(server.noticeAsks.last().endsWith("after=7")) { server.noticeAsks }; val n = notes.getNotification("tv:200", 2)!!
        check(shadowOf(n).contentTitle == "Harbour Lights" && shadowOf(n).contentText == "Season 2 has started"); check(notes.getNotification("movie:4", 2) != null)
        look(); check(server.noticeAsks.last().endsWith("after=9")) { server.noticeAsks }
        // On for two profiles: whose list it's from, and one for both when it's on both.
        val two = st.profiles.value.first { it.id != "default" }.id; fun text(tag: String) = shadowOf(notes.getNotification(tag, 2)!!).contentText.toString()
        kotlinx.coroutines.runBlocking { st.notices.turnOn(two, com.walkerflix.app.data.NoticePrefs()) }; notes.allNotifications.clear()
        val harbour = """{"id":10,"at":1,"kind":"episodes","title":"Harbour Lights","body":"New episode: S2 E2","type":"tv","tmdbId":200}"""
        server.noticesFor["default"] = """{"last":10,"name":"Alex","notices":[$harbour]}"""; server.noticesFor[two] = """{"last":12,"name":"Sam","notices":[$harbour,{"id":12,"at":1,"kind":"home","title":"Some Film","body":"Out now to watch at home","type":"movie","tmdbId":4}]}"""
        look(); check(text("tv:200") in listOf("Alex and Sam · New episode: S2 E2", "Sam and Alex · New episode: S2 E2")) { text("tv:200") }; check(text("movie:4") == "Sam · Out now to watch at home") { text("movie:4") }
        kotlinx.coroutines.runBlocking { st.notices.turnOff(two) }; server.noticeAsks.removeIf { it == "stop" }; look(); check(text("tv:200") == "New episode: S2 E2") { text("tv:200") }; val asked = server.noticeAsks.size
        // Pressed: its page, at that season's episodes.
        scenario!!.onActivity { a -> org.robolectric.util.ReflectionHelpers.callInstanceMethod<Unit>(a, "onNewIntent", org.robolectric.util.ReflectionHelpers.ClassParameter.from(android.content.Intent::class.java, shadowOf(n.contentIntent).savedIntent)) }
        settle(2000); check(server.noticeAsks.size == asked); shot("notices-opened"); tap("1. Episode name 1"); settle(1500); see("Season 2"); check(!found("Season 1")) { "another season" }; shot("notices-episode"); back(); back(); see("Notifications on this device")
        tap("Notifications on this device"); check(server.noticeAsks.last() == "stop" && jobs.allPendingJobs.none { it.id == com.walkerflix.app.data.Notices.JOB }) { server.noticeAsks }
    }
    @Test fun newerVersions() {
        fun n(a: String, b: String) = com.walkerflix.app.data.isNewer(a, b)
        check(n("v0.3.80", "0.3.79") && n("0.4", "0.3.79") && n("v0.3.100", "0.3.99") && !n("v0.3.79", "0.3.79") && !n("v0.3.9", "0.3.79") && !n("nightly", "0.3.79"))
    }

    /** Everything on a kids profile's list, on Edit profile. */
    @Test fun allowTheirList() {
        open(if (BuildConfig.TV) TV else "w400dp-h880dp-xhdpi")
        ApplicationProvider.getApplicationContext<WalkerFlixApp>().state.external.value = com.walkerflix.app.ui.Screen.Who(true); settle(1500)
        if (BuildConfig.TV) { key(Key.DirectionRight, 2); key(Key.DirectionCenter) } else tap("Little one") // on a TV the picture is the button
        settle(500); tap("Kids settings"); tap("Allow everything on their list"); settle(600); see("Their rating stays the same for everything else."); shot("allow-ask"); check(server.allowedAll == null)
        tap("Allow it all"); settle(1000); see("all 12 titles"); shot("allow-done"); check(server.allowedAll == "p3") { "${server.allowedAll}" }
        tap("OK"); settle(500); see("Allow everything on their list")
    }

    /** Rated above them, but a grown-up let them have one: found, and it opens. The rest stay out of search. */
    @Test fun letThrough() {
        server.kidsLevel = "little"; server.lets = "movie:2"
        open(if (BuildConfig.TV) TV else "w400dp-h880dp-xhdpi"); settle(1500); val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        val left = kotlinx.coroutines.runBlocking { app.kids.filter(listOf(2, 3).map { com.walkerflix.app.data.TmdbItem(it, mediaType = "movie") }, app.tmdb) }.map { it.id }; check(left == listOf(2)) { "$left" }
        val found = kotlinx.coroutines.runBlocking { app.tmdb.search("a") }; check(found.all { it.typeOr("movie") == "movie" && it.id == 2 }) { "${found.map { it.id }}" }
        // People too: one known for the film let through, not the one known for the other.
        val who = kotlinx.coroutines.runBlocking { app.tmdb.searchAll("robin") }.people.map { it.name }; check(who == listOf("Robin Vale")) { "$who" }
        app.external.value = com.walkerflix.app.ui.Screen.Detail("movie", 2); settle(2500); check(!found("This isn’t available on a kids profile.")); shot("let-through")
        app.external.value = com.walkerflix.app.ui.Screen.Detail("movie", 3); settle(2500); see("This isn’t available on a kids profile.")
    }

    /** On the menu that's open. */

    @Test fun keepOnServer() {
        val tv = BuildConfig.TV; server.keepOn = true
        open(if (tv) "w960dp-h540dp-land-xhdpi" else "w400dp-h860dp-port-xxhdpi")
        val state = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        state.external.value = com.walkerflix.app.ui.Screen.Detail("tv", 200); settle(2000); see("Choose release"); see("TV-14"); shot("keep-off"); check(!found("Keep on server"))
        // On TV, More is the last of the row and Keep the first thing in it.
        if (tv) { key(Key.DirectionRight, 4); focusedOn("More"); key(Key.DirectionCenter); see("Keep on server"); shot("more"); menuKey(Key.DirectionCenter) } else { tap("More options"); see("Keep on server"); shot("more"); tap("Keep on server") }
        settle(700); see("Keep Season 1"); see("Keep the whole show"); shot("keep-menu")
        if (tv) menuKey(Key.DirectionCenter) else tap("Keep Season 1")
        settle(1200); check(server.keeps.any { it.startsWith("PUT tv:200") && "\"seasons\":[1]" in it && "Night Shift" in it }) { server.keeps.toString() }
        if (tv) key(Key.DirectionCenter) else tap("More options"); see("Kept on the server"); see("Saving S1 E3 · 42%"); see("2 of 5 episodes saved on the server"); check(ui.onAllNodesWithContentDescription("On the server").fetchSemanticsNodes().isNotEmpty()); shot("keep-on")
        if (tv) menuKey(Key.DirectionCenter) else tap("Kept on the server")
        settle(700); see("Stop keeping Season 1"); if (tv) menuKey(Key.DirectionUp, 1).also { menuKey(Key.DirectionDown, 6) } else tap("Stop keeping the show")
        if (tv) menuKey(Key.DirectionCenter); settle(700); see("Leave the files on the drive"); shot("keep-stop")
        if (!tv) { tap("Delete the files too"); settle(900); check(server.keeps.last().startsWith("DELETE tv:200?files=1")) { server.keeps.toString() }; tap("More options"); see("Keep on server"); tap("Cancel") }
        server.kept = true; state.external.value = com.walkerflix.app.ui.Screen.Settings("kept"); settle(1500); see("82.9 GB free of 1.7 TB"); see("Harbour Lights"); see("25.0 GB kept here"); shot("kept-page")
        // A show opens into its seasons, and a season into its episodes.
        if (tv) key(Key.DirectionCenter) else tap("Harbour Lights"); settle(600); see("Season 1"); see("3 of 3 saved · 5.9 GB"); see("1 of 3 saved · 2.1 GB · 1 still to come"); check(!found("1. Episode name 1"))
        if (tv) { key(Key.DirectionDown); key(Key.DirectionDown); key(Key.DirectionCenter) } else { tap("Season 1"); see("3. Episode name 3"); tap("Season 1"); check(!found("3. Episode name 3")); tap("Season 2") }
        settle(600); see("2. Fog"); see("Saving it · 42%"); see("Missing pieces. Choose another."); see("Saves when it comes out"); shot("kept-open")
        // Letting go of one season, with its files.
        if (tv) { ui.onNode(isFocused()).performSemanticsAction(androidx.compose.ui.semantics.SemanticsActions.OnLongClick) } else ui.onAllNodesWithContentDescription("Options for Harbour Lights Season 2").onFirst().performClick()
        settle(700); see("Choose a release for Season 2"); shot("kept-season-menu")
        if (!tv) { tap("Stop keeping Season 2"); settle(600); see("Stop keeping Harbour Lights Season 2?"); tap("Delete the files too"); settle(900); check(server.keeps.last().startsWith("DELETE tv:200?files=1&season=2 ")) { server.keeps.last() }; tap("Movies"); settle(400); check(!found("Harbour Lights")); see("Saving it · 64%"); shot("kept-movies") }
    }

    @Test fun usersPage() {
        val tv = BuildConfig.TV
        open(if (tv) "w960dp-h540dp-land-xhdpi" else "w400dp-h860dp-port-xxhdpi"); ApplicationProvider.getApplicationContext<WalkerFlixApp>().state.external.value = com.walkerflix.app.ui.Screen.Settings("users"); settle(1500)
        see("Uses your services · 1080p · 15 Mbps"); shot("users")
        if (tv) { key(Key.DirectionUp); key(Key.DirectionCenter) } else tap("guest")
        settle(800); see("Use my services"); shot("users-edit"); check(server.userCalls.isEmpty())
        if (tv) { key(Key.DirectionDown); key(Key.DirectionCenter) } else tap("Can reach my home network")
        settle(800); check(server.userCalls.last().contains("\"home\":true")) { server.userCalls.toString() }
        if (tv) { key(Key.DirectionDown); key(Key.DirectionCenter) } else tap("Highest quality")
        settle(600); see("480p"); if (tv) { menuKey(Key.DirectionDown, 2); menuKey(Key.DirectionCenter) } else tap("720p"); settle(800); see("720p")
        check("\"maxHeight\":720" in server.userCalls.last() && "\"maxMbps\":15" in server.userCalls.last()) { server.userCalls.toString() }
        back(); settle(800); see("Add account")
        if (!tv) { tap("Add account"); settle(500); see("make their own profiles"); shot("users-add") }
    }

    /** The other periods are fetched after the one showing. */
    private fun asked(what: String) = server.stats.toList().takeLast(4).any { what in it }

    /** Adding a title to someone else's list from its page and from a card, and the admin's switch for it. */
    @Test fun othersLists() {
        val tv = BuildConfig.TV
        val app = { ApplicationProvider.getApplicationContext<WalkerFlixApp>().state }
        open(if (tv) "w960dp-h540dp-land-xhdpi" else "w344dp-h780dp-port-xhdpi")
        app().external.value = com.walkerflix.app.ui.Screen.Detail("movie", 1); settle(2000)
        check(ui.onAllNodesWithText("PG-13", substring = true).fetchSemanticsNodes().isNotEmpty()) { "no content rating" }; shot("others-page"); tap(if (tv) "More" else "More options"); settle(600); tap("Add to someone else’s list"); settle(800); see("Morgan"); see("Kids: Little kids"); shot("others-menu")
        tap("Morgan"); settle(800); see("On their list"); check(server.addedTo.toList() == listOf("u1|mor")) { "${server.addedTo}" }
        // Rated above them: asks first, and says no more about it once it's been agreed to.
        check(!server.addedOver); tap("Kids"); settle(1000); see("Add it for Kids anyway?"); see("G, TV-Y, TV-G"); shot("others-kids"); check("u1|kid" !in server.addedTo) { "went on a kids list without asking" }
        tap("Cancel"); settle(500); see("Morgan"); check("u1|kid" !in server.addedTo)
        tap("Kids"); settle(1000); tap("Add anyway"); settle(1000); check("u1|kid" in server.addedTo && server.addedOver); see("whose list?"); shot("others-kids-added")
        tap(if (tv) "Done" else "Cancel"); settle(500)
        // Holding My List offers it too, and doesn't also press the button.
        val was = app().watch.state.value.list.size
        if (tv) { key(Key.DirectionLeft, 6); key(Key.DirectionRight, 2) }
        val button = ui.onAllNodes((hasText("My List") or hasText("In My List")) and hasClickAction()).onFirst()
        if (tv) { focusedOn(if (found("In My List")) "In My List" else "My List"); button.performKeyInput { keyDown(Key.DirectionCenter); advanceEventTime(900) } } else button.performTouchInput { longClick() }
        settle(600); if (tv) menuKey(Key.DirectionUp, 1); see("Add to someone else’s list"); check(found("Remove from My List") || found("Add to My List")); shot("others-hold")
        check(app().watch.state.value.list.size == was) { "holding also pressed it" }
        tap("Add to someone else’s list"); settle(800); see("Morgan"); see("On their list"); tap(if (tv) "Done" else "Cancel"); settle(500)
        app().external.value = com.walkerflix.app.ui.Screen.Settings("lists"); settle(1500)
        see("Morgan"); tap("Morgan"); settle(600); check(server.adderOn); shot("others-setting")
    }

    @Test fun statsPage() {
        val tv = BuildConfig.TV
        if (tv) {
            open("w960dp-h540dp-land-xhdpi"); ApplicationProvider.getApplicationContext<WalkerFlixApp>().state.external.value = com.walkerflix.app.ui.Screen.Settings("stats"); settle(1500)
            see("Morgan"); key(Key.DirectionDown); key(Key.DirectionCenter); settle(600); check(server.viewerOn); shot("stats-access"); back(); settle(800)
            key(Key.DirectionLeft); settle(500); key(Key.DirectionDown, 4); shot("stats-rail"); key(Key.DirectionCenter); settle(1500); key(Key.DirectionRight); settle(500)
        } else {
            open("w344dp-h780dp-port-xhdpi"); tap("More"); see("InfiniDysk"); tap("Settings"); scrollTo("Admin"); tap("Admin"); settle(800); scrollTo("Who Can See Stats"); tap("Who Can See Stats")
            tap("Morgan"); settle(600); check(server.viewerOn); shot("stats-access"); back(); settle(); back(); settle()
            ui.onAllNodesWithContentDescription("Stats").onFirst().performClick(); settle(1500)
        }
        see("WATCHING NOW"); see("25m of 1h 30m"); see("42h 0m"); shot("stats")
        if (tv) { // Left from a row opens the menu, not the tabs above; Up still goes to them.
            focusedOn("Who"); key(Key.DirectionLeft); settle(500); focusedOn("Stats"); key(Key.DirectionRight); settle(500)
            fun upTo(what: String, k: Key) { var n = 0; while (!focusOn(what) && n++ < 8) key(k); focusedOn(what) }
            key(Key.DirectionUp, 4); upTo("7 days", Key.DirectionLeft); upTo("Who", Key.DirectionDown)
        }
        // Opening a card shows all its player says, asked for every few seconds.
        check(server.nowAsked == 0)
        if (tv) { key(Key.DirectionUp, 2); key(Key.DirectionCenter) } else ui.onNodeWithContentDescription("Playback details", useUnmergedTree = true).performTouchInput { click() }
        settle(1200); see("24.6 Mbit/s"); see("Paused · 25m of 1h 30m"); shot("stats-now")
        val asked = server.nowAsked; settle(4000); check(server.nowAsked > asked) { "keeps asking" }
        if (tv) { key(Key.DirectionDown); focusedOn("Open the show"); shot("stats-now-open"); key(Key.DirectionUp); key(Key.DirectionCenter) } else ui.onNodeWithContentDescription("Playback details", useUnmergedTree = true).performTouchInput { click() }
        settle(800); check(!found("24.6 Mbit/s")) { "closes again" }
        if (tv) key(Key.DirectionDown, 2)
        check(asked("days=30&who=&search=&tz=")) { server.stats.last() }
        check(server.device!!.startsWith(if (tv) "TV app - " else "Phone app - ")) { "${server.device}" }
        if (tv) {
            key(Key.DirectionDown); key(Key.DirectionCenter); settle(500); see("Yesterday"); shot("stats-days")
            for (k in listOf(Key.DirectionDown, Key.DirectionDown, Key.DirectionCenter)) { ui.onAllNodes(isRoot()).onLast().performKeyInput { pressKey(k) }; settle(400) }; settle(800)
            check(asked("day=${java.time.LocalDate.now().toEpochDay() - 1}&")) { server.stats.last() }
            repeat(17) { key(Key.DirectionDown) }; shot("stats-lower")
            repeat(32) { key(Key.DirectionDown) }; shot("stats-end"); see("Show more")
            key(Key.DirectionCenter); settle(800); check(server.stats.any { "before=" in it }) { "older history" }
        } else {
            tap("7 days"); settle(500); check(asked("days=7&"))
            tap("Who"); see("Everyone on this account"); see("Blake"); shot("stats-who"); ui.onAllNodesWithText("Robin").onLast().performClick(); settle(1500); check(asked("who=u1|1")) { server.stats.last() }
            tap("Who"); ui.onAllNodesWithText("All accounts").onLast().performClick(); settle(1200); scrollTo("USAGE BY ACCOUNT"); see("16 plays · 2 profiles watched"); see("0 plays · 0 profiles watched"); shot("stats-accounts")
            ui.onAllNodesWithText("alex").onLast().performClick(); settle(1200); check(asked("who=u1&")) { server.stats.last() }; see("alex (whole account)"); scrollTo("ALEX, BY PROFILE"); check(!found("USAGE BY ACCOUNT")); shot("stats-account")
            scrollTo("Search the history", up = true)
            tap("Day"); see("Yesterday"); shot("stats-days"); tap("Yesterday"); settle(800); check(asked("day=${java.time.LocalDate.now().toEpochDay() - 1}&")) { server.stats.last() }
            tap("30 days"); settle(800); check("day=" !in server.stats.last())
            ui.onRoot().performTouchInput { swipe(Offset(width * 0.8f, height * 0.7f), Offset(width * 0.2f, height * 0.7f), 200) }; settle(900); check(server.stats.any { "days=90" in it }); ui.onNodeWithText("90 days").assertExists(); shot("stats-swiped")
            ui.onRoot().performTouchInput { swipe(Offset(width * 0.2f, height * 0.7f), Offset(width * 0.8f, height * 0.7f), 200) }; settle(900); check(asked("days=30")) { server.stats.last() }
            ui.onNode(hasSetTextAction()).performTextInput("harbour li"); settle(2000); check(asked("search=harbour li") && asked("days=0")) { server.stats.last() }
            shot("stats-search"); ui.onNode(hasSetTextAction()).performTextClearance(); settle(2000); check(asked("search=&"))
            scrollTo("BY DAY OF THE WEEK"); shot("stats-charts"); scrollTo("HISTORY"); shot("stats-history")
            scrollTo("Show more"); tap("Show more"); settle(800); check(server.stats.any { "before=" in it })
        }
    }

    @Test fun autoPlaySettings() {
        assumeFalse(BuildConfig.TV)
        open("w700dp-h840dp-port-xhdpi")
        ui.onAllNodesWithContentDescription("Settings").onFirst().performClick(); settle(); tap("Playback & Quality")
        see("Auto-play next episode"); see("After 3 episodes"); shot("page-autoplay")
        scrollTo("Ask if you’re still watching"); tap("Ask if you’re still watching"); tap("After 5 episodes"); see("After 5 episodes")
        tap("Auto-play next episode"); check(ui.onAllNodesWithText("Countdown").fetchSemanticsNodes().isEmpty())
        val saved = server.playerPrefs["default"]!!
        check(saved["stillAfter"].toString() == "5" && saved["autoPlay"].toString() == "false") { "$saved" }
        check(saved["fitFps"].toString() == "false") { "$saved" }
        repeat(5) { ui.onAllNodes(isRoot())[0].performTouchInput { swipeUp(height * 0.7f, height * 0.35f, 400) }; settle(500) }; shot("page-framerate")
        tap("Match frame rate"); shot("page-framerate-on")
        tap("Size"); see("Extra small"); shot("sub-size"); tap("Extra small"); see("Extra small")
        check(server.playerPrefs["default"]!!["subSize"].toString() == "\"xsmall\"")
        check(server.playerPrefs["default"]!!["fitFps"].toString() == "true")
    }

    /** A big tablet on its side: search, filters and the count share a line, and search fills it. */
    @Test fun bigTablet() {
        assumeFalse(BuildConfig.TV)
        open("w1400dp-h875dp-land-mdpi")
        ui.onAllNodesWithText("Movies").onFirst().performClick(); settle(); see("Filters"); shot("bigtablet-movies")
        val search = ui.onNodeWithText("Search movies", useUnmergedTree = true).fetchSemanticsNode().boundsInRoot
        val filters = ui.onNodeWithText("Filters", useUnmergedTree = true).fetchSemanticsNode().boundsInRoot
        check(filters.top < search.bottom && filters.left > 1000) { "$search $filters" }
    }

    @Test fun resizing() {
        assumeFalse(BuildConfig.TV)
        open("w1180dp-h800dp-land-mdpi"); see("Continue Watching"); see("Settings"); shot("tablet-home")
        ui.onAllNodesWithText("InfiniDysk").onFirst().performClick(); settle(); see("Streaming now"); shot("tablet-infinidysk")
        ui.onAllNodesWithText("Movies").onFirst().performClick(); settle(); see("Filters"); shot("tablet-movies")
        ui.onAllNodesWithText("Home").onFirst().performClick(); settle()
        scrollTo("Popular")
        ui.onAllNodesWithText("Popular").onFirst().performClick(); settle(); see("Filters"); titles(); shot("tablet-category")
        tap("Filters"); see("GENRES"); shot("tablet-filters")
    }
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
@OptIn(ExperimentalTestApi::class)
class TvScreensTest : Screens() {
    /** The banner on Home has each title's content rating, and all of the line it's in. */
    @Test fun tvBannerRating() {
        assumeTrue(BuildConfig.TV)
        server.longGenres = true
        open(TV); see("Continue Watching"); settle(1500); see("PG-13  ·"); see("Sci-Fi & Fantasy"); check(cutWords().isEmpty()) { "${cutWords()}" }; shot("banner-movie")
        key(Key.DirectionRight); settle(1500); see("TV-14  ·"); shot("banner-show")
        ApplicationProvider.getApplicationContext<WalkerFlixApp>().state.external.value = com.walkerflix.app.ui.Screen.Episode(2, 1, 2); settle(2000); see("TV-MA"); see("IMDb 9.2"); check(cutWords().isEmpty()) { "${cutWords()}" }; shot("episode-tv")
    }

    @Test fun tvBrowse() {
        assumeTrue(BuildConfig.TV)
        open(TV); see("Continue Watching"); shot("home")
        key(Key.DirectionDown); settle(); shot("home-down")
        key(Key.DirectionDown, 3); settle(); shot("home-down4")
        key(Key.DirectionLeft, 2); settle(); shot("rail")
        key(Key.DirectionDown); key(Key.DirectionCenter); settle(); see("TV Shows in My List"); see("Filters"); shot("shows"); check(ui.onAllNodesWithText("Continue Watching").fetchSemanticsNodes().isEmpty())
    }

    /** The highlighted card's outline mustn't hide how far through you are. */
    @Test fun tvProgressUnderOutline() {
        assumeTrue(BuildConfig.TV)
        open(TV); see("Continue Watching"); settle(); focusedOn(FakeServer.NAMES[3]); shot("progress-focused")
        val card = ui.onNode(isFocused()).fetchSemanticsNode().boundsInRoot
        val bmp = android.graphics.BitmapFactory.decodeFile(File(System.getProperty("shots")!!, "tv-progress-focused.png").path)
        val brand = com.walkerflix.app.ui.C.brand.toArgb()
        // Highlighting tints the card a little.
        fun near(c: Int) = listOf(16, 8, 0).all { kotlin.math.abs((c shr it and 255) - (brand shr it and 255)) <= 30 }
        val blue = (card.left.toInt()..card.right.toInt()).maxOf { x -> (card.top.toInt()..card.bottom.toInt() + 40).count { y -> x < bmp.width && y < bmp.height && near(bmp.getPixel(x, y)) } }
        check(blue >= 6) { "only $blue px of blue showing" }
    }

    @Test fun tvQrSignIn() {
        assumeTrue(BuildConfig.TV)
        open(TV, signedIn = false); see("Enter your server’s address"); shot("qr-empty")
        ui.onAllNodes(hasSetTextAction())[0].performTextInput(server.web.url("/").toString().trimEnd('/')); settle(5000)
        see("ABCD-EFGH"); see("QR code"); shot("qr")
        server.approved = true; settle(9000); see("Who’s watching?"); check("/api/profiles" in server.trusted)
    }

    @Test fun tvReleased() {
        assumeTrue(BuildConfig.TV)
        server.unreleased = true
        open(TV); see("Continue Watching"); key(Key.DirectionLeft, 2); key(Key.DirectionDown, 2); key(Key.DirectionCenter); settle(1500); see("Movies in My List"); see("7"); shot("released")
        key(Key.DirectionUp); key(Key.DirectionRight); focusedOn("Released"); key(Key.DirectionCenter); settle(); see("8"); focusedOn("Released"); shot("released-off")
    }

    /** The whole thing with nothing but the remote. */
    @Test fun tvWheel() {
        assumeTrue(BuildConfig.TV)
        server.wheel("w1", "Film night", (1..7).toList())
        open(TV); see("Continue Watching"); settle()
        key(Key.DirectionLeft); key(Key.DirectionDown, 3); key(Key.DirectionCenter); settle(); see("Film night"); shot("spin")
        key(Key.DirectionCenter); settle(1500); focusedOn("Spin"); shot("spin-ready")
        key(Key.DirectionCenter); settle(400); shot("spin-spinning"); key(Key.DirectionCenter, 2); settle(6500); focusedOn("Open"); shot("spin-landed")
        key(Key.DirectionCenter); settle(1500); see("Choose release"); back(); settle(); focusedOn("Open")
        key(Key.DirectionRight, 2); focusedOn("Edit"); key(Key.DirectionCenter); settle(); see("On the wheel · 7"); focusedOn("Save"); shot("spin-edit")
        key(Key.DirectionDown, 4); settle(); shot("spin-edit-down"); key(Key.DirectionCenter); settle(400); see("On the wheel · 6"); shot("spin-edit-off")
        back(); see("Save this wheel?"); ui.onAllNodesWithText("Save").onLast().performClick(); settle(2000); shot("spin-saved"); focusedOn("Edit"); check("movie-7" in server.wheels["w1"]!!)
        back(); see("6 titles")
    }

    /** Franchises with the remote: in, down the chapters, another order, and Back to where you were. */
    @Test fun tvFranchises() {
        assumeTrue(BuildConfig.TV)
        server.alsoSeen = MARVEL_SEEN
        open(TV); see("Continue Watching"); settle()
        key(Key.DirectionLeft); key(Key.DirectionDown, 5); key(Key.DirectionCenter); settle(2000); see("Carry on"); focusedOn("Marvel Cinematic Universe"); shot("franchises")
        key(Key.DirectionDown); settle(); shot("franchises-down"); key(Key.DirectionUp); settle(); focusedOn("Marvel Cinematic Universe")
        key(Key.DirectionCenter); settle(2000); focusedOn("Resume"); see("Coming next"); shot("franchise")
        key(Key.DirectionDown); settle(); focusedOn("Release order"); shot("franchise-orders")
        key(Key.DirectionDown); settle(); focusedOn("1. Iron Man, watched"); shot("franchise-chapter")
        key(Key.DirectionDown); settle(); key(Key.DirectionRight, 2); settle(); shot("franchise-chapter2")
        ui.onAllNodes(isRoot())[0].performKeyInput { keyDown(Key.DirectionCenter); advanceEventTime(900); keyUp(Key.DirectionCenter) }; settle(); shot("franchise-menu"); see("Add to My List")
        key(Key.DirectionCenter); settle(2000); see("Choose release"); back(); settle(1500); shot("franchise-back")
        repeat(6) { key(Key.DirectionUp) }; key(Key.DirectionLeft); settle(); focusedOn("Resume"); shot("franchise-top"); key(Key.DirectionDown); key(Key.DirectionRight); settle(); focusedOn("Story order"); key(Key.DirectionCenter); settle(); focusedOn("Story order"); see("Before the Avengers"); shot("franchise-story")
        back(); settle(1500); focusedOn("Marvel Cinematic Universe")
    }

    @Test fun tvLetters() {
        assumeTrue(BuildConfig.TV)
        longList(); open(TV); see("Continue Watching"); settle()
        key(Key.DirectionLeft); key(Key.DirectionDown); key(Key.DirectionCenter); settle(); see("9 Lives"); focusedOn("9 Lives"); shot("letters")
        key(Key.DirectionRight, 7); focusedOn("B") // onto the letters, at the row we were on
        key(Key.DirectionDown, 11); settle(); focusedOn("M"); see("M-show 1"); shot("letters-m")
        key(Key.DirectionDown, 5); focusedOn("R") // A Quiet Town is under Q
        key(Key.DirectionLeft); settle(); focusedOn("R-show 1"); shot("letters-r")
        key(Key.DirectionDown); settle(); shot("letters-down"); key(Key.DirectionUp); settle(); focusedOn("R-show 1")
        key(Key.DirectionCenter); settle(1500); see("Choose release"); back(); settle(); focusedOn("R-show 1")
        // Sorting another way drops the letters and starts from the top.
        tap("A–Z"); see("Recently released"); check(ui.onAllNodesWithText("Z").fetchSemanticsNodes().isEmpty()); shot("letters-year")
        tap("Filters"); see("WATCHED"); shot("shows-filters")
    }

    /** Holding OK for real, not just telling the card it was held. */
    @Test fun tvHold() {
        assumeTrue(BuildConfig.TV)
        open(TV); see("Second Orbit"); key(Key.DirectionRight)
        focusedOn("Second Orbit")
        val home = ui.onAllNodes(isRoot())[0]
        home.performKeyInput { keyDown(Key.DirectionCenter); advanceEventTime(900) }; settle(600)
        see("Go to Season 2"); see("Resume".takeIf { found(it) } ?: "Play"); see("Choose release"); shot("hold")
        // The remote keeps repeating OK into the menu until it's let go: nothing in it may be pressed.
        val menu = ui.onAllNodes(isRoot()).fetchSemanticsNodes().map { (it.root as ViewRootForTest).view }.last()
        ui.runOnUiThread { val t = android.os.SystemClock.uptimeMillis(); for (r in 12..14) menu.dispatchKeyEvent(android.view.KeyEvent(t, t, 0, 23, r)); menu.dispatchKeyEvent(android.view.KeyEvent(t, t, 1, 23, 0)) }
        settle(600); see("Go to Season 2")
        home.performKeyInput { keyUp(Key.DirectionCenter) }; settle(300); see("Go to Season 2")
        tap("Go to Season 2"); settle(2000); see("1. Episode name 1"); focusedOn("Episode name 1"); shot("hold-season")
        back(); see("Continue Watching")
    }

    /** Holding an episode, on Home or on its show's page, can pick a release for that very episode. */
    @Test fun tvHoldChoose() {
        assumeTrue(BuildConfig.TV)
        open(TV); see("Second Orbit")
        fun hold() { ui.onNode(isFocused()).performSemanticsAction(androidx.compose.ui.semantics.SemanticsActions.OnLongClick); settle() }
        fun pick() { ui.onAllNodesWithText("Choose release").onLast().performClick(); settle(2000) }
        key(Key.DirectionRight); hold(); pick(); see("S2 E1"); shot("choose-episode"); back()
        key(Key.DirectionDown); hold(); see("Episode details"); pick(); see("S2 E7"); back()
        ApplicationProvider.getApplicationContext<WalkerFlixApp>().state.external.value = com.walkerflix.app.ui.Screen.Detail("tv", 4, 2, 3); settle(2500)
        focusedOn("Episode name 3"); hold(); see("Episode details"); pick(); see("S2 E3")
    }

    /** Play works down the list, says how it's going, and Choose release shows what failed. */
    @androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
    @Test fun keepsTrying() {
        open(if (BuildConfig.TV) TV else "w360dp-h780dp-port-xhdpi")
        val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        val film = PlayRequest("movie", 4, "Film", release = com.walkerflix.app.data.Release("indexer1", title = "Old.One", link = "x"), startAt = 900.0)
        server.playing = """{"step":"importing","attempt":4,"total":23,"title":"Some.Film.2024"}"""
        app.external.value = com.walkerflix.app.ui.Screen.Player(film); settle(1500)
        see("Trying the next one (4 of 23) - Some.Film.2024"); shot("trying")
        check(server.starts.last().let { "\"fallback\":true" in it && "\"retry\":false" in it }) { server.starts.last() }
        server.playing = """{"error":"Tried 23 releases and none worked:\\n20 × Missing pieces\\n3 × Password protected","done":true}"""
        settle(1500); see("20 × Missing pieces"); shot("none-worked")
        server.playing = null; tap("Try again"); settle(1500); check("\"retry\":true" in server.starts.last()) { server.starts.last() }
        // The simulator never gets as far as an error by itself, so break the player.
        fun find(v: android.view.View): androidx.media3.ui.PlayerView? = v as? androidx.media3.ui.PlayerView ?: (v as? android.view.ViewGroup)?.let { g -> (0 until g.childCount).firstNotNullOfOrNull { find(g.getChildAt(it)) } }
        fun gaveUp() {
            scenario!!.onActivity { a -> (find(a.window.decorView)!!.player as androidx.media3.exoplayer.ExoPlayer).createMessage { _, _ -> throw androidx.media3.exoplayer.ExoPlaybackException.createForUnexpected(RuntimeException("broken")) }.send() }
            see("Playback stopped")
        }
        gaveUp(); shot("stopped"); check(server.failed.isEmpty()) { "not the file's fault" }
        tap("Try another release"); settle(1500)
        check(server.failed.size == 1 && "Some.Title.2024" in server.failed.first()) { server.failed.toString() }
        check(server.starts.last().let { "Old.One" !in it && "\"release\"" !in it }) { server.starts.last() }
        gaveUp(); tap("Choose release"); see("Didn’t work 3d ago: Missing pieces"); see("Best for this device"); shot("releases-failed")
    }

    /** Search finds people too: above the titles when it's their name, and OK opens them. */
    @Test fun searchPeople() {
        open(if (BuildConfig.TV) TV else "w360dp-h780dp-port-xhdpi")
        if (BuildConfig.TV) {
            ApplicationProvider.getApplicationContext<WalkerFlixApp>().state.external.value = com.walkerflix.app.ui.Screen.Search("robin"); settle(3000)
            focusedOn("Robin Vale")
        } else { ui.onAllNodes(hasSetTextAction()).onFirst().performTextInput("robin"); settle(2500) }
        see("People"); see("Robin Marsh"); see("Movies & TV Shows"); check(!found("Robin Jim")) { "no photo, not their name" }; shot("search-people")
        fun top(s: String) = ui.onAllNodesWithText(s).fetchSemanticsNodes().first().boundsInRoot.top
        check(top("People") < top("Movies & TV Shows"))
        if (BuildConfig.TV) { key(Key.DirectionDown); check(ui.onAllNodes(isFocused() and hasContentDescription("Robin Vale")).fetchSemanticsNodes().isEmpty()); key(Key.DirectionUp); focusedOn("Robin Vale"); key(Key.DirectionCenter) } else tap("Robin Vale")
        settle(2000); see("Born somewhere, acted in things."); back(); see("Robin Marsh")
    }

    @Test fun tvSearch() {
        assumeTrue(BuildConfig.TV)
        open(TV); see("Continue Watching"); settle()
        key(Key.DirectionDown, 4) // well down Home
        key(Key.DirectionLeft); key(Key.DirectionUp); settle(400); shot("rail-search")
        key(Key.DirectionCenter); settle()
        ui.onNode(isFocused() and hasSetTextAction()).performTextInput("night"); settle(2500)
        see("Night Shift"); shot("search")
        back(); see("Top Picks for You"); shot("search-back") // back to the same place on Home
    }

    /** Continue Watching opens the title's page, resting on what you'd play; OK there plays it. */
    private fun playFirst(wait: Long) {
        key(Key.DirectionCenter); settle(2500); see("Choose release"); check(!found("Pause")) { "it shouldn't have played yet" }
        key(Key.DirectionCenter); settle(wait)
    }

    /** Everything to do with a page being cut off: words may run off the bottom only where the list fades out. */
    private fun cutWords(): List<String> {
        val h = ui.onAllNodes(isRoot())[0].fetchSemanticsNode().size.height
        return ui.onAllNodes(hasText("", substring = true), useUnmergedTree = true).fetchSemanticsNodes().filter { n -> val top = n.positionInRoot.y; val bottom = top + n.size.height; (top < h - 40 && bottom > h + 1) || (top < -1 && bottom > 6 && n.boundsInRoot.height > 0f) } // not what a list has scrolled out of sight
            .map { n -> "${n.config[androidx.compose.ui.semantics.SemanticsProperties.Text]} ${n.positionInRoot.y}+${n.size.height}" }
    }

    @Test fun tvContinueOpens() {
        assumeTrue(BuildConfig.TV)
        open(TV); see("Second Orbit"); check(cutWords().isEmpty()) { "Home: ${cutWords()}" }
        repeat(5) { key(Key.DirectionDown); settle(600); check(cutWords().isEmpty()) { "Home row $it: ${cutWords()}" } }; back()
        // An episode: the show's page, with its title, seasons and episodes all in view.
        key(Key.DirectionRight); focusedOn("Second Orbit"); key(Key.DirectionCenter); settle(3000)
        see("Season 2"); see("1. Episode name 1"); shot("continue-show"); focusedOn("Episode name 1")
        fun whole(text: String) = ui.onAllNodesWithText(text, substring = true, useUnmergedTree = true).fetchSemanticsNodes().any { it.positionInRoot.y >= 0 && it.positionInRoot.y + it.size.height <= 1080 }
        check(whole("Some Network") && whole("Choose release") && whole("1. Episode name 1")) { "not all on one screen" }
        // Up to the buttons and down again: the page doesn't move.
        val y = ui.onAllNodesWithText("Choose release", useUnmergedTree = true).fetchSemanticsNodes().first().positionInRoot.y
        key(Key.DirectionUp, 2); settle(); check(ui.onAllNodesWithText("Choose release", useUnmergedTree = true).fetchSemanticsNodes().first().positionInRoot.y == y)
        key(Key.DirectionDown, 3); settle(); shot("continue-cast"); check(found("Cast & Crew")); key(Key.DirectionUp); settle()
        check(ui.onAllNodesWithText("Choose release", useUnmergedTree = true).fetchSemanticsNodes().first().positionInRoot.y == y) { "should be back at the top" }; shot("continue-back")
        // Along the episodes: nothing but the cards moves.
        key(Key.DirectionRight, 2); check(ui.onAllNodesWithText("Choose release", useUnmergedTree = true).fetchSemanticsNodes().first().positionInRoot.y == y); key(Key.DirectionLeft, 2)
        // Play from there, and come back to the same episode.
        key(Key.DirectionCenter); settle(2500); check(!found("Choose release")); repeat(3) { if (!found("Choose release")) back() }; settle(); focusedOn("Episode name 1")
        back(); focusedOn("Second Orbit")
    }

    /** A description that's cut short opens in full; one that fits is skipped by the remote. */
    @Test fun tvWholeStory() {
        assumeTrue(BuildConfig.TV)
        fun lines() = ui.onAllNodesWithText("Heroes from three towns", substring = true, useUnmergedTree = true).fetchSemanticsNodes().size
        fun on(text: String) { ui.onNode(isFocused()).assert(hasAnyDescendant(hasText(text, substring = true)) or hasText(text, substring = true)) }
        open(TV); val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        for ((type, id) in listOf("tv" to LONG_SHOW, "movie" to IN_THEATRES)) {
            app.external.value = com.walkerflix.app.ui.Screen.Detail(type, id); settle(2500); shot("title-$type"); check(lines() == 1)
            key(Key.DirectionUp); settle(); shot("story-focus-$type"); on("Heroes from three towns")
            key(Key.DirectionCenter); settle(); see("Close"); shot("story-$type"); check(lines() == 2) { "not opened" }
            ui.onAllNodes(isRoot())[1].performKeyInput { pressKey(Key.DirectionCenter) }; settle(); check(!found("Close")); on("Heroes from three towns")
            key(Key.DirectionDown); settle(); on("Play")
        }
        app.external.value = com.walkerflix.app.ui.Screen.Detail("movie", 4); settle(2500); shot("title-short"); key(Key.DirectionUp); settle(); on("PG-13"); key(Key.DirectionDown); settle(); on("Play")
    }

    /** Continue Watching's wide cards have wide pictures: the one with the title on it if there is one. */
    @Test fun tvContinueArt() {
        assumeTrue(BuildConfig.TV)
        open(TV); see("Copper Creek"); settle(1000)
        check(pictures.any { it.endsWith("/w780/titled4.png") } && pictures.any { it.endsWith("/w780/b3.png") }) { "$pictures" }
    }

    /** An SVG logo is fetched as a PNG, and a title whose logo won't load has its name in words. */
    @Test fun tvLogos() {
        assumeTrue(BuildConfig.TV)
        fun go(id: Int) { ApplicationProvider.getApplicationContext<WalkerFlixApp>().state.external.value = com.walkerflix.app.ui.Screen.Detail("tv", id); settle(2500) }
        fun name(id: Int) = FakeServer.NAMES[id % FakeServer.NAMES.size]
        fun drawn(id: Int) = ui.onAllNodes(androidx.compose.ui.test.hasContentDescription(name(id)), useUnmergedTree = true).fetchSemanticsNodes().any { it.size.height > 60 && it.positionInRoot.y < 300 }
        fun words(id: Int) = ui.onAllNodesWithText(name(id), useUnmergedTree = true).fetchSemanticsNodes().any { it.positionInRoot.y < 300 }
        open(TV); go(LONG_SHOW); shot("logo-svg"); check(drawn(LONG_SHOW) && !words(LONG_SHOW)) { "the SVG's PNG isn't there" }
        go(BROKEN_LOGO); shot("logo-broken"); check(words(BROKEN_LOGO) && !drawn(BROKEN_LOGO)) { "no name in place of the logo" }
        check(com.walkerflix.app.data.Img.logo("/a.svg")!!.endsWith("/w500/a.png") && com.walkerflix.app.data.Img.logo("/a.png")!!.endsWith("/w500/a.png") && com.walkerflix.app.data.Img.badge("/b.svg")!!.endsWith("/b.png"))
    }

    /** The fullest page there is: logo, three lines of story, seasons and episodes, and it still doesn't move. */
    @Test fun tvLongShowFits() {
        assumeTrue(BuildConfig.TV)
        open(TV); ApplicationProvider.getApplicationContext<WalkerFlixApp>().state.external.value = com.walkerflix.app.ui.Screen.Detail("tv", LONG_SHOW, 2, 3)
        settle(2500); see("3. Episode name 3"); focusedOn("Episode name 3"); shot("long-show")
        fun node(text: String) = ui.onAllNodesWithText(text, substring = true, useUnmergedTree = true).fetchSemanticsNodes().first().let { it.positionInRoot.y to it.positionInRoot.y + it.size.height }
        val dates = ui.onAllNodesWithText("· 45m", substring = true, useUnmergedTree = true).fetchSemanticsNodes().maxOf { it.positionInRoot.y + it.size.height }
        check(dates <= 1030) { "dates end at $dates" }
        val y = node("Choose release").first; key(Key.DirectionUp, 2); settle(); check(node("Choose release").first == y); shot("long-show-top"); check(cutWords().isEmpty()) { "${cutWords()}" }
    }

    /** Back from the TV Shows and Movies walls, or any other section, is Home. */
    @Test fun tvBackHome() {
        assumeTrue(BuildConfig.TV)
        longList(); open(TV); see("Continue Watching"); val leaving = { var f = false; scenario!!.onActivity { f = it.isFinishing }; f }
        for (downs in listOf(1, 2, 4)) {
            key(Key.DirectionLeft, 2); key(Key.DirectionDown, downs); key(Key.DirectionCenter); settle(1500); check(!found("Continue Watching")); key(Key.DirectionRight); key(Key.DirectionDown, 4)
            back(); settle(); see("Continue Watching"); check(!leaving()); ui.onNode(isFocused()).assertExists()
            // Focus is back on Home's cards, not lost.
            key(Key.DirectionRight); key(Key.DirectionDown); see("New Episodes in My List"); back()
        }
    }

    @Test fun tvPersonFits() {
        assumeTrue(BuildConfig.TV)
        open(TV); ApplicationProvider.getApplicationContext<WalkerFlixApp>().state.external.value = com.walkerflix.app.ui.Screen.Person(5)
        settle(2500); see("Known for"); shot("person-top"); check(cutWords().isEmpty()) { "${cutWords()}" }
        key(Key.DirectionDown, 3); settle(); shot("person-row"); check(cutWords().isEmpty()) { "${cutWords()}" }
        for (page in listOf(com.walkerflix.app.ui.Screen.Category("trending"), com.walkerflix.app.ui.Screen.Detail("movie", 4), com.walkerflix.app.ui.Screen.Search("night"))) {
            ApplicationProvider.getApplicationContext<WalkerFlixApp>().state.external.value = page; settle(2500)
            repeat(4) { step -> val at = ui.onAllNodes(isFocused()).fetchSemanticsNodes().firstOrNull()?.boundsInRoot; check(at == null || at.bottom < 1080 && at.top >= 0) { "$page $step $at" }; cutWords().let { if (it.isNotEmpty()) println("CUT $page $step $it") }; key(Key.DirectionDown); settle(400) }
            shot("cut-" + page::class.simpleName)
        }
    }

    @Test fun tvPlayer() {
        assumeTrue(BuildConfig.TV)
        open(TV); playFirst(600); shot("player")
        key(Key.DirectionRight, 3); shot("player-scrub")
        key(Key.DirectionUp); key(Key.DirectionRight, 9); key(Key.DirectionCenter); settle(400); see("Player settings"); shot("player-settings")
        key(Key.DirectionDown); key(Key.DirectionCenter); see("Subtitle size: Large")
        key(Key.DirectionUp); key(Key.DirectionCenter); settle(1200); listOf("FILE", "PLAYING", "DEVICE", "CONNECTION", "Heat", "Memory").forEach { see(it) }; shot("player-stats")
        back(); check(ui.onAllNodesWithText("Player settings").fetchSemanticsNodes().isEmpty())
    }

    /** With the controls hidden: arrows skip and show a line, OK brings up the controls on Pause without pausing. */
    @Test fun tvPlayerOk() {
        assumeTrue(BuildConfig.TV)
        open(TV); playFirst(6000); check(!found("Pause")) { "controls still up" }
        key(Key.DirectionRight, 3); check(found("+90s")); check(found("Position") && !found("Pause")); shot("player-skip")
        settle(4000); check(!found("Position")) { "the line should go away" }
        key(Key.MediaRewind); check(found("Position")); settle(4000)
        // Held a little: still only opens.
        val view = ui.onAllNodes(isRoot()).fetchSemanticsNodes().map { (it.root as ViewRootForTest).view }.first()
        fun send(action: Int, repeat: Int) { ui.runOnUiThread { val t = android.os.SystemClock.uptimeMillis(); view.dispatchKeyEvent(android.view.KeyEvent(t, t, action, 23, repeat)) }; settle(250) }
        send(0, 0); send(0, 1); send(0, 2); send(1, 0)
        focusedOn("Pause"); shot("player-ok")
        // Back, pause and forward come before the time and when it ends.
        val places = listOf("Back 10 seconds", "Pause", "Forward 30 seconds").map { ui.onNodeWithContentDescription(it, useUnmergedTree = true).fetchSemanticsNode().positionInRoot.x } + listOf(" / ", "Ends ").map { ui.onAllNodesWithText(it, substring = true, useUnmergedTree = true).onFirst().fetchSemanticsNode().positionInRoot.x }
        check(places == places.sorted()) { "$places" }
        key(Key.DirectionCenter); focusedOn("Play") // the second press pauses
        key(Key.DirectionCenter); focusedOn("Pause"); settle(5000); check(!found("Pause")) { "controls should hide again" }
        key(Key.DirectionCenter); focusedOn("Pause"); key(Key.DirectionDown); key(Key.DirectionRight); shot("player-ok-bar") // down to the timeline
    }

    /** While Skip intro is offered, the rest of the controls are still a press away. */
    @Test fun tvSkipIntro() {
        assumeTrue(BuildConfig.TV)
        open(TV); val ctx = ApplicationProvider.getApplicationContext<WalkerFlixApp>()
        fun start() { ctx.state.external.value = com.walkerflix.app.ui.Screen.Player(PlayRequest("tv", 1, "x", season = 1, episode = 1)); settle(6000); see("Skip intro"); check(!found("Pause")) { "controls still up" } }
        start(); shot("skip-intro"); check("\"needAudio\":\"en\"" in server.starts.last()) { server.starts.last() }
        for (k in listOf(Key.DirectionDown, Key.DirectionUp)) {
            key(k); focusedOn("Pause"); shot("skip-intro-controls"); key(Key.DirectionDown); key(Key.DirectionUp); focusedOn("Pause") // the timeline and back
            see("Skip intro"); key(Key.DirectionCenter); focusedOn("Play"); key(Key.DirectionCenter); focusedOn("Pause"); settle(4500); check(!found("Pause"))
        }
        // The offer goes after a while, and OK is Pause's.
        settle(4000); check(!found("Skip intro")) { "still offered" }
        key(Key.DirectionCenter); focusedOn("Pause"); see("Skip intro")
        // Skipping from the button, which then goes: the remote still works.
        ui.onNodeWithText("Skip intro").performSemanticsAction(androidx.compose.ui.semantics.SemanticsActions.RequestFocus); settle(300); key(Key.DirectionCenter); settle(400)
        check(!found("Skip intro")) { "not skipped" }; focusedOn("Pause")
        // OK while it's offered still skips.
        back(); back(); settle(1000); start(); key(Key.DirectionCenter); settle(400); check(!found("Skip intro") && !found("Pause")) { "OK should skip" }
    }

    /** Up next has the remote as it appears: Play now, Hide beside it, and the rest of the controls still a press away. */
    @Test fun tvUpNext() {
        assumeTrue(BuildConfig.TV)
        open(TV); val ctx = ApplicationProvider.getApplicationContext<WalkerFlixApp>()
        ctx.state.player.set(ctx.state.player.value.value.copy(autoPlay = false))
        fun start() { ctx.state.external.value = com.walkerflix.app.ui.Screen.Player(PlayRequest("tv", 1, "x", season = 1, episode = 1, startAt = 2670.0)); settle(6000); see("UP NEXT"); check(!found("Pause")) { "controls still up" } }
        start(); shot("upnext-remote"); see("Play now"); focusedOn("Play now")
        key(Key.DirectionRight); focusedOn("Hide"); shot("upnext-remote-hide"); key(Key.DirectionLeft); focusedOn("Play now"); key(Key.DirectionLeft); focusedOn("Play now")
        // The controls, and back to the card when they've gone.
        key(Key.DirectionUp); focusedOn("Pause"); settle(5000); check(!found("Pause")) { "controls should hide again" }; focusedOn("Play now")
        val before = server.starts.size
        key(Key.DirectionRight); key(Key.DirectionCenter); settle(500); check(!found("UP NEXT") && server.starts.size == before) { "not hidden" }
        key(Key.DirectionCenter); focusedOn("Pause") // the remote still works
        back(); back(); settle(1000); start(); key(Key.DirectionCenter); settle(1500)
        check(server.starts.size == before + 2 && "\"episode\":2" in server.starts.last()) { server.starts.last() }
    }

    /** Downloads goes back to the page it was opened from, like any other page. */
    @Test fun downloadsBack() {
        assumeTrue(!BuildConfig.TV); open("w400dp-h880dp-xhdpi")
        val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        fun movies() { see("Movies in My List"); check(!found("Continue Watching")) { "that is Home" } }
        fun downloads() { tap("More"); tap("Downloads"); check(!found("Search movies, shows & people")); see("Back") }
        // From Movies, by the phone's Back and by the arrow.
        tap("Movies"); movies(); downloads(); shot("downloads-back"); back(); movies(); downloads(); tap("Back"); movies()
        // From Settings.
        tap("More"); tap("Settings"); scrollTo("Downloads"); tap("Downloads"); see("Back"); back(); see("Downloads"); see("Playback")
        // Another section from there is a fresh start: nothing piles up behind it.
        downloads(); tap("Movies"); movies(); back(); see("Search movies, shows & people"); check(found("Continue Watching"))
        // From a title.
        app.external.value = com.walkerflix.app.ui.Screen.Detail("movie", 4); settle(2000); see("Releases")
        app.external.value = com.walkerflix.app.ui.Screen.Section("downloads"); settle(1500); see("Back"); check(!found("Releases")); back(); see("Releases"); back(); see("Search movies, shows & people")
    }

    /** Kids profiles don't show Choose release, but holding Play or an episode has it. */
    @Test fun kidsChoose() {
        server.kidsLevel = "teens"; open(if (BuildConfig.TV) TV else "w400dp-h880dp-xhdpi")
        val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        fun hold(n: SemanticsNodeInteraction) { n.performSemanticsAction(androidx.compose.ui.semantics.SemanticsActions.OnLongClick); settle() }
        fun pick() { tap("Choose release"); settle(1500); see("Best for this device") }
        app.external.value = com.walkerflix.app.ui.Screen.Detail("movie", 4); settle(2500); check(!found("Choose release") && !found("Releases")) { "shown" }
        val play = { ui.onAllNodesWithText("Play").onFirst() }
        if (BuildConfig.TV) {
            // For real, with OK repeating into the menu.
            focusedOn("Play"); val page = ui.onAllNodes(isRoot())[0]
            page.performKeyInput { keyDown(Key.DirectionCenter); advanceEventTime(900) }; settle(600); see("Choose release"); shot("kids-choose")
            val menu = ui.onAllNodes(isRoot()).fetchSemanticsNodes().map { (it.root as ViewRootForTest).view }.last()
            ui.runOnUiThread { val t = android.os.SystemClock.uptimeMillis(); for (r in 12..14) menu.dispatchKeyEvent(android.view.KeyEvent(t, t, 0, 23, r)); menu.dispatchKeyEvent(android.view.KeyEvent(t, t, 1, 23, 0)) }
            page.performKeyInput { keyUp(Key.DirectionCenter) }; settle(500); see("Choose release"); check(!found("Best for this device")) { "went by itself" }
        } else { hold(play()); shot("kids-choose") }
        pick(); back(); check(!found("Choose release"))
        app.external.value = com.walkerflix.app.ui.Screen.Episode(4, 2, 3); settle(2500); check(!found("Choose release")); hold(play()); pick(); see("S2 E3"); back()
        app.external.value = com.walkerflix.app.ui.Screen.Detail("tv", 4, 2, 3); settle(2500); check(!found("Choose release"))
        if (BuildConfig.TV) { focusedOn("Episode name 3"); hold(ui.onNode(isFocused())); see("Episode details"); pick(); see("S2 E3") }
    }

    /** Holding OK on a poster under More Like This, and on an actor's page, brings up its menu. */
    @Test fun tvHoldEverywhere() {
        assumeTrue(BuildConfig.TV)
        open(TV)
        val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        fun hold(name: String) {
            val at = ui.onAllNodes(isRoot())[0]
            at.performKeyInput { keyDown(Key.DirectionCenter); advanceEventTime(900) }; settle(600)
            at.performKeyInput { keyUp(Key.DirectionCenter) }; settle(300)
            see("Add to My List"); shot(name)
            val before = app.watch.state.value.list.size
            tap("Add to My List"); check(app.watch.state.value.list.size == before + 1); settle()
            check(!found("Add to My List")) { "menu still open" }
        }
        app.external.value = com.walkerflix.app.ui.Screen.Detail("movie", 4)
        settle(2000); see("Choose release")
        // Details comes after the cast and before the reviews.
        fun onDetails() = ui.onAllNodes(isFocused() and hasText("Release dates")).fetchSemanticsNodes().isNotEmpty() || ui.onAllNodes(isFocused() and hasAnyDescendant(hasText("Release dates"))).fetchSemanticsNodes().isNotEmpty()
        repeat(5) { if (!onDetails()) key(Key.DirectionDown) }
        check(onDetails()) { "the remote never stopped on Details" }; settle(); see("Reviews"); shot("details")
        // What's at the top isn't said again down here.
        listOf("Some Studio", "In cinemas", "Ratings data via MDBList").forEach { see(it) }
        listOf("Rotten Tomatoes critics", "Metacritic", "Unknown", "Released").forEach { check(!found(it)) { "still says $it" } }
        key(Key.DirectionDown, 4) // the last thing
        settle(); shot("related"); hold("related-menu")
        app.external.value = com.walkerflix.app.ui.Screen.Person(5)
        settle(2000); see("Known for")
        key(Key.DirectionDown, 5); settle(); shot("person"); hold("person-menu")
    }

    @Test fun tvReorderProfiles() {
        assumeTrue(BuildConfig.TV)
        open(TV)
        val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        app.external.value = com.walkerflix.app.ui.Screen.Who(true); settle(1500); see("Manage profiles")
        key(Key.DirectionRight, 2); key(Key.DirectionCenter); settle(); tap("Name & picture"); tap("Change order"); see("Where should Little one go?"); shot("order-menu")
        tap("First"); settle()
        check(app.profiles.value.map { it.id } == listOf("p3", "default", "p2")) { "${app.profiles.value.map { it.id }}" }
        shot("reordered")
        key(Key.DirectionRight); key(Key.DirectionCenter); settle(); tap("Name & picture"); see("Rename"); /* the remote stays on the one that moved, so Sam is next to it */ tap("Change order"); tap("After Robin"); settle()
        check(app.profiles.value.map { it.id } == listOf("p3", "p2", "default")) { "${app.profiles.value.map { it.id }}" }
        shot("order-remote")
    }

    /** The words on whatever the remote is on, after making sure it isn't the menu down the left. */
    private fun onCard(): String {
        val n = ui.onNode(isFocused()).fetchSemanticsNode()
        check(n.boundsInRoot.left >= 150) { shot("FAILED-menu"); "the highlight went to the menu" }
        fun words(x: androidx.compose.ui.semantics.SemanticsNode): List<String> = x.config.getOrNull(androidx.compose.ui.semantics.SemanticsProperties.ContentDescription).orEmpty() + x.children.flatMap(::words)
        return words(n).joinToString()
    }

    /** What you were on is taken away, on its own page or right there: the highlight goes to the card that moved into its place. */
    @Test fun tvHighlightStaysNear() {
        assumeTrue(BuildConfig.TV)
        open(TV); see("Continue Watching"); settle()
        val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        // Continue Watching: the last card, from its page; then the only one left, on the spot, which takes the row away.
        key(Key.DirectionRight); check(FakeServer.NAMES[4] in onCard()) { onCard() }
        key(Key.DirectionCenter); settle(1500); app.watch.clear("tv", 4); settle(300); back(); settle()
        check(FakeServer.NAMES[3] in onCard()) { "came back to ${onCard()}" }; check(app.watch.state.value.progress.keys.none { it.startsWith("tv:4") }); shot("removed-continue")
        app.watch.clear("movie", 3); settle(1500); check(!found("Continue Watching")); onCard(); shot("removed-row")
        // My List: one in the middle, from its page and on the spot, then the very last.
        app.external.value = com.walkerflix.app.ui.Screen.Section("movies"); settle(1500)
        key(Key.DirectionRight, 3); val after = onCard(); key(Key.DirectionLeft); val gone = onCard(); check(after != gone)
        fun take(title: String) = (app.watch.state.value.list.firstOrNull { it.type == "movie" && it.title in title } ?: run { shot("FAILED-take"); error("no '$title' in ${app.watch.state.value.list.filter { it.type == "movie" }.map { it.title }}") }).let { app.watch.toggleList(it) }
        key(Key.DirectionCenter); settle(1500); take(gone); settle(300); back(); settle(); check(onCard() == after) { "came back to ${onCard()}, not $after" }; shot("removed-list")
        key(Key.DirectionRight); val next = onCard(); key(Key.DirectionLeft); take(after); settle(); check(onCard() == next) { "on ${onCard()}, not $next" }
        key(Key.DirectionRight, 2); val last = onCard(); key(Key.DirectionLeft); val before = onCard(); key(Key.DirectionRight)
        key(Key.DirectionCenter); settle(1500); take(last); settle(300); back(); settle(); check(onCard() == before) { "came back to ${onCard()}, not $before" }
        // Nothing taken away: just where you were. And with the remote on the menu, a card going doesn't pull it off.
        key(Key.DirectionLeft); val same = onCard(); key(Key.DirectionCenter); settle(1500); back(); settle(); check(onCard() == same) { onCard() }
        key(Key.DirectionLeft, 8); check(runCatching { onCard() }.isFailure) { "not on the menu" }
        take(same); settle(); check(runCatching { onCard() }.isFailure) { "taken off the menu" }
    }

    /** On an episode, the story at the top is the episode's, and nothing below moves. */
    @Test fun tvEpisodeStory() {
        assumeTrue(BuildConfig.TV)
        open(TV)
        ApplicationProvider.getApplicationContext<WalkerFlixApp>().state.external.value = com.walkerflix.app.ui.Screen.Detail("tv", 4); settle(2000)
        fun y() = ui.onAllNodesWithText("Season 1").onFirst().fetchSemanticsNode().boundsInRoot.top
        see("A made-up story about number 4"); check(!found("What happens in episode")); val at = y(); shot("story-show")
        key(Key.DirectionDown, 2); settle(); see("What happens in episode"); check(!found("A made-up story")); shot("story-episode"); check(y() == at) { "moved from $at to ${y()}" }
        val one = (1..8).first { found("What happens in episode $it.") }
        key(if (one == 8) Key.DirectionLeft else Key.DirectionRight); settle(500); see("What happens in episode ${if (one == 8) 7 else one + 1}.")
        key(Key.DirectionUp); settle(500); see("A made-up story about number 4"); check(!found("What happens in episode")); check(y() == at)
    }

    /** Back from anywhere on Home goes to the first card; Back there leaves the app. */
    @Test fun tvBackToTop() {
        assumeTrue(BuildConfig.TV)
        open(TV); see("Continue Watching")
        fun focused() = ui.onNode(isFocused()).fetchSemanticsNode().let { n -> n.boundsInRoot.toString() to (n.config.getOrNull(androidx.compose.ui.semantics.SemanticsProperties.ContentDescription) ?: n.children.mapNotNull { it.config.getOrNull(androidx.compose.ui.semantics.SemanticsProperties.ContentDescription) }).toString() }
        settle(); val first = focused()
        val leaving = { var f = false; scenario!!.onActivity { f = it.isFinishing }; f }
        // Along Continue Watching, along a row further down, and right at the bottom.
        key(Key.DirectionRight, 2); check(focused() != first); back(); check(focused() == first) { "along: ${focused()}" }
        key(Key.DirectionDown, 3); key(Key.DirectionRight, 15); settle(); shot("far"); back(); check(focused() == first) { "row end: ${focused()}" }; shot("far-back")
        key(Key.DirectionDown, 15); settle(); shot("bottom"); back(); check(focused() == first) { "bottom: ${focused()}" }; shot("bottom-back")
        check(!leaving())
        back(); check(leaving()) { "Back on the first card should leave" }
    }

    /** Turning the TV off closes the player there and then; a screensaver over a paused film doesn't. */
    @Test fun turnedOff() {
        open(if (BuildConfig.TV) TV else "w780dp-h360dp-land-xhdpi")
        val ctx = ApplicationProvider.getApplicationContext<WalkerFlixApp>()
        fun find(v: android.view.View): androidx.media3.ui.PlayerView? = v as? androidx.media3.ui.PlayerView ?: (v as? android.view.ViewGroup)?.let { g -> (0 until g.childCount).firstNotNullOfOrNull { find(g.getChildAt(it)) } }
        fun player(): androidx.media3.exoplayer.ExoPlayer { var p: androidx.media3.common.Player? = null; scenario!!.onActivity { p = find(it.window.decorView)?.player }; return p as androidx.media3.exoplayer.ExoPlayer }
        fun power(on: Boolean) = shadowOf(ctx.getSystemService(android.os.PowerManager::class.java)).turnScreenOn(on)
        fun start(): androidx.media3.exoplayer.ExoPlayer { ctx.state.external.value = com.walkerflix.app.ui.Screen.Player(PlayRequest("movie", 4, "x", startAt = 900.0)); settle(2500); return player().also { check(!it.isReleased && it.playWhenReady) } }
        fun away(off: Boolean) { if (off) power(false); scenario!!.moveToState(androidx.lifecycle.Lifecycle.State.CREATED) }
        /** `asks`: a TV wants to know who's watching. The title is opened again after that. */
        fun again(asks: Boolean = BuildConfig.TV) {
            power(true); scenario!!.moveToState(androidx.lifecycle.Lifecycle.State.RESUMED); settle(1500)
            check(found("Who’s watching?") == asks) { "asked who's watching: ${!asks}" }
            if (asks) { key(Key.DirectionCenter); settle(2500); see("Continue Watching"); ctx.state.external.value = com.walkerflix.app.ui.Screen.Detail("movie", 4); settle(2000) }
        }
        ctx.state.external.value = com.walkerflix.app.ui.Screen.Detail("movie", 4); settle(2000); see("Choose release")
        val p = start(); away(off = true)
        if (!BuildConfig.TV) { check(!p.isReleased && !p.playWhenReady) { "a phone only pauses" }; again(); check(player() === p); return }
        check(p.isReleased) { "still open with the TV off" }
        again(); see("Choose release"); shot("turned-off")
        // Home, with the TV on.
        val q = start(); homeKey(); away(off = false); check(q.isReleased) { "still open after leaving" }; again(); see("Choose release")
        // Paused, then a screensaver, then off.
        val r = start(); ui.runOnUiThread { r.pause() }; settle(500); away(off = false); check(!r.isReleased) { "the screensaver closed it" }; again(asks = false); check(player() === r)
        away(off = false); power(false); ctx.sendBroadcast(android.content.Intent(android.content.Intent.ACTION_SCREEN_OFF)); shadowOf(Looper.getMainLooper()).idle(); check(r.isReleased) { "off during the screensaver" }
        again(); see("Choose release")
        // Off while it's still finding a release.
        server.playing = """{"step":"searching","done":false}"""
        ctx.state.external.value = com.walkerflix.app.ui.Screen.Player(PlayRequest("movie", 4, "x")); settle(1500); check(!found("Choose release")); away(off = true)
        server.playing = null; Thread.sleep(300); shadowOf(Looper.getMainLooper()).idle(); again(); see("Choose release"); settle(3000); see("Choose release")
        // And it all still works.
        val s = start(); back(); if (!found("Choose release")) back(); see("Choose release"); settle(500); check(s.isReleased)
    }

    /** A TV asks who's watching on opening, after Home and after being off; not after a screensaver or voice search. */
    @Test fun tvAsksWho() {
        assumeTrue(BuildConfig.TV)
        open(TV, pick = false)
        val ctx = ApplicationProvider.getApplicationContext<WalkerFlixApp>()
        fun power(on: Boolean) = shadowOf(ctx.getSystemService(android.os.PowerManager::class.java)).turnScreenOn(on)
        fun away(hint: Boolean = false) { if (hint) homeKey(); scenario!!.moveToState(androidx.lifecycle.Lifecycle.State.CREATED) }
        fun again() { power(true); scenario!!.moveToState(androidx.lifecycle.Lifecycle.State.RESUMED); settle(1500) }
        val who = "Who’s watching?"
        see(who); shot("who-open"); key(Key.DirectionCenter); settle(2500); see("Continue Watching")
        // Off and on, from a title's page.
        ctx.state.external.value = com.walkerflix.app.ui.Screen.Detail("movie", 4); settle(2000); see("Choose release")
        power(false); away(); again(); see(who); shot("who-again")
        key(Key.DirectionCenter); settle(2500); see("Continue Watching")
        // Home.
        away(hint = true); again(); see(who); key(Key.DirectionCenter); settle(2500)
        // A TV that says it's off but leaves the app on screen, twice running.
        repeat(2) { ctx.sendBroadcast(android.content.Intent(android.content.Intent.ACTION_SCREEN_OFF)); settle(1500); see(who); key(Key.DirectionCenter); settle(2500); see("Continue Watching") }
        // A screensaver.
        away(); again(); check(!found(who)) { "asked after a screensaver" }
        // Voice search is on top, then the TV really is left.
        com.walkerflix.app.ui.SteppedOut.open {}; away(hint = true); again(); check(!found(who)) { "asked after voice search" }
        away(hint = true); again(); see(who)
        // Something asked for from the TV's own search waits for the answer.
        ctx.state.external.value = com.walkerflix.app.ui.Screen.Detail("movie", 4); settle(1000); see(who)
        key(Key.DirectionCenter); settle(3500); see("Choose release")
    }

    /** The TV listens by itself: words show as they're said, with no page of Google's to close. */
    @Test fun tvHears() {
        assumeTrue(BuildConfig.TV)
        open(TV)
        val ctx = ApplicationProvider.getApplicationContext<WalkerFlixApp>()
        shadowOf(ctx).grantPermissions(android.Manifest.permission.RECORD_AUDIO)
        val service = android.content.ComponentName("google", "google.Listen")
        shadowOf(ctx.packageManager).apply { addServiceIfNotPresent(service); addIntentFilterForService(service, android.content.IntentFilter(android.speech.RecognitionService.SERVICE_INTERFACE)) }
        fun heard(vararg w: String) = android.os.Bundle().apply { putStringArrayList(android.speech.SpeechRecognizer.RESULTS_RECOGNITION, arrayListOf(*w)) }
        fun ear() = shadowOf(org.robolectric.shadows.ShadowSpeechRecognizer.getLatestSpeechRecognizer())
        ctx.state.external.value = com.walkerflix.app.ui.Screen.Search(voice = true); settle(1500); see("Listening…"); shot("voice")
        ear().triggerOnPartialResults(heard("har")); settle(300); see("har"); see("Listening…")
        ear().triggerOnResults(heard("harry potter", "hairy potter")); settle(1500); see("harry potter"); check(!found("Listening…")); shot("voice-heard")
        // Nothing heard leaves what was there, and it can be stopped by pressing it again.
        key(Key.DirectionCenter); settle(500); see("Listening…"); ear().triggerOnError(android.speech.SpeechRecognizer.ERROR_NO_MATCH); settle(300); check(!found("Listening…")); see("harry potter")
        key(Key.DirectionCenter); settle(500); see("Listening…"); key(Key.DirectionCenter); settle(500); check(!found("Listening…"))
        check(shadowOf(ctx).nextStartedActivity?.action != android.speech.RecognizerIntent.ACTION_RECOGNIZE_SPEECH) { "opened Google's page" }
    }

    /** The profile that was in use has a PIN: it's wanted again. */
    @Test fun tvAsksPin() {
        assumeTrue(BuildConfig.TV)
        open(TV)
        val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>()
        val robin = app.state.profiles.value.first { it.pin != null }
        kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.Dispatchers.Main).launch { app.state.switchTo(robin) }; settle(2000)
        check(app.state.profile.value?.id == robin.id)
        app.sendBroadcast(android.content.Intent(android.content.Intent.ACTION_SCREEN_OFF)); settle(1500); see("Who’s watching?")
        key(Key.DirectionCenter); settle(1000); shot("who-pin"); check(!found("Continue Watching")) { "let in without the PIN" }
        // The remote's own number buttons, with a slip put right, then a wrong one, then the right one.
        val pin = robin.pin!!; val keys = listOf(Key.Zero, Key.One, Key.Two, Key.Three, Key.Four, Key.Five, Key.Six, Key.Seven, Key.Eight, Key.Nine)
        val not = keys[(pin[0].digitToInt() + 1) % 10]
        menuKey(not); menuKey(Key.Backspace); repeat(4) { menuKey(not) }; see("Wrong PIN, try again"); shot("who-pin-wrong")
        pin.forEach { menuKey(keys[it.digitToInt()]) }; settle(2500); check(app.state.profile.value?.id == robin.id && !found("Enter ${robin.name}’s PIN")) { "still asking" }
    }

    /** Above what the account may play: the converted stream is asked for, signed in, with its languages, and let go of after. */
    @Test fun convertedToFit() {
        open(if (BuildConfig.TV) TV else "w780dp-h360dp-land-xhdpi")
        val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        server.playing = """{"step":"linking","attempt":1,"title":"Big","done":true,"stream":{"url":"http://127.0.0.1:9/film","fileName":"Big.mkv","size":42000000000,"path":"/content/uncategorized/Big/Big.mkv","convert":true}}"""
        app.external.value = com.walkerflix.app.ui.Screen.Detail("movie", 4); settle(2000)
        app.external.value = com.walkerflix.app.ui.Screen.Player(PlayRequest("movie", 4, "x", startAt = 900.0))
        repeat(20) { if (server.converted.none { "v-" in it }) settle(500) }
        val at = "/hls/" + java.util.Base64.getUrlEncoder().withoutPadding().encodeToString("/content/uncategorized/Big/Big.mkv".toByteArray())
        val asked = server.converted.toList()
        check(asked.any { it.startsWith("GET Bearer t ") && it.endsWith("$at/master.m3u8") }) { "$asked" }
        check(asked.any { it.endsWith("/v-149.ts") }) { "resumes at 895 s: $asked" }
        check(asked.none { it.endsWith("/v-0.ts") }) { "$asked" }
        // The player tells the server how it's doing, and when it closes.
        repeat(20) { if (server.nowReports.isEmpty()) settle(500) }
        val told = server.nowReports.toList().first()
        for (x in listOf("\"tmdbId\":4", "Converted by the server", "Coming from", "Usenet, through the WalkerFlix server", "Downloading", "Stalls", "\"App\"")) check(x in told) { "$x: $told" }
        check("http" !in told && "Bearer" !in told) { "an address or key: $told" }
        back(); if (!found("Choose release")) back(); see("Choose release"); settle(1500)
        check(server.converted.any { it.startsWith("DELETE") && it.endsWith(at) }) { "still converting: ${server.converted}" }
        check("closed" in server.nowReports.last()) { server.nowReports.last() }
        server.playing = null
    }

    @Test fun tvLeavePlayer() {
        assumeTrue(BuildConfig.TV)
        open(TV)
        val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        app.external.value = com.walkerflix.app.ui.Screen.Detail("movie", 4); settle(2000)
        see("Choose release")
        key(Key.DirectionCenter); settle(2500)
        check(!found("Choose release")) { "the player should have opened" }
        repeat(3) { if (!found("Choose release")) back() }
        see("Choose release"); settle(1000)
        // And again, now the first player has been let go.
        key(Key.DirectionCenter); settle(2500)
        check(!found("Choose release")) { "it should open a second time" }
    }

    @Test fun tvOnlyInTheatres() {
        assumeTrue(BuildConfig.TV)
        open(TV)
        val app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        app.external.value = com.walkerflix.app.ui.Screen.Detail("movie", IN_THEATRES); settle(2000)
        see("Only in theatres"); see("Digital from"); see("In cinemas since"); shot("theatres")
        app.external.value = com.walkerflix.app.ui.Screen.Detail("movie", 4); settle(2000)
        see("Choose release"); check(!found("Only in theatres"))
    }

    /** Every row stays put while you go along it: only the cards move, and only one way. */
    @Test fun tvNoBounce() {
        assumeTrue(BuildConfig.TV)
        open(TV)
        fun along(row: String, name: String) {
            fun top() = ui.onAllNodesWithText(row, useUnmergedTree = true).fetchSemanticsNodes().first().boundsInRoot.top
            settle(); val still = top(); val log = mutableListOf<String>()
            for ((k, way) in listOf(Key.DirectionRight to -1, Key.DirectionRight to -1, Key.DirectionRight to -1, Key.DirectionLeft to 1, Key.DirectionLeft to 1)) {
                ui.onAllNodes(isRoot())[0].performKeyInput { pressKey(k) }
                var x: Float? = null
                repeat(50) {
                    ui.mainClock.advanceTimeBy(16); shadowOf(Looper.getMainLooper()).idle()
                    if (kotlin.math.abs(top() - still) > 0.6f) log += "$k frame $it: row moved ${top() - still}"
                    val now = ui.onNode(isFocused()).fetchSemanticsNode().positionInRoot.x
                    x?.let { was -> if ((now - was) * way < -0.6f) log += "$k frame $it: card went back ${now - was}" }
                    x = now
                }
            }
            check(log.isEmpty()) { "$name: ${log.size} jumps, ${log.take(6)}" }
        }
        repeat(8) { if (ui.onAllNodesWithText("Top Picks for You").fetchSemanticsNodes().none { n -> n.boundsInRoot.top in 340f..430f }) key(Key.DirectionDown) }
        settle(); shot("bounce"); along("Top Picks for You", "Home")
        ApplicationProvider.getApplicationContext<WalkerFlixApp>().state.external.value = com.walkerflix.app.ui.Screen.Detail("movie", 4); settle(2000)
        key(Key.DirectionDown); settle(); along("Cast & Crew", "Cast")
    }

    @Test fun tvTitle() {
        assumeTrue(BuildConfig.TV)
        open(TV)
        ApplicationProvider.getApplicationContext<WalkerFlixApp>().state.external.value = com.walkerflix.app.ui.Screen.Detail("tv", 4)
        settle(2000); see("Choose release"); shot("show")
        key(Key.DirectionDown, 2); settle(); shot("show-episodes")
        ui.onNode(isFocused()).performSemanticsAction(androidx.compose.ui.semantics.SemanticsActions.OnLongClick); settle(); see("Episode details"); shot("episode-menu")
        tap("Episode details"); see("Season 2  ·  Episode 1"); see("Gail Guest"); shot("episode"); back(); see("Season 1")
        key(Key.DirectionDown); settle(); shot("show-cast")
    }
}

/** The See all pages: Trending, Popular, Upcoming, a streaming service, and changing what they show. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
@OptIn(ExperimentalTestApi::class)
class CategoryTest : Screens() {
    @Test fun phoneSeeAll() {
        assumeFalse(BuildConfig.TV)
        open("w700dp-h840dp-port-xhdpi")
        for (row in listOf("Top Picks for You", "Trending", "Popular", "Upcoming")) { scrollTo(row); tap(row); see("Movies & TV"); check(found("Filters") == !row.startsWith("Top")); titles(); shot("all-${row.lowercase()}"); back() }
        scrollTo("Netflix"); tap("Netflix"); see("Filters"); titles()
        tap("Movies & TV"); see("TV Shows"); titles()
        tap("Most popular"); tap("Newest first"); titles(); shot("all-sorted")
    }

    /** Genres, under Studios: Comedy is films and shows, Horror films only. */
    private fun genres(name: String) {
        scrollTo("Genres"); settle(); see("Action"); shot("$name-genres")
        scrollTo("Comedy"); tap("Comedy"); see("Movies & TV"); titles(); shot("$name-comedy")
        check(listOf("movie", "tv").all { t -> server.requests.any { "/discover/$t" in it && it.endsWith("genres 35") } }) { server.requests.toList().takeLast(6).toString() }
        back(); settle()
    }
    @Test fun genresPhone() { assumeFalse(BuildConfig.TV); open("w360dp-h780dp-port-xhdpi"); genres("phone") }
    @Test fun genresTv() {
        fun focusIs(words: String) = ui.onAllNodes(isFocused() and hasContentDescription(words, substring = true)).fetchSemanticsNodes().isNotEmpty()
        assumeTrue(BuildConfig.TV); open(TV)
        repeat(20) { if (!focusIs("Action")) key(Key.DirectionDown) }; settle(); shot("genres"); check(focusIs("Action")) { "not on Action" }
        key(Key.DirectionRight, 10); settle(); shot("genres-right"); check(focusIs("Horror")); key(Key.DirectionCenter); settle(1500); see("Horror"); check(!found("Movies & TV")); titles(); shot("genre-horror"); check(server.requests.any { it.endsWith("genres 27") } && server.requests.none { "/discover/tv" in it && "genres" in it })
        back(); settle(); check(focusIs("Horror")) { "came back somewhere else" }
    }
    /** Horror comes between History and Kids, except on a kids profile. */
    @Test fun genresKids() {
        assumeTrue(BuildConfig.TV); server.kidsLevel = "older"; open(TV)
        fun on(words: String) = ui.onAllNodes(isFocused() and hasContentDescription(words, substring = true)).fetchSemanticsNodes().isNotEmpty()
        repeat(20) { if (!on("Action")) key(Key.DirectionDown) }
        key(Key.DirectionRight, 9); settle(); check(on("History")); key(Key.DirectionRight); settle(); shot("genres-kids"); check(on("Kids")) { "Horror is there" }
    }

    /** The simulator can't play to the credits, so this draws the card itself at each screen size. */
    private fun upNext(size: String, name: String) {
        open(size)
        val n = PlayRequest("tv", 4, "Show", season = 2, episode = 4, episodeTitle = "A Fairly Long Episode Name That Wraps", runtimeMinutes = 22)
        var played = 0
        scenario!!.onActivity { a -> a.setContent {
            CompositionLocalProvider(LocalTv provides BuildConfig.TV) {
                BoxWithConstraints(Modifier.fillMaxSize()) { UpNextCard(Modifier.align(Alignment.BottomEnd).padding(24.dp), n, null, maxWidth, maxHeight < 480.dp, 8, true, { played++ }, {}) }
            }
        } }
        settle(500); see("UP NEXT"); see("S2 E4 · 22 min"); shot(name)
        tap("Play now · 8"); check(played == 1)
        val said = mutableListOf<String>()
        scenario!!.onActivity { a -> a.setContent { CompositionLocalProvider(LocalTv provides BuildConfig.TV, com.walkerflix.app.ui.LocalFocusMemory provides com.walkerflix.app.ui.FocusMemory().apply { settled = true }) { StillWatching("The Office", n, { said += "yes" }, { said += "no" }) } } }
        settle(500); see("The Office?"); shot("$name-still")
        // On a TV the answer to carry on already has focus, even after the player's own buttons have had it.
        if (BuildConfig.TV) { key(Key.DirectionCenter); key(Key.DirectionDown); key(Key.DirectionCenter) } else { tap("Continue watching"); tap("I’m done") }
        check(said == listOf("yes", "no")) { "$said" }
    }
    @Test fun upNextUpright() { assumeFalse(BuildConfig.TV); upNext("w360dp-h780dp-port-xhdpi", "upnext") }
    @Test fun upNextSideways() { assumeFalse(BuildConfig.TV); upNext("w780dp-h360dp-land-xhdpi", "upnext-side") }
    @Test fun upNextTv() { assumeTrue(BuildConfig.TV); upNext(TV, "upnext") }

    @Test fun tvSeeAll() {
        assumeTrue(BuildConfig.TV)
        open(TV)
        scenario!!.onActivity { (it.application as WalkerFlixApp).state.external.value = com.walkerflix.app.ui.Screen.Category("trending") }
        settle(); see("Filters"); titles(); shot("all-trending")
        scenario!!.onActivity { (it.application as WalkerFlixApp).state.external.value = com.walkerflix.app.ui.Screen.Category("picks") }
        settle(); see("Top Picks for You"); see("Movies & TV"); check(!found("Filters")); titles(); shot("all-picks")
        // Scrolling down brings in more.
        key(Key.DirectionDown, 6); settle(1500); check(server.requests.any { it.endsWith("/recommendations page 2") }) { server.requests.toList().takeLast(8).toString() }
        titles()
        // Up at the top again: shows only, then back to both.
        repeat(12) { key(Key.DirectionUp) }; key(Key.DirectionCenter); see("Movies"); titles(); key(Key.DirectionCenter); see("TV Shows"); titles(); shot("all-picks-tv")
        key(Key.DirectionCenter); see("Movies & TV"); titles()
    }
}
