package com.chromawake.iso;

import android.app.Activity;
import android.content.Context;
import android.os.Build;
import android.os.Bundle;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.InputStream;

public class MainActivity extends Activity {
  static final String HOST = "appassets.local";
  WebView web;
  // Native gamepad mirror (standard-mapping layout) used as fallback if WebView's Gamepad API reports no pad.
  final boolean[] btn = new boolean[17];
  final float[] ax = new float[4];
  volatile boolean padSeen = false;
  NativeUpdater updater;

  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    web = new WebView(this);
    setContentView(web);
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setMediaPlaybackRequiresUserGesture(false);
    s.setAllowFileAccess(false);
    s.setCacheMode(WebSettings.LOAD_NO_CACHE);
    web.setOverScrollMode(View.OVER_SCROLL_NEVER);
    web.setBackgroundColor(0xFFC8C4BC);
    web.setLayerType(View.LAYER_TYPE_HARDWARE, null);
    web.addJavascriptInterface(new Object() {
      @JavascriptInterface public String pad() {
        if (!padSeen) return "";
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < 17; i++) sb.append(btn[i] ? '1' : '0');
        sb.append(',').append(ax[0]).append(',').append(ax[1]).append(',').append(ax[2]).append(',').append(ax[3]);
        return sb.toString();
      }
    }, "NativePad");
    web.addJavascriptInterface(new Object() {
      @JavascriptInterface public void vibrate(int ms, int amplitude) { MainActivity.this.buzz(ms, amplitude); }
    }, "NativeHaptics");
    web.addJavascriptInterface(new Object() {
      @JavascriptInterface public void exit() { runOnUiThread(new Runnable() { public void run() { finish(); } }); }
    }, "NativeApp");
    updater = new NativeUpdater(this, web);
    web.addJavascriptInterface(updater, "NativeUpdater");
    web.setWebViewClient(new WebViewClient() {
      @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
        if (!HOST.equals(r.getUrl().getHost())) {
          return new WebResourceResponse("text/plain", "utf-8", 403, "Blocked", null, null); // fully offline
        }
        String path = r.getUrl().getPath();
        if (path == null || path.equals("/")) path = "/index.html";
        try {
          InputStream in = getAssets().open("www" + path);
          return new WebResourceResponse(mime(path), null, in);
        } catch (Exception e) {
          return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, null);
        }
      }
    });
    web.loadUrl("https://" + HOST + "/index.html");
    immersive();
  }

  // Rumble: prefer the attached gamepad's own motors (Odin built-in controls / paired pads), else the device vibrator.
  @SuppressWarnings("deprecation")
  void buzz(int ms, int amp) {
    try {
      if (ms < 1) return;
      ms = Math.min(ms, 400);
      amp = Math.max(1, Math.min(255, amp));
      Vibrator v = null;
      for (int id : InputDevice.getDeviceIds()) {
        InputDevice d = InputDevice.getDevice(id);
        if (d != null && isPadSource(d.getSources())) {
          Vibrator dv = d.getVibrator();
          if (dv != null && dv.hasVibrator()) { v = dv; break; }
        }
      }
      if (v == null) v = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
      if (v == null || !v.hasVibrator()) return;
      if (Build.VERSION.SDK_INT >= 26) {
        v.vibrate(VibrationEffect.createOneShot(ms, v.hasAmplitudeControl() ? amp : VibrationEffect.DEFAULT_AMPLITUDE));
      } else {
        v.vibrate(ms);
      }
    } catch (Exception ignored) { }
  }

  static String mime(String p) {
    if (p.endsWith(".html")) return "text/html";
    if (p.endsWith(".js") || p.endsWith(".mjs")) return "text/javascript";
    if (p.endsWith(".css")) return "text/css";
    if (p.endsWith(".png")) return "image/png";
    if (p.endsWith(".wav")) return "audio/wav";
    if (p.endsWith(".ogg")) return "audio/ogg";
    if (p.endsWith(".glb")) return "model/gltf-binary";
    if (p.endsWith(".ttf")) return "font/ttf";
    if (p.endsWith(".wasm")) return "application/wasm";
    if (p.endsWith(".json")) return "application/json";
    return "application/octet-stream";
  }

  void immersive() {
    getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN
      | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
  }
  @Override public void onWindowFocusChanged(boolean f) { super.onWindowFocusChanged(f); if (f) immersive(); }
  @Override protected void onPause() { super.onPause(); web.onPause(); }
  @Override protected void onResume() { super.onResume(); web.onResume(); if (updater != null) updater.resumeIfPending(); }
  @Override protected void onDestroy() { web.destroy(); super.onDestroy(); }

  static int map(int kc) {
    switch (kc) {
      case KeyEvent.KEYCODE_BUTTON_A: return 0; case KeyEvent.KEYCODE_BUTTON_B: return 1;
      case KeyEvent.KEYCODE_BUTTON_X: return 2; case KeyEvent.KEYCODE_BUTTON_Y: return 3;
      case KeyEvent.KEYCODE_BUTTON_L1: return 4; case KeyEvent.KEYCODE_BUTTON_R1: return 5;
      case KeyEvent.KEYCODE_BUTTON_L2: return 6; case KeyEvent.KEYCODE_BUTTON_R2: return 7;
      case KeyEvent.KEYCODE_BUTTON_SELECT: return 8; case KeyEvent.KEYCODE_BUTTON_START: return 9;
      case KeyEvent.KEYCODE_BUTTON_THUMBL: return 10; case KeyEvent.KEYCODE_BUTTON_THUMBR: return 11;
      case KeyEvent.KEYCODE_DPAD_UP: return 12; case KeyEvent.KEYCODE_DPAD_DOWN: return 13;
      case KeyEvent.KEYCODE_DPAD_LEFT: return 14; case KeyEvent.KEYCODE_DPAD_RIGHT: return 15;
      case KeyEvent.KEYCODE_BUTTON_MODE: return 16;
    }
    return -1;
  }

  // True only for real gamepad sources. NOTE: SOURCE_GAMEPAD includes the generic button-class bit that keyboards
  // share, so a plain "& != 0" test would match any keyboard; compare against the full mask instead.
  static boolean isPadSource(int src) {
    return (src & InputDevice.SOURCE_GAMEPAD) == InputDevice.SOURCE_GAMEPAD
        || (src & InputDevice.SOURCE_JOYSTICK) == InputDevice.SOURCE_JOYSTICK
        || (src & InputDevice.SOURCE_DPAD) == InputDevice.SOURCE_DPAD;
  }

  // Built-in controls (e.g. Odin) may report Select as KEYCODE_BACK with a keyboard-ish source, so also look at the device.
  static boolean fromPadDevice(KeyEvent e) {
    if (isPadSource(e.getSource())) return true;
    InputDevice d = e.getDevice();
    if (d == null) return false;
    int ds = d.getSources();
    return (ds & InputDevice.SOURCE_GAMEPAD) == InputDevice.SOURCE_GAMEPAD || (ds & InputDevice.SOURCE_JOYSTICK) == InputDevice.SOURCE_JOYSTICK;
  }

  void sendToPage(final String eventName) {
    runOnUiThread(new Runnable() { public void run() {
      if (web != null) web.evaluateJavascript("window.dispatchEvent(new Event('" + eventName + "'))", null);
    } });
  }

  long backDownAt = 0;

  @Override public boolean dispatchKeyEvent(KeyEvent e) {
    int kc = e.getKeyCode();
    if (kc == KeyEvent.KEYCODE_BACK) {
      if (fromPadDevice(e)) {
        // Select reported as BACK by a gamepad device -> diagnostics toggle (index 8), never Back.
        padSeen = true;
        btn[8] = e.getAction() == KeyEvent.ACTION_DOWN;
        if (e.getAction() == KeyEvent.ACTION_DOWN && e.getRepeatCount() == 0) sendToPage("chromawake-select");
        return true;
      }
      // Hardware / system Back: short press -> page ("chromawake-back"); never finish() from here.
      if (e.getAction() == KeyEvent.ACTION_DOWN) {
        if (e.getRepeatCount() == 0) backDownAt = e.getEventTime();
      } else if (e.getAction() == KeyEvent.ACTION_UP && !e.isCanceled() && e.getEventTime() - backDownAt < 600) {
        sendToPage("chromawake-back");
      }
      return true;
    }
    if (isPadSource(e.getSource())) {
      int i = map(kc);
      if (i >= 0) { padSeen = true; btn[i] = e.getAction() == KeyEvent.ACTION_DOWN; }
    }
    return super.dispatchKeyEvent(e);
  }

  // Fallback for system back paths that bypass dispatchKeyEvent (minSdk 26: onBackPressed is the right hook).
  @SuppressWarnings("deprecation")
  @Override public void onBackPressed() { sendToPage("chromawake-back"); }

  @Override public boolean dispatchGenericMotionEvent(MotionEvent e) {
    if ((e.getSource() & InputDevice.SOURCE_JOYSTICK) == InputDevice.SOURCE_JOYSTICK && e.getAction() == MotionEvent.ACTION_MOVE) {
      padSeen = true;
      ax[0] = e.getAxisValue(MotionEvent.AXIS_X); ax[1] = e.getAxisValue(MotionEvent.AXIS_Y);
      ax[2] = e.getAxisValue(MotionEvent.AXIS_Z); ax[3] = e.getAxisValue(MotionEvent.AXIS_RZ);
      float hx = e.getAxisValue(MotionEvent.AXIS_HAT_X), hy = e.getAxisValue(MotionEvent.AXIS_HAT_Y);
      btn[14] = hx < -0.5; btn[15] = hx > 0.5; btn[12] = hy < -0.5; btn[13] = hy > 0.5;
      btn[6] = e.getAxisValue(MotionEvent.AXIS_LTRIGGER) > 0.5 || e.getAxisValue(MotionEvent.AXIS_BRAKE) > 0.5;
      btn[7] = e.getAxisValue(MotionEvent.AXIS_RTRIGGER) > 0.5 || e.getAxisValue(MotionEvent.AXIS_GAS) > 0.5;
    }
    return super.dispatchGenericMotionEvent(e);
  }
}
