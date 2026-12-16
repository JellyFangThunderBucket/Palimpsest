# Palimpsest

Palimpsest is a Safari Web Extension for local web annotations and a private encrypted Archive. The iOS containing app provides installation guidance and a read-only migration utility for the v0.1 native Archive.

## Install and use

1. Install the signed app. In **Settings → Apps → Safari → Extensions**, enable **Scriptorium**, the name Safari lists for the extension.
2. On an HTTP or HTTPS page, use Safari’s extension menu to grant Scriptorium persistent website access. Reload after changing website permissions.
3. Choose Scriptorium in Safari’s extension menu to show or hide the Palimpsest activity bar. **Settings** in the bar enables annotations for the current site. Sites with annotations enabled start with the bar visible and its drawer closed.
4. Select page text and open **Annotations** to save a highlight, optionally with a note. The drawer also lists page or all annotations, edits and deletes notes and highlights, and provides a copyable plaintext JSON export.

The activity bar is 46 CSS pixels wide. **Annotations**, **Search**, and **Settings** open a drawer beside it at approximately 38% of the visible viewport width. Selecting the active control closes its drawer. The separate bottom control hides the bar. The rest of the webpage stays interactive. The Safari action uses `action.onClicked` without a default popup. If a page has no eligible content script, the action opens the extension’s Settings tab. Pages that block the extension frame get an in-drawer link to open that panel in a Palimpsest tab. iOS 27’s extension action routing and dynamic viewport behavior still need testing on the target phone.

### Discover and open the Archive

Open **Search** and type the exact Archive name, including capitalization. The default is **Private Archive**. Change it from **Settings → Open Archive settings in Safari**. The protected result opens a Palimpsest tab with the same activity bar and drawer layout, then prompts you to create or unlock the Archive with a passphrase. Ordinary search indexes annotation URLs, titles, quotes, and notes.

Search and settings run in an extension-origin frame or a Palimpsest tab. Search text is matched inside that origin. The configurable name is a local discovery preference. Discovery does not authenticate you, and Archive file metadata and content are excluded from annotation search. Authentication, decrypted file views, and Archive actions run only in the top-level extension-owned tab. This also avoids putting a passphrase prompt inside a frame controlled by a visited site.

Choose a strong, unique passphrase of at least 16 characters. The Archive supports Safari’s Files and Photos pickers, previews of common raster images and text, individual file download, deletion, and manual locking. Imports are limited to 25 MiB each. The selected file representation’s bytes are preserved. Photos can supply a representation that differs from the original asset. Downloads are explicit plaintext copies.

### Migrate existing v0.1 files

1. Update in place using the same signing identity. Open the containing app’s **Legacy Archive Migration**, then unlock the existing archive with Face ID.
2. Select a file and choose **Save Encrypted Transfer**. Set a strong transfer passphrase and save the `.palimpsest-transfer` file in Files.
3. In Safari, find and unlock your browser Archive. Select **Import native transfer**, choose the transfer file, and enter its transfer passphrase.
4. Verify the migrated file and its contents in Safari. Repeat for each record. You can remove the transfer copies from Files when you no longer need them.

The migration reads the existing v0.1 vault with its original Keychain identity. It never changes the native catalog, removes native ciphertext, or creates a replacement key. A transfer includes the original ID, name, type, timestamp, and bytes in an authenticated encrypted envelope. Safari encrypts the imported record under its browser Archive key and rejects a repeat of a native record that is already present. An inaccessible legacy key requires the original device, signing identity, and eligible Face ID enrollment.

## Data and security

- Annotations retain their existing extension-storage schema, site preferences, URLs, and identifiers. Anchor repair uses exact quotes, context, and UTF-16 offsets. Ambiguous records remain unresolved. Top-level page text is supported. Editable subtrees, browser-internal pages, iframes, and shadow roots are outside its capture scope.
- Archive storage is extension-origin IndexedDB. Web Crypto derives a nonextractable AES-256 key from the passphrase using PBKDF2-HMAC-SHA-256 with 600,000 iterations and a random 16-byte salt. AES-GCM authenticates the catalog and each file using fresh nonces and context-specific authenticated data. The catalog and file changes commit in one IndexedDB transaction. Concurrent writes from a stale tab are rejected. Filenames, sizes recorded in the catalog, MIME types, and timestamps are encrypted. Ciphertext sizes, file count, and the local discovery preference are observable to the extension’s storage owner.
- The Archive locks after 60 seconds of inactivity, when the tab becomes hidden, when the page is left, or when its drawer is closed. Locking clears displayed private state, releases app references to key material, and revokes temporary preview and download URLs. Safari may temporarily hide a tab for a system file picker. Return to the tab and unlock to complete the selection if this occurs.
- The extension has no remote service or telemetry. It keeps Archive passphrases, keys, file bytes, and private catalog data in the top-level extension tab. The content script receives only the routing and annotation information it needs. Native transfers use the same PBKDF2 work factor and a separate random salt and AES-GCM envelope.
- Use a regular Safari tab. Clearing extension data, reinstalling, changing signing identity, or losing the passphrase may make the browser Archive inaccessible. There is no passphrase reset or full-vault backup in v0.2. Test with disposable files until recovery and device behavior have been independently verified.

## Build and release

The shared Xcode scheme is `Palimpsest`. The containing app and embedded extension target iOS 18.0 and keep the existing bundle identifiers `com.jellyfangthunderbucket.palimpsest` and `com.jellyfangthunderbucket.palimpsest.extension`.

- Run `node --test Tests/JavaScript/*.test.js` using Node.js 22 or newer.
- Open `Palimpsest.xcodeproj` in Xcode and run the shared scheme’s tests on an iPhone simulator. The native tests use disposable keys and temporary storage.
- On macOS with Xcode, run `scripts/build-ipa.sh` for the verified unsigned arm64 device package at `build/Palimpsest.ipa`.
- GitHub Actions runs the tests and uploads the `Palimpsest-unsigned` artifact. A version tag also publishes `Palimpsest.ipa` and `Palimpsest.ipa.sha256` on the matching GitHub Release.
- Sign the app and its embedded Safari extension with compatible identities before installing. Signulous provisioning and upgrade persistence require a physical-device check.

## Verification

| Check | Status |
| --- | --- |
| Annotation anchors, message authorization, browser Archive encryption, persistence logic, and transfer format | PASS (local Node.js) |
| Browser smoke test with an unpacked test build in Chrome for Testing | PASS for activity bar, annotation restore, exact-name search, Archive file actions, and lock |
| iOS simulator suite and the unsigned device IPA | See the matching tag’s GitHub Actions run |
| iPhone 17 Pro Max with iOS 27 and Signulous | NOT RUN |
| Safari action toggling, viewport and keyboard behavior, frame fallback, Archive Files/Photos pickers, downloads and lock | NOT RUN on physical iPhone |
| Face ID migration and preservation of data through a signed upgrade | NOT RUN on physical iPhone |

The [v0.1.0 release](https://github.com/JellyFangThunderBucket/Palimpsest/releases/tag/v0.1.0) contains the earlier native Archive implementation. The [WebExtensions compatibility data](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/action/onClicked#browser_compatibility) lists Safari support for the direct extension action.
