package com.tradegate.app;

import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;

import androidx.browser.customtabs.CustomTabsClient;
import androidx.browser.customtabs.CustomTabsIntent;

import com.google.androidbrowserhelper.trusted.LauncherActivity;

/**
 * The Android app is a TWA (Trusted Web Activity): a full-screen browser window showing the TradeGate website.
 * This activity starts it; the browser then draws over it.
 *
 * LauncherActivity plus a watchdog. Some phone skins (Tecno HiOS "AutoStart Limit", Xiaomi, ...)
 * silently refuse to wake a browser that is not running, so the TWA service bind never connects
 * and this invisible activity would wait forever. If the browser has not covered us within
 * FALLBACK_MS, open the page in a normal Custom Tab instead: starting an activity is allowed,
 * and once the browser is running the next launch is a full-screen TWA again.
 */
public class TradeGateLauncherActivity extends LauncherActivity {
    static final long FALLBACK_MS = 5000; // well past a normal cold browser start, so reaching it means the launch is stuck

    private final Handler handler = new Handler(Looper.getMainLooper());
    private boolean covered; // the browser's activity came up over us (onStop) = launch worked

    private final Runnable watchdog = () -> {
        if (covered || isFinishing()) return;
        Uri url = getLaunchingUrl();
        CustomTabsIntent tab = new CustomTabsIntent.Builder().build();
        // Pin the browser: without a package, Android would route our own verified domain back to this app.
        String browser = CustomTabsClient.getPackageName(this, null);
        if (browser != null) tab.intent.setPackage(browser);
        try {
            tab.launchUrl(this, url);
        } catch (RuntimeException e) {
            return; // no browser at all: nothing better to do than stay as the library left it
        }
        finish();
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        handler.postDelayed(watchdog, FALLBACK_MS);
    }

    @Override
    protected void onStop() {
        super.onStop();
        covered = true;
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacks(watchdog);
        super.onDestroy();
    }
}
