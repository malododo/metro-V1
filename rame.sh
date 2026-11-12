set -x
mkdir -p rame
curl -sL -o rame/rame.csv "https://www.data.gouv.fr/api/1/datasets/r/03092c2d-a291-497d-acb2-c9975e6ef5bc"
curl -sL -o rame/rame.json "https://www.data.gouv.fr/api/1/datasets/r/6eacdc01-9b7d-4fea-b1bb-a70ab3e00a70"
ls -la rame; head -c 1500 rame/rame.csv; echo; head -c 1500 rame/rame.json; echo
