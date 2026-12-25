package com.savageahsan.pulserunner;

import android.app.Activity;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;

/** The Android app: a full-screen web view that serves the built game from inside the app. */
public class MainActivity extends Activity {
  // An address of its own, answered from the app: browsers refuse script modules from plain files.
  // Saves belong to this address, so changing it would wipe everyone's progress.
  private static final String HOST = "game.pulserunner.invalid";
  private static final Map<String, String> TYPES = new HashMap<>();
  static {
    String[] t = { "html", "text/html", "js", "text/javascript", "css", "text/css", "json", "application/json", "webp", "image/webp", "png", "image/png",
      "jpg", "image/jpeg", "svg", "image/svg+xml", "wasm", "application/wasm", "m4a", "audio/mp4", "mp3", "audio/mpeg", "woff2", "font/woff2" };
    for (int i = 0; i < t.length; i += 2) TYPES.put(t[i], t[i + 1]);
  }
  private WebView web;

  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    open();
  }

  private void open() {
    web = new WebView(this);
    web.setBackgroundColor(0xFF0A3338);
    web.setOverScrollMode(View.OVER_SCROLL_NEVER);
    web.setVerticalScrollBarEnabled(false);
    web.setHorizontalScrollBarEnabled(false);
    web.setHapticFeedbackEnabled(false);
    web.setOnLongClickListener(v -> true);   // no text-selection handles in the middle of a run
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setMediaPlaybackRequiresUserGesture(false);
    s.setTextZoom(100);
    s.setAllowFileAccess(false);
    web.setWebViewClient(new WebViewClient() {
      @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
        return HOST.equals(r.getUrl().getHost()) ? serve(r.getUrl()) : null;
      }
      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return !HOST.equals(r.getUrl().getHost()); }
      // Android stops the page when the phone runs short of memory; start it again rather than close
      @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
        v.destroy();
        open();
        return true;
      }
    });
    setContentView(web);
    web.loadUrl("https://" + HOST + "/index.html");
    fill();
  }

  private WebResourceResponse serve(Uri url) {
    String path = url.getPath(), type = TYPES.get(path.substring(path.lastIndexOf('.') + 1).toLowerCase(java.util.Locale.ROOT));
    if (type == null) type = "application/octet-stream";
    String text = type.startsWith("text/") || type.endsWith("json") || type.endsWith("xml") ? "utf-8" : null;
    try {
      return new WebResourceResponse(type, text, 200, "OK", Collections.singletonMap("Cache-Control", "no-cache"), getAssets().open("www" + path));
    } catch (IOException missing) {
      return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
    }
  }

  @SuppressWarnings("deprecation")   // the replacement needs Android 11
  private void fill() {
    getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
      | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
  }

  @Override public void onWindowFocusChanged(boolean has) { super.onWindowFocusChanged(has); if (has) fill(); }
  @Override protected void onPause() { web.onPause(); super.onPause(); }
  @Override protected void onResume() { super.onResume(); web.onResume(); }
  @Override protected void onDestroy() { web.destroy(); super.onDestroy(); }
  // Back leaves the game waiting, not closed
  @Override public void onBackPressed() { moveTaskToBack(true); }
}
