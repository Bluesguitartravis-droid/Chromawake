package com.chromawake.iso;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;

/**
 * Minimal FileProvider equivalent (the APK is built with plain javac + android.jar, so androidx FileProvider is not
 * available). Serves exactly one file, the downloaded update APK, read-only, to apps we grant a URI permission to
 * (the system package installer). Not exported.
 */
public class UpdateProvider extends ContentProvider {
  public static final String AUTHORITY = "com.chromawake.iso.updates";
  public static final String APK_NAME = "chromawake-update.apk";

  public static File apkFile(android.content.Context c) {
    File dir = new File(c.getCacheDir(), "updates");
    if (!dir.exists()) dir.mkdirs();
    return new File(dir, APK_NAME);
  }

  public static Uri apkUri() {
    return Uri.parse("content://" + AUTHORITY + "/" + APK_NAME);
  }

  @Override public boolean onCreate() { return true; }

  private File fileFor(Uri uri) throws FileNotFoundException {
    if (!APK_NAME.equals(uri.getLastPathSegment())) throw new FileNotFoundException("unknown file");
    File f = apkFile(getContext());
    if (!f.exists()) throw new FileNotFoundException("no update downloaded");
    return f;
  }

  @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
    if (!"r".equals(mode)) throw new SecurityException("read-only");
    return ParcelFileDescriptor.open(fileFor(uri), ParcelFileDescriptor.MODE_READ_ONLY);
  }

  @Override public String getType(Uri uri) { return "application/vnd.android.package-archive"; }

  @Override public Cursor query(Uri uri, String[] projection, String selection, String[] args, String sort) {
    File f;
    try { f = fileFor(uri); } catch (FileNotFoundException e) { return null; }
    MatrixCursor c = new MatrixCursor(new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE });
    c.addRow(new Object[] { APK_NAME, f.length() });
    return c;
  }

  @Override public Uri insert(Uri uri, ContentValues v) { throw new UnsupportedOperationException(); }
  @Override public int delete(Uri uri, String s, String[] a) { throw new UnsupportedOperationException(); }
  @Override public int update(Uri uri, ContentValues v, String s, String[] a) { throw new UnsupportedOperationException(); }
}
