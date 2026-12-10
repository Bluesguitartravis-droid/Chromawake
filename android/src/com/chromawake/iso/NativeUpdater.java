package com.chromawake.iso;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import org.json.JSONObject;

/**
 * In-game updater bridge (window.NativeUpdater). The WebView itself stays fully offline; only this bridge talks to
 * GitHub over HTTPS: the release check (api.github.com) and the APK download (release asset, which redirects to
 * GitHub's object storage). Results go back to the page via window.__chromawakeUpdate.on*(...).
 * Only https URLs on github.com / api.github.com / *.githubusercontent.com are allowed.
 */
public class NativeUpdater {
  private final Activity act;
  private final WebView web;
  private volatile boolean busy = false;
  volatile boolean pendingInstall = false;

  NativeUpdater(Activity act, WebView web) {
    this.act = act;
    this.web = web;
  }

  static boolean allowed(String url) {
    try {
      URL u = new URL(url);
      String h = u.getHost();
      return "https".equals(u.getProtocol()) && (h.equals("api.github.com") || h.equals("github.com") || h.endsWith(".githubusercontent.com"));
    } catch (Exception e) {
      return false;
    }
  }

  private void js(final String call) {
    act.runOnUiThread(new Runnable() { public void run() { web.evaluateJavascript("window.__chromawakeUpdate && window.__chromawakeUpdate." + call, null); } });
  }

  @SuppressWarnings("deprecation")
  @JavascriptInterface public int versionCode() {
    try {
      PackageInfo pi = act.getPackageManager().getPackageInfo(act.getPackageName(), 0);
      return Build.VERSION.SDK_INT >= 28 ? (int) pi.getLongVersionCode() : pi.versionCode;
    } catch (Exception e) {
      return -1;
    }
  }

  @JavascriptInterface public String versionName() {
    try {
      return act.getPackageManager().getPackageInfo(act.getPackageName(), 0).versionName;
    } catch (Exception e) {
      return "";
    }
  }

  private static HttpURLConnection open(String url) throws Exception {
    HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
    c.setConnectTimeout(8000);
    c.setReadTimeout(15000);
    c.setInstanceFollowRedirects(true);
    c.setRequestProperty("User-Agent", "CHROMAWAKE-updater");
    return c;
  }

  /** GET the releases/latest JSON; calls onCheck(httpStatus, bodyOrEmpty). Status 0 = offline / error. */
  @JavascriptInterface public void check(final String url) {
    if (!allowed(url)) { js("onCheck(0, '')"); return; }
    new Thread(new Runnable() { public void run() {
      int status = 0;
      String body = "";
      try {
        HttpURLConnection c = open(url);
        c.setRequestProperty("Accept", "application/vnd.github+json");
        status = c.getResponseCode();
        if (status == 200) {
          InputStream in = new BufferedInputStream(c.getInputStream());
          ByteArrayOutputStream out = new ByteArrayOutputStream();
          byte[] buf = new byte[8192];
          int n;
          while ((n = in.read(buf)) > 0 && out.size() < 512 * 1024) out.write(buf, 0, n);
          in.close();
          body = out.toString("UTF-8");
        }
        c.disconnect();
      } catch (Exception e) {
        status = 0;
      }
      js("onCheck(" + status + ", " + JSONObject.quote(body) + ")");
    } }).start();
  }

  /** Download the APK asset to cache/updates/chromawake-update.apk (stable name), reporting progress, then install. */
  @JavascriptInterface public void download(final String url) {
    if (busy) return;
    if (!allowed(url)) { js("onDownload('error', 0, 0, 'blocked url')"); return; }
    busy = true;
    new Thread(new Runnable() { public void run() {
      File dst = UpdateProvider.apkFile(act);
      File tmp = new File(dst.getParentFile(), UpdateProvider.APK_NAME + ".part");
      try {
        HttpURLConnection c = open(url);
        c.setRequestProperty("Accept", "application/octet-stream");
        int status = c.getResponseCode();
        if (status != 200) throw new Exception("HTTP " + status);
        long total = c.getContentLength();
        InputStream in = new BufferedInputStream(c.getInputStream());
        FileOutputStream out = new FileOutputStream(tmp);
        byte[] buf = new byte[65536];
        long done = 0;
        long lastReport = 0;
        int n;
        while ((n = in.read(buf)) > 0) {
          out.write(buf, 0, n);
          done += n;
          long now = System.currentTimeMillis();
          if (now - lastReport > 150) {
            lastReport = now;
            js("onDownload('progress', " + done + ", " + total + ", '')");
          }
        }
        out.close();
        in.close();
        c.disconnect();
        if (dst.exists()) dst.delete();
        if (!tmp.renameTo(dst)) throw new Exception("rename failed");
        js("onDownload('done', " + done + ", " + total + ", '')");
        busy = false;
        act.runOnUiThread(new Runnable() { public void run() { install(); } });
      } catch (Exception e) {
        busy = false;
        tmp.delete();
        js("onDownload('error', 0, 0, " + JSONObject.quote(String.valueOf(e.getMessage())) + ")");
      }
    } }).start();
  }

  /** Launch the system installer for the downloaded APK; first sends the user to "Install unknown apps" if needed. */
  @JavascriptInterface public void installDownloaded() {
    act.runOnUiThread(new Runnable() { public void run() { install(); } });
  }

  void install() {
    if (!UpdateProvider.apkFile(act).exists()) { js("onDownload('error', 0, 0, 'no file')"); return; }
    if (Build.VERSION.SDK_INT >= 26 && !act.getPackageManager().canRequestPackageInstalls()) {
      pendingInstall = true;
      js("onDownload('permission', 0, 0, '')");
      Intent s = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + act.getPackageName()));
      act.startActivity(s);
      return;
    }
    pendingInstall = false;
    Intent i = new Intent(Intent.ACTION_VIEW);
    i.setDataAndType(UpdateProvider.apkUri(), "application/vnd.android.package-archive");
    i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
    try {
      act.startActivity(i);
      js("onDownload('installing', 0, 0, '')");
    } catch (Exception e) {
      js("onDownload('error', 0, 0, " + JSONObject.quote(String.valueOf(e.getMessage())) + ")");
    }
  }

  /** Called from onResume: if we were waiting on the install permission and it is now granted, continue. */
  void resumeIfPending() {
    if (pendingInstall && (Build.VERSION.SDK_INT < 26 || act.getPackageManager().canRequestPackageInstalls())) install();
  }
}
