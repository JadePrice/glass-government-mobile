package org.glassgovernment.mobile

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.support.v4.media.MediaMetadataCompat
import android.support.v4.media.session.MediaSessionCompat
import android.support.v4.media.session.PlaybackStateCompat
import androidx.core.app.NotificationCompat
import androidx.media.app.NotificationCompat.MediaStyle
import java.util.UUID

class TtsPlaybackService : Service(), TextToSpeech.OnInitListener {
  private lateinit var audioManager: AudioManager
  private lateinit var mediaSession: MediaSessionCompat
  private var tts: TextToSpeech? = null
  private var ttsReady = false
  private var audioFocusRequest: AudioFocusRequest? = null
  private val mainHandler = Handler(Looper.getMainLooper())

  private var currentText = ""
  private var currentTitle = ""
  private var currentPage = 1
  private var currentTotalPages = 1
  private var currentRate = 1.0f
  private var currentVoiceId: String? = null
  private var currentSpeakBaseOffset = 0
  private var resumeOffset = 0
  private var activeUtteranceId: String? = null
  private var suppressNextCallbacks = false
  private var isPlaying = false
  private var isPaused = false
  private var pausedByAudioFocus = false
  private var pendingSpeakOnReady = false

  private val audioFocusListener = AudioManager.OnAudioFocusChangeListener { focusChange ->
    mainHandler.post {
      when (focusChange) {
        AudioManager.AUDIOFOCUS_LOSS,
        AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> {
          if (isPlaying) {
            pausedByAudioFocus = true
            pausePlayback()
            emitEvent("onRemotePause", emptyMap())
          }
        }
        AudioManager.AUDIOFOCUS_GAIN -> {
          if (pausedByAudioFocus && isPaused) {
            pausedByAudioFocus = false
            emitEvent("onRemotePlay", emptyMap())
          }
        }
      }
    }
  }

  override fun onCreate() {
    super.onCreate()
    isRunning = true
    audioManager = getSystemService(Context.AUDIO_SERVICE) as AudioManager
    createNotificationChannel()
    setupMediaSession()
    tts = TextToSpeech(applicationContext, this)
  }

  override fun onInit(status: Int) {
    mainHandler.post {
      if (status != TextToSpeech.SUCCESS) {
        ttsReady = false
        emitEvent("onError", mapOf("message" to "Android TextToSpeech initialization failed ($status)."))
        return@post
      }

      ttsReady = true
      tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
        override fun onStart(utteranceId: String?) {}

        override fun onRangeStart(utteranceId: String?, start: Int, end: Int, frame: Int) {
          if (utteranceId == activeUtteranceId) {
            resumeOffset = (currentSpeakBaseOffset + start).coerceIn(0, currentText.length)
          }
        }

        override fun onDone(utteranceId: String?) {
          mainHandler.post {
            if (!suppressNextCallbacks && utteranceId == activeUtteranceId && isPlaying) {
              val finishedPage = currentPage
              activeUtteranceId = null
              emitEvent("onPageFinished", mapOf("page" to finishedPage))
            }
          }
        }

        @Deprecated("Deprecated in Java")
        override fun onError(utteranceId: String?) {
          mainHandler.post {
            if (!suppressNextCallbacks && utteranceId == activeUtteranceId) {
              activeUtteranceId = null
              isPlaying = false
              emitEvent("onError", mapOf("message" to "Text-to-speech playback failed."))
            }
          }
        }

        override fun onError(utteranceId: String?, errorCode: Int) {
          mainHandler.post {
            if (!suppressNextCallbacks && utteranceId == activeUtteranceId) {
              activeUtteranceId = null
              isPlaying = false
              emitEvent("onError", mapOf("message" to "Text-to-speech playback error ($errorCode)."))
            }
          }
        }
      })

