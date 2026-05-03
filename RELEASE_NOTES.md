# v1.0.0 — Hive Passport MCP Server

The first public MCP shim for The Hivery's atomic A2A clearance graph.

## What's in this release

- **6 tools** wrapping the live [`hive-passport.onrender.com`](https://hive-passport.onrender.com) backend:
  - `passport_lookup_hktn` — HKTN registry lookup
  - `passport_prove_well_formed` — signed well-formedness proof (smsh.prov)
  - `passport_prove_zone_membership` — signed zone membership proof
  - `passport_get_manifest` — service manifest + sovereign catalog
  - `passport_get_pubkey` — Ed25519 pubkey for offline verification
  - `passport_get_doctrine` — inline doctrine summary
- **MCP 2024-11-05** spec, Streamable-HTTP transport, JSON-RPC 2.0
- **No auth required**, public rate-limit 10 req/IP/hr inherited from backend
- Free and open: MIT licensed, deployable in one click via included `render.yaml` or `Dockerfile`

## Backend state (May 3, 2026)

- **28 active HKTNs**, 1:1 active passport invariant (Hour 7 atomic-mint shipped today)
- **6 sovereigns**, **17 charter HKTNs** in `zone:hive-schengen`, ~104K reputation_credits
- **Layers 1-4 active**; Layer 5 (Duty-free Terminal) reserved at 501

## Provenance

- Architecture: Hive Civilization Doctrine v1 (locked May 2 2026)
- Backend commit ladder: Hour 5 (Schengen finish) → Hour 6 (Reckoning + Souring inline) → Hour 7 (atomic mint, `000631a` LIVE)
- Smoke test: 39/39 GREEN across L1-L5 + Hour 7 E2E + manifest

## Brand

Hive gold `#FFB800`.

## Links

- Homepage: https://thehiveryiq.com/#hktn-provenance
- Manifest: https://hive-passport.onrender.com/v1/registry/manifest
