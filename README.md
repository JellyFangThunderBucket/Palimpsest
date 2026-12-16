# Palimpsest

A local-first web annotation tool for Safari and an independently protected personal file archive for iOS.

**Status:** iOS MVP implementation, version 0.1.0. JavaScript tests, iOS simulator tests, and the unsigned arm64 build and artifact upload passed in GitHub Actions. The signed-device workflow remains unverified.

## Build and install

The shared Xcode scheme is `Palimpsest`, with the app `com.jellyfangthunderbucket.palimpsest` and embedded extension `com.jellyfangthunderbucket.palimpsest.extension`. Both target iOS 18.0 or newer. No App Groups, shared Keychain access groups, or native messaging permissions are required.

- Open `Palimpsest.xcodeproj` in Xcode with an iOS SDK and simulator installed. Choose an iPhone simulator and run the shared scheme's tests. The simulator tests use disposable symmetric keys and a temporary vault. Interactive Archive setup requires Face ID.
- Run `node --test Tests/JavaScript/*.test.js` with Node.js 22. On macOS with Xcode, run `scripts/build-ipa.sh` to build, verify, and package the unsigned device IPA into `build/Palimpsest.ipa`.
- GitHub Actions runs the JavaScript and iOS simulator tests, verifies the unsigned arm64 device IPA, and uploads `Palimpsest-unsigned`. A deliberate version tag such as `v0.1.0` also publishes `Palimpsest.ipa` and `Palimpsest.ipa.sha256` on the matching GitHub Release.
- When signing through Signulous, the app and embedded Safari extension both need valid signatures and provisioning under compatible application identifiers. Preserve the extension and its matching signing identity across upgrades. Test the signed IPA on the target phone with disposable data.

## Using the MVP

- **Safari:** Enable Scriptorium from Safari’s extension controls or Settings → Apps → Safari → Extensions. Grant continuing website access for the site, open the Scriptorium popup, and choose **Enable on this site**. Reload after a new Safari permission grant if the popup cannot reach the page. Safari’s site permission controls can revoke browser access. Scriptorium’s own **Disable on this site** removes the annotation layer for that origin and preserves its records.
- **Annotations:** Select page text and use the popup or the small in-page highlight button. If Safari clears the selection, save with the in-page button and add the note from **Page annotations**. That list marks unresolved records on the enabled, currently loaded page. **All annotations** includes records for disabled sites and other URLs. Export provides selectable plaintext JSON, with a copy button where Safari permits clipboard access. Open the Archive directly from the native app.
- **Anchoring:** URL identity preserves query strings and fragments, including SPA routes. The text index preserves the exact text-node characters and inserts newlines at supported block/gap boundaries. Offsets use JavaScript UTF-16 code units and map to DOM Range offsets. The engine skips editable and hidden-marked subtrees and applies highlights to top-level text nodes, with non-interactive overlay rectangles if CSS Custom Highlight is unavailable. Browser-internal pages, iframes, shadow roots, and complex editors are outside the supported scope.
- **Archive:** Open Palimpsest, select **Open Archive**, and set up or unlock with Face ID. The recovery warning must be acknowledged before importing for the session. Files and Photos imports are limited to 25 MiB. Photos supplies the current available representation, which may differ from the original asset. Text previews display up to 128 KiB, images use bounded thumbnails, and other formats can be exported individually through Files. Export sends an explicitly authorized plaintext copy to the selected destination.
- **Recovery:** A Keychain or index failure keeps the vault locked. Interrupted imports may leave encrypted orphan files that are pruned after a valid catalog opens. An interrupted first setup after the initialization marker is written can leave an unreadable vault. The app preserves that state. A corrupt payload locks the Archive when that item is opened. Automatic lock releases the app's decrypted references without guaranteeing memory zeroization. Snapshot coverage applies to the app UI when the scene deactivates. Use disposable data until independent review and encrypted recovery are available.

## Verification record

