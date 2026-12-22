#!/usr/bin/env bash
# Met en service l'export web testé, dans le dossier déjà monté par Caddy.
set -euo pipefail
cd "$(dirname "$0")/.."
# V14 (SITE-01) : « web-dist » : la dernière version publiée (.github/workflows/web-publish.yml, en même temps que la mise à
# jour Android). Un numéro de commit à la place : cette version-là seulement (pour revenir en arrière).
revision=$(cat deploy/web-version)
if [[ "$revision" == web-dist ]]; then
  git fetch -q origin +refs/heads/web-dist:refs/remotes/origin/web-dist
  revision=$(git rev-parse refs/remotes/origin/web-dist)
fi
[[ "$revision" =~ ^[0-9a-f]{40}$ ]]
if [[ -f app-web/index.html && "$(cat app-web/.rev 2>/dev/null || true)" == "$revision" ]]; then
  exit 0
fi
git fetch -q origin refs/heads/web-dist
git cat-file -e "$revision^{commit}"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
git archive "$revision" | tar -x -C "$stage"
test -s "$stage/index.html"
test -s "$stage/manifest.json"
test -d "$stage/_expo"
mkdir -p app-web
# Le point de montage reste en place. Garder les anciens fichiers nommés par leur
# empreinte permet aux onglets déjà ouverts de charger leurs écrans à la demande.
for file in "$stage"/*; do
  [[ "$(basename "$file")" == index.html ]] || cp -R "$file" app-web/
done
install -m 644 "$stage/index.html" app-web/.index-next
mv -f app-web/.index-next app-web/index.html
printf '%s\n' "$revision" > app-web/.rev
