package uz.anseluz.buysystem;

import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.database.sqlite.SQLiteFullException;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.widget.Toast;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;

/**
 * Dastur (JavaScript) chaqiradigan telefon funksiyalari. U yerda bular window.AnselPhone bo'lib ko'rinadi,
 * ularni faqat src/phone.js va src/store.js ishlatadi.
 *
 * Xato chiqishi mumkin bo'lgan funksiyalar matn qaytaradi: "" — bajarildi, "full" — telefonda joy qolmagan,
 * "none" — bu ishni bajaradigan ilova yo'q, aks holda — xatoning o'zi.
 */
final class Bridge {
    private final MainActivity app;
    private final Records records;
    private final List<Download> files = new ArrayList<>(); // dasturga tartib raqami beriladi
    private Download now; // yozilayotgani

    Bridge(MainActivity app) {
        this.app = app;
        records = Records.of(app);
    }

    private interface Work { void run() throws Exception; }

    private static String attempt(Work work) {
        try {
            work.run();
            return "";
        } catch (Exception e) {
            if (e instanceof ActivityNotFoundException) return "none";
            String text = String.valueOf(e.getMessage());
            return e instanceof SQLiteFullException || text.contains("ENOSPC") ? "full" : e.getClass().getSimpleName() + ": " + text;
        }
    }

    // ---------- Baza ----------

    @JavascriptInterface public String dbRead(String kind, String after) {
        return records.read(kind, after);
    }

    @JavascriptInterface public String dbBegin(boolean clear) {
        return attempt(() -> records.begin(clear));
    }

    @JavascriptInterface public String dbPut(String list) {
        return attempt(() -> records.put(list));
    }

    @JavascriptInterface public String dbEnd(boolean ok) {
        return attempt(() -> records.end(ok));
    }

    @JavascriptInterface public String dbReset() {
        return attempt(records::reset);
    }

    // ---------- Fayl ----------

    @JavascriptInterface public String fileBegin(String name, String type) {
        return attempt(() -> now = new Download(app, name, type));
    }

    @JavascriptInterface public String fileAdd(String base64) {
        return attempt(() -> now.write(Base64.decode(base64, Base64.DEFAULT)));
    }

    @JavascriptInterface public String fileEnd() {
        return attempt(() -> {
            now.finish();
            files.add(now);
            now = null;
        });
    }

    @JavascriptInterface public String fileDrop() {
        return attempt(() -> {
            if (now != null) now.drop();
            now = null;
        });
    }

    @JavascriptInterface public int fileCount() {
        return files.size();
    }

    /** Yuborish oynasi: Telegram, Bluetooth va boshqalar. */
    @JavascriptInterface public String fileSend(int index) {
        return attempt(() -> {
            Download file = files.get(index);
            Intent send = new Intent(Intent.ACTION_SEND).setType(file.type).putExtra(Intent.EXTRA_STREAM, file.uri);
            send.setClipData(ClipData.newRawUri(null, file.uri)); // ruxsat faqat shu faylga beriladi
            app.startActivity(Intent.createChooser(send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), null));
        });
    }

    @JavascriptInterface public String fileOpen(int index) {
        return attempt(() -> {
            Download file = files.get(index);
            app.startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(file.uri, file.type).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
        });
    }

    @JavascriptInterface public String textSend(String text) {
        return attempt(() -> app.startActivity(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text), null)));
    }

    /** Boshqa ilovadan (Telegramdan) ochilgan zaxira faylining navbatdagi bo'lagi, tugaganda "". */
    @JavascriptInterface public String givenRead() throws IOException {
        return app.readGiven();
    }

    // ---------- Chop etish ----------

    /**
     * Qog'oz o'lchami mm da; 0 bo'lsa — A4. Chek uchun (bo'yi 200) tayyor o'lchamlardan eng yaqini, 90 × 205 olinadi:
     * "PDF qilib saqlash" o'zi bilmagan o'lchamni katta varaqqa almashtiradi. Chek printeri esa o'z qog'ozini o'zi aytadi.
     */
    @JavascriptInterface public void print(String title, int width, int height) {
        PrintAttributes.MediaSize size = width == 0 ? PrintAttributes.MediaSize.ISO_A4 : height == 200 ? PrintAttributes.MediaSize.JPN_CHOU4
            : new PrintAttributes.MediaSize("ansel", width + " × " + height + " mm", mils(width), mils(height));
        PrintAttributes paper = new PrintAttributes.Builder().setMediaSize(size).build();
        app.runOnUiThread(() -> {
            try {
                ((PrintManager) app.getSystemService(Context.PRINT_SERVICE)).print(title, app.printable(title), paper);
            } catch (RuntimeException e) { // ba'zi arzon telefonlarda chop etish qismi umuman yo'q
                Toast.makeText(app, "Bu telefonda chop etish xizmati yo'q", Toast.LENGTH_LONG).show();
            }
        });
    }

    private static int mils(int mm) { // dyuymning mingdan biri
        return Math.round(mm / 25.4f * 1000);
    }

    // ---------- Ekran ----------

    /** Soat va telefon tugmalari turadigan chetki joylarning rangi. */
    @JavascriptInterface public void bars(String color) {
        app.runOnUiThread(() -> app.paintBars(color));
    }
}