| Check | Status |
| --- | --- |
| JavaScript URL, anchoring, cross-node UTF-16 offsets, search, message authorization, storage persistence and failed writes | PASS (Node.js locally and in CI) |
| Chromium DOM smoke test with a test message bridge (trusted click, reload, unresolved anchors, and site disable) | PASS (local Chromium) |
| iOS simulator crypto and storage tests | PASS (GitHub Actions, Xcode 26.6) |
| Unsigned device build, embedded extension verification, and artifact upload | PASS ([GitHub Actions](https://github.com/JellyFangThunderBucket/Palimpsest/actions)) |
| Download, Signulous signing, and install on iPhone 17 Pro Max with iOS 27 | NOT RUN |
| Safari website access, touch selection, note editing, restoration, search, export and deletion on iPhone | NOT RUN |
| Face ID setup, unlock, cancel/failure, restart, import, preview, export and deletion on iPhone | NOT RUN |
| Inactivity/background lock, app-switcher snapshot, and upgrade persistence on iPhone | NOT RUN |

Encrypted recovery, sync, and full media playback remain deferred. The sections below preserve the original MVP specification.

## Objective

Prove that the full workflow works on a physical iPhone: install a signed IPA, enable the Safari Web Extension, make an annotation, reload the page and restore it, then open the native app, authenticate, import a file, lock the Archive and retrieve the original bytes after unlocking.

The first build is an engineering prototype. Default system controls and unstyled, readable HTML are sufficient. No design work should block functionality. A minimal yellow text highlight is fine; no custom theme is required.

### Product identities

- **Scriptorium:** a persistent annotation layer over ordinary web pages.
- **Archive:** a private, encrypted file library with native authentication.

Both must be functional. The Archive's contents are private; its existence should not be misrepresented or concealed from reviewers or installers. The two features must have separate storage and security boundaries.

## Target platform and distribution

- iPhone 17 Pro Max running iOS 27.
- Native Swift and SwiftUI containing app with an embedded Safari Web Extension target.
- An iOS deployment target of 18.0 is a reasonable proposed baseline if supported by the selected SDK; adjust only as needed and document why.
- HTML, CSS and vanilla JavaScript for the extension. Prefer Manifest V3 where supported by the target Safari version.
- Xcode on a GitHub-hosted macOS runner; no local Mac assumed.
- Unsigned arm64 device IPA, intended for later signing via Signulous. A successful unsigned build is not proof that a third-party signer preserves extension entitlements.
- No jailbreak, private APIs, remote server, account, telemetry, or third-party runtime libraries required.

## MVP scope

| Capability | Required in 0.1 |
| --- | --- |
| Highlight selected webpage text | Yes |
| Attach and edit a text note | Yes |
| Restore highlights after reload | Yes |
| List, search, delete and export annotations | Yes |
| Separate native encrypted Archive | Yes |
| Face ID-backed access to encryption key | Yes on supported physical device |
| Import photos or generic files | Yes |
| List, preview text/images, export an individual file, delete | Yes |
| Automatic lock and manual lock | Yes |
| Encrypted disaster-recovery backup | Later |
| Full video/audio playback and PDF rendering | Later; encrypted import/export only for MVP |
| Synchronization, account, website snapshots, themes | Later |

## 1. Scriptorium: browser experience

### Controls

The Safari extension popup should expose only what is needed:

- Enable annotations / disable annotations for the current site.
- Highlight selection.
- Add or edit note.
- Page annotations.
- All annotations and text search.
- Delete annotation with confirmation.
- Export annotations as JSON.
- Open Archive (if a supported user-initiated handoff to the native app works; otherwise show clear instructions to open Palimpsest directly).

Support selecting text on a touch device. If opening the extension popup loses the selection, provide a lightweight in-page control while annotations are enabled. Capture the selection before losing focus. Do not overlay a permanent full-screen panel, block page scrolling, or intercept unrelated gestures. Provide obvious error feedback if the selection is empty or the page cannot be annotated.

### Permissions

Use only necessary permissions. Use user-granted host access for enabled sites and request optional host permissions where compatible. Use activeTab for a deliberate current-tab action where suitable, but do not depend on temporary activeTab access for automatic restoration after navigation. Document Safari's site permission requirements. Work on ordinary HTTP/HTTPS pages only; skip restricted internal pages. Never inject into privileged browser pages.

### Data model

Each record should have:

- Stable unique UUID.
- Source URL (conservatively normalized; preserve meaningful query parameters and SPA routes).
- Page title.
- Exact selected text.
- Prefix and suffix context around the selection.
- Logical start and end positions in normalized page text.
- Optional DOM path hint; never treat this as authoritative.
- Note body, optional highlight style.
- Created and updated timestamps.
- Schema version.

Use a single deterministic text normalization and offset convention. If using W3C-compatible character positions, account for Unicode code points versus JavaScript UTF-16 code units and map back to DOM Range offsets. Exclude the extension UI, script/style content and editable or password input elements from capture. Never automatically capture unrelated form contents.

### Anchor and restore

1. Construct an ordered text index for the supported document.
2. Capture the selected DOM Range, exact quote, surrounding context and offsets.
3. Save the record in extension-owned persistent storage, not the website's localStorage.
4. On page load retrieve only records for the current URL.
5. Try the saved location and verify the selected quote.
6. If location changed, search the text index for exact matches and use prefix/suffix and positional hints to disambiguate.
7. Apply the highlight only when sufficiently confident; if no unique reliable match exists, mark the record unresolved and preserve its contents.
8. Debounce reattachment on significant DOM changes and SPA navigation. Avoid mutation/re-render loops.

Use CSS Custom Highlight API when supported, with feature detection. For fallback, use non-destructive overlays or carefully reversible markup. Do not break event handlers, links or site layouts. Handle selections across multiple text nodes. Scope MVP to the top-level supported document; cross-origin iframes, closed shadow roots and complex dynamic editors can be explicitly unsupported.

### Storage and export

Use browser.storage.local or another extension-specific persistent storage mechanism appropriate for Safari. Keep a versioned schema and handle failed writes without reporting success. Do not put Archive data here. Normal annotations are not the encrypted vault and users should not rely on them for secrets.

Search by URL, title, selected quote and note text. Export versioned JSON through a supported extension UI/download mechanism; if Safari restricts that mechanism, offer a copyable JSON export rather than a dead control. Warn that the export is plaintext.

Escape all displayed annotation text; use textContent or equivalent safe rendering. Never interpolate page-supplied strings into HTML, scripts, or executable expressions. Validate all extension messages and their expected source.

## 2. Archive: native app experience

### Screens

Use stock SwiftUI controls.

**Home:** Safari extension setup instructions, Open Archive, and a small status/error area.

**Locked:** Unlock with Face ID. Show clear errors on cancel, unavailability or failure. Do not display item counts, thumbnails or filenames while locked.

**Unlocked:** File list, import from Files, Photos picker, selected item details, manual Lock, and Delete. Preview supported images and plain text using native rendering. Other file types may be exported after confirmation, without in-app playback in this MVP.

**Import:** Preserve original bytes from the provided file representation where available. Do not silently convert an original image/video; do not delete or modify source assets. Handle security-scoped file URLs appropriately and end access. Photo picker imports may be representations supplied by the system: disclose any conversion or unavailable original rather than claiming byte-for-byte fidelity to an inaccessible original asset.

For v0.1 cap imported files at 25 MiB each and reject larger files before loading them entirely into memory. This is a prototype limit to avoid large-file crypto complexity and memory pressure. Display a clear size-limit error. Support common image, text and generic file formats; small audio and video may be stored/exported.

### Security boundary

The Archive's private files and encryption keys stay in the containing iOS app's own container and Keychain. Never place them in website storage, extension JavaScript, the general annotations database, a shared App Group, or a message payload destined for Safari.

If using native messaging for extension functionality, allowlist commands and validate payloads. The extension does not possess any Archive decryption API or key. A Safari-to-app handoff is a navigation action only; it must not unlock the Archive. Do not use unsupported extension APIs or private launch tricks. If handoff cannot be verified, the native app is the supported entry point.

### Cryptographic design

Use Apple's CryptoKit and Security frameworks, plus LocalAuthentication as needed. Do not invent a cryptographic primitive.

- On intentional first-time initialization of a genuinely empty Archive, generate a random 256-bit symmetric master key.
- Protect it in the Keychain with access controls tied to the currently enrolled biometric set and a restrictive device-only, unlocked accessibility policy compatible with the access-control configuration. No cloud synchronization.
- Authentication must gate access to key material, not just a screen transition. Request fresh authorized Keychain access when unlocking, and do not keep the key in UserDefaults, logs, source files or JavaScript.
- Use AES-GCM authenticated encryption for each file and encrypted metadata/index, fresh unique nonces for every encryption under a key, and a format with explicit versioning. Use a well-defined authenticated envelope and bind UUID/type/version as authenticated data where appropriate.
- Use random identifiers for encrypted file names. Encrypt original filename, MIME/type, timestamps, notes, and any thumbnails or other catalog details. Do not promise that ciphertext sizes or modification times are concealed.
- Store ciphertext under Application Support in the native sandbox, apply appropriate iOS file protection, exclude vault storage from ordinary backups where applicable, and avoid persistent plaintext intermediate files.
- Commit encrypted changes atomically. Keep a recoverable transaction strategy for a crash between writing a file and updating the index. Validate authentication tags and format versions before exposing plaintext. Fail closed on corruption, unexpected key loss or an unreadable index.
- Never create a replacement key over an existing Archive when Keychain lookup fails, Face ID is canceled or enrollment changes.
- Lock on backgrounding, protected-data unavailability, or a short inactivity timeout (default 60 seconds). Remove decrypted UI state and release in-memory key and plaintext references as far as Swift permits. Do not claim guaranteed memory zeroization.
- Cover sensitive app snapshots on scene deactivation. Do not claim screenshots, screen recording, compromised operating systems or a person with an already-unlocked Archive can be reliably defeated.
- Use native image/text preview from memory under the import limit. Explicit export is a user-authorized plaintext copy; warn about the destination and clean up any temporary protected files on completion or cancellation as far as possible. No automatic clipboard copy or Photo Library duplication.
- Do not log original filenames, plaintext, note bodies, key material, biometric details, or decrypted bytes. Avoid sensitive notification content.

If a simulator lacks real Face ID, write isolated crypto tests with disposable test keys. A simulator test harness must never create a production bypass. If the physical device cannot initialize biometric-backed storage, report the failure clearly rather than silently storing an unprotected key.

### MVP recovery warning

No exportable encrypted backup or cross-device key recovery is implemented in v0.1. Uninstalling, losing the device, changing enrolled biometrics, resetting certain security settings, or signing with a different application identity can make the vault inaccessible. Before allowing imports, present this warning. Use disposable test data only until backup and recovery are implemented and tested. Do not imply that encrypted files are recoverable without the original key. No irreversible auto-wipe or destructive recovery actions.

The eventual encrypted backup format must be independently recoverable with a strong user-chosen passphrase and a reviewed password-based KDF; this is outside v0.1.

## 3. Proposed repository layout

Use the actual Xcode template/project layout as needed. Keep app and extension targets explicit and commit everything necessary to reproduce a build.

    Palimpsest/
      README.md
      .gitignore
      Palimpsest.xcodeproj/
      Palimpsest/
        App/
        Archive/
          ArchiveStore.swift
          ArchiveCrypto.swift
          KeychainAccess.swift
          ArchiveModels.swift
          ArchiveViews.swift
      PalimpsestExtension/
        SafariWebExtensionHandler.swift
        Resources/
          manifest.json
          background.js
          content.js
          anchors.js
          popup.html
          popup.js
          styles.css
      Tests/
        Native/
        JavaScript/
        Fixtures/
      scripts/
        build-ipa.sh
        verify-ipa.sh
      .github/workflows/
        build.yml

Use sensible target names and bundle identifiers under one stable project identifier, for example com.jellyfangthunderbucket.palimpsest and a consistent extension suffix. Document actual identifiers. Do not use placeholder Apple team IDs or hard-code credentials. Avoid unnecessary entitlements; if an App Group is genuinely needed for ordinary annotation functionality, document its purpose and signing requirements.

## 4. Continuous integration and IPA delivery

Create a workflow with manual dispatch, push/PR build validation and tagged release packaging.

- Use a GitHub-hosted macOS runner with a compatible installed Xcode and iPhoneOS SDK. Record the Xcode and SDK versions in logs.
- Validate the project, its shared scheme, and target dependencies.
- Run JavaScript tests, native tests in a compatible simulator, and an unsigned device build. Do not pretend macOS host tests prove physical iOS behavior.
- Build for generic iOS hardware (iphoneos, arm64), not iphonesimulator. Disable signing only for the unsigned build as supported by Xcode.
- Package the device .app under Payload/ in a ZIP-format Palimpsest.ipa.
- Verify that Payload contains exactly the expected app, with its embedded Safari .appex under PlugIns; check both Info.plist files, the extension configuration, application identifiers, executable architecture and packaged web resources.
- Use fail-fast shell scripts and fail the workflow if checks fail.
- Upload the IPA with a workflow artifact name such as Palimpsest-unsigned.
- On version-tag pushes (e.g. v0.1.0), attach Palimpsest.ipa and a SHA-256 checksum to the matching GitHub Release. Grant contents: write only to the release job; do not put secrets in the source. Do not create a real release unless authorized by the repository owner or triggered by an intentional version tag.
- Preserve any signing/provisioning requirements in the documentation. Never remove or fake entitlement requirements just to get a successful build.

A release IPA is an actual .ipa file, not a link to the Actions artifact ZIP or a source-code archive. CI cannot verify Signulous or on-device Safari permission behavior; list these as manual checks.

## 5. Acceptance tests

### Browser (automate anchor logic where possible)

1. Enable extension on an ordinary test page.
2. Select a sentence and highlight it.
3. Attach a note; reload and verify both remain.
4. Move the sentence in a fixture; verify contextual reattachment.
5. Duplicate the sentence in ambiguous contexts; do not attach arbitrarily.
6. Delete the sentence entirely; retain the unresolved record.
7. Use Unicode and selections across multiple nodes.
8. Edit, search, export and delete records; verify changes persist.
9. Turn site access off; verify normal browsing still works.
10. Validate untrusted note/DOM content is rendered as text, not executed.

### Native (automate crypto and storage with synthetic fixtures)

1. Initialize the test Archive on the device.
2. Unlock with Face ID and import a small text file and an image.
3. Open previews and confirm bytes match the supplied import representation after export.
4. Inspect test vault storage: no known plaintext fixture or original filename should appear in stored payloads/catalogs.
5. Lock and verify no decrypted list/preview is accessible.
6. Cancel or fail Face ID; the vault remains locked.
7. Restart app and device; authenticate to verify persistence.
8. Background the app or wait for timeout; verify automatic lock and covered task-switcher preview.
9. Change ciphertext/tag in a test fixture; verify authenticated decryption fails safely.
10. Simulate missing key with existing encrypted files; verify the app never silently initializes over them.
11. Reject oversized files safely; test file-write failure, deletion and recovery from interrupted writes.
12. Verify the Archive is unreachable from site scripts and no secrets cross the extension message bridge.

### IPA (physical iPhone, using disposable data)

1. Download the actual IPA from GitHub Releases.
2. Sign it using Signulous and install.
3. Open Palimpsest; enable its extension in Safari settings or Safari's extension menu.
4. Grant permission for an ordinary test website and check annotation restoration.
5. Open Archive using the native app and test Face ID, import, persistence and lock.
6. If testing an upgrade, use the same signed app identity; verify extension and data persistence. Do not test upgrade behavior with irreplaceable data.

Record each check as PASS, FAIL, or NOT RUN. Do not mark manual device checks passed until performed on a physical phone.

## 6. Explicitly out of scope

- Custom icons, branding, polished layout, animations, fancy themes.
- Browser console, DOM inspector, network interception, page-wide extraction.
- Account systems, AI, sync, cloud upload, advertising, analytics, monetization.
- Stealth mechanisms, disguised authentication, decoy vaults, automatic destructive actions.
- Hardware or OS security bypasses, unofficial private APIs.
- Large-file streaming encryption, biometric recovery, encrypted backups, full media playback.
- App Store launch. If pursued later, accurately disclose both features and required access.

## 7. Definition of done

- Reproducible build and tests with no fake implementations.
- An unsigned device IPA produced by CI with the web extension correctly embedded and a release workflow that publishes the IPA asset when an authorized tag is pushed.
- Working browser annotation creation, restoration, note editing, search and export within documented supported pages.
- Native encrypted Archive that locks, unlocks and imports/exports supported test files without plaintext persistence.
- Documented build requirements, signing constraints, failure modes, remaining tasks and physical-device test status.
- No unnecessary visual work.

Update the README's status after implementation: distinguish implemented, validated in CI, unverified on a signed iPhone, and deferred. Do not claim this prototype is audited or suitable for storing irreplaceable or sensitive material until it has been independently reviewed and its recovery path is proven.

## References for implementation

- Apple Safari Web Extensions: https://developer.apple.com/documentation/safariservices/safari-web-extensions
- Safari native messaging: https://developer.apple.com/documentation/safariservices/messaging-between-the-app-and-javascript-in-a-safari-web-extension
- W3C Web Annotation Data Model: https://www.w3.org/TR/annotation-model/
- CSS Custom Highlight API: https://developer.mozilla.org/en-US/docs/Web/API/CSS_Custom_Highlight_API
- Apple CryptoKit AES.GCM: https://developer.apple.com/documentation/cryptokit/aes/gcm
- Apple Keychain accessibility: https://developer.apple.com/documentation/security/restricting-keychain-item-accessibility
- Apple biometric access control: https://developer.apple.com/documentation/security/secaccesscontrolcreateflags/biometrycurrentset
- Apple App Review Guidelines: https://developer.apple.com/app-store/review/guidelines/
