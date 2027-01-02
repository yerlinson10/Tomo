package com.tomo.reader

import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.os.Bundle
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.webkit.JavascriptInterface
import android.webkit.WebView
import com.k2fsa.sherpa.onnx.OfflineTts
import com.k2fsa.sherpa.onnx.OfflineTtsConfig
import com.k2fsa.sherpa.onnx.OfflineTtsKokoroModelConfig
import com.k2fsa.sherpa.onnx.OfflineTtsModelConfig
import com.k2fsa.sherpa.onnx.OfflineTtsVitsModelConfig
import org.json.JSONObject
import java.io.File
import java.util.Locale
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger

class OfflineTtsBridge(
  private val context: Context,
  private val webView: WebView,
) {
  private val executor = Executors.newSingleThreadExecutor()
  private val generation = AtomicInteger(0)

  @Volatile
  private var activeTrack: AudioTrack? = null

  private var piperTts: OfflineTts? = null
  private var piperKey: String = ""

  private var systemTts: TextToSpeech? = null
  private var systemTtsReady = false
  private var pendingSystemSpeech: PendingSystemSpeech? = null

  private data class PendingSystemSpeech(
    val gen: Int,
    val requestId: Int,
    val text: String,
    val lang: String,
    val speed: Float,
  )

  @JavascriptInterface
  fun isAvailable(): Boolean = true

  @JavascriptInterface
  fun speakPiper(
    requestId: Int,
    modelPath: String,
    tokensPath: String,
    dataDir: String,
    text: String,
    speed: Float,
  ) {
    val gen = generation.incrementAndGet()
    stopAudioAndSystem()

    val cleanText = text.replace(Regex("\\s+"), " ").trim()
    if (cleanText.isEmpty()) {
      dispatchEvent(requestId, "end", null)
      return
    }

    val safeSpeed = speed.coerceIn(0.5f, 2.0f)
    executor.execute {
      if (generation.get() != gen) return@execute
      var track: AudioTrack? = null
      try {
        val tts = getOrCreatePiper(modelPath, tokensPath, dataDir)
        if (generation.get() != gen) return@execute

        val sampleRate = tts.sampleRate()
        val minBuf = AudioTrack.getMinBufferSize(
          sampleRate,
          AudioFormat.CHANNEL_OUT_MONO,
          AudioFormat.ENCODING_PCM_FLOAT,
        ).coerceAtLeast(sampleRate * 4 / 5)

        track = AudioTrack.Builder()
          .setAudioAttributes(
            AudioAttributes.Builder()
              .setUsage(AudioAttributes.USAGE_MEDIA)
              .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
              .build()
          )
          .setAudioFormat(
            AudioFormat.Builder()
              .setEncoding(AudioFormat.ENCODING_PCM_FLOAT)
              .setSampleRate(sampleRate)
              .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
              .build()
          )
          .setBufferSizeInBytes(minBuf)
          .setTransferMode(AudioTrack.MODE_STREAM)
          .build()

        activeTrack = track
        track.play()

        var samplesWritten = 0L
        tts.generateWithCallback(text = cleanText, sid = 0, speed = safeSpeed) { samples ->
          if (generation.get() != gen) {
            0
          } else {
            var offset = 0
            while (offset < samples.size && generation.get() == gen) {
              val written = track.write(
                samples,
                offset,
                samples.size - offset,
                AudioTrack.WRITE_BLOCKING,
              )
              if (written <= 0) break
              offset += written
              samplesWritten += written.toLong()
            }
            if (generation.get() == gen) 1 else 0
          }
        }

        if (generation.get() == gen) {
          // Wait briefly so AudioTrack drains the final buffered frames before ending
          val playHead = track.playbackHeadPosition.toLong() and 0xFFFFFFFFL
          val remainingFrames = (samplesWritten - playHead).coerceAtLeast(0L)
          val remainingMs = (remainingFrames * 1000L / sampleRate).coerceAtMost(2000L)
          if (remainingMs > 0) {
            val deadline = System.currentTimeMillis() + remainingMs + 40L
            while (generation.get() == gen && System.currentTimeMillis() < deadline) {
              Thread.sleep(25L)
            }
          }
        }

        if (generation.get() == gen) {
          dispatchEvent(requestId, "end", null)
        }
      } catch (t: Throwable) {
        if (generation.get() == gen) {
          dispatchEvent(requestId, "error", t.message ?: "Error al sintetizar voz offline")
        }
      } finally {
        if (activeTrack === track) {
          activeTrack = null
        }
        try {
          track?.stop()
        } catch (_: Throwable) {
        }
        try {
          track?.release()
        } catch (_: Throwable) {
        }
      }
    }
  }

  @JavascriptInterface
  fun speakKokoro(
    requestId: Int,
    modelPath: String,
    voicesPath: String,
    tokensPath: String,
    dataDir: String,
    lang: String,
    speakerId: Int,
    text: String,
    speed: Float,
  ) {
    val gen = generation.incrementAndGet()
    stopAudioAndSystem()

    val cleanText = text.replace(Regex("\\s+"), " ").trim()
    if (cleanText.isEmpty()) {
      dispatchEvent(requestId, "end", null)
      return
    }

    val safeSpeed = speed.coerceIn(0.5f, 2.0f)
    executor.execute {
      if (generation.get() != gen) return@execute
      var track: AudioTrack? = null
      try {
        val tts = getOrCreateKokoro(modelPath, voicesPath, tokensPath, dataDir, lang)
        if (generation.get() != gen) return@execute

        val sampleRate = tts.sampleRate()
        val minBuf = AudioTrack.getMinBufferSize(
          sampleRate,
          AudioFormat.CHANNEL_OUT_MONO,
          AudioFormat.ENCODING_PCM_FLOAT,
        ).coerceAtLeast(sampleRate * 4 / 5)

        track = AudioTrack.Builder()
          .setAudioAttributes(
            AudioAttributes.Builder()
              .setUsage(AudioAttributes.USAGE_MEDIA)
              .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
              .build()
          )
          .setAudioFormat(
            AudioFormat.Builder()
              .setEncoding(AudioFormat.ENCODING_PCM_FLOAT)
              .setSampleRate(sampleRate)
              .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
              .build()
          )
          .setBufferSizeInBytes(minBuf)
          .setTransferMode(AudioTrack.MODE_STREAM)
          .build()

        activeTrack = track
        track.play()

        var samplesWritten = 0L
        tts.generateWithCallback(text = cleanText, sid = speakerId, speed = safeSpeed) { samples ->
          if (generation.get() != gen) {
            0
          } else {
            var offset = 0
            while (offset < samples.size && generation.get() == gen) {
              val written = track.write(
                samples,
                offset,
                samples.size - offset,
                AudioTrack.WRITE_BLOCKING,
              )
              if (written <= 0) break
              offset += written
              samplesWritten += written.toLong()
            }
            if (generation.get() == gen) 1 else 0
          }
        }

        if (generation.get() == gen) {
          val playHead = track.playbackHeadPosition.toLong() and 0xFFFFFFFFL
          val remainingFrames = (samplesWritten - playHead).coerceAtLeast(0L)
          val remainingMs = (remainingFrames * 1000L / sampleRate).coerceAtMost(2000L)
          if (remainingMs > 0) {
            val deadline = System.currentTimeMillis() + remainingMs + 40L
            while (generation.get() == gen && System.currentTimeMillis() < deadline) {
              Thread.sleep(25L)
            }
          }
        }

        if (generation.get() == gen) {
          dispatchEvent(requestId, "end", null)
        }
      } catch (t: Throwable) {
        if (generation.get() == gen) {
          dispatchEvent(requestId, "error", t.message ?: "Error al sintetizar Kokoro-82M")
        }
      } finally {
        if (activeTrack === track) {
          activeTrack = null
        }
        try {
          track?.stop()
        } catch (_: Throwable) {
        }
        try {
          track?.release()
        } catch (_: Throwable) {
        }
      }
    }
  }

  @JavascriptInterface
  fun speakSystem(requestId: Int, text: String, lang: String, speed: Float) {
    val gen = generation.incrementAndGet()
    stopAudioAndSystem()

    val cleanText = text.replace(Regex("\\s+"), " ").trim()
    if (cleanText.isEmpty()) {
      dispatchEvent(requestId, "end", null)
      return
    }

    val safeSpeed = speed.coerceIn(0.5f, 2.0f)
    webView.post {
      if (generation.get() != gen) return@post
      val job = PendingSystemSpeech(gen, requestId, cleanText, lang, safeSpeed)
      if (systemTts == null) {
        pendingSystemSpeech = job
        systemTts = TextToSpeech(context.applicationContext) { status ->
          webView.post {
            if (status == TextToSpeech.SUCCESS) {
              systemTtsReady = true
              systemTts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(utteranceId: String?) {}

                override fun onDone(utteranceId: String?) {
                  handleSystemUtteranceDone(utteranceId, null)
                }

                @Deprecated("Deprecated in Java")
                override fun onError(utteranceId: String?) {
                  handleSystemUtteranceDone(utteranceId, "Error del motor TTS del sistema")
                }

                override fun onError(utteranceId: String?, errorCode: Int) {
                  handleSystemUtteranceDone(utteranceId, "Error TTS del sistema ($errorCode)")
                }
              })
              val queued = pendingSystemSpeech
              pendingSystemSpeech = null
              if (queued != null && generation.get() == queued.gen) {
                runSystemSpeak(queued)
              }
            } else {
              systemTtsReady = false
              val queued = pendingSystemSpeech
              pendingSystemSpeech = null
              if (queued != null && generation.get() == queued.gen) {
                dispatchEvent(
                  queued.requestId,
                  "error",
                  "No hay voces del sistema disponibles"
                )
              }
            }
          }
        }
      } else if (!systemTtsReady) {
        pendingSystemSpeech = job
      } else {
        runSystemSpeak(job)
      }
    }
  }

  @JavascriptInterface
  fun stop() {
    generation.incrementAndGet()
    pendingSystemSpeech = null
    stopAudioAndSystem()
  }

  @JavascriptInterface
  fun openSystemTtsSettings() {
    try {
      val intent = Intent(TextToSpeech.Engine.ACTION_INSTALL_TTS_DATA).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      context.startActivity(intent)
    } catch (_: Throwable) {
      try {
        val fallback = Intent("com.android.settings.TTS_SETTINGS").apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(fallback)
      } catch (_: Throwable) {
      }
    }
  }

  fun release() {
    generation.incrementAndGet()
    pendingSystemSpeech = null
    stopAudioAndSystem()
    executor.execute {
      try {
        piperTts?.free()
      } catch (_: Throwable) {
      }
      piperTts = null
      piperKey = ""
    }
    try {
      systemTts?.shutdown()
    } catch (_: Throwable) {
    }
    systemTts = null
    systemTtsReady = false
    executor.shutdown()
  }

  private fun stopAudioAndSystem() {
    val track = activeTrack
    activeTrack = null
    try {
      track?.pause()
      track?.flush()
      track?.stop()
    } catch (_: Throwable) {
    }
    try {
      systemTts?.stop()
    } catch (_: Throwable) {
    }
  }

  private fun getOrCreatePiper(
    modelPath: String,
    tokensPath: String,
    dataDir: String,
  ): OfflineTts {
    val key = "$modelPath|$tokensPath|$dataDir"
    val existing = piperTts
    if (existing != null && piperKey == key) {
      return existing
    }

    require(File(modelPath).isFile) { "Modelo de voz no encontrado: $modelPath" }
    require(File(tokensPath).isFile) { "tokens.txt no encontrado: $tokensPath" }
    require(File(dataDir).isDirectory) { "espeak-ng-data no encontrado: $dataDir" }

    try {
      existing?.free()
    } catch (_: Throwable) {
    }
    piperTts = null
    piperKey = ""

    val config = OfflineTtsConfig(
      model = OfflineTtsModelConfig(
        vits = OfflineTtsVitsModelConfig(
          model = modelPath,
          tokens = tokensPath,
          dataDir = dataDir,
        ),
        numThreads = 2,
        debug = false,
        provider = "cpu",
      ),
      maxNumSentences = 1,
    )
    val created = OfflineTts(assetManager = null, config = config)
    piperTts = created
    piperKey = key
    return created
  }

  private fun getOrCreateKokoro(
    modelPath: String,
    voicesPath: String,
    tokensPath: String,
    dataDir: String,
    lang: String,
  ): OfflineTts {
    val key = "kokoro|$modelPath|$voicesPath|$tokensPath|$dataDir|$lang"
    val existing = piperTts
    if (existing != null && piperKey == key) {
      return existing
    }

    require(File(modelPath).isFile) { "Modelo Kokoro no encontrado: $modelPath" }
    require(File(voicesPath).isFile) { "voices.bin no encontrado: $voicesPath" }
    require(File(tokensPath).isFile) { "tokens.txt no encontrado: $tokensPath" }
    require(File(dataDir).isDirectory) { "espeak-ng-data no encontrado: $dataDir" }

    try {
      existing?.free()
    } catch (_: Throwable) {
    }
    piperTts = null
    piperKey = ""

    val config = OfflineTtsConfig(
      model = OfflineTtsModelConfig(
        kokoro = OfflineTtsKokoroModelConfig(
          model = modelPath,
          voices = voicesPath,
          tokens = tokensPath,
          dataDir = dataDir,
          lang = lang,
        ),
        numThreads = 2,
        debug = false,
        provider = "cpu",
      ),
      maxNumSentences = 1,
    )
    val created = OfflineTts(assetManager = null, config = config)
    piperTts = created
    piperKey = key
    return created
  }

  private fun runSystemSpeak(job: PendingSystemSpeech) {
    val tts = systemTts ?: return
    val locale = Locale.forLanguageTag(job.lang.replace('_', '-'))
    val langResult = tts.setLanguage(locale)
    if (langResult == TextToSpeech.LANG_MISSING_DATA || langResult == TextToSpeech.LANG_NOT_SUPPORTED) {
      dispatchEvent(
        job.requestId,
        "error",
        "Tu teléfono no tiene instalada una voz para ${job.lang}"
      )
      return
    }
    tts.setSpeechRate(job.speed)
    val utteranceId = "${job.gen}:${job.requestId}"
    val params = Bundle()
    val rc = tts.speak(job.text, TextToSpeech.QUEUE_FLUSH, params, utteranceId)
    if (rc == TextToSpeech.ERROR) {
      dispatchEvent(job.requestId, "error", "No se pudo iniciar la lectura")
    }
  }

  private fun handleSystemUtteranceDone(utteranceId: String?, errorMessage: String?) {
    if (utteranceId == null) return
    val parts = utteranceId.split(":")
    if (parts.size != 2) return
    val gen = parts[0].toIntOrNull() ?: return
    val requestId = parts[1].toIntOrNull() ?: return
    if (generation.get() != gen) return
    if (errorMessage != null) {
      dispatchEvent(requestId, "error", errorMessage)
    } else {
      dispatchEvent(requestId, "end", null)
    }
  }

  private fun dispatchEvent(requestId: Int, type: String, message: String?) {
    val payload = JSONObject().apply {
      put("id", requestId)
      put("type", type)
      if (message != null) put("message", message)
    }
    webView.post {
      webView.evaluateJavascript(
        "window.__TOMO_TTS_EVENT__ && window.__TOMO_TTS_EVENT__(${payload});",
        null,
      )
    }
  }
}
