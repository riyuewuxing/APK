package com.neuroboost.ui.components

import android.content.ActivityNotFoundException
import android.graphics.Bitmap
import android.net.Uri
import androidx.activity.result.ActivityResultRegistry
import androidx.activity.result.ActivityResultRegistryOwner
import androidx.activity.result.contract.ActivityResultContract
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.compose.LocalActivityResultRegistryOwner
import androidx.core.app.ActivityOptionsCompat
import androidx.compose.material3.Button
import androidx.compose.material3.Text
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import android.content.Context
import java.io.File
import java.io.IOException
import java.util.concurrent.atomic.AtomicReference
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test

class SafeImageImportInstrumentedTest {
    @get:Rule val compose = createComposeRule()

    @Test fun failingPhotoPickerFallsBackAndCapturesTarget() {
        val received = AtomicReference<String?>(null)
        val registry = object : ActivityResultRegistry() {
            override fun <I, O> onLaunch(requestCode: Int, contract: ActivityResultContract<I, O>, input: I, options: ActivityOptionsCompat?) {
                if (contract is ActivityResultContracts.PickVisualMedia) throw ActivityNotFoundException("synthetic missing photo picker")
                dispatchResult(requestCode, Uri.parse("content://fixture/image"))
            }
        }
        val owner = object : ActivityResultRegistryOwner { override val activityResultRegistry = registry }
        compose.setContent {
            CompositionLocalProvider(LocalActivityResultRegistryOwner provides owner) {
                val pick = rememberMnemonicImagePicker { target, _ -> received.set(target) }
                Button(onClick = { pick("target-42") }) { Text("Pick") }
            }
        }
        compose.onNodeWithText("Pick").performClick()
        compose.waitUntil(5000) { received.get() == "target-42" }
        assertEquals("target-42", received.get())
    }

    @Test fun bothHandlersFailWithoutCrashAndCanRetry() {
        val calls = java.util.concurrent.atomic.AtomicInteger()
        val registry = object : ActivityResultRegistry() {
            override fun <I, O> onLaunch(requestCode: Int, contract: ActivityResultContract<I, O>, input: I, options: ActivityOptionsCompat?) {
                calls.incrementAndGet()
                throw ActivityNotFoundException("synthetic missing handler")
            }
        }
        val owner = object : ActivityResultRegistryOwner { override val activityResultRegistry = registry }
        compose.setContent {
            CompositionLocalProvider(LocalActivityResultRegistryOwner provides owner) {
                val pick = rememberMnemonicImagePicker { _, _ -> error("No selection expected") }
                Button(onClick = { pick("target") }) { Text("Retry") }
            }
        }
        compose.onNodeWithText("Retry").performClick()
        compose.onNodeWithText("Retry").performClick()
        assertEquals(4, calls.get())
    }

    @Test fun importsValidImageRejectsCorruptReplacementAndRefreshesPath() = runBlocking {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val directoryName = "fixture_mnemonic_images"
        val preferenceName = "fixture_mnemonic_prefs"
        val key = "fictional-target"
        val prefs = context.getSharedPreferences(preferenceName, Context.MODE_PRIVATE)
        prefs.edit().clear().commit()
        val dir = File(context.filesDir, directoryName)
        dir.deleteRecursively()
        val valid = File(context.cacheDir, "fixture-valid.png")
        val broken = File(context.cacheDir, "fixture-broken.png")
        val source = Bitmap.createBitmap(2048, 16, Bitmap.Config.ARGB_8888)
        try {
            valid.outputStream().use { assertTrue(source.compress(Bitmap.CompressFormat.PNG, 100, it)) }
            broken.writeText("not an image")
            val first = importMnemonicImage(context, Uri.fromFile(valid), directoryName, preferenceName, key)
            assertEquals(first, prefs.getString(key, null))
            val thumb = decodeMnemonicBitmap(first, 128, 128)!!
            assertTrue(thumb.width <= 128)
            thumb.recycle()
            try {
                importMnemonicImage(context, Uri.fromFile(broken), directoryName, preferenceName, key)
                fail("Corrupt import accepted")
            } catch (_: IOException) {}
            assertEquals(first, prefs.getString(key, null))
            assertTrue(File(first).exists())
            val second = importMnemonicImage(context, Uri.fromFile(valid), directoryName, preferenceName, key)
            assertNotEquals(first, second)
            assertFalse(File(first).exists())
            assertTrue(File(second).exists())
            assertEquals(second, prefs.getString(key, null))
        } finally {
            source.recycle()
            prefs.edit().clear().commit()
            dir.deleteRecursively()
            valid.delete()
            broken.delete()
        }
        Unit
    }
}
