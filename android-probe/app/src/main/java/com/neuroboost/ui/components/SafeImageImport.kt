package com.neuroboost.ui.components

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.Log
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

fun tryLaunchExternalActivity(context: Context, launch: () -> Unit): Boolean =
    try {
        launch()
        true
    } catch (e: Exception) {
        Log.w("SafeImagePicker", "External activity unavailable", e)
        Toast.makeText(context, "无法打开系统文件选择器，请检查系统相册或文件管理器", Toast.LENGTH_LONG).show()
        false
    }

/** A stable screen-level registry entry; capture the target before leaving the app. */
@Composable
fun rememberMnemonicImagePicker(onPicked: suspend (String, Uri) -> Unit): (String) -> Unit {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val latestCallback by rememberUpdatedState(onPicked)
    var pendingTarget by rememberSaveable { mutableStateOf<String?>(null) }
    var importing by remember { mutableStateOf(false) }
    val result: (Uri?) -> Unit = { uri ->
        val target = pendingTarget
        pendingTarget = null
        if (uri != null && target != null && !importing) {
            importing = true
            scope.launch {
                try {
                    latestCallback(target, uri)
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    Log.w("SafeImagePicker", "Image import failed", e)
                    Toast.makeText(context, "图片导入失败，请选择有效图片后重试（最大24 MB）", Toast.LENGTH_LONG).show()
                } finally {
                    importing = false
                }
            }
        }
    }
    val fallback = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument(), result)
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia(), result)
    return { target ->
        if (pendingTarget == null && !importing) {
            pendingTarget = target
            try {
                picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
            } catch (e: Exception) {
                Log.w("SafeImagePicker", "Photo picker failed; trying documents", e)
                if (!tryLaunchExternalActivity(context) { fallback.launch(arrayOf("image/*")) }) pendingTarget = null
            }
        }
    }
}

internal const val MAX_MNEMONIC_IMAGE_BYTES = 24L * 1024 * 1024

internal fun copyBoundedImage(input: InputStream, output: OutputStream, maxBytes: Long = MAX_MNEMONIC_IMAGE_BYTES) {
    require(maxBytes > 0)
    val buffer = ByteArray(16 * 1024)
    var total = 0L
    while (true) {
        val count = input.read(buffer)
        if (count < 0) break
        if (count == 0) throw IOException("Empty read from image provider")
        total += count
        if (total > maxBytes) throw IOException("Image exceeds size limit")
        output.write(buffer, 0, count)
    }
    if (total == 0L) throw IOException("Empty image")
}

internal fun boundedImageSampleSize(width: Int, height: Int, reqWidth: Int, reqHeight: Int): Int {
    require(width > 0 && height > 0 && reqWidth > 0 && reqHeight > 0)
    val limit = maxOf(reqWidth, reqHeight).coerceAtMost(2048)
    var sample = 1
    val longest = maxOf(width, height).toLong()
    while ((longest + sample - 1) / sample > limit) {
        if (sample >= (1 shl 30)) throw IllegalArgumentException("Image dimensions too large")
        sample *= 2
    }
    return sample
}

fun decodeMnemonicBitmap(path: String, reqWidth: Int, reqHeight: Int): Bitmap? = try {
    val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(path, options)
    if (options.outWidth <= 0 || options.outHeight <= 0) null else {
        options.inSampleSize = boundedImageSampleSize(options.outWidth, options.outHeight, reqWidth, reqHeight)
        options.inJustDecodeBounds = false
        options.inPreferredConfig = Bitmap.Config.ARGB_8888
        BitmapFactory.decodeFile(path, options)
    }
} catch (e: Exception) {
    Log.w("SafeImagePicker", "Cannot decode image", e)
    null
} catch (e: OutOfMemoryError) {
    Log.w("SafeImagePicker", "Insufficient memory to decode image")
    null
}

/** Do not recycle a bitmap still referenced by a Compose draw operation. */
@Composable
fun rememberMnemonicBitmap(path: String?, width: Int, height: Int): ImageBitmap? =
    key(path, width, height) {
        val bitmap by produceState<ImageBitmap?>(null, path, width, height) {
            value = if (path.isNullOrEmpty()) null else withContext(Dispatchers.IO) {
                decodeMnemonicBitmap(path, width, height)?.asImageBitmap()
            }
        }
        bitmap
    }

fun deleteMnemonicImage(context: Context, directoryName: String, path: String?) {
    if (path.isNullOrEmpty()) return
    try {
        val root = File(context.filesDir, directoryName).canonicalFile
        val file = File(path).canonicalFile
        if (file.parentFile == root) file.delete()
    } catch (e: Exception) {
        Log.w("SafeImagePicker", "Old image cleanup failed", e)
    }
}

/** Copy on IO, validate before replacing the old preference; unique path invalidates preview caches. */
suspend fun importMnemonicImage(
    context: Context, uri: Uri, directoryName: String, preferenceName: String, targetKey: String
): String = withContext(Dispatchers.IO) {
    val directory = File(context.filesDir, directoryName)
    if (!directory.isDirectory && !directory.mkdirs()) throw IOException("Cannot create image directory")
    val prefs = context.getSharedPreferences(preferenceName, Context.MODE_PRIVATE)
    val previous = prefs.getString(targetKey, null)
    val file = File.createTempFile("image-", ".img", directory)
    var committed = false
    try {
        context.contentResolver.openInputStream(uri)?.use { input ->
            file.outputStream().use { output -> copyBoundedImage(input, output) }
        } ?: throw IOException("No readable image stream")
        val check = decodeMnemonicBitmap(file.absolutePath, 256, 256) ?: throw IOException("Unsupported or corrupt image")
        check.recycle()
        if (!prefs.edit().putString(targetKey, file.absolutePath).commit()) {
            // commit() may already have changed the in-memory map; restore prior binding.
            prefs.edit().putString(targetKey, previous).apply()
            throw IOException("Cannot persist image binding")
        }
        committed = true
        deleteMnemonicImage(context, directoryName, previous)
        file.absolutePath
    } finally {
        if (!committed) file.delete()
    }
}
