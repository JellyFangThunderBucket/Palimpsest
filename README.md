# Thalamark

Thalamark adds local highlights and notes to webpages in Safari. The name joins the Greek *thalamos* (inner chamber) with *mark* (annotation or inscription). Its symbol pairs an open margin with a single inscription stroke. The app and extension use the fixed Solstice palette. The original mark uses the same palette on the iOS icon and in Safari.

## Before upgrading

**Check for unfinished native Archive migration before installing v0.3.** If files are still accessible only through the native migration utility, use the [v0.2.0 migration build](https://github.com/JellyFangThunderBucket/Thalamark/releases/tag/v0.2.0) to unlock with Face ID and export an encrypted transfer for each file. Verify your transfers and keep their passphrases. Thalamark's Safari Archive can import transfers you have already exported.

Install upgrades in place with the same signing identity and bundle identifiers. The v0.3 containing app provides extension setup and basic app information. Existing native files and Keychain entries remain on the device, and v0.2 remains the build with the native export utility. The update retains the Safari data formats and storage identifiers for annotations, site preferences, the Archive name, and the encrypted Archive.

## Install and annotate

1. Install the signed app. In **Settings → Apps → Safari → Extensions**, enable **Thalamark**.
2. On an HTTP or HTTPS page, use Safari’s page menu to grant Thalamark persistent website access. Reload after changing website permissions.
3. Choose Thalamark in Safari’s page menu to show or hide the activity bar. Open **Settings** in the bar to enable annotations for the current site.
4. Select text and open **Annotations** to save a highlight, optionally with a note. The drawer lists page or all annotations and supports edits, deletion, and copyable plaintext JSON export.

The left activity bar keeps **Annotations**, **Search**, and **Settings** and adds:

- **Share** opens the system share sheet for a page link or selected text when Web Share is available. The drawer offers a selectable copy when sharing is unavailable. You can also open Share in a Thalamark tab.
- **Bookmarks** saves links locally. Use **Organize** to edit a title or move a link to a named folder. Select a bookmark to reopen it in Safari.
- **Reading Mode** shows a plain-text preview and opens a full reader in a Thalamark tab. It extracts readable page text while skipping controls, navigation, and hidden content.
- **Page Info** shows the title, domain, URL, readable word count, and reading-time estimate at 220 words per minute.

The activity bar starts closed on every page visit. Choose Thalamark in Safari’s page menu to open it. Saved highlights still restore on enabled sites. Deleting an annotation updates the highlight and open results once storage commits the change. Deletion persists across reloads and browser sessions. On pages that cannot embed a drawer, its tools open in a Thalamark tab.

Drag the grip on the drawer’s right edge to resize it, or focus the grip and use the arrow keys. Thalamark remembers the width on the device and fits it to the available space. The icon bar stays along the left edge.

## Open the Archive in Safari

Open **Search** and type the exact configured Archive name, including capitalization. The default is **Private Archive** until you save a custom name. The one-time name setup in **Settings** disappears after saving. Select the protected Search result or press Enter to reach the passphrase prompt in a Thalamark-owned Safari tab. Submit the passphrase with Return or **Unlock**. After authentication succeeds, the vertical drawer closes and the bottom activity bar opens. **Files**, **Import**, and **Settings** open upward from the bar. Nested menus sit side by side when space permits and step back one panel at a time on narrow screens. Lock or Close removes the bar. To reopen the Archive after locking or reloading, use Search again.

Change the name from **Settings → Discovery name** in the unlocked Archive. The new exact name takes effect upon saving. The one-time setup in regular Settings stays hidden.

Search runs in the extension origin. Discovery is a navigation preference. The passphrase authenticates access to the encrypted catalog and files. Typed queries stay within the extension, and the ordinary annotation index contains only annotation URLs, titles, quotes, and notes.

In **Files**, create folders or subfolders, switch between list and thumbnail views, and see each file’s size. Use **Rename or move** to change a file’s name or folder. Imports go to the open folder. Open an image’s **Preview** for a full-window view. Pinch to zoom, drag to pan, or use the zoom buttons. The Archive also previews text and supports individual downloads and deletion.

Files and Photos imports support up to 25 MiB per file. The selected file representation’s bytes are preserved. Photos can provide a representation that differs from the original asset. Downloading creates a plaintext copy.

To finish a migration using an existing encrypted transfer, unlock the Archive, choose **Import native transfer**, and enter the transfer passphrase. Verify the imported file in Safari. The importer recognizes the existing `.palimpsest-transfer` format and preserves the original name, type, timestamp, and bytes under the Safari Archive key.

## Storage and access

- The Safari Archive uses extension-origin IndexedDB. Web Crypto derives a nonextractable AES-256 key with PBKDF2-HMAC-SHA-256, 600,000 iterations, and a random salt. AES-GCM protects the catalog and files with fresh nonces and authenticated context. Encrypted catalog and file changes commit in one IndexedDB transaction.
- Upgrading to v0.6 opens existing files at the top level. Names and folder assignments are part of the encrypted catalog, and organizing files keeps their existing encrypted contents. Vaults with folders require v0.6 or newer. Thumbnails are generated in the unlocked extension tab and cleared with the file view or when the Archive locks.
- Archive authentication and file operations run only in the top-level extension workspace. The containing app has no Archive implementation, biometric permission, custom URL route, or native messaging bridge. The public drawer resource cannot mount Archive authentication. Its Search result uses a one-time routing receipt to open the top-level prompt.
- The Archive locks after 60 seconds of inactivity, when the tab becomes hidden, when the page is left, or when the private workspace closes. The bottom bar is removed when the private session ends. If a native file picker hides the tab mid-import, unlock to finish importing the selected file. Locking clears displayed private state and revokes temporary preview and download URLs.
- Use a regular Safari tab. Clearing extension data, reinstalling, changing signing identity, or losing the passphrase may make the Archive inaccessible. There is no passphrase reset or full-vault backup in v0.3.

## Build and verify

The shared Xcode project and scheme are **Thalamark**. The app and embedded extension target iOS 18.0. Their existing signing identifiers are `com.jellyfangthunderbucket.palimpsest` and `com.jellyfangthunderbucket.palimpsest.extension`.

- Run `node --test Tests/JavaScript/*.test.js` using Node.js 22 or newer.
- On macOS with Xcode, run `scripts/build-ipa.sh`. The verified unsigned arm64 device package is `build/Thalamark.ipa` with its SHA-256 checksum.
- GitHub Actions builds for iOS Simulator and uploads the device IPA as the `Thalamark-unsigned` artifact. A version tag publishes `Thalamark.ipa` and `Thalamark.ipa.sha256` on its matching release. Sign the app and its embedded Safari extension with compatible identities before installing.

Physical-device checks remain pending for Safari’s system share sheet, file pickers, drawer resizing and image pinch gestures, keyboard and rotation layout, and data persistence across an in-place Signulous upgrade on iPhone 17 Pro Max with iOS 27.
