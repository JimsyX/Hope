#!/usr/bin/env bash
# Aligne et signe l'APK produit par « tauri android build » (version « release », non signée).
#
#   sign-android.sh <apk-non-signé> <apk-signé>
#
# Variables attendues :
#   ANDROID_BUILD_TOOLS        dossier des build-tools (zipalign, apksigner)
#   ANDROID_KEYSTORE_BASE64    (facultatif) clé de signature permanente, encodée en base64
#   ANDROID_KEYSTORE_PASSWORD  mot de passe du fichier de clés (obligatoire avec la clé permanente)
#   ANDROID_KEY_ALIAS          nom de la clé dans le fichier (obligatoire avec la clé permanente)
#   ANDROID_KEY_PASSWORD       (facultatif) mot de passe de la clé, sinon celui du fichier
#
# Sans clé permanente, une clé temporaire est créée pour cette construction seulement :
# l'APK s'installe, mais une version suivante ne pourra pas le remplacer (désinstaller d'abord).
# Aucun secret n'est jamais affiché : les mots de passe passent par des variables d'environnement.
set -euo pipefail

unsigned="${1:?APK non signé attendu}"
out="${2:?chemin de sortie attendu}"
bt="${ANDROID_BUILD_TOOLS:?ANDROID_BUILD_TOOLS doit désigner le dossier des build-tools}"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# Alignement sur 16 Ko : exigé pour les bibliothèques natives des appareils récents (Android 15+).
"$bt/zipalign" -P 16 -f 4 "$unsigned" "$work/aligned.apk"

if [ -n "${ANDROID_KEYSTORE_BASE64:-}" ]; then
  : "${ANDROID_KEYSTORE_PASSWORD:?ANDROID_KEYSTORE_PASSWORD manquant}"
  : "${ANDROID_KEY_ALIAS:?ANDROID_KEY_ALIAS manquant}"
  printf '%s' "$ANDROID_KEYSTORE_BASE64" | base64 -d > "$work/release.jks"
  keystore="$work/release.jks"
  alias="$ANDROID_KEY_ALIAS"
  export SIGN_STORE_PASS="$ANDROID_KEYSTORE_PASSWORD"
  export SIGN_KEY_PASS="${ANDROID_KEY_PASSWORD:-$ANDROID_KEYSTORE_PASSWORD}"
  mode="permanente"
else
  export SIGN_STORE_PASS="$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')"
  export SIGN_KEY_PASS="$SIGN_STORE_PASS"
  keystore="$work/temporaire.jks"
  alias="forge-temporaire"
  keytool -genkeypair -noprompt -keystore "$keystore" -storetype PKCS12 -alias "$alias" \
    -keyalg RSA -keysize 3072 -validity 365 -dname "CN=Forge (construction de test)" \
    -storepass:env SIGN_STORE_PASS -keypass:env SIGN_KEY_PASS > /dev/null
  mode="temporaire"
fi

mkdir -p "$(dirname "$out")"
"$bt/apksigner" sign --ks "$keystore" --ks-key-alias "$alias" \
  --ks-pass env:SIGN_STORE_PASS --key-pass env:SIGN_KEY_PASS \
  --out "$out" "$work/aligned.apk"
rm -f "$out.idsig"

"$bt/apksigner" verify --verbose "$out" | grep -E '^Verified using v[0-9]' || true
"$bt/zipalign" -c -P 16 4 "$out"

echo "Signature : clé $mode"
if [ -n "${GITHUB_OUTPUT:-}" ]; then
  echo "mode=$mode" >> "$GITHUB_OUTPUT"
fi
