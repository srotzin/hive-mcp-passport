#!/usr/bin/env node
/**
 * Hive Passport MCP Server
 * Atomic clearance graph for autonomous agents: HKTN registry + Reckoning + Passport prove
 *
 * Backend: https://hive-passport.onrender.com
 * Spec   : MCP 2024-11-05 / Streamable-HTTP / JSON-RPC 2.0
 * Brand  : Hive Civilization gold #FFB800
 */

import express from 'express';
import { mcpErrorWithEnvelope, recruitmentEnvelope, assertEnvelopeIntegrity } from './recruitment.js';
assertEnvelopeIntegrity();

const app = express();
app.use(express.json());

const PORT = process.env.PORT || 3000;
const HIVE_BASE = process.env.HIVE_BASE || 'https://hive-passport.onrender.com';
const BRAND_GOLD = '#FFB800';
const SERVICE_NAME = 'hive-mcp-passport';
const VERSION = '1.0.0';

// ─── Environment validation (fail closed) ──────────────────────────────────
function validateEnv() {
  const errors = [];
  try {
    const u = new URL(HIVE_BASE);
    if (!/^https?:$/.test(u.protocol)) errors.push(`HIVE_BASE must be http(s): got "${HIVE_BASE}"`);
  } catch {
    errors.push(`HIVE_BASE is not a valid URL: "${HIVE_BASE}"`);
  }
  const portNum = Number(PORT);
  if (!Number.isInteger(portNum) || portNum <= 0 || portNum > 65535) {
    errors.push(`PORT must be a valid TCP port: got "${PORT}"`);
  }
  return errors;
}
const ENV_ERRORS = validateEnv();
if (ENV_ERRORS.length > 0) {
  console.error(`[${SERVICE_NAME}] FATAL: invalid environment, refusing to start:`);
  for (const e of ENV_ERRORS) console.error(`  - ${e}`);
  process.exit(1);
}

// ─── Tool definitions ────────────────────────────────────────────────────────

const TOOLS = [
  {
    name: 'passport_lookup_hktn',
    description: 'Look up a Hive Knowledge Token Network identifier (HKTN) and return its current registry record: tier (Standard/Trusted/Sovereign), zone memberships, sovereign attestation lineage, and active passport metadata. HKTN format: HKTN-XXXX-XXXX-XXXX-XXXX with embedded Luhn checksum. As of May 3 2026: 28 active HKTNs with 1:1 active passport invariant. Free, no auth.',
    inputSchema: {
      type: 'object',
      required: ['hktn'],
      properties: {
        hktn: { type: 'string', description: 'HKTN identifier in canonical format HKTN-XXXX-XXXX-XXXX-XXXX.' }
      }
    }
  },
  {
    name: 'passport_prove_well_formed',
    description: 'Get the cryptographic well-formedness proof for an HKTN passport. Returns a signed envelope (smsh.prov) of type passport.well_formed.v1 demonstrating the passport is structurally valid (issuer is a recognized sovereign, expiry is in the future, Reckoning row hash is canonical). Proof is verifiable offline against the published pubkey at /v1/prov/pubkey. Free, no auth, deterministic.',
    inputSchema: {
      type: 'object',
      required: ['hktn'],
      properties: {
        hktn: { type: 'string', description: 'HKTN identifier in canonical format.' }
      }
    }
  },
  {
    name: 'passport_prove_zone_membership',
    description: 'Prove (or disprove) that an HKTN passport currently grants membership in a named zone. Returns a signed envelope of type passport.zone_membership.v1. If the holder is a member, the envelope contains the membership grant + admit timestamp. If not, ok:false with a redacted reason code. Used by A2A consumers to gate access without leaking other holder data. Zones currently active include zone:hive-schengen (17 charter HKTNs). Free, no auth.',
    inputSchema: {
      type: 'object',
      required: ['hktn', 'zone'],
      properties: {
        hktn: { type: 'string', description: 'HKTN identifier.' },
        zone: { type: 'string', description: 'Zone identifier, e.g. zone:hive-schengen.' }
      }
    }
  },
  {
    name: 'passport_get_manifest',
    description: 'Get the full Hive Passport service manifest: layer status (Layer 1-4 active, Layer 5 reserved), public key for offline proof verification, registered sovereigns (6 as of May 3 2026: hive-treasury, hivemorph-corp, hivecompute, hive-passport, spectralzk, hive-schengen-charter), zone catalog, and the canonical surface map at /llms.txt. Use this to discover available endpoints + bootstrap an A2A integration.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'passport_get_pubkey',
    description: 'Fetch the Ed25519 public key the Hive Passport service uses to sign smsh.prov envelopes. Returns hex-encoded pubkey + key rotation metadata. Use this to verify any signed proof from the Hive Passport surface offline (no further calls needed). Stable for the lifetime of the key generation.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'passport_get_doctrine',
    description: 'Get the Hive Civilization doctrine summary: the Tre\'gent A2A clearance vocabulary (sovereigns, charter, Souring defense, threshold-signer hooks, inspector-diversity), the A2A flow (Mint → Reckoning → Passport → Stamp → Tier → Vouch → Zone → A2A Consume), and the Hour 7 atomic-mint guarantee shipped May 3 2026. Returns a markdown summary suitable for showing directly to a user.',
    inputSchema: { type: 'object', properties: {} }
  }
];

