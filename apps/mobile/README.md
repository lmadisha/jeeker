# mobile

Placeholder. Created in the sprint listed in docs/roadmap.md. Layout: docs/repo-map.md.

[Android release build runbook](../../docs/environments.md#android-release-build)

Google's sign-in does not run in Expo Go: there is no button there. Use the
[Android test app](../../docs/environments.md#android-test-app), which GitHub builds.

## Verify push on Android (FR-22)

1. Create the project in the Expo dashboard or run `eas init` from
   `apps/mobile`. Export the project UUID as `EXPO_PUBLIC_EAS_PROJECT_ID`
   so the dynamic Expo config can link it. Export `EXPO_ANDROID_PACKAGE`
   with the application ID you register in Firebase.
2. Download that Android app's `google-services.json` from Firebase. Export
   `GOOGLE_SERVICES_JSON` with the path to the file. Run
   `eas credentials -p android` and upload the Firebase Cloud Messaging V1
   service account credential for the same Firebase project. If EAS asks for
   a build profile, run `eas build:configure` first. Keep the credential outside
   Git. [Expo FCM credential setup](https://docs.expo.dev/push-notifications/fcm-credentials/)
3. From the repo root, run `PUSH_PROVIDER=expo pnpm --filter api dev`.
   If the EAS project requires push access security, provide
   `EXPO_ACCESS_TOKEN` to the API process. For the Postgres path, apply the
   device migration first and run the dev API with its usual database URL.
   The dev API can also use its in-memory repository.
4. Set `EXPO_PUBLIC_API_URL` to an address the phone can reach. For a USB debug
   device, run `adb reverse tcp:3001 tcp:3001` and use
   `http://127.0.0.1:3001`. From `apps/mobile`, run
   `pnpm exec expo run:android --device` to install a development build
   on a physical Android phone. This uses the local Android SDK.
5. Sign in with a test account and allow notifications when asked. Finish
   onboarding if prompted, open **Profile**, then **Account**, and tap
   **Send a test notification**.
   Capture the app result and **Jeeker test notification** in the Android
   notification shade. The in-app count reports Expo acceptance. The Android
   notification is the proof of delivery.
6. Tap again within 60 seconds and verify the cooldown message. Sign out while
   connected, then verify with the same account on a second installation or
   through the API that the first phone no longer receives test pushes.

Expo Go, simulators and builds without a project ID skip registration. Expo
send tickets with `DeviceNotRegistered` remove the matching saved device.
[Expo push tickets and receipts](https://docs.expo.dev/push-notifications/sending-notifications/#push-ticket-errors)