      if (pendingSpeakOnReady) {
        pendingSpeakOnReady = false
        speakFromOffset(resumeOffset)
      }
    }
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      ACTION_SPEAK -> {
        currentText = pendingText ?: intent.getStringExtra(EXTRA_TEXT) ?: ""
        pendingText = null
        currentTitle = intent.getStringExtra(EXTRA_TITLE) ?: ""
        currentPage = (intent.getIntExtra(EXTRA_PAGE, 1)).coerceAtLeast(1)
        currentTotalPages = (intent.getIntExtra(EXTRA_TOTAL_PAGES, 1)).coerceAtLeast(1)
        if (intent.hasExtra(EXTRA_RATE)) {
          currentRate = intent.getFloatExtra(EXTRA_RATE, 1.0f).coerceIn(0.5f, 2.0f)
        }
        currentVoiceId = intent.getStringExtra(EXTRA_VOICE_ID)
        resumeOffset = 0
        pausedByAudioFocus = false
        startOrResumePlayback()
      }
      ACTION_PAUSE -> {
        pausedByAudioFocus = false
        pausePlayback()
      }
      ACTION_RESUME -> {
        pausedByAudioFocus = false
        startOrResumePlayback()
      }
      ACTION_SET_RATE -> {
        currentRate = intent.getFloatExtra(EXTRA_RATE, 1.0f).coerceIn(0.5f, 2.0f)
        updateMediaSession(isPlaying)
        if (isPlaying) {
          speakFromOffset(resumeOffset)
        }
      }
      ACTION_STOP -> {
        stopPlaybackAndService()
      }
      ACTION_REMOTE_PLAY -> {
        emitEvent("onRemotePlay", emptyMap())
      }
      ACTION_REMOTE_PAUSE -> {
        emitEvent("onRemotePause", emptyMap())
      }
      ACTION_REMOTE_NEXT -> {
        emitEvent("onRemoteNextPage", emptyMap())
      }
      ACTION_REMOTE_PREV -> {
        emitEvent("onRemotePrevPage", emptyMap())
      }
    }
    return START_NOT_STICKY
  }

  override fun onBind(intent: Intent?): IBinder? = null

  // Swiped away while paused: nothing is playing, so do not stay in the foreground.
  // While playing it keeps going, and the notification still controls it.
  override fun onTaskRemoved(rootIntent: Intent?) {
    super.onTaskRemoved(rootIntent)
    if (!isPlaying) {
      emitEvent("onStopped", emptyMap())
      stopPlaybackAndService()
    }
  }

  override fun onDestroy() {
    isRunning = false
    suppressNextCallbacks = true
    tts?.stop()
    tts?.shutdown()
    tts = null
    abandonAudioFocus()
    mediaSession.isActive = false
    mediaSession.release()
    super.onDestroy()
  }

  private fun startOrResumePlayback() {
    isPlaying = true
    isPaused = false
    requestAudioFocus()
    mediaSession.isActive = true
    updateMediaSession(true)
    promoteToForeground(buildNotification(isPlaying = true))

    if (!ttsReady) {
      pendingSpeakOnReady = true
      return
    }
    speakFromOffset(resumeOffset)
  }

  private fun speakFromOffset(offset: Int) {
    val engine = tts ?: return
    val clampedOffset = offset.coerceIn(0, currentText.length)
    val remaining = currentText.substring(clampedOffset)
    if (remaining.isEmpty()) {
      isPlaying = false
      emitEvent("onPageFinished", mapOf("page" to currentPage))
      return
    }

    suppressNextCallbacks = true
    engine.stop()
    suppressNextCallbacks = false

    engine.setSpeechRate(currentRate)
    val voiceId = currentVoiceId
    if (!voiceId.isNullOrEmpty()) {
      engine.voices?.firstOrNull { it.name == voiceId }?.let { matchingVoice ->
        engine.voice = matchingVoice
      }
    }

    currentSpeakBaseOffset = clampedOffset
    val utteranceId = UUID.randomUUID().toString()
    activeUtteranceId = utteranceId
    val params = Bundle().apply {
      putString(TextToSpeech.Engine.KEY_PARAM_UTTERANCE_ID, utteranceId)
    }
    engine.speak(remaining, TextToSpeech.QUEUE_FLUSH, params, utteranceId)
  }

  private fun pausePlayback() {
    if (!isPlaying && isPaused) return
    isPlaying = false
    isPaused = true
    suppressNextCallbacks = true
    activeUtteranceId = null
    tts?.stop()
    suppressNextCallbacks = false
    abandonAudioFocus()
    updateMediaSession(false)
    val notificationManager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    notificationManager.notify(NOTIFICATION_ID, buildNotification(isPlaying = false))
  }

  private fun stopPlaybackAndService() {
    isPlaying = false
    isPaused = false
    pausedByAudioFocus = false
    pendingSpeakOnReady = false
    suppressNextCallbacks = true
    activeUtteranceId = null
    tts?.stop()
    suppressNextCallbacks = false
    abandonAudioFocus()
    mediaSession.isActive = false
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
      stopForeground(STOP_FOREGROUND_REMOVE)
    } else {
      @Suppress("DEPRECATION")
      stopForeground(true)
    }
    stopSelf()
  }

  private fun setupMediaSession() {
    mediaSession = MediaSessionCompat(this, "GlassGovernmentTts").apply {
      setCallback(object : MediaSessionCompat.Callback() {
        override fun onPlay() {
          emitEvent("onRemotePlay", emptyMap())
        }

        override fun onPause() {
          emitEvent("onRemotePause", emptyMap())
        }

        override fun onSkipToNext() {
          emitEvent("onRemoteNextPage", emptyMap())
        }

        override fun onSkipToPrevious() {
          emitEvent("onRemotePrevPage", emptyMap())
        }

        override fun onStop() {
          emitEvent("onRemotePause", emptyMap())
        }
      })
    }
  }

  private fun updateMediaSession(playing: Boolean) {
    val label = "Page $currentPage of $currentTotalPages · Machine-read audio"
    val metadata = MediaMetadataCompat.Builder()
      .putString(MediaMetadataCompat.METADATA_KEY_TITLE, currentTitle)
      .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, label)
      .build()
    mediaSession.setMetadata(metadata)

    val stateCode = if (playing) PlaybackStateCompat.STATE_PLAYING else PlaybackStateCompat.STATE_PAUSED
    val actions = PlaybackStateCompat.ACTION_PLAY or
      PlaybackStateCompat.ACTION_PAUSE or
      PlaybackStateCompat.ACTION_PLAY_PAUSE or
      PlaybackStateCompat.ACTION_SKIP_TO_NEXT or
      PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS or
      PlaybackStateCompat.ACTION_STOP

    val playbackState = PlaybackStateCompat.Builder()
      .setActions(actions)
      .setState(stateCode, PlaybackStateCompat.PLAYBACK_POSITION_UNKNOWN, if (playing) currentRate else 0f)
      .build()
    mediaSession.setPlaybackState(playbackState)
  }

  private fun buildNotification(isPlaying: Boolean): Notification {
    val label = "Page $currentPage of $currentTotalPages · Machine-read audio"

    val prevIntent = servicePendingIntent(ACTION_REMOTE_PREV, 100)
    val playPauseIntent = servicePendingIntent(
      if (isPlaying) ACTION_REMOTE_PAUSE else ACTION_REMOTE_PLAY,
      101
    )
    val nextIntent = servicePendingIntent(ACTION_REMOTE_NEXT, 102)

    val playPauseIcon = if (isPlaying) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play
    val playPauseTitle = if (isPlaying) "Pause" else "Play"

    val smallIcon = if (applicationInfo.icon != 0) applicationInfo.icon else android.R.drawable.ic_btn_speak_now

    return NotificationCompat.Builder(this, CHANNEL_ID)
      .setSmallIcon(smallIcon)
      .setContentTitle(currentTitle.ifEmpty { "Glass Government Read Aloud" })
      .setContentText(label)
      .setSubText("Machine-read audio")
      .setOngoing(isPlaying)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .addAction(android.R.drawable.ic_media_previous, "Previous page", prevIntent)
      .addAction(playPauseIcon, playPauseTitle, playPauseIntent)
      .addAction(android.R.drawable.ic_media_next, "Next page", nextIntent)
      .setStyle(
        MediaStyle()
          .setMediaSession(mediaSession.sessionToken)
          .setShowActionsInCompactView(0, 1, 2)
      )
      .build()
  }

  private fun servicePendingIntent(action: String, requestCode: Int): PendingIntent {
    val intent = Intent(this, TtsPlaybackService::class.java).apply {
      this.action = action
    }
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    return PendingIntent.getService(this, requestCode, intent, flags)
  }

  private fun promoteToForeground(notification: Notification) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(
        NOTIFICATION_ID,
        notification,
        ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
      )
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
  }

  private fun createNotificationChannel() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      val existing = manager.getNotificationChannel(CHANNEL_ID)
      if (existing == null) {
        val channel = NotificationChannel(
          CHANNEL_ID,
          "Read Aloud Playback",
          NotificationManager.IMPORTANCE_LOW
        ).apply {
          description = "Controls for machine-read audio document playback."
          setShowBadge(false)
        }
        manager.createNotificationChannel(channel)
      }
    }
  }

  private fun requestAudioFocus() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val attributes = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_MEDIA)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
        .build()
      val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
        .setAudioAttributes(attributes)
        .setAcceptsDelayedFocusGain(false)
        .setOnAudioFocusChangeListener(audioFocusListener)
        .build()
      audioFocusRequest = request
      audioManager.requestAudioFocus(request)
    } else {
      @Suppress("DEPRECATION")
      audioManager.requestAudioFocus(
        audioFocusListener,
        AudioManager.STREAM_MUSIC,
        AudioManager.AUDIOFOCUS_GAIN
      )
    }
  }

  private fun abandonAudioFocus() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      audioFocusRequest?.let { request ->
        audioManager.abandonAudioFocusRequest(request)
      }
      audioFocusRequest = null
    } else {
      @Suppress("DEPRECATION")
      audioManager.abandonAudioFocus(audioFocusListener)
    }
  }

  private fun emitEvent(eventName: String, payload: Map<String, Any?>) {
    eventSink?.invoke(eventName, payload)
  }

  companion object {
    const val ACTION_SPEAK = "org.glassgovernment.mobile.tts.SPEAK"
    const val ACTION_PAUSE = "org.glassgovernment.mobile.tts.PAUSE"
    const val ACTION_RESUME = "org.glassgovernment.mobile.tts.RESUME"
    const val ACTION_STOP = "org.glassgovernment.mobile.tts.STOP"
    const val ACTION_SET_RATE = "org.glassgovernment.mobile.tts.SET_RATE"
    const val ACTION_REMOTE_PLAY = "org.glassgovernment.mobile.tts.REMOTE_PLAY"
    const val ACTION_REMOTE_PAUSE = "org.glassgovernment.mobile.tts.REMOTE_PAUSE"
    const val ACTION_REMOTE_NEXT = "org.glassgovernment.mobile.tts.REMOTE_NEXT"
    const val ACTION_REMOTE_PREV = "org.glassgovernment.mobile.tts.REMOTE_PREV"

    const val EXTRA_TEXT = "text"
    const val EXTRA_TITLE = "title"
    const val EXTRA_PAGE = "page"
    const val EXTRA_TOTAL_PAGES = "totalPages"
    const val EXTRA_RATE = "rate"
    const val EXTRA_VOICE_ID = "voiceId"

    private const val CHANNEL_ID = "gg_tts_read_aloud"
    private const val NOTIFICATION_ID = 4201

    @Volatile
    var isRunning: Boolean = false

    @Volatile
    var pendingText: String? = null

    @Volatile
    var eventSink: ((String, Map<String, Any?>) -> Unit)? = null
  }
}
