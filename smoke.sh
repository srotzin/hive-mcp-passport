#!/usr/bin/env bash
# smoke.sh: hive-mcp-passport local smoke test
#
# Tests: /health, /.well-known/mcp.json, honest 404 (no fabricated 200s),
#        tools/list (6 tools), tools/call passport_get_doctrine (local),
#        tools/call passport_get_pubkey (live upstream), env fail-closed.
#
# Exits 0 on success, 1 on any failure.

set -uo pipefail

PORT="${PORT:-3000}"
BASE="http://localhost:${PORT}"
PASS=0
FAIL=0

GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
NC='\033[0m'

ok()   { echo -e "${GREEN}[PASS]${NC} $1"; PASS=$((PASS+1)); }
fail() { echo -e "${RED}[FAIL]${NC} $1"; FAIL=$((FAIL+1)); }
info() { echo -e "${YELLOW}[INFO]${NC} $1"; }

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

fuser -k "${PORT}/tcp" 2>/dev/null || true
command -v node >/dev/null 2>&1 || { echo "node not found, aborting"; exit 1; }

if [ ! -d "${SCRIPT_DIR}/node_modules" ]; then
  info "Installing dependencies…"
  npm install --omit=dev --no-audit --no-fund --silent
fi

info "Test 0: env validation fails closed on bad HIVE_BASE"
HIVE_BASE="not-a-url" node server.js > /tmp/hive-mcp-passport-envtest.log 2>&1
ENV_EXIT=$?
if [ "$ENV_EXIT" -ne 0 ] && grep -q "FATAL: invalid environment" /tmp/hive-mcp-passport-envtest.log; then
  ok "Bad HIVE_BASE refused at boot (exit ${ENV_EXIT})"
else
  fail "Bad HIVE_BASE did not fail closed (exit ${ENV_EXIT})"
fi

node server.js > /tmp/hive-mcp-passport-smoke.log 2>&1 &
SERVER_PID=$!
trap 'kill $SERVER_PID 2>/dev/null; exit' INT TERM EXIT

info "Waiting for server to be ready…"
for i in $(seq 1 20); do
  if curl -sf "${BASE}/health" >/dev/null 2>&1; then
    info "Server ready after ${i} attempts"
    break
  fi
  sleep 0.5
done

jsonrpc() {
  local method="$1"
  local params="$2"
  curl -sf -X POST -H "Content-Type: application/json" \
    -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"${method}\",\"params\":${params}}" \
    "${BASE}/mcp"
}

info "Test 1: GET /health"
HEALTH=$(curl -sf "${BASE}/health") || fail "GET /health failed"
echo "$HEALTH" | grep -q '"ok":true' && ok "GET /health → ok true" || fail "GET /health unexpected: $HEALTH"

info "Test 2: GET /.well-known/mcp.json"
MCP_JSON=$(curl -sf "${BASE}/.well-known/mcp.json") || fail "GET /.well-known/mcp.json failed"
echo "$MCP_JSON" | grep -q '"endpoint":"/mcp"' && ok "well-known → endpoint present" || fail "well-known → endpoint missing"

info "Test 3: honest 404 (no fabricated 200s)"
CODE=$(curl -s -o /tmp/passport404.json -w "%{http_code}" "${BASE}/does-not-exist")
if [ "$CODE" = "404" ]; then ok "GET /does-not-exist → 404"; else fail "GET unknown route → ${CODE} (expected 404)"; fi
grep -q '"error":"not_found"' /tmp/passport404.json && ok "404 body → honest not_found error" || fail "404 body missing error field"

info "Test 4: tools/list"
TOOLS_RESP=$(jsonrpc "tools/list" "{}") || fail "tools/list RPC failed"
TOOLS_N=$(echo "$TOOLS_RESP" | python3 -c "import sys,json; print(len(json.load(sys.stdin)['result']['tools']))" 2>/dev/null || echo 0)
[ "$TOOLS_N" -eq 6 ] 2>/dev/null && ok "tools/list → 6 tools" || fail "tools/list → ${TOOLS_N} tools (expected 6)"
for TOOL in passport_lookup_hktn passport_prove_well_formed passport_prove_zone_membership passport_get_manifest passport_get_pubkey passport_get_doctrine; do
  echo "$TOOLS_RESP" | grep -q "\"name\":\"${TOOL}\"" && ok "tools/list → '${TOOL}' present" || fail "tools/list → '${TOOL}' MISSING"
done

info "Test 5: tools/call passport_get_doctrine (local, no network)"
DOC_RESP=$(jsonrpc "tools/call" '{"name":"passport_get_doctrine","arguments":{}}') || fail "passport_get_doctrine call failed"
echo "$DOC_RESP" | grep -q 'doctrine_markdown' && ok "passport_get_doctrine → markdown present" || fail "passport_get_doctrine unexpected: $DOC_RESP"

info "Test 6: tools/call passport_get_pubkey (live upstream)"
PUB_RESP=$(jsonrpc "tools/call" '{"name":"passport_get_pubkey","arguments":{}}') || fail "passport_get_pubkey call failed"
echo "$PUB_RESP" | grep -q 'Ed25519' && ok "passport_get_pubkey → Ed25519 key returned from live upstream" || fail "passport_get_pubkey unexpected: $PUB_RESP"

echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo -e "  Passed: ${GREEN}${PASS}${NC}  Failed: ${RED}${FAIL}${NC}"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

if [ "$FAIL" -gt 0 ]; then
  echo -e "${RED}SMOKE TEST FAILED${NC}"
  exit 1
fi
echo -e "${GREEN}SMOKE TEST PASSED${NC}"
exit 0
