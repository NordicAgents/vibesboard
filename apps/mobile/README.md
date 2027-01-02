# Vibesboard for Android and iOS

This Expo app connects Vibesboard members to a hosted or self-hosted HTTPS installation. It uses one React Native codebase and the web application's authenticated routes. The mobile directory has its own npm lockfile to keep React Native's React version separate from the Bun web workspace. Run mobile commands from this directory.

## What ships in the app

| Area | Included |
| --- | --- |
| Home and Activity | Daily brief, monthly usage, agent activity, notifications and links into conversations |
| Inbox | Connected WhatsApp and Instagram accounts, channel auto-replies, handoff, replies, conversation search, Chatwoot and agent history |
| Agents | Create, edit, test, share and delete, guest access, knowledge documents and camera capture, collection fields, event alerts and scheduling |
| AI | Reviewable reply drafts, conversation analysis, follow-up questions, keyboard dictation where enabled, private chat reply playback |
| Bookings | Enquiries, guest contact actions, upcoming appointments and meeting links |
| More | Workspaces, roles, invitations, feature settings, usage, alert preferences and sign-out |

Register or sign in on the phone. Under More, open Connections and tools to continue in the browser with the same account and confirm the selected workspace. Administrators can connect Google Calendar, Google Sheets and messaging accounts there. For WhatsApp and Instagram, administrators can also enter a Meta access token directly in the app when the workspace allows it. Agent access follows server permissions. WhatsApp and Instagram support text and separate attachments. Send JPEG or PNG files up to 5 MB, or MP4 video and MP3, AAC or M4A audio up to 16 MB. WhatsApp also accepts Ogg Opus and PDF files up to 16 MB. Opening attachments requires a native build. Public access, channel assignment, AI takeover and notification settings are separate controls. There is no global agent power switch. Activity read status is shared across a workspace. This client needs connectivity.

## Run locally

Use Node 22.24 or 24. From the repository root, install the existing web workspace with its pinned Bun, start Postgres and object storage, apply migrations including `0030_mobile` and `0031_mobile_push_queue`, then start the web service. Use a trusted HTTPS server reachable from the phone. Set the server's canonical URL to that same origin. The phone accepts an origin with no path, query or credentials.

```sh
cd apps/mobile
npm ci
cp .env.example .env.local
npm run check
```

Edit the local environment for the intended server before launching. Run `npm run android` with Android Studio, SDK and Java available, or `npm run ios` on a Mac with Xcode and CocoaPods. Use a native build to exercise system speech and remote alerts. The generated top-level Android and iOS directories are disposable. The native speech sources live under `modules/vibesboard-speech`.

The app stores the server, current session token and user identity in SecureStore. It does not store the password. Each workspace uses a separate in-memory query cache. Browser sign-in sends the user to `/mobile-access` with no token in the URL. The user enters a short code and reviews access in the browser. The phone exchanges its device grant while the browser retains its own session.

## Release configuration

The proposed identifiers are `com.vibesboard.mobile` on both platforms and the Expo slug is `vibesboard`. Confirm ownership and availability before the first store build. Align Firebase, Expo, Apple, Google and the package check in `src/release.ts` if an identifier changes. The source default is `https://www.vibesboard.com`. Confirm the production API host explicitly for a release.

| Setting | Location | Purpose |
| --- | --- | --- |
| EXPO_PUBLIC_SERVER_URL | Local and EAS build environments | HTTPS origin for preview or production |
| EXPO_PUBLIC_EAS_PROJECT_ID | Local and EAS build environments | UUID of the linked Expo project |
| GOOGLE_SERVICES_JSON | Local path and EAS file variable | Android Firebase client configuration for this package |
| MOBILE_PUSH_ENABLED | Backend | Enables delivery and device enrollment when set to true |
| EXPO_ACCESS_TOKEN | Backend secret | Authorization for the Expo push gateway |
| NEXT_PUBLIC_APP_URL | Backend | Canonical server address for login and alert routing |

