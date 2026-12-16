#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p build
xcodebuild -version
xcodebuild -version -sdk iphoneos
xcodebuild -list -project Palimpsest.xcodeproj
xcodebuild build -project Palimpsest.xcodeproj -scheme Palimpsest -configuration Release \
  -sdk iphoneos -destination 'generic/platform=iOS' -derivedDataPath build/DerivedData \
  ARCHS=arm64 ONLY_ACTIVE_ARCH=NO CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO \
  OTHER_LDFLAGS='$(inherited) -Wl,-no_adhoc_codesign'
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
mkdir "$stage/Payload"
ditto build/DerivedData/Build/Products/Release-iphoneos/Palimpsest.app "$stage/Payload/Palimpsest.app"
output="$PWD/build/Palimpsest.ipa"
ditto -c -k --norsrc --keepParent "$stage/Payload" "$stage/Palimpsest.ipa"
scripts/verify-ipa.sh "$stage/Palimpsest.ipa"
mv "$stage/Palimpsest.ipa" "$output"
(cd build && shasum -a 256 Palimpsest.ipa > Palimpsest.ipa.sha256)
