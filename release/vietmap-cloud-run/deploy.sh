#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
project=compact-informatics-dc43l
region=asia-southeast1
service=ban-do-viet
site=https://vietmap.cloud.run
asset=$(grep -oE '/assets/index-[[:alnum:]_-]+\.js' app/dist/index.html | head -1)
test -n "$asset"
test -s "app/dist$asset"
sha256sum --check checksums.txt
gcloud run services describe "$service" --project="$project" --region="$region" --format='value(status.url,status.latestReadyRevisionName)'
gcloud alpha run deploy "$service" --project="$project" --region="$region" \
  --source=app --no-build --base-image=nodejs22 --run-upload
for round in {1..10}; do
  if curl -fsSL --max-time 15 -H 'Cache-Control: no-cache' "$site/" | grep -F "$asset" >/dev/null &&
    curl -fsSL --max-time 15 "$site$asset" | cmp -s - "app/dist$asset"; then
    echo "Đã xác minh bản mới trên $site"
    exit 0
  fi
  sleep 4
done
echo "Chưa xác minh được bản mới trên $site. Kiểm tra phiên bản và lưu lượng trong Cloud Run." >&2
exit 1
