package com.linguapath.app.media

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.withTimeoutOrNull
import java.util.Locale
import java.util.UUID

private const val TTS_START_TIMEOUT_MS = 5_000L

/**
 * Text-to-speech for listening exercises. Works offline when the device has a
 * language pack installed; falls back to the default voice otherwise.
 */
class TtsEngine(context: Context) {

    private val ready = CompletableDeferred<Boolean>()
    private var locale: Locale = Locale.US
    private val tts: TextToSpeech = TextToSpeech(context.applicationContext) { status ->
        ready.complete(status == TextToSpeech.SUCCESS)
    }

    init {
        tts.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(utteranceId: String?) = Unit
            override fun onDone(utteranceId: String?) = Unit
            @Deprecated("Deprecated in Java")
            override fun onError(utteranceId: String?) = Unit
        })
    }

    suspend fun speak(text: String, languageTag: String, rate: Float) {
        // Never wait forever for the engine: if it failed to start, stay silent instead of hanging.
        val engineReady = withTimeoutOrNull(TTS_START_TIMEOUT_MS) { ready.await() } == true
        if (!engineReady) return
        runCatching {
            locale = Locale.forLanguageTag(languageTag)
            tts.language = locale
            tts.setSpeechRate(rate)
            tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, UUID.randomUUID().toString())
        }
    }

    fun stop() {
        tts.stop()
    }

    fun shutdown() {
        tts.stop()
        tts.shutdown()
    }
}

sealed interface SpeechEvent {
    data class Partial(val text: String) : SpeechEvent
    data class Final(val text: String) : SpeechEvent
    data class Failed(val code: Int) : SpeechEvent
    data object Ready : SpeechEvent
}

/**
 * One-shot speech recognition for speaking exercises. Must be collected on the
 * main thread because the platform recogniser requires it.
 */
fun listenOnce(context: Context, languageTag: String): Flow<SpeechEvent> = callbackFlow {
    val recognizer = SpeechRecognizer.createSpeechRecognizer(context)
    val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
        putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
        putExtra(RecognizerIntent.EXTRA_LANGUAGE, languageTag)
        putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
        putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3)
        putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, context.packageName)
    }

    recognizer.setRecognitionListener(object : RecognitionListener {
        override fun onReadyForSpeech(params: Bundle?) {
            trySend(SpeechEvent.Ready)
        }

        override fun onPartialResults(partialResults: Bundle?) {
            partialResults.firstResult()?.let { trySend(SpeechEvent.Partial(it)) }
        }

        override fun onResults(results: Bundle?) {
            trySend(SpeechEvent.Final(results.firstResult().orEmpty()))
            close()
        }

        override fun onError(error: Int) {
            trySend(SpeechEvent.Failed(error))
            close()
        }

        override fun onBeginningOfSpeech() = Unit
        override fun onRmsChanged(rmsdB: Float) = Unit
        override fun onBufferReceived(buffer: ByteArray?) = Unit
        override fun onEndOfSpeech() = Unit
        override fun onEvent(eventType: Int, params: Bundle?) = Unit
    })

    recognizer.startListening(intent)
    awaitClose {
        recognizer.stopListening()
        recognizer.destroy()
    }
}

private fun Bundle?.firstResult(): String? =
    this?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()

/** True when the device has a recogniser that can be used for speaking practice. */
fun speechAvailable(context: Context): Boolean = SpeechRecognizer.isRecognitionAvailable(context)