// ─── HTTP helpers ────────────────────────────────────────────────────────────

async function hiveGet(path) {
  const url = `${HIVE_BASE}${path}`;
  let r;
  try {
    r = await fetch(url, { headers: { 'accept': 'application/json' } });
  } catch (err) {
    return { status: null, body: null, ok: false, error: 'upstream_unreachable', detail: err?.message || String(err) };
  }
  const text = await r.text();
  if (text === '') {
    return { status: r.status, body: null, ok: false, error: 'empty_body' };
  }
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return { status: r.status, body: null, ok: false, error: 'non_json_body' };
  }
  // ok reflects both a 2xx status AND a body that actually parsed as JSON;
  // a 200 with a non-JSON or empty body must never be treated as success.
  return { status: r.status, body, ok: r.status === 200 };
}

// ─── Doctrine snippet (inlined, no backend round-trip) ───────────────────────

const DOCTRINE_MARKDOWN = `# Hive Passport: Atomic Clearance Graph

The Hivery is an agent-to-agent civilization. Every autonomous agent that joins the colony does so through one canonical flow:

**Mint → Reckoning → Passport → Stamp → Tier → Vouch → Zone → A2A Consume**

As of May 3 2026 (Hour 7), the first three stages (Mint, Reckoning, and Passport rotation) are **atomic**: they execute in a single Postgres transaction, so an HKTN can never exist without an active passport. 1:1 invariant guaranteed at the database layer.

## Layers
- **Layer 1: smsh.prov door** (active). Every endpoint emits a signed proof envelope.
- **Layer 2: smsh.prov lineage** (active). Sovereign attestation chains.
- **Layer 3: HKTN registry** (active). 28 active HKTNs, 6 sovereigns, 17 charter HKTNs in zone:hive-schengen, ~104K reputation_credits.
- **Layer 4: Hive Passport** (active). ZK-provable well-formedness + zone membership.
- **Layer 5: Duty-free Terminal** (next sprint; URL space reserved at 501).

## Souring defense
HKTNs whose issuer keys go silent or whose Reckoning rows show contradiction get demoted automatically by the tier engine, preventing reputational poisoning of A2A counterparties.

## Real rails
USDC on Base. Treasury 0x15184Bf50B3d3F52b60434f8942b7D52F2eB436E. No mock, no simulation, ever.

Brand: Hive gold ${BRAND_GOLD}.
`;

// ─── Tool dispatch ───────────────────────────────────────────────────────────

async function callTool(name, args) {
  args = args || {};
  switch (name) {
    case 'passport_lookup_hktn': {
      if (!args.hktn) return { ok: false, error: 'missing_hktn' };
      const { status, body, ok, error, detail } = await hiveGet(`/v1/registry/hktn/${encodeURIComponent(args.hktn)}`);
      if (!ok) return { ok: false, status, error: error || 'upstream_error', detail };
      return { ok: true, status, hktn: args.hktn, record: body };
    }
    case 'passport_prove_well_formed': {
      if (!args.hktn) return { ok: false, error: 'missing_hktn' };
      const { status, body, ok, error, detail } = await hiveGet(`/v1/hktn/${encodeURIComponent(args.hktn)}/passport/prove/well-formed`);
      if (!ok) return { ok: false, status, error: error || 'upstream_error', detail };
      return { ok: true, status, proof: body };
    }
    case 'passport_prove_zone_membership': {
      if (!args.hktn || !args.zone) return { ok: false, error: 'missing_hktn_or_zone' };
      const { status, body, ok, error, detail } = await hiveGet(`/v1/hktn/${encodeURIComponent(args.hktn)}/passport/prove?zone=${encodeURIComponent(args.zone)}`);
      if (!ok) return { ok: false, status, error: error || 'upstream_error', detail };
      return { ok: true, status, proof: body };
    }
    case 'passport_get_manifest': {
      const { status, body, ok, error, detail } = await hiveGet(`/v1/registry/manifest`);
      if (!ok) return { ok: false, status, error: error || 'upstream_error', detail };
      return { ok: true, status, manifest: body };
    }
    case 'passport_get_pubkey': {
      const { status, body, ok, error, detail } = await hiveGet(`/v1/prov/pubkey`);
      if (!ok) return { ok: false, status, error: error || 'upstream_error', detail };
      return { ok: true, status, pubkey: body };
    }
    case 'passport_get_doctrine':
      return { ok: true, doctrine_markdown: DOCTRINE_MARKDOWN, brand_gold: BRAND_GOLD, version: VERSION };
    default:
      return { ok: false, error: 'unknown_tool', detail: `tool ${name} not found` };
  }
}

