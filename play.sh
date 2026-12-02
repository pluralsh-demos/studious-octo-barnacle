#!/usr/bin/env bash
# Run Neon Mesa Grand Prix locally.
#
#   ./play.sh               serve with Python 3 (no install needed) and open the browser
#   ./play.sh --docker      build and run the production nginx container instead
#   ./play.sh --no-open     don't open a browser tab
#   PORT=9000 ./play.sh     use a different port (default 8080)
set -euo pipefail

cd "$(dirname "$0")"
PORT="${PORT:-8080}"
MODE=python
OPEN=1

for arg in "$@"; do
  case "$arg" in
    --docker)  MODE=docker ;;
    --no-open) OPEN=0 ;;
    -h|--help) sed -n '2,8p' "$0"; exit 0 ;;
    *) echo "Unknown option: $arg (try --help)" >&2; exit 1 ;;
  esac
done

URL="http://localhost:${PORT}"

if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "Port $PORT is already in use. Try: PORT=9000 ./play.sh" >&2
  exit 1
fi

open_browser() {
  [ "$OPEN" = 1 ] || return 0
  # wait until the server answers, then open a tab
  for _ in $(seq 1 30); do
    if curl -fs "$URL/" >/dev/null 2>&1; then
      if command -v open >/dev/null; then open "$URL"; elif command -v xdg-open >/dev/null; then xdg-open "$URL"; fi
      return 0
    fi
    sleep 0.5
  done
}

if [ "$MODE" = docker ]; then
  if ! command -v docker >/dev/null || ! docker info >/dev/null 2>&1; then
    echo "Docker isn't installed or its engine isn't running." >&2
    echo "Run ./play.sh without --docker, or install a runtime, e.g.: brew install colima docker && colima start" >&2
    exit 1
  fi
  docker build -q -t neon-mesa-racer:local . >/dev/null
  echo "Neon Mesa Grand Prix (nginx container) -> $URL   (Ctrl+C to stop)"
  open_browser &
  exec docker run --rm --name neon-mesa-racer -p "127.0.0.1:${PORT}:8080" \
    --read-only --tmpfs /tmp --cap-drop ALL neon-mesa-racer:local
fi

PY="$(command -v python3 || true)"
if [ -z "$PY" ]; then
  echo "python3 not found. Install it (xcode-select --install) or use --docker." >&2
  exit 1
fi

echo "Neon Mesa Grand Prix -> $URL   (Ctrl+C to stop)"
open_browser &
# Like `python3 -m http.server`, but tells the browser not to reuse stale copies of game files.
exec "$PY" - "$PORT" <<'PY'
import functools, http.server, sys
class NoCache(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()
handler = functools.partial(NoCache, directory="game")
http.server.ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), handler).serve_forever()
PY
