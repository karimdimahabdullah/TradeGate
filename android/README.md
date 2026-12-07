# TradeGate for Android

A Trusted Web Activity: a small launcher that opens https://tradegate.cc.cd full screen in the phone's
Chrome-family browser (Chrome, Brave, Edge). It contains no app logic, so web deploys reach the phone
immediately and the APK only needs rebuilding if Android itself changes the rules.

- Sign-in, offline cache, push alerts: the same as the website (the browser does them).
- Full screen (no address bar) needs `https://tradegate.cc.cd/.well-known/assetlinks.json` to be
  public: Cloudflare Zero Trust has a Bypass application for exactly that path.
- Brave as the browser: push needs Brave → Settings → Privacy → "Use Google services for push messaging".

## Build and release

1. Push a change under `android/`: GitHub Actions (`android-apk`) lints and builds
   `app-release-unsigned.apk` (artifact `tradegate-android-unsigned`).
2. Sign it on the owner's PC (the key never goes to GitHub):

   ```
   apksigner sign --ks C:\Users\karim\.tradegate\tradegate-release.jks --ks-pass file:C:\Users\karim\.tradegate\keystore-password.txt --out TradeGate-<version>.apk app-release-unsigned.apk
   ```

   `apksigner` is in `%LOCALAPPDATA%\Android\Sdk\build-tools\<ver>\`.
3. Attach it to a GitHub Release tagged `android-v<version>`.

For an update: raise `versionCode` and `versionName` in `app/build.gradle.kts` and sign with the **same**
key; Android refuses an update signed with another key. Back up both files in `C:\Users\karim\.tradegate\`.
If the key is lost, uninstall and install a new build (nothing is lost; your data lives on the server and in
the browser), then update the fingerprint in `web/public/.well-known/assetlinks.json`.
