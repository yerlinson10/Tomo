package com.tomo.reader

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.view.WindowCompat
import org.json.JSONObject

class MainActivity : TauriActivity() {
  private var webViewRef: WebView? = null
  private var pendingExternalUri: String? = null
  private var ttsBridge: OfflineTtsBridge? = null

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    webViewRef = webView
    val bridge = OfflineTtsBridge(this, webView)
    ttsBridge = bridge
    webView.addJavascriptInterface(bridge, "__TOMO_ANDROID_TTS__")
    pendingExternalUri?.let { uri ->
      dispatchExternalUriToWebView(uri)
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    WindowCompat.setDecorFitsSystemWindows(window, false)
    captureIntent(intent)

    onBackPressedDispatcher.addCallback(
      this,
      object : OnBackPressedCallback(true) {
        override fun handleOnBackPressed() {
          val wv = webViewRef
          if (wv == null) {
            isEnabled = false
            onBackPressedDispatcher.onBackPressed()
            isEnabled = true
            return
          }
          wv.evaluateJavascript(
            "(function(){ return window.__TOMO_HANDLE_BACK__ ? Boolean(window.__TOMO_HANDLE_BACK__()) : false; })()"
          ) { result ->
            if (result != "true") {
              runOnUiThread {
                isEnabled = false
                onBackPressedDispatcher.onBackPressed()
                isEnabled = true
              }
            }
          }
        }
      }
    )
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    captureIntent(intent)
  }

  override fun onDestroy() {
    ttsBridge?.release()
    ttsBridge = null
    super.onDestroy()
  }

  private fun captureIntent(intent: Intent?) {
    if (intent == null) return
    val uri: Uri? = when (intent.action) {
      Intent.ACTION_VIEW -> intent.data
      Intent.ACTION_SEND -> {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
          intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
        } else {
          @Suppress("DEPRECATION")
          intent.getParcelableExtra(Intent.EXTRA_STREAM)
        }
      }
      else -> null
    }
    if (uri != null) {
      val uriStr = uri.toString()
      pendingExternalUri = uriStr
      dispatchExternalUriToWebView(uriStr)
    }
  }

  private fun dispatchExternalUriToWebView(uri: String) {
    val wv = webViewRef ?: return
    val quoted = JSONObject.quote(uri)
    wv.post {
      wv.evaluateJavascript(
        """
        (function(){
          var u = $quoted;
          if (window.__TOMO_ON_EXTERNAL_FILE__) {
            window.__TOMO_ON_EXTERNAL_FILE__(u);
          } else {
            window.__TOMO_PENDING_EXTERNAL_URI__ = u;
          }
        })();
        """.trimIndent(),
        null
      )
    }
  }
}
