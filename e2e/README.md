# End-to-end tests

These tests use the built app the way a teacher would. They run on every pull request (`.github/workflows/auto-release.yml`), and a PR only merges once they pass.

## Browsers: `npm run e2e`

[`app.spec.ts`](app.spec.ts) runs with Playwright in Chrome, Safari (WebKit) and Firefox, on phone-sized screens. It checks five things:

- Build a project from example pictures, train it, test it on two pictures, and find it still there after a reload.
- Run the Bias Challenge from start to finish.
- Training still finishes while the page is in the background.
- After one visit, the app works offline: projects, training and the challenge. This runs in Chromium only.
- The offline single-file build works when opened straight from disk.

To run them:

```sh
npm run build && npm run build:offline
npx playwright install        # first time only
npm run e2e                   # or: npx playwright test --project=webkit
```

## Android app: `npm run e2e:android`

[`android/run.mjs`](android/run.mjs) installs the debug APK on a running emulator, or on a phone plugged in over USB. It then drives the app's real WebView through the Chrome DevTools protocol, which Capacitor turns on in debug builds. Playwright can't drive an Android WebView, which is why this test is separate.

It goes through:

- the same project journey
- a full restart of the app (the project must still be there)
- the Bias Challenge

It wipes the app's data first.

CI runs it on Android 8.1, 9 and 14 emulators. Locally, the Android 9 emulator has WebView 69 and the Android 14 one has WebView 113.

To run it:

```sh
npm run build && npx cap sync android
cd android && ./gradlew assembleDebug && cd ..
npm run e2e:android          # needs Node 22+ and adb
```

If it fails, it saves a screenshot and the end of logcat as `e2e-android-failure.png` and `e2e-android-failure.log`.
