package uz.anseluz.buysystem;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileNotFoundException;

/**
 * Tovar rasmini kameradan olish uchun: telefonning kamera ilovasi rasmni shu manzilga yozadi, dastur shu yerdan o'qiydi.
 * Fayl vaqtinchalik papkada turadi: dastur rasmni kichraytirib o'z bazasiga oladi, telefon galereyasi to'lmaydi.
 */
public final class PhotoProvider extends ContentProvider {
    private static final String AUTHORITY = "uz.anseluz.buysystem.photo";

    /** Yangi rasm uchun manzil. Oldingi rasmlar endi kerak emas, o'chiriladi. */
    static Uri next(Context context) {
        File folder = folder(context);
        File[] old = folder.listFiles();
        if (old != null) for (File file : old) file.delete();
        return Uri.parse("content://" + AUTHORITY + "/" + System.currentTimeMillis() + ".jpg");
    }

    static boolean taken(Context context, Uri uri) {
        return new File(folder(context), uri.getLastPathSegment()).length() > 0;
    }

    private static File folder(Context context) {
        File folder = new File(context.getCacheDir(), "rasm");
        folder.mkdirs();
        return folder;
    }

    private File file(Uri uri) throws FileNotFoundException {
        String name = uri.getLastPathSegment();
        if (name == null || !name.matches("\\d+\\.jpg")) throw new FileNotFoundException(uri.toString());
        return new File(folder(getContext()), name);
    }

    @Override public boolean onCreate() {
        return true;
    }

    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        return ParcelFileDescriptor.open(file(uri), ParcelFileDescriptor.parseMode(mode));
    }

    @Override public String getType(Uri uri) {
        return "image/jpeg";
    }

    @Override public Cursor query(Uri uri, String[] columns, String where, String[] args, String order) {
        MatrixCursor rows = new MatrixCursor(new String[] {OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE});
        try {
            File file = file(uri);
            rows.addRow(new Object[] {file.getName(), file.length()});
        } catch (FileNotFoundException e) { /* bo'sh javob */ }
        return rows;
    }

    @Override public Uri insert(Uri uri, ContentValues values) {
        throw new UnsupportedOperationException();
    }

    @Override public int update(Uri uri, ContentValues values, String where, String[] args) {
        throw new UnsupportedOperationException();
    }

    @Override public int delete(Uri uri, String where, String[] args) {
        throw new UnsupportedOperationException();
    }
}
