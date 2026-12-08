#!/bin/bash
# Builds an installable APK:  ./scripts/build-apk.sh
#
# The result is a standalone app (JavaScript bundled inside), signed with the
# standard debug key, for 64-bit ARM phones — i.e. practically every Android
# phone made since about 2017.
set -euo pipefail
cd "$(dirname "$0")/.."

export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home}"
export ANDROID_HOME="${ANDROID_HOME:-/opt/homebrew/share/android-commandlinetools}"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$PATH"

# --- Company security proxy ---------------------------------------------------
# A TLS-inspecting proxy (Netskope here) re-signs some HTTPS downloads with its
# own certificate. macOS trusts that certificate, but Java keeps a separate
# trust list, so Gradle downloads fail with "PKIX path building failed".
# This makes a copy of Java's list plus the proxy certificates that are already
# trusted in the macOS keychain. Nothing is disabled; verification stays on.
TRUST_DIR=".certs"
TRUST_STORE="$TRUST_DIR/java-truststore.jks"
if [ ! -f "$TRUST_STORE" ]; then
  mkdir -p "$TRUST_DIR"
  proxy_certs="$TRUST_DIR/proxy-certs.pem"
  : > "$proxy_certs"
  for name in certadmin goskope; do
    security find-certificate -a -c "$name" -p /Library/Keychains/System.keychain >> "$proxy_certs" 2>/dev/null || true
  done
  if [ -s "$proxy_certs" ]; then
    cp "$JAVA_HOME/lib/security/cacerts" "$TRUST_STORE"
    chmod u+w "$TRUST_STORE"
    # Split the bundle and import each certificate under its own alias.
    awk -v dir="$TRUST_DIR" '/BEGIN CERTIFICATE/{n++} {print > (dir "/proxy-" n ".pem")}' "$proxy_certs"
    for cert in "$TRUST_DIR"/proxy-[0-9]*.pem; do
      keytool -importcert -noprompt -trustcacerts -keystore "$TRUST_STORE" -storepass changeit \
        -alias "company-$(basename "$cert" .pem)-$(openssl x509 -in "$cert" -noout -fingerprint -sha256 | tail -c 9 | tr -d ':\n')" \
        -file "$cert" >/dev/null 2>&1 || true
      rm -f "$cert"
    done
    echo "Created $TRUST_STORE with the company proxy certificates from the macOS keychain."
  fi
  rm -f "$proxy_certs"
fi
if [ -f "$TRUST_STORE" ]; then
  export JAVA_TOOL_OPTIONS="-Djavax.net.ssl.trustStore=$PWD/$TRUST_STORE -Djavax.net.ssl.trustStorePassword=changeit ${JAVA_TOOL_OPTIONS:-}"
fi

# --- Build --------------------------------------------------------------------
# The android/ folder is generated from app.json; regenerate it every time so
# configuration changes are never missed.
CI=1 npx expo prebuild --platform android --no-install

cd android
./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a --console=plain "$@"

apk="$PWD/app/build/outputs/apk/release/app-release.apk"
echo
echo "APK: $apk ($(du -h "$apk" | cut -f1))"