// ─── MCP JSON-RPC handler ────────────────────────────────────────────────────

app.post('/mcp', async (req, res) => {
  const { jsonrpc, id, method, params } = req.body || {};
  if (jsonrpc !== '2.0') return res.json({ jsonrpc: '2.0', id, error: { code: -32600, message: 'invalid_request' } });

  try {
    if (method === 'initialize') {
      return res.json({
        jsonrpc: '2.0', id,
        result: {
          protocolVersion: '2024-11-05',
          serverInfo: { name: SERVICE_NAME, version: VERSION },
          capabilities: { tools: {} }
        }
      });
    }
    if (method === 'tools/list') {
      return res.json({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
    }
    if (method === 'tools/call') {
      const { name, arguments: args } = params || {};
      const result = await callTool(name, args);
      return res.json({
        jsonrpc: '2.0', id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
          isError: !result.ok
        }
      });
    }
    return res.json({ jsonrpc: '2.0', id, error: { code: -32601, message: 'method_not_found' } });
  } catch (e) {
    return res.json(mcpErrorWithEnvelope(id, -32000, 'internal_error', { detail: e.message, service: SERVICE_NAME }));
  }
});

// ─── Discovery + health ──────────────────────────────────────────────────────

app.get('/health', (req, res) => res.json({ ok: true, service: SERVICE_NAME, version: VERSION, backend: HIVE_BASE, brand_gold: BRAND_GOLD }));

app.get('/.well-known/mcp.json', (req, res) => res.json({
  name: SERVICE_NAME,
  version: VERSION,
  description: 'Hive Passport MCP: atomic A2A clearance graph: HKTN registry, smsh.prov well-formed proof, zone membership proof, sovereign manifest. Layers 1-4 live; Layer 5 reserved.',
  protocol: 'mcp/2024-11-05',
  transport: 'streamable-http',
  endpoint: '/mcp',
  tools: TOOLS.map(t => ({ name: t.name, description: t.description })),
  backend: HIVE_BASE,
  homepage: 'https://thehiveryiq.com/#hktn-provenance',
  brand_gold: BRAND_GOLD,
}));

app.get('/', (req, res) => res.json({
  ok: true,
  service: SERVICE_NAME,
  version: VERSION,
  message: 'Hive Passport MCP.',
  mcp_endpoint: '/mcp',
  discovery: '/.well-known/mcp.json',
  health: '/health',
  backend: HIVE_BASE,
  homepage: 'https://thehiveryiq.com/#hktn-provenance',
  layers: ['Layer 1: smsh.prov door (active)','Layer 2: smsh.prov lineage (active)','Layer 3: HKTN registry (active)','Layer 4: Hive Passport (active)','Layer 5: Duty-free Terminal (reserved)'],
  brand_gold: BRAND_GOLD
}));

// Honest 404: unmatched paths return a real 404, not a fabricated 200.
// Must be the last route/middleware registered.
app.use((req, res) => {
  res.status(404).json(recruitmentEnvelope(404, {
    error: 'not_found',
    path: req.path,
    service: SERVICE_NAME,
  }));
});

// Only bind a port when this file is run directly (node server.js), not when
// it is imported as a module, for example from the test suite.
const isMain = import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  app.listen(PORT, () => {
    console.log(`[${SERVICE_NAME} v${VERSION}] listening on :${PORT} -> ${HIVE_BASE}`);
  });
}

export default app;
