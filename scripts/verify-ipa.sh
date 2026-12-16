#!/usr/bin/env bash
set -euo pipefail
ipa=${1:?Usage: verify-ipa.sh path/to/Palimpsest.ipa}
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
ditto -x -k "$ipa" "$stage"
app="$stage/Payload/Palimpsest.app"
extension="$app/PlugIns/PalimpsestExtension.appex"
shopt -s dotglob nullglob
root=("$stage"/*)
apps=("$stage/Payload"/*)
plugins=("$app/PlugIns"/*)
[[ ${#root[@]} == 1 && ${#apps[@]} == 1 && ${#plugins[@]} == 1 && -d "$extension" ]]
plist() { /usr/libexec/PlistBuddy -c "Print :$2" "$1/Info.plist"; }
check_bundle() {
  local bundle=$1 identifier=$2 package=$3 executable=$4
  plutil -lint "$bundle/Info.plist"
  [[ $(plist "$bundle" CFBundleIdentifier) == "$identifier" ]]
  [[ $(plist "$bundle" CFBundlePackageType) == "$package" ]]
  [[ $(plist "$bundle" CFBundleExecutable) == "$executable" ]]
  [[ $(plist "$bundle" MinimumOSVersion) == '18.0' ]]
  [[ $(plist "$bundle" CFBundleSupportedPlatforms:0) == 'iPhoneOS' ]]
  [[ $(lipo -archs "$bundle/$executable") == 'arm64' ]]
  xcrun vtool -show-build "$bundle/$executable" | grep -Eq '^[[:space:]]*platform IOS[[:space:]]*$'
  [[ ! -e "$bundle/embedded.mobileprovision" && ! -e "$bundle/_CodeSignature" ]]
  if codesign -d "$bundle/$executable" 2>/dev/null; then
    echo "Expected an unsigned executable in $bundle" >&2
    exit 1
  fi
}
check_bundle "$app" com.jellyfangthunderbucket.palimpsest APPL Palimpsest
check_bundle "$extension" com.jellyfangthunderbucket.palimpsest.extension 'XPC!' PalimpsestExtension
[[ -n $(plist "$app" NSFaceIDUsageDescription) ]]
[[ $(plist "$extension" NSExtension:NSExtensionPointIdentifier) == com.apple.Safari.web-extension ]]
[[ $(plist "$extension" NSExtension:NSExtensionPrincipalClass) == PalimpsestExtension.SafariWebExtensionHandler ]]
for resource in manifest.json annotations.js anchors.js activity.js background.js content.js highlight.css \
  panel.html panel.js workspace.html workspace.js ui.css ui.js archive-ui.js vault-crypto.js vault-db.js vault.js; do
  [[ -s "$extension/$resource" ]]
done
node - "$extension/manifest.json" "$(plist "$app" CFBundleShortVersionString)" <<'JS'
const manifest = require(process.argv[2]);
const resources = manifest.web_accessible_resources.flatMap(entry => entry.resources);
if (manifest.manifest_version !== 3 || manifest.version !== process.argv[3] ||
    !manifest.action || Object.hasOwn(manifest.action, "default_popup") ||
    resources.length !== 1 || resources[0] !== "panel.html") process.exit(1);
JS
echo 'Verified unsigned arm64 iOS app and embedded Safari Web Extension.'
