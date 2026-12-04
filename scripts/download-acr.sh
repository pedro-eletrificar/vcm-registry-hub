#!/usr/bin/env bash
# Download ACR projects from ICE GreenTrace public API.
# Rate limit: ~43 requests per hour (Cloudflare). Resumes from cached pages.
# Usage: bash scripts/download-acr.sh [--clear-cache]
set -euo pipefail

CACHE="/tmp/acr-cache"
OUT="data/acr"
mkdir -p "$CACHE" "$OUT"

[[ "${1:-}" == "--clear-cache" ]] && rm -f "$CACHE"/page_*.json && echo "Cache cleared"

PAGE=1
TOTAL=0

while true; do
  CACHE_FILE="$CACHE/page_${PAGE}.json"
  if [ ! -f "$CACHE_FILE" ]; then
    CODE=$(curl -s -w "%{http_code}" --max-time 20 \
      "https://greentrace.ice.com/api/greentraceservice/v1/project/registry/ACR_REGISTRY/project-summaries/results" \
      -H "Content-Type: application/x-www-form-urlencoded" \
      --data "pageNumber=${PAGE}&pageSize=20" \
      -o "$CACHE_FILE" --stderr /dev/null | tail -1)
    if [ "$CODE" = "429" ]; then
      echo "Rate limited on page $PAGE (got $TOTAL rows). Re-run in 1 hour; cached pages are kept."
      rm -f "$CACHE_FILE"
      break
    fi
    sleep 0.4
  fi

  RESULT=$(python3 -c "
import json
d=json.load(open('$CACHE_FILE'))
rows=d.get('datasets',{}).get('projects',{}).get('rows',[])
tot=d.get('datasets',{}).get('projects',{}).get('totalCount',0)
print(len(rows), tot)
" 2>/dev/null || echo "0 0")
  COUNT=$(echo "$RESULT" | awk '{print $1}')
  TOTAL_API=$(echo "$RESULT" | awk '{print $2}')

  [ "$COUNT" = "0" ] && break
  TOTAL=$((TOTAL + COUNT))
  echo "Page $PAGE: $COUNT rows (total $TOTAL/${TOTAL_API:-?})"
  [ "$TOTAL" -ge "${TOTAL_API:-0}" ] && break
  PAGE=$((PAGE + 1))
done

python3 - << 'EOF'
import json, glob

cache = "/tmp/acr-cache"
all_rows = []
for f in sorted(glob.glob(f"{cache}/page_*.json"),
                key=lambda x: int(x.split("_")[-1].replace(".json",""))):
    try:
        d = json.load(open(f))
        rows = d.get("datasets",{}).get("projects",{}).get("rows",[])
        all_rows.extend(rows)
    except Exception as e:
        print(f"  Skipping {f}: {e}")

out = "data/acr/projects.json"
with open(out, "w") as f:
    json.dump(all_rows, f, indent=2)
print(f"Saved {len(all_rows)} rows -> {out}")
EOF
