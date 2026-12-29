package com.walkerflix.app.ui

import android.view.View
import androidx.compose.foundation.interaction.DragInteraction
import androidx.compose.foundation.pager.PagerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.platform.LocalView
import androidx.core.view.HapticFeedbackConstantsCompat
import androidx.core.view.ViewCompat
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.launch

/**
 * Small taps to feel, on phones and tablets. Choosing something taps, adding or marking watched confirms, and
 * only opening a page is quiet. The shared pieces do it themselves (Tabs, Choice, MenuItem, ListRow's switch,
 * PagerHaptics); anything else passes `feel` to Focusable. The phone's own touch feedback setting decides whether they
 * happen, and older phones get the nearest they have. Nothing on a TV.
 */
class Haptics(private val view: View?) {
    private fun play(what: Int) { view?.let { ViewCompat.performHapticFeedback(it, what) } }
    /** Going somewhere: another tab, section or period. */
    fun tap() = play(HapticFeedbackConstantsCompat.CONTEXT_CLICK)
    /** One of many going past under the finger: letters, chapters, a wheel's posters. */
    fun tick() = play(HapticFeedbackConstantsCompat.SEGMENT_FREQUENT_TICK)
    /** Something was done: added, watched, landed. */
    fun done() = play(HapticFeedbackConstantsCompat.CONFIRM)
    fun toggle(on: Boolean) = play(if (on) HapticFeedbackConstantsCompat.TOGGLE_ON else HapticFeedbackConstantsCompat.TOGGLE_OFF)
    fun hold() = play(HapticFeedbackConstantsCompat.LONG_PRESS)
}

@Composable
fun rememberHaptics(): Haptics {
    val view = LocalView.current
    val tv = LocalTv.current
    return remember(view, tv) { Haptics(view.takeIf { !tv }) }
}

/** The same tap when a finger swipes to another page as its tab gives (which does its own). */
@Composable
fun PagerHaptics(pager: PagerState) {
    val haptics = rememberHaptics()
    LaunchedEffect(pager, haptics) {
        var finger = false
        launch { pager.interactionSource.interactions.collect { if (it is DragInteraction.Start) finger = true } }
        launch { snapshotFlow { pager.isScrollInProgress }.collect { if (!it) finger = false } }
        snapshotFlow { pager.targetPage }.drop(1).collect { if (finger) haptics.tap() }
    }
}
