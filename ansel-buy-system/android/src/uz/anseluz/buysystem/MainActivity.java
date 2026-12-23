package uz.anseluz.buysystem;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.print.PrintDocumentAdapter;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.Reader;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Ansel Buy System — Android ilovasi.
 *
 * Dasturning o'zi ilova ichidagi index.html (kompyuterdagi Ansel-Buy-System.html bilan bitta fayl), shu ekranda
 * WebView ichida ishlaydi. Bu yerda faqat telefon bilan bog'lanadigan joylar: ekran chetlari, "orqaga" tugmasi,
 * fayl va rasm tanlash. Ilovada internet ruxsati yo'q: ma'lumot telefondan o'zi chiqib keta olmaydi.
 */
public final class MainActivity extends Activity {
    // Google aynan shunday ilovalar uchun ajratgan nom: internetda bunday sayt yo'q, javobni ilovaning o'zi beradi
    private static final String HOST = "appassets.androidplatform.net";
    private static final String HOME = "https://" + HOST + "/";
    private static final int OLDEST_WEBVIEW = 109; // src/style.css shundan eskisida buziladi
    private static final int PICK = 1;
    private static final int STORAGE = 2;

    private FrameLayout root;
    private WebView web;
    private ValueCallback<Uri[]> picking;
    private Uri photo;
    private CountDownLatch asked = new CountDownLatch(0);
    private Uri given; // boshqa ilovadan ochilgan zaxira fayli
    private Reader reading;

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        root = new FrameLayout(this);
        setContentView(root);
        fitBars();
        paintBars("#ffffff");
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
        }
        try {
            web = new WebView(this);
        } catch (RuntimeException e) { // telefonda WebView yo'q, o'chirib qo'yilgan yoki aynan hozir yangilanyapti
            askUpdate();
            return;
        }
        if (webViewVersion() < OLDEST_WEBVIEW) {
            askUpdate();
            return;
        }
        prepare();
        root.addView(web);
        if (saved == null) take(getIntent()); // qayta tiklangan ilovada eski so'rov takrorlanmasin
        String page = saved == null ? null : saved.getString("page");
        web.loadUrl(page == null ? HOME : page);
    }

    private void prepare() {
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        web.addJavascriptInterface(new Bridge(this), "AnselPhone");
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (!"https".equals(url.getScheme())) return null;
                try {
                    if (HOST.equals(url.getHost()) && "/".equals(url.getPath())) return new WebResourceResponse("text/html", "utf-8", getAssets().open("index.html"));
                } catch (IOException e) { /* pastdagi javob */ }
                return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
            }

            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (HOST.equals(url.getHost())) return false;
                show(new Intent(Intent.ACTION_VIEW, url)); // telefon raqami va boshqa havolalar o'z ilovasida ochiladi
                return true;
            }

            @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                recreate(); // telefon xotirasi yetmay sahifa o'chirildi: ilova yopilib qolmaydi, qaytadan ochiladi
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> done, FileChooserParams params) {
                pick(done, params);
                return true;
            }
        });
    }

    @Override protected void onPause() {
        super.onPause();
        if (web != null) web.onPause();
    }

    @Override protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
    }

    /** Telefon sozlamasida harflar kattalashtirilsa, ilova qayta ochilmaydi: yozilayotgan oyna yopilib qolmasin. */
    @Override public void onConfigurationChanged(Configuration now) {
        super.onConfigurationChanged(now);
        if (web != null) web.getSettings().setTextZoom(Math.round(100 * now.fontScale));
    }

    /** Tizim ilovani fonda o'chirib yuborsa, qaytganda o'sha sahifa ochiladi. */
    @Override protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        String page = web == null ? null : web.getUrl();
        if (page != null && page.startsWith(HOME)) state.putString("page", page);
    }

    @Override protected void onDestroy() {
        asked.countDown();
        if (web != null) {
            root.removeView(web);
            web.destroy();
        }
        super.onDestroy();
    }

    private boolean show(Intent intent) {
        try {
            startActivity(intent);
            return true;
        } catch (ActivityNotFoundException e) {
            return false;
        }
    }

    PrintDocumentAdapter printable(String title) {
        return web.createPrintDocumentAdapter(title);
    }

    // ---------- "Orqaga" ----------

    /** Avval dasturning o'zi: ochiq oynani yopadi yoki oldingi sahifaga qaytadi. Qaytadigan joy qolmasa, ilova yig'iladi. */
    private void back() {
        if (web == null || web.getParent() == null) {
            moveTaskToBack(true);
            return;
        }
        web.evaluateJavascript("App.back()", done -> {
            if (!"true".equals(done)) moveTaskToBack(true);
        });
    }

    @Override public void onBackPressed() { // Android 12 va eskisi
        back();
    }

    // ---------- Ekran chetlari ----------

    /** Dastur soat, telefon tugmalari va klaviatura tagida qolib ketmasin. Android 10 va eskisida buni tizimning o'zi qiladi. */
    private void fitBars() {
        if (Build.VERSION.SDK_INT < 30) return;
        Window window = getWindow();
        window.setDecorFitsSystemWindows(false);
        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(Color.TRANSPARENT);
        window.setNavigationBarContrastEnforced(false);
        WindowManager.LayoutParams place = window.getAttributes();
        place.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS; // yotiq holatda kamera tomoni qora qolmasin
        window.setAttributes(place);
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            Insets edge = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            view.setPadding(edge.left, edge.top, edge.right, edge.bottom);
            return WindowInsets.CONSUMED;
        });
    }

    void paintBars(String hex) {
        int color = Color.parseColor(hex);
        boolean light = Color.luminance(color) > 0.5f; // och rangda soat va belgilar qora bo'ladi
        root.setBackgroundColor(color);
        View decor = getWindow().getDecorView();
        int flags = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | (Build.VERSION.SDK_INT >= 27 ? View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR : 0);
        decor.setSystemUiVisibility(light ? flags : 0); // yangi Android'da ham kerak: styles.xml dagi "qora belgilar" Android 11 da faqat shu bilan bekor bo'ladi
        if (Build.VERSION.SDK_INT >= 30) {
            int dark = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            decor.getWindowInsetsController().setSystemBarsAppearance(light ? dark : 0, dark);
            return;
        }
        getWindow().setStatusBarColor(color);
        if (Build.VERSION.SDK_INT >= 27) getWindow().setNavigationBarColor(color);
    }

    // ---------- Boshqa ilovadan ochilgan fayl ----------

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (take(intent) && web != null) web.evaluateJavascript("App.openFile()", null);
    }

    private synchronized boolean take(Intent intent) {
        boolean again = (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0; // oxirgi ilovalar ro'yxatidan qaytildi
        if (again || !Intent.ACTION_VIEW.equals(intent.getAction()) || intent.getData() == null) return false;
        given = intent.getData();
        reading = null;
        return true;
    }

    /** Faylning navbatdagi bo'lagi; fayl yo'q yoki tugagan bo'lsa — "". Dastur uni tiklashdan oldin odamdan so'raydi. */
    synchronized String readGiven() throws IOException {
        if (reading == null) {
            if (given == null) return "";
            Uri uri = given;
            given = null; // fayl bir marta ochiladi, ochilmasa ham
            reading = new InputStreamReader(getContentResolver().openInputStream(uri), StandardCharsets.UTF_8);
        }
        char[] part = new char[500_000];
        int size = 0;
        for (int n = 0; n >= 0 && size < part.length - 1; size += Math.max(n, 0)) n = reading.read(part, size, part.length - 1 - size);
        if (size > 0 && Character.isHighSurrogate(part[size - 1])) part[size++] = (char) reading.read(); // belgi ikkiga bo'linmasin
        if (size == 0) {
            reading.close();
            reading = null;
        }
        return new String(part, 0, size);
    }

    // ---------- Fayl va rasm tanlash ----------

    private void pick(ValueCallback<Uri[]> done, WebChromeClient.FileChooserParams params) {
        if (picking != null) picking.onReceiveValue(null);
        picking = done;
        String types = String.join(",", params.getAcceptTypes());
        boolean image = types.startsWith("image/");
        // Zaxira va Excel faylining turi har telefonda har xil aytiladi, shuning uchun hamma fayl ko'rsatiladi
        Intent files = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType(image ? "image/*" : "*/*")
            .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE);
        if (types.contains("json")) files.putExtra(DocumentsContract.EXTRA_INITIAL_URI, Download.folder()); // zaxiralar darrov ko'rinsin (Android 8 dan)
        Intent chooser = Intent.createChooser(files, null);
        photo = null;
        if (image && getPackageManager().hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)) {
            photo = PhotoProvider.next(this);
            Intent camera = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, photo)
                .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            camera.setClipData(ClipData.newRawUri(null, photo));
            chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[] {camera});
        }
        try {
            startActivityForResult(image ? chooser : files, PICK);
        } catch (ActivityNotFoundException e) {
            picking = null;
            done.onReceiveValue(null);
            Toast.makeText(this, "Telefonda fayl tanlaydigan ilova topilmadi", Toast.LENGTH_LONG).show();
        }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        if (request != PICK || picking == null) return;
        List<Uri> chosen = new ArrayList<>();
        if (result == RESULT_OK) {
            if (photo != null && PhotoProvider.taken(this, photo)) chosen.add(photo);
            else if (data != null && data.getClipData() != null) {
                for (int i = 0; i < data.getClipData().getItemCount(); i++) chosen.add(data.getClipData().getItemAt(i).getUri());
            } else if (data != null && data.getData() != null) chosen.add(data.getData());
        }
        picking.onReceiveValue(chosen.isEmpty() ? null : chosen.toArray(new Uri[0]));
        picking = null;
    }

    /** Android 9 va eskisi: Download papkasiga yozish uchun bir marta ruxsat so'raladi. Bridge alohida oqimda javobni kutadi. */
    boolean allowStorage() throws InterruptedException {
        if (checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
            asked = new CountDownLatch(1);
            runOnUiThread(() -> requestPermissions(new String[] {Manifest.permission.WRITE_EXTERNAL_STORAGE}, STORAGE));
            asked.await(2, TimeUnit.MINUTES);
        }
        return checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED;
    }

    @Override public void onRequestPermissionsResult(int request, String[] names, int[] results) {
        asked.countDown();
    }

    // ---------- Eski telefon ----------

    private int webViewVersion() {
        Matcher chrome = Pattern.compile("Chrome/(\\d+)").matcher(web.getSettings().getUserAgentString());
        return chrome.find() ? Integer.parseInt(chrome.group(1)) : 0;
    }

    /** Dasturni ko'rsatadigan qism (WebView) alohida ilova bo'lib, Play Marketdan yangilanadi. */
    private void askUpdate() {
        float dp = getResources().getDisplayMetrics().density;
        TextView text = new TextView(this);
        text.setText("Dastur ishlashi uchun telefondagi \"Android System WebView\" ilovasini yangilash kerak.\n\nTugmani bosing, Play Marketda \"Yangilash\"ni tanlang, keyin Ansel Buy System'ni qayta oching.");
        text.setTextSize(18);
        text.setTextColor(Color.parseColor("#1a2030"));
        Button button = new Button(this);
        button.setText("Yangilash");
        button.setOnClickListener(view -> {
            PackageInfo current = Build.VERSION.SDK_INT >= 26 ? WebView.getCurrentWebViewPackage() : null;
            String name = current == null ? "com.google.android.webview" : current.packageName;
            if (!show(new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + name)))) {
                show(new Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=" + name)));
            }
        });
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setPadding(Math.round(28 * dp), 0, Math.round(28 * dp), 0);
        box.addView(text);
        LinearLayout.LayoutParams place = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        place.topMargin = Math.round(24 * dp);
        box.addView(button, place);
        root.addView(box);
    }
}
