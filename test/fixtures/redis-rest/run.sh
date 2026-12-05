#!/bin/sh
set -eu

fixture_dir=test/fixtures/redis-rest
scratch=$(mktemp -d)
container=
adapter_pid=
cleanup() {
  if [ -n "$adapter_pid" ]; then kill "$adapter_pid" 2>/dev/null || true; fi
  if [ -n "$container" ]; then docker stop "$container" >/dev/null; fi
  rm -f "$scratch/port" "$scratch/adapter.log"
  rmdir "$scratch"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

container=$(docker run --rm -d --pull never -p 127.0.0.1::6379 \
  redis:7.4.12-bookworm redis-server --save '' --appendonly no)
redis_address=$(docker port "$container" 6379/tcp)
python3 "$fixture_dir/adapter.py" "${redis_address##*:}" > "$scratch/port" 2> "$scratch/adapter.log" &
adapter_pid=$!
for attempt in 1 2 3 4 5; do
  if [ -s "$scratch/port" ] && docker exec "$container" redis-cli ping | grep -qx PONG; then
    node --experimental-transform-types "$fixture_dir/check.mjs" "$(cat "$scratch/port")"
    exit
  fi
  sleep 1
done
cat "$scratch/adapter.log" >&2
exit 1
