# Route-X Mobile (Android)

Native Android companion app (**Kotlin + Jetpack Compose + Material 3**) for self-hosted [Route-X](../README.md) AI gateways, located in `mobile/`.

## Architecture & Tech Stack

- **UI**: Kotlin 2.0, Jetpack Compose, Material 3, Calm Console design tokens (`#181818`, `#2A2A2A`, `#ECECEC`, `#969696`, `#0070E0`), responsive phone bottom bar and `>= 600dp` tablet/foldable NavigationRail + two-pane Request Inspector.
- **Networking**: OkHttp 4 + Kotlinx Serialization with persistent per-host `CookieJar` (`routex_session` / `__Host-routex_session` and `routex_csrf` / `__Host-routex_csrf`), automatic `Origin` + `X-CSRF-Token` headers on state-changing admin calls.
- **Security**: `EncryptedSharedPreferences` backed by Android Keystore (`AES256_GCM`), optional AndroidX `BiometricPrompt` lock and approval gates for sensitive actions.
- **Proactive Monitoring**: AndroidX `WorkManager` periodic checks (`/readyz`, circuit breakers, provider health, budgets) with quiet check-ins and lock-screen redacted notifications (`VISIBILITY_PRIVATE`).
- **Localization**: Bahasa Indonesia (default) and English.

## Build & Test

Requires **JDK 17+** (tested on JDK 21), **Android SDK 35**, and **Gradle 8.8+**.

```bash
cd mobile

# Run JVM unit tests (FormatMetrik & MockWebServer API wire tests)
gradle testDebugUnitTest

# Build installable Debug APK
gradle assembleDebug
# Output: mobile/app/build/outputs/apk/debug/app-debug.apk

# Build minified Release APK (unsigned unless keystore configured)
gradle assembleRelease
# Output: mobile/app/build/outputs/apk/release/app-release-unsigned.apk
```
