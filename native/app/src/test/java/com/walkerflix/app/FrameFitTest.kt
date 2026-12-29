package com.walkerflix.app

import com.walkerflix.app.ui.DisplayMatch.fits
import org.junit.Test

class FrameFitTest {
    @Test fun switchesOnlyWhenNeeded() {
        check(fits(60f, 30f)); check(fits(59.94f, 29.97f)); check(fits(60f, 29.97f)); check(fits(50f, 25f)); check(fits(120f, 23.976f)); check(fits(24f, 23.976f))
        check(!fits(60f, 23.976f)); check(!fits(59.94f, 24f)); check(!fits(60f, 25f)); check(!fits(50f, 23.976f)); check(!fits(30f, 60f))
    }
}
