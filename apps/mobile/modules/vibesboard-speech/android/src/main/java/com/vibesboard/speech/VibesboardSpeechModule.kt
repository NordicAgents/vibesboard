package com.vibesboard.speech

import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.Locale

class VibesboardSpeechModule : Module() {
  private val main = Handler(Looper.getMainLooper())
  private var engine: TextToSpeech? = null
  private var current: Promise? = null
  private val dictation = Dictation()
  private var foreground = true

  override fun definition() = ModuleDefinition {
    Name("VibesboardSpeech")

    AsyncFunction("prepare") { promise: Promise ->
      if (dictation.available(appContext.reactContext?.applicationContext)) promise.resolve()
      else promise.reject("ERR_OFFLINE_SPEECH", "On-device speech is unavailable. Install an offline speech model or type your message.", null)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("listen") { promise: Promise ->
      finish()
      if (foreground) dictation.start(appContext.reactContext?.applicationContext, promise)
      else promise.resolve(null)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("speak") { text: String, promise: Promise ->
      stop()
      val context = appContext.reactContext?.applicationContext
      if (!foreground || context == null || text.isBlank()) {
        promise.reject("ERR_SPEECH", "No text or speech service available.", null)
        return@AsyncFunction
      }
      current = promise
      try {
        engine = TextToSpeech(context) { status ->
          // The engine may initialize synchronously, or after a stop or a new tap.
          main.post {
            if (current === promise) {
              val ready = engine
              val started = status == TextToSpeech.SUCCESS && ready != null &&
                runCatching { play(ready, text, promise) }.getOrDefault(false)
              if (!started) finish("Install an offline voice in your system speech settings.")
            }
          }
        }
      } catch (_: RuntimeException) {
        finish("Speech is unavailable on this device.")
      }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("stop") { stop() }.runOnQueue(Queues.MAIN)
    OnActivityEntersForeground { main.post { foreground = true } }
    OnActivityEntersBackground {
      main.post {
        foreground = false
        stop()
      }
    }
    OnDestroy { main.post { stop() } }
  }

  private fun stop() {
    dictation.finish()
    finish()
  }

  private fun play(tts: TextToSpeech, text: String, promise: Promise): Boolean {
    val preferred = Locale.getDefault()
    val voice = tts.voices.orEmpty().filter {
      it.locale.language == preferred.language && !it.isNetworkConnectionRequired &&
        TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED !in it.features.orEmpty()
    }.maxWithOrNull(compareBy({ it.locale == preferred }, { it.quality })) ?: return false

    // Never ask the engine to fall back to a network voice.
    if (tts.setVoice(voice) != TextToSpeech.SUCCESS || tts.voice != voice) return false
    val listener = object : UtteranceProgressListener() {
      override fun onStart(id: String?) = Unit
      override fun onDone(id: String?) {
        if (id == text.length.toString()) complete(played = true)
      }
      override fun onStop(id: String?, interrupted: Boolean) = complete()
      @Deprecated("Required by UtteranceProgressListener")
      override fun onError(id: String?) = complete("Could not read this reply aloud.")
      private fun complete(error: String? = null, played: Boolean = false) {
        main.post { if (current === promise) finish(error, played) }
      }
    }
    if (tts.setOnUtteranceProgressListener(listener) != TextToSpeech.SUCCESS) return false
    val limit = TextToSpeech.getMaxSpeechInputLength()
    var start = 0
    while (start < text.length) {
      var end = minOf(text.length, start + limit)
      if (end < text.length) {
        val space = text.lastIndexOf(' ', end - 1)
        if (space > start + limit / 2) end = space + 1
        if (text[end - 1].isHighSurrogate()) end--
      }
      val accepted = tts.speak(text.substring(start, end), TextToSpeech.QUEUE_ADD, null, end.toString())
      if (accepted != TextToSpeech.SUCCESS) return false
      start = end
    }
    return true
  }

  private fun finish(error: String? = null, played: Boolean = false) {
    val promise = current ?: return
    current = null
    engine?.stop()
    engine?.shutdown()
    engine = null
    if (error == null) promise.resolve(played) else promise.reject("ERR_SPEECH", error, null)
  }
}
