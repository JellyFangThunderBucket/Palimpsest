#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p build
xcodebuild -version
xcodebuild -version -sdk iphoneos
xcodebuild -list -project Thalamark.xcodeproj
xcodebuild build -project Thalamark.xcodeproj -scheme Thalamark -configuration Release \
  -sdk iphoneos -destination 'generic/platform=iOS' -derivedDataPath build/DerivedData \
  ARCHS=arm64 ONLY_ACTIVE_ARCH=NO CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO \
  OTHER_LDFLAGS='$(inherited) -Wl,-no_adhoc_codesign'
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
mkdir "$stage/Payload"
ditto build/DerivedData/Build/Products/Release-iphoneos/Thalamark.app "$stage/Payload/Thalamark.app"
output="$PWD/build/Thalamark.ipa"
ditto -c -k --norsrc --keepParent "$stage/Payload" "$stage/Thalamark.ipa"
scripts/verify-ipa.sh "$stage/Thalamark.ipa"
mv "$stage/Thalamark.ipa" "$output"
(cd build && shasum -a 256 Thalamark.ipa > Thalamark.ipa.sha256)
