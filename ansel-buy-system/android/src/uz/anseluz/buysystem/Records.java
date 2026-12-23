package uz.anseluz.buysystem;

import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteStatement;

import org.json.JSONArray;
import org.json.JSONException;

import java.io.File;
import java.io.IOException;

/**
 * Hamma yozuv shu yerda turadi: ilovaning o'z bazasi (SQLite).
 *
 * Brauzer xotirasi (IndexedDB) ishlatilmaydi: telefonda joy kam qolganda tizim uni so'ramasdan o'chirishi mumkin.
 * Dasturda store.js shu funksiyalarni Bridge orqali chaqiradi. Yozuvning ichi (json) bu yerda o'qilmaydi.
 */
final class Records {
    private static final int BATCH = 1_500_000; // read bir chaqiruvda shuncha belgi yig'ilganda to'xtaydi
    private static final int PIECE = 400_000;   // bitta yozuvdan birdaniga ko'pi bilan shuncha belgi olinadi
    private static final String FILE = "ansel.db";

    private static Records open;

    private final Context context;
    private SQLiteDatabase db;
    private SQLiteStatement put;

    static synchronized Records of(Context context) {
        if (open == null) open = new Records(context.getApplicationContext());
        return open;
    }

    private Records(Context context) {
        this.context = context;
    }

    /** Baza har amal boshida kerak bo'lsa ochiladi. Ochilmasa, xato dasturga boradi va u odamga tushuntiradi. */
    private void ready() {
        if (db == null) {
            // Oxirgisi: baza fayli buzilsa, Android uni so'ramasdan o'chirib, bo'shini ochadi. Bizda o'chirilmaydi
            SQLiteDatabase base = context.openOrCreateDatabase(FILE, Context.MODE_PRIVATE, null, broken -> { });
            base.disableWriteAheadLogging();
            base.execSQL("PRAGMA synchronous = FULL"); // yozuv diskka tushgandan keyingina "saqlandi" deyiladi
            base.execSQL("CREATE TABLE IF NOT EXISTS records (kind TEXT NOT NULL, id TEXT NOT NULL, json TEXT NOT NULL, PRIMARY KEY (kind, id)) WITHOUT ROWID");
            db = base;
        }
        if (db.inTransaction()) db.endTransaction(); // sahifa yozuv o'rtasida o'chib, qayta ochilgan bo'lsa, chala yozuv bekor qilinadi
    }

    /** Baza buzilib ochilmay qolsa: fayllari o'chirilmaydi, chetga olinadi, keyingi amalda o'rniga bo'shi ochiladi. */
    synchronized void reset() throws IOException {
        if (db != null) db.close();
        db = null;
        put = null;
        String aside = "buzilgan-" + System.currentTimeMillis() + ".db";
        for (String part : new String[] {"", "-journal"}) {
            File file = context.getDatabasePath(FILE + part);
            if (file.exists() && !file.renameTo(context.getDatabasePath(aside + part))) throw new IOException("Baza faylini chetga olib bo'lmadi");
        }
    }

    /** Bir turdagi yozuvlarni id tartibida, bo'laklab beradi: after dan keyingilari. Tugaganda "[]". */
    synchronized String read(String kind, String after) {
        ready();
        StringBuilder out = new StringBuilder("[");
        try (Cursor rows = db.rawQuery("SELECT id, length(json), substr(json, 1, " + PIECE + ") FROM records WHERE kind = ? AND id > ? ORDER BY id", new String[] {kind, after})) {
            while (out.length() < BATCH && rows.moveToNext()) {
                if (out.length() > 1) out.append(',');
                out.append(rows.getString(2));
                if (rows.getInt(1) > PIECE) rest(out, kind, rows.getString(0), rows.getInt(1));
            }
        }
        return out.append(']').toString();
    }

    /** Juda katta yozuv (masalan, minglab qatorli hujjat) bo'laklab o'qiladi: Android bir qatorda 2 MB dan ortig'ini bermaydi. */
    private void rest(StringBuilder out, String kind, String id, int length) {
        for (int from = PIECE + 1; from <= length; from += PIECE) {
            try (Cursor row = db.rawQuery("SELECT substr(json, " + from + ", " + PIECE + ") FROM records WHERE kind = ? AND id = ?", new String[] {kind, id})) {
                row.moveToFirst();
                out.append(row.getString(0));
            }
        }
    }

    /** Bitta amalning hamma yozuvi begin va end orasida yoziladi: yo hammasi saqlanadi, yo hech biri. */
    synchronized void begin(boolean clear) {
        ready();
        db.beginTransaction();
        if (clear) db.delete("records", null, null);
    }

    /** list: ["sales", "id", "{...}", "stockMoves", "id", "{...}", ...] */
    synchronized void put(String list) throws JSONException {
        if (put == null) put = db.compileStatement("INSERT OR REPLACE INTO records (kind, id, json) VALUES (?, ?, ?)");
        JSONArray parts = new JSONArray(list);
        for (int i = 0; i < parts.length(); i += 3) {
            put.bindString(1, parts.getString(i));
            put.bindString(2, parts.getString(i + 1));
            put.bindString(3, parts.getString(i + 2));
            put.executeInsert();
        }
    }

    synchronized void end(boolean ok) {
        if (ok) db.setTransactionSuccessful();
        db.endTransaction();
    }
}
