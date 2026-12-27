package com.vibesboard.speech

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import expo.modules.kotlin.Promise
import java.util.Locale

/** Own one local recognizer per turn. All callbacks and cleanup run on the main thread. */
internal class Dictation {
  private val main = Handler(Looper.getMainLooper())
  private var recognizer: SpeechRecognizer? = null
  private var pending: Promise? = null
  private val timeout = Runnable { finish(error = "Speech timed out. Try a shorter phrase or type your message.") }

  fun available(context: Context?): Boolean =
    context != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
      runCatching { SpeechRecognizer.isOnDeviceRecognitionAvailable(context) }.getOrDefault(false)

  fun start(context: Context?, promise: Promise) {
    finish()
    if (context == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.S || !available(context)) {
      promise.reject("ERR_OFFLINE_SPEECH", "Install an offline speech model or type your message.", null)
      return
    }
    if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
      promise.reject("ERR_MIC", "Allow microphone access in Settings or type your message.", null)
      return
    }
    pending = promise
    try {
      // PREFER_OFFLINE alone is only a hint. Never use the network-capable factory.
      val service = SpeechRecognizer.createOnDeviceSpeechRecognizer(context)
      recognizer = service
      service.setRecognitionListener(listener(promise))
      val request = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
        putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
        putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.getDefault().toLanguageTag())
        putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
        putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
      }
      main.postDelayed(timeout, 30000L)
      service.startListening(request)
    } catch (_: RuntimeException) {
      finish(error = "Could not start on-device speech. Check your offline language settings.")
    }
  }

  private fun listener(promise: Promise) = object : RecognitionListener {
    override fun onResults(results: Bundle?) {
      if (pending !== promise) return
      val phrase = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()
      if (phrase.isNullOrBlank()) finish(error = "No speech detected. Try again.")
      else finish(text = phrase)
    }

    override fun onError(error: Int) {
      if (pending !== promise) return
      val message = when (error) {
        SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT ->
          "No speech detected. Try again or type your message."
        SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS ->
          "Allow microphone access in Settings or type your message."
        SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED, SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE ->
          "Install an offline speech model for your device language or type your message."
        else -> "On-device listening stopped. Try again or type your message."
      }
      finish(error = message)
    }

    override fun onReadyForSpeech(params: Bundle?) = Unit
    override fun onBeginningOfSpeech() = Unit
    override fun onRmsChanged(rmsdB: Float) = Unit
    override fun onBufferReceived(buffer: ByteArray?) = Unit
    override fun onEndOfSpeech() = Unit
    override fun onPartialResults(partialResults: Bundle?) = Unit
    override fun onEvent(eventType: Int, params: Bundle?) = Unit
  }

  fun finish(text: String? = null, error: String? = null) {
    val promise = pending ?: return
    pending = null
    main.removeCallbacks(timeout)
    val service = recognizer
    recognizer = null
    runCatching { service?.cancel() }
    runCatching { service?.destroy() }
    if (error != null) promise.reject("ERR_DICTATION", error, null)
    else promise.resolve(text)
  }
}
