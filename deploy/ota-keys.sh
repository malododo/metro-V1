#!/usr/bin/env bash
# V10, point 8 bis : la clé qui signe les mises à jour de l'appli. À lancer UNE SEULE FOIS sur le serveur :
#   bash /opt/quai/deploy/ota-keys.sh
# La clé privée reste ici (deploy/ota-keys/private-key.pem, jamais sur GitHub) ; le certificat (public) est servi à
# l'adresse /api/updates/certificate.pem, d'où GitHub le met dans l'APK. Fabriqués avec l'outil d'Expo
# (@expo/code-signing-certificates), dans un conteneur Node jetable.
set -euo pipefail
D=/opt/quai/deploy/ota-keys
if [ -f "$D/private-key.pem" ]; then
  echo "La clé existe déjà : rien à faire. (La changer obligerait à refaire l'APK.)"
  exit 0
fi
mkdir -p "$D"
chmod 700 "$D"
docker run --rm -v "$D":/out -w /work node:22-slim sh -c '
  npm init -y >/dev/null && npm install --silent --no-audit --no-fund @expo/code-signing-certificates >/dev/null &&
  node -e "
    const fs = require(\"fs\");
    const c = require(\"@expo/code-signing-certificates\");
    const keyPair = c.generateKeyPair();
    const now = new Date(); const end = new Date(now); end.setFullYear(end.getFullYear() + 20);
    const cert = c.generateSelfSignedCodeSigningCertificate({ keyPair, validityNotBefore: now, validityNotAfter: end, commonName: \"Quai d heure\" });
    const pem = c.convertKeyPairToPEM(keyPair);
    fs.writeFileSync(\"/out/private-key.pem\", pem.privateKeyPEM, { mode: 0o600 });
    fs.writeFileSync(\"/out/certificate.pem\", c.convertCertificateToCertificatePEM(cert));
  "'
chmod 600 "$D/private-key.pem"
cd /opt/quai/deploy && docker compose up -d api >/dev/null
echo "C'est fait. Vérification (doit afficher BEGIN CERTIFICATE) :"
sleep 5
curl -fsS "https://$(grep -E '^DOMAIN=' .env | cut -d= -f2-)/api/updates/certificate.pem" | head -1
