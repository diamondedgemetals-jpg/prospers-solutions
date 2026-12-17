# Google Play release checklist: Prospers Solutions 1.7

Package: `com.prosperssolutions.app` · versionCode 8 · versionName 1.7 · target API 36 (Play's rule since Aug 31, 2026).

## Already done in this branch
- **Storage:** uses Android's folder picker (Storage Access Framework). No "All files access" (MANAGE_EXTERNAL_STORAGE) and no photo/video permissions, so no special permission declaration is needed.
- **Nothing is deleted:** exact copies go to "Review Duplicates", look-alikes to "Review Similar". Undo, and "Put Them All Back" even after the app is closed.
- **Privacy policy:** `public/privacy.html`, live at https://prospers-solutions.onrender.com/privacy.html once merged to main. Linked from Help and Terms.
- **Release build:** `.github/workflows/android-release.yml` builds the `.aab` on GitHub.
- **Store graphics:** `design/play/feature-graphic-1024x500.png` and `design/play/icon-512.png`.

## 1. Make your upload key (once, about 2 minutes, in Cloud Shell)
```
keytool -genkeypair -v -keystore upload-key.jks -alias upload -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 upload-key.jks > upload-key.b64
```
Keep `upload-key.jks` and its passwords somewhere safe and never commit them. With Play App Signing, a lost upload key can be reset by Google support, but it takes days.

In GitHub: repo > Settings > Secrets and variables > Actions > New repository secret, four times:
`ANDROID_KEYSTORE_BASE64` (the text inside upload-key.b64), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` (`upload`), `ANDROID_KEY_PASSWORD`.

## 2. Build the bundle
GitHub > Actions > Android release build > Run workflow (or push to `play-release`). Download `prospers-release-aab` from the finished run.

## 3. Play Console
1. Create app: name "Prospers: File & Photo Sorter", App, Free.
2. Testing > Internal testing: upload the `.aab`, accept Play App Signing, install on your own phone and run Pick a Folder + Undo on a test folder first (1.7 hasn't been run on a real phone yet).
3. If the Dashboard shows "Apply for production": run a **closed test with at least 12 testers opted in for 14 days in a row** (personal accounts made after Nov 13, 2023), then apply.
4. Store listing: paste from the "Prospers Solutions: Play Store listing" doc. Add the graphics above and 2 to 8 phone screenshots.

## 4. App content answers
| Question | Answer |
|---|---|
| Privacy policy | https://prospers-solutions.onrender.com/privacy.html |
| App access | All functions available without special access (no login) |
| Ads | No ads |
| Content rating | Utility/productivity; answer No to all content questions |
| Target audience | 18 and over (keeps it out of the Families program) |
| News / Government / Financial / Health | No / No / No features / No |
| Category | Tools (or Productivity) |

### Data safety
- Collects or shares required data types: **Yes**. Encrypted in transit: **Yes**. Deletion request: **No** (nothing is kept on the server).
- Shared with third parties: **No** (Google Gemini works for the app as a service provider, which Play doesn't count as sharing).

| Data type | Collected | Optional | Processed ephemerally | Purpose |
|---|---|---|---|---|
| Photos and videos > Photos (small previews for AI name ideas) | Yes | Yes | Yes | App functionality |
| Files and docs (file names, dates, first line of text files) | Yes | Yes | Yes | App functionality |
| App activity > Other user-generated content (research questions) | Yes | Yes | Yes | App functionality |

## Listing wording to avoid
Don't promise "works completely offline" (research and AI ideas need internet; the organizer works offline) or "deletes your duplicates" (it sets them aside for you to review). Play can reject a listing that promises what the app doesn't do.
