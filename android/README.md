# TradeGate for Android

A Trusted Web Activity: a small launcher that opens https://tradegate.cc.cd full screen in the phone's
Chrome-family browser (Chrome, Brave, Edge). It contains no app logic, so web deploys reach the phone
immediately and the APK only needs rebuilding if Android itself changes the rules.

- Sign-in, offline cache, push alerts: the same as the website (the browser does them). The first launch
  needs internet; after that the cached app opens offline.
- Full screen (no address bar) needs `https://tradegate.cc.cd/.well-known/assetlinks.json` to be
  public: Cloudflare Zero Trust has a Bypass application for exactly that path (no wildcard). While the
  Cloudflare sign-in page is showing, a thin address bar appears; it goes away once you are back on the app.
- Brave as the browser: push needs Brave → Settings → Privacy → "Use Google services for push messaging".
- Only Firefox (or no Chromium browser) on the phone: the app still opens, with an address bar.
- Phones that block apps from waking the browser (Tecno/Infinix HiOS "auto-start", Xiaomi): the app
  waits 5 s, then opens the page in a browser tab (`TradeGateLauncherActivity` watchdog). For full screen
  every time, allow the browser to auto-start in the phone's settings.

## Build and release

1. Push a change under `android/`: GitHub Actions (`android-apk`) lints and builds
   `app-release-unsigned.apk` (artifact `tradegate-android-unsigned`, kept 90 days).
2. Sign it on the owner's PC (the key never goes to GitHub):

   ```
   apksigner sign --ks %USERPROFILE%\.tradegate\tradegate-release.jks --ks-pass file:%USERPROFILE%\.tradegate\keystore-password.txt --out TradeGate-<version>.apk app-release-unsigned.apk
   apksigner verify --print-certs TradeGate-<version>.apk
   ```

   The printed `certificate SHA-256 digest` must equal the fingerprint in
   `web/public/.well-known/assetlinks.json`. `apksigner` is in `%LOCALAPPDATA%\Android\Sdk\build-tools\<ver>\`.
3. Attach the signed APK to a GitHub Release tagged `android-v<version>`.

For an update: raise `versionCode` and `versionName` in `app/build.gradle.kts` and sign with the **same**
key; Android refuses an update signed with another key.

## The signing key

`%USERPROFILE%\.tradegate\tradegate-release.jks` + `keystore-password.txt` (valid 100 years). Keep a copy
**off this PC** (e.g. an encrypted USB stick or password manager). If it is lost: uninstall the app, install
a build signed with a new key (nothing is lost; your data lives on the server and in the browser), and add the
new fingerprint to `assetlinks.json` next to the old one.

## Android developer verification

Google is rolling out a rule that sideloaded apps on certified phones come from a registered developer
(with a free limited-distribution option). If your phone ever refuses to install the APK for that reason,
register `com.tradegate.app` with this key's fingerprint in the Android Developer Console, or use the
phone's "install unverified apps" advanced flow (check Google's current terms at that time).
