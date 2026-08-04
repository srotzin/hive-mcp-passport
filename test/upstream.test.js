// Test suite for hive-mcp-passport upstream fail-closed behavior.
//
// Uses Node's built in test runner and assert module (no new dependency).
// Run with: npm test (invokes `node --test test/`)
//
// The relay must never fabricate or pass through a success result its
// upstream did not actually produce. Before the fix, hiveGet wrapped a
// non-JSON parse failure as body = {raw: text} and callTool computed
// ok: status === 200 from the raw HTTP status alone, so a 200 response
// with a non-JSON or empty body produced ok:true with a fabricated
// record/proof/manifest/pubkey shape. These tests stub the global fetch
// used by hiveGet so no real network call to hive-passport.onrender.com
// happens from this suite.

import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.HIVE_BASE = process.env.HIVE_BASE || 'https://hive-passport.example.invalid';

let app;
let server;
let baseUrl;
const originalFetch = globalThis.fetch;

before(async () => {
  const mod = await import('../server.js');
  app = mod.default;
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
});

after(async () => {
  globalThis.fetch = originalFetch;
  await new Promise((resolve) => server.close(resolve));
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function stubUpstream(handler) {
  globalThis.fetch = async (url, opts) => {
    if (String(url).startsWith(baseUrl)) return originalFetch(url, opts);
    return handler(String(url), opts);
  };
}

async function jsonRpc(method, params) {
  const res = await fetch(`${baseUrl}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  return { status: res.status, body: await res.json() };
}

async function callTool(name, args) {
  const { body } = await jsonRpc('tools/call', { name, arguments: args });
  // Tool results are relayed as JSON-RPC success with the payload encoded
  // in result.content[0].text and result.isError mirroring payload.ok, so
  // for these tests we decode straight to the payload object.
  assert.ok(body.result, `expected a JSON-RPC result envelope for ${name}, got ${JSON.stringify(body)}`);
  const payload = JSON.parse(body.result.content[0].text);
  return { rpcIsError: body.result.isError, payload };
}

// ─── positive path ──────────────────────────────────────────────────────────

test('passport_lookup_hktn: upstream 2xx JSON response is a real success', async () => {
  const record = { hktn: 'HKTN-AAAA-BBBB-CCCC-DDDD', tier: 'Trusted' };
  stubUpstream(async () => new Response(JSON.stringify(record), { status: 200, headers: { 'Content-Type': 'application/json' } }));
  const { payload, rpcIsError } = await callTool('passport_lookup_hktn', { hktn: 'HKTN-AAAA-BBBB-CCCC-DDDD' });
  assert.equal(payload.ok, true);
  assert.equal(rpcIsError, false);
  assert.deepEqual(payload.record, record);
});

test('passport_get_pubkey: upstream 2xx JSON response is a real success', async () => {
  const pubkey = { pubkey: 'deadbeef', algorithm: 'Ed25519' };
  stubUpstream(async () => new Response(JSON.stringify(pubkey), { status: 200, headers: { 'Content-Type': 'application/json' } }));
  const { payload } = await callTool('passport_get_pubkey', {});
  assert.equal(payload.ok, true);
  assert.deepEqual(payload.pubkey, pubkey);
});

// ─── DEFECT REGRESSION: non-JSON 2xx body must not fabricate success ───────

test('DEFECT REGRESSION: passport_lookup_hktn does not report ok:true for a 200 with a non-JSON body', async () => {
  // Before the fix: hiveGet set body = {raw: text} on parse failure and
  // callTool computed ok purely from status === 200, so this produced
  // {ok:true, record:{raw:"<html>..."}}, a fabricated success shape.
  stubUpstream(async () => new Response('<html>upstream misconfigured</html>', { status: 200, headers: { 'Content-Type': 'text/html' } }));
  const { payload, rpcIsError } = await callTool('passport_lookup_hktn', { hktn: 'HKTN-AAAA-BBBB-CCCC-DDDD' });
  assert.equal(payload.ok, false, 'a 200 with a non-JSON body must never report ok:true');
  assert.equal(rpcIsError, true);
  assert.equal(payload.record, undefined, 'must not synthesize a record field from unparseable text');
  assert.equal(payload.error, 'non_json_body');
});

test('DEFECT REGRESSION: passport_get_pubkey does not report ok:true for a 200 with a non-JSON body', async () => {
  stubUpstream(async () => new Response('not json', { status: 200, headers: { 'Content-Type': 'text/plain' } }));
  const { payload } = await callTool('passport_get_pubkey', {});
  assert.equal(payload.ok, false);
  assert.equal(payload.pubkey, undefined, 'must not return {raw: text} disguised as a pubkey');
  assert.equal(payload.error, 'non_json_body');
});

test('DEFECT REGRESSION: passport_prove_well_formed does not report ok:true for a 200 with a non-JSON body', async () => {
  stubUpstream(async () => new Response('<not json>', { status: 200 }));
  const { payload } = await callTool('passport_prove_well_formed', { hktn: 'HKTN-AAAA-BBBB-CCCC-DDDD' });
  assert.equal(payload.ok, false);
  assert.equal(payload.proof, undefined);
});

// ─── DEFECT REGRESSION: empty 2xx body must not fabricate success ──────────

test('DEFECT REGRESSION: passport_lookup_hktn does not report ok:true for a 200 with an empty body', async () => {
  stubUpstream(async () => new Response('', { status: 200 }));
  const { payload } = await callTool('passport_lookup_hktn', { hktn: 'HKTN-AAAA-BBBB-CCCC-DDDD' });
  assert.equal(payload.ok, false, 'a 200 with an empty body must never report ok:true');
  assert.equal(payload.error, 'empty_body');
});

test('DEFECT REGRESSION: passport_get_manifest does not report ok:true for a 200 with an empty body', async () => {
  stubUpstream(async () => new Response('', { status: 200 }));
  const { payload } = await callTool('passport_get_manifest', {});
  assert.equal(payload.ok, false);
  assert.equal(payload.manifest, undefined);
  assert.equal(payload.error, 'empty_body');
});

test('DEFECT REGRESSION: passport_prove_zone_membership does not report ok:true for a 200 with an empty body', async () => {
  stubUpstream(async () => new Response('', { status: 200 }));
  const { payload } = await callTool('passport_prove_zone_membership', { hktn: 'HKTN-AAAA-BBBB-CCCC-DDDD', zone: 'zone:hive-schengen' });
  assert.equal(payload.ok, false);
  assert.equal(payload.proof, undefined);
});

// ─── upstream non-2xx ───────────────────────────────────────────────────────

test('passport_lookup_hktn: upstream non-2xx fails closed even with a well formed JSON error body', async () => {
  stubUpstream(async () => new Response(JSON.stringify({ error: 'not_found' }), { status: 404, headers: { 'Content-Type': 'application/json' } }));
  const { payload } = await callTool('passport_lookup_hktn', { hktn: 'HKTN-ZZZZ-ZZZZ-ZZZZ-ZZZZ' });
  assert.equal(payload.ok, false);
  assert.equal(payload.status, 404);
});

test('passport_get_manifest: upstream 500 fails closed', async () => {
  stubUpstream(async () => new Response(JSON.stringify({ error: 'internal' }), { status: 500, headers: { 'Content-Type': 'application/json' } }));
  const { payload } = await callTool('passport_get_manifest', {});
  assert.equal(payload.ok, false);
  assert.equal(payload.status, 500);
});

// ─── upstream unreachable / network error ───────────────────────────────────

test('passport_lookup_hktn: unreachable upstream fails closed with an honest error, not a thrown exception', async () => {
  stubUpstream(async () => { throw new Error('getaddrinfo ENOTFOUND hive-passport.example.invalid'); });
  const { payload } = await callTool('passport_lookup_hktn', { hktn: 'HKTN-AAAA-BBBB-CCCC-DDDD' });
  assert.equal(payload.ok, false);
  assert.equal(payload.error, 'upstream_unreachable');
});

test('passport_get_pubkey: unreachable upstream fails closed', async () => {
  stubUpstream(async () => { throw new Error('connect ETIMEDOUT'); });
  const { payload } = await callTool('passport_get_pubkey', {});
  assert.equal(payload.ok, false);
  assert.equal(payload.error, 'upstream_unreachable');
});

// ─── input validation still applies before any upstream call ──────────────

test('passport_lookup_hktn: missing hktn is rejected before contacting the upstream', async () => {
  let fetchCalled = false;
  globalThis.fetch = async (url, opts) => {
    if (String(url).startsWith(baseUrl)) return originalFetch(url, opts);
    fetchCalled = true;
    return new Response('{}', { status: 200 });
  };
  const { payload } = await callTool('passport_lookup_hktn', {});
  assert.equal(payload.ok, false);
  assert.equal(payload.error, 'missing_hktn');
  assert.equal(fetchCalled, false, 'invalid input must be rejected before any upstream network call');
});

test('passport_prove_zone_membership: missing zone is rejected before contacting the upstream', async () => {
  const { payload } = await callTool('passport_prove_zone_membership', { hktn: 'HKTN-AAAA-BBBB-CCCC-DDDD' });
  assert.equal(payload.ok, false);
  assert.equal(payload.error, 'missing_hktn_or_zone');
});

test('passport_get_doctrine: purely local, never calls the upstream', async () => {
  let fetchCalled = false;
  globalThis.fetch = async (url, opts) => {
    if (String(url).startsWith(baseUrl)) return originalFetch(url, opts);
    fetchCalled = true;
    return new Response('{}', { status: 200 });
  };
  const { payload } = await callTool('passport_get_doctrine', {});
  assert.equal(payload.ok, true);
  assert.equal(fetchCalled, false);
});

test('unknown tool name reports ok:false, not a fabricated success', async () => {
  const { payload } = await callTool('passport_does_not_exist', {});
  assert.equal(payload.ok, false);
  assert.equal(payload.error, 'unknown_tool');
});

// ─── structural checks ──────────────────────────────────────────────────────

test('GET /health reports service status without contacting the upstream', async () => {
  const res = await fetch(`${baseUrl}/health`);
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.service, 'hive-mcp-passport');
});

test('unknown route returns a real 404, not a fabricated 200', async () => {
  const res = await fetch(`${baseUrl}/this-path-does-not-exist`);
  assert.equal(res.status, 404);
  const body = await res.json();
  assert.equal(body.error, 'not_found');
});

test('user facing text has no em dash or en dash', async () => {
  const paths = ['/health', '/.well-known/mcp.json', '/'];
  for (const path of paths) {
    const res = await fetch(`${baseUrl}${path}`);
    const text = await res.text();
    assert.ok(!text.includes('\u2014'), `${path} must not contain an em dash`);
    assert.ok(!text.includes('\u2013'), `${path} must not contain an en dash`);
  }
});
