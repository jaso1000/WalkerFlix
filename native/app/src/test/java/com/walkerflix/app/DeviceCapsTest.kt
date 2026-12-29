package com.walkerflix.app

import android.app.UiModeManager
import android.content.Context
import android.content.res.Configuration
import androidx.test.core.app.ApplicationProvider
import com.walkerflix.app.data.DeviceCaps
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowBuild

/** Menus at 1080p, whatever the panel is. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-land-television-xhdpi")
class DeviceCapsTest {
    private val ctx get() = ApplicationProvider.getApplicationContext<Context>()
    private fun tv(maker: String, model: String, panel4k: Boolean): DeviceCaps {
        shadowOf(ctx.getSystemService(UiModeManager::class.java)).setCurrentModeType(Configuration.UI_MODE_TYPE_TELEVISION)
        ShadowBuild.setManufacturer(maker); ShadowBuild.setModel(model)
        shadowOf(ctx.packageManager).setSystemFeature("com.sony.dtv.hardware.panel.qfhd", panel4k)
        return DeviceCaps.read(ctx)
    }

    @Test fun sony4k() = assertEquals(2160, tv("Sony", "BRAVIA 4K VH2", true).maxHeight)
    @Test fun sonyHd() = assertEquals(1080, tv("Sony", "BRAVIA 2K GB", false).maxHeight)
    @Test fun otherHd() = assertEquals(1080, tv("Other", "Box", false).maxHeight)
}