Keep keys and service account files outside Git. Use an Expo project controlled by the publisher and configure APNs and FCM credentials, iOS distribution certificates and profiles, and the Android signing key. Enable authenticated Expo push delivery. On Cloud Run use the staging and production GitHub environments separately. Set the environment variable `MOBILE_PUSH_ENABLED` only after provisioning the respective Secret Manager secrets `expo-access-token-staging` and `expo-access-token-prod` and granting runtime access. Push is off by default.

Each device opts in under More for its current workspace. Enable the workspace notification and in-app feature flags and select the events in the agent settings. Alerts follow the in-app event pipeline and are best effort. The gateway receives a token, server origin and routing IDs, with a generic alert message. The server checks active membership, agent access and session expiry. Device subscriptions cascade on session deletion and membership removal. The server queues alerts and checks Expo delivery receipts. Configure the worker and its dedicated scheduler secret before enabling push. See [Mobile push delivery](../../docs/mobile-push.md).

## Verification and rollout

1. Run the root type checks, test suite, community build and local Playwright suite against the migrated test database. The device approval and isolation exercise is in `apps/web/e2e/local/14-mobile-access.spec.ts`.
2. Run `npm run check` for mobile tests, TypeScript and production Hermes exports. The Mobile workflow also generates native projects and runs Android debug and iOS simulator compilation. A successful export alone does not verify native code.
3. With the intended deployment and local release settings available, run `npm run release:check`. It checks the configured server, Expo project ID, Firebase package and the unauthenticated workspace endpoint. It does not validate store accounts or signing.
4. From this directory, use the authenticated EAS CLI with `eas build --profile preview --platform all`. The repository-level EAS ignore file limits upload to the mobile project. Inspect the archive before the first build. Install the preview on real phones and complete the checks below.
5. Confirm the version, store listings, support contact, privacy disclosures, encryption questionnaire, age ratings, screenshots, test account and signing ownership. Use the production EAS environment and run `eas build --profile production --platform all`. Record the commit, EAS build IDs, app version, Android version code and iOS build number.
6. Distribute the selected signed builds to TestFlight and Google Play internal testing. Check upgrades from the preview and any previous public version. Review each build in its store console before release. The project contains no automatic public submission step.

### Device checks

Use a dedicated test account and staging data. With Android SDK, Java 21, Node 22.24 or 24 and Maestro installed, run `npm run test:android` from apps/mobile. It starts a read-only instance of Medium_Phone_API_36.0 (override with ANDROID_AVD) on port 5580, builds a bundled APK signed with the local debug key, installs it and exercises signed-out navigation. For authenticated smoke tests, privately export EXPO_PUBLIC_SERVER_URL (staging HTTPS origin), MOBILE_TEST_EMAIL and MOBILE_TEST_PASSWORD before running. The runner passes credentials to Maestro using its MAESTRO_ environment variable prefix. It stops its emulator on exit. Keep test recordings and reports private. Repeat on each OS.

- Verify email login, browser approval, denial, expiry and cancellation, cold restart, sign-out and server switching.
- Switch between two workspaces. Remove a membership and revoke a session during use. Check that a notification for another user or server cannot open a conversation.
- Exercise each connected channel using provider test recipients. Check takeover, draft review, response-window errors, history loading and resume. Verify that attachment previews close on workspace changes and that sending a file preserves the text draft.
- Create a private agent, test and edit it, upload a PDF and a camera image, check indexing, share with a guest code, revoke the code, and remove the test agent.
- Verify timezone handling, unavailable calendars, read-only member access and admin changes. Check large text, screen readers, tablet layout, Android Back, keyboard dismissal and slow connections.
- Test foreground, background and closed-app pushes, permission denial, device alert opt-out and sign-out. Check that speech stops on background and chat dismissal.

If problems appear, pause store rollout and keep the compatible server APIs available to already installed clients. Disable push independently if needed. Preserve the additive database migration while investigating.
