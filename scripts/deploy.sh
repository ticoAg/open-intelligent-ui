#!/usr/bin/env bash
set -euo pipefail

root=/srv/open-intelligent-ui
service=open-intelligent-ui.service
url=http://127.0.0.1:3217
[[ ${GITHUB_SHA:-} =~ ^[0-9a-f]{40}$ ]] || { printf 'Invalid GITHUB_SHA\n' >&2; exit 1; }
test -s .next/standalone/server.js
test -d .next/static

previous=$(readlink "$root/current" || true)
case "$previous" in
  blue) next=green ;;
  green|"") next=blue ;;
  *) printf 'Unexpected current release: %s\n' "$previous" >&2; exit 1 ;;
esac

# Only replace the inactive slot. Keep the running release intact during builds.
slot="$root/$next"
mkdir -p "$slot"
rsync -rlpt --delete --chmod=D2750,F640 .next/standalone/ "$slot/"
rsync -rlpt --chmod=D2750,F640 .next/static/ "$slot/.next/static/"
rsync -rlpt --chmod=D2750,F640 public/ "$slot/public/"
printf '%s\n' "$GITHUB_SHA" > "$slot/REVISION"

activate() {
  ln -sfnT "$1" "$root/current.new" &&
    mv -Tf "$root/current.new" "$root/current" &&
    systemctl --no-ask-password restart "$service" &&
    curl -fsS --retry 12 --retry-delay 1 --retry-connrefused --max-time 5 "$url/" -o /dev/null
}

if ! activate "$next"; then
  if [[ -n "$previous" ]]; then
    printf 'Health check failed. Restoring %s.\n' "$previous" >&2
    activate "$previous"
  fi
  exit 1
fi
printf 'Active release: %s (%s)\n' "$next" "$(cat "$slot/REVISION")"
