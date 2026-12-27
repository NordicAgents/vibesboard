package com.vibesboard.preview

import android.app.Activity
import android.app.Dialog
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.view.Gravity
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.WindowManager
import android.widget.Button
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.MediaController
import android.widget.TextView
import android.widget.VideoView
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.util.concurrent.Executors
import kotlin.math.max

class VibesboardPreviewModule : Module() {
  private val main = Handler(Looper.getMainLooper())
  private val worker = Executors.newSingleThreadExecutor()
  private val formats = setOf("jpg", "png", "gif", "webp", "mp4", "mp3", "m4a", "aac", "ogg", "pdf")
  private var active: Preview? = null
  private var foreground = true

  override fun definition() = ModuleDefinition {
    Name("VibesboardPreview")

    AsyncFunction("show") { bytes: ByteArray, ext: String, promise: Promise ->
      val host = appContext.currentActivity
      if (host == null || host.isFinishing || host.isDestroyed || !foreground || active != null ||
        bytes.size !in 1..16_000_000 || ext !in formats) {
        promise.reject("ERR_PREVIEW", "Could not open this attachment.", null)
        return@AsyncFunction
      }
      val preview = Preview(host, promise)
      active = preview
      preview.open(bytes, ext)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("close") { active?.close() }.runOnQueue(Queues.MAIN)
    OnActivityEntersForeground { main.post { foreground = true } }
    OnActivityEntersBackground {
      main.post {
        foreground = false
        active?.close()
      }
    }
    OnDestroy {
      main.post {
        active?.close()
        worker.shutdown()
      }
    }
  }

  private inner class Preview(val host: Activity, val promise: Promise) {
    val dialog = Dialog(host, android.R.style.Theme_Material_Light_NoActionBar)
    val view = LinearLayout(host).apply { orientation = LinearLayout.VERTICAL }
    val buttons = LinearLayout(host).apply { gravity = Gravity.CENTER }
    val image = ImageView(host)
    var player: VideoView? = null
    var temp: File? = null

    fun open(bytes: ByteArray, ext: String) {
      dialog.setContentView(view)
      dialog.window?.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
      dialog.setOnDismissListener { close() }
      runCatching { dialog.show() }.onFailure { close(true); return }
      view.addView(buttons)
      button("Close") { close() }
      val cache = File(host.cacheDir, "VibesboardPreview")
      worker.execute {
        val file = runCatching {
          cache.mkdirs()
          cache.listFiles()?.forEach { it.delete() }
          File.createTempFile("file", "." + ext, cache).apply { writeBytes(bytes) }
        }.getOrNull()
        main.post {
          if (active !== this) {
            file?.delete()
          } else if (file == null) {
            close(true)
          } else {
            temp = file
            when (ext) {
              "jpg", "png", "gif", "webp" -> showPhoto(file)
              "pdf" -> showDocument(file)
              else -> play(file)
            }
          }
        }
      }
    }

    fun close(error: Boolean = false) {
      if (active !== this) return
      active = null
      player?.stopPlayback()
      dialog.dismiss()
      temp?.delete()
      if (error) promise.reject("ERR_PREVIEW", "Could not preview this file on this phone.", null)
      else promise.resolve()
    }

    private fun button(label: String, action: () -> Unit): Button =
      Button(host).apply {
        text = label
        setOnClickListener { action() }
        buttons.addView(this)
      }

    private fun showPhoto(file: File) {
      view.addView(image, MATCH_PARENT, MATCH_PARENT)
      worker.execute {
        val options = BitmapFactory.Options().apply {
          inJustDecodeBounds = true
          inSampleSize = 1
        }
        BitmapFactory.decodeFile(file.path, options)
        while (max(options.outWidth, options.outHeight) / options.inSampleSize > 2048) {
          options.inSampleSize *= 2
        }
        options.inJustDecodeBounds = false
        val bitmap = BitmapFactory.decodeFile(file.path, options)
        main.post {
          if (active === this) {
            if (bitmap != null) image.setImageBitmap(bitmap) else close(true)
          }
        }
      }
    }

    private fun showDocument(file: File) {
      view.addView(image, MATCH_PARENT, MATCH_PARENT)
      var index = 0
      lateinit var previous: Button
      lateinit var next: Button
      val label = TextView(host)
      fun load() {
        previous.isEnabled = false
        next.isEnabled = false
        worker.execute {
          val page = runCatching { render(file, index) }.getOrNull()
          main.post {
            if (active === this) {
              if (page == null) close(true) else {
                image.setImageBitmap(page.first)
                label.text = "${index + 1} / ${page.second}"
                previous.isEnabled = index > 0
                next.isEnabled = index + 1 < page.second
              }
            }
          }
        }
      }
      previous = button("Prev") { index--; load() }
      buttons.addView(label)
      next = button("Next") { index++; load() }
      load()
    }

    private fun render(file: File, index: Int): Pair<Bitmap, Int> {
      val descriptor = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
      val pdf = try { PdfRenderer(descriptor) } catch (error: Exception) {
        descriptor.close()
        throw error
      }
      return pdf.use { document ->
        document.openPage(index).use { page ->
          val scale = 2048f / max(page.width, page.height).coerceAtLeast(1)
          val bitmap = Bitmap.createBitmap(
            (page.width * scale).toInt().coerceIn(1,2048), (page.height * scale).toInt().coerceIn(1,2048), Bitmap.Config.ARGB_8888
          )
          bitmap.eraseColor(Color.WHITE)
          page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
          bitmap to document.pageCount
        }
      }
    }

    private fun play(file: File) {
      val video = VideoView(host)
      player = video
      view.addView(video, MATCH_PARENT, MATCH_PARENT)
      val toggle = button("Play") {
        if (video.isPlaying) video.pause() else video.start()
        (buttons.getChildAt(1) as Button).text = if (video.isPlaying) "Pause" else "Play"
      }
      toggle.isEnabled = false
      video.setMediaController(MediaController(host))
      video.setOnPreparedListener { toggle.isEnabled = true }
      video.setOnCompletionListener { toggle.text = "Play" }
      video.setOnErrorListener { _, _, _ -> close(true); true }
      video.setVideoPath(file.absolutePath)
    }
  }
}
