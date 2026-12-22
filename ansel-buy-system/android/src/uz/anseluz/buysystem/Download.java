package uz.anseluz.buysystem;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract;
import android.provider.MediaStore;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/** Telefonning Download papkasiga yoziladigan bitta fayl: zaxira yoki Excel. Ilova o'chirilsa ham joyida qoladi. */
final class Download {
    private static final String FOLDER = "Ansel Buy System"; // Download papkasi ichida

    final String type;
    Uri uri; // boshqa ilovaga (masalan, Telegramga) shu manzil beriladi

    private final MainActivity app;
    private final File path; // faqat Android 9 va eskisida
    private final FileOutputStream out;

    Download(MainActivity app, String name, String type) throws IOException, InterruptedException {
        this.app = app;
        this.type = type;
        if (Build.VERSION.SDK_INT >= 29) {
            ContentValues row = new ContentValues();
            row.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
            row.put(MediaStore.MediaColumns.MIME_TYPE, type);
            row.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/" + FOLDER);
            row.put(MediaStore.MediaColumns.IS_PENDING, 1);
            ContentResolver resolver = app.getContentResolver();
            uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, row);
            if (uri == null) throw new IOException("Download papkasi ochilmadi");
            path = null;
            out = new ParcelFileDescriptor.AutoCloseOutputStream(resolver.openFileDescriptor(uri, "w"));
        } else {
            if (!app.allowStorage()) throw new IOException("Faylga yozishga ruxsat berilmadi");
            File folder = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), FOLDER);
            if (!folder.isDirectory() && !folder.mkdirs()) throw new IOException("Download papkasi ochilmadi");
            path = unused(folder, name);
            out = new FileOutputStream(path);
        }
    }

    private static File unused(File folder, String name) {
        int dot = name.lastIndexOf('.');
        File file = new File(folder, name);
        for (int n = 1; file.exists(); n++) file = new File(folder, name.substring(0, dot) + " (" + n + ")" + name.substring(dot));
        return file;
    }

    /** Zaxiralar turadigan papkaning fayl tanlash oynasidagi manzili. */
    static Uri folder() {
        return DocumentsContract.buildDocumentUri("com.android.externalstorage.documents", "primary:" + Environment.DIRECTORY_DOWNLOADS + "/" + FOLDER);
    }

    void write(byte[] part) throws IOException {
        out.write(part);
    }

    void finish() throws IOException, InterruptedException {
        out.getFD().sync();
        out.close();
        if (path != null) {
            uri = scan();
            return;
        }
        ContentValues row = new ContentValues();
        row.put(MediaStore.MediaColumns.IS_PENDING, 0);
        app.getContentResolver().update(uri, row, null, null);
    }

    /** Chala qolgan fayl o'chiriladi. */
    void drop() throws IOException {
        out.close();
        if (path != null) path.delete(); else app.getContentResolver().delete(uri, null, null);
    }

    private Uri scan() throws InterruptedException {
        Uri[] found = new Uri[1];
        CountDownLatch done = new CountDownLatch(1);
        MediaScannerConnection.scanFile(app, new String[] {path.getPath()}, new String[] {type}, (name, uri) -> {
            found[0] = uri;
            done.countDown();
        });
        done.await(5, TimeUnit.SECONDS);
        return found[0];
    }
}
