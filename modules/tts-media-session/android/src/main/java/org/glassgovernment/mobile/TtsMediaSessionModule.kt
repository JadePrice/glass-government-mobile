package org.glassgovernment.mobile

import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import androidx.core.content.ContextCompat
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.util.concurrent.atomic.AtomicBoolean

class SpeakPageOptions : Record {
  @Field
  var text: String = ""

  @Field
  var title: String = ""

  @Field
  var page: Int = 1

  @Field
  var totalPages: Int = 1

  @Field
  var rate: Double? = null

  @Field
  var voiceId: String? = null
}

class TtsMediaSessionModule : Module() {
  private var voiceLoaderTts: TextToSpeech? = null

  override fun definition() = ModuleDefinition {
    Name("TtsMediaSession")

    Events(
      "onRemotePlay",
      "onRemotePause",
      "onRemoteNextPage",
      "onRemotePrevPage",
      "onPageFinished",
      "onStopped",
      "onError"
    )

    OnCreate {
      TtsPlaybackService.eventSink = { eventName, payload ->
        sendEvent(eventName, payload)
      }
    }

    OnDestroy {
      TtsPlaybackService.eventSink = null
      voiceLoaderTts?.shutdown()
      voiceLoaderTts = null
    }

    AsyncFunction("speakPage") { options: SpeakPageOptions ->
      val context = requireContext()
      TtsPlaybackService.pendingText = options.text
      val intent = Intent(context, TtsPlaybackService::class.java).apply {
        action = TtsPlaybackService.ACTION_SPEAK
        if (options.text.length <= 100_000) {
          putExtra(TtsPlaybackService.EXTRA_TEXT, options.text)
        }
        putExtra(TtsPlaybackService.EXTRA_TITLE, options.title)
        putExtra(TtsPlaybackService.EXTRA_PAGE, options.page)
        putExtra(TtsPlaybackService.EXTRA_TOTAL_PAGES, options.totalPages)
        options.rate?.let { putExtra(TtsPlaybackService.EXTRA_RATE, it.toFloat()) }
        options.voiceId?.let { putExtra(TtsPlaybackService.EXTRA_VOICE_ID, it) }
      }
      ContextCompat.startForegroundService(context, intent)
    }

    AsyncFunction("pause") {
      if (TtsPlaybackService.isRunning) {
        val context = requireContext()
        val intent = Intent(context, TtsPlaybackService::class.java).apply {
          action = TtsPlaybackService.ACTION_PAUSE
        }
        context.startService(intent)
      }
    }

    AsyncFunction("resume") {
      val context = requireContext()
      val intent = Intent(context, TtsPlaybackService::class.java).apply {
        action = TtsPlaybackService.ACTION_RESUME
      }
      ContextCompat.startForegroundService(context, intent)
    }

    AsyncFunction("stop") {
      if (TtsPlaybackService.isRunning) {
        val context = requireContext()
        val intent = Intent(context, TtsPlaybackService::class.java).apply {
          action = TtsPlaybackService.ACTION_STOP
        }
        context.startService(intent)
      }
    }

    AsyncFunction("setRate") { rate: Double ->
      if (TtsPlaybackService.isRunning) {
        val context = requireContext()
        val intent = Intent(context, TtsPlaybackService::class.java).apply {
          action = TtsPlaybackService.ACTION_SET_RATE
          putExtra(TtsPlaybackService.EXTRA_RATE, rate.toFloat())
        }
        context.startService(intent)
      }
    }

    AsyncFunction("getVoices") { promise: Promise ->
      val context = requireContext()
      val settled = AtomicBoolean(false)
      Handler(Looper.getMainLooper()).post {
        voiceLoaderTts?.shutdown()
        var tempTts: TextToSpeech? = null
        tempTts = TextToSpeech(context.applicationContext) { status ->
          try {
            if (settled.compareAndSet(false, true)) {
              if (status == TextToSpeech.SUCCESS) {
                val voices = tempTts?.voices?.map { voice ->
                  mapOf(
                    "id" to voice.name,
                    "name" to voice.name,
                    "language" to voice.locale.toLanguageTag()
                  )
                } ?: emptyList()
                promise.resolve(voices)
              } else {
                promise.resolve(emptyList<Map<String, String>>())
              }
            }
          } finally {
            tempTts?.shutdown()
            if (voiceLoaderTts === tempTts) {
              voiceLoaderTts = null
            }
          }
        }
        voiceLoaderTts = tempTts
      }
    }
  }

  private fun requireContext(): Context {
    return appContext.reactContext
      ?: throw IllegalStateException("React context is unavailable")
  }
}
