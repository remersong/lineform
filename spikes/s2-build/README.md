# Spike S2: server-side build

Throwaway code. Question: can we build an app's source in a Cloudflare Worker (esbuild-wasm + Tailwind), or do we
need a container? See `docs/roadmap.md` (M0) and ADR-006.

## How it works
- `scripts/make-snapshot.ts` traces the allowlisted dependencies (`src/config.ts`) with native esbuild and records
  every file, every resolution decision and each package's `sideEffects` flag into `dist/snapshot.json`. The
  builder replays resolution from that, with no filesystem.
- `src/builder.ts` builds `{ path: content }` → `{ files, files.json }` entirely in memory: path and size
  validation, `lineform.json` validation (Zod), an import allowlist, esbuild through a virtual-FS plugin, Tailwind
  v4's JS `compile()` with candidates scanned from source, and `index.html` rewriting. It runs on any esbuild
  instance, native or wasm.
- `src/fast-timers.ts` is required for in-thread wasm (see results).
- `fixtures/good-app` is an 11-file mockup of the Meds app using every allowlisted package.

## Run
```sh
pnpm --filter @lineform-spike/s2-build snapshot        # dist/snapshot.json
pnpm --filter @lineform-spike/s2-build bench           # esbuild-wasm in Node: timings, determinism, failure cases → out/good
npx wrangler dev   # in this folder; then: npx tsx scripts/bench-worker.ts
bash scripts/smoke-ios.sh                            # load out/good in the S1 iOS harness, screenshot → out/smoke.png
```

## Results (2026-12-24, M-series Mac; Worker via local `wrangler dev` / workerd)
**Pass: a Worker can do it, on Workers Paid.** No container needed.

| Criterion | Result |
|---|---|
| Build in < 5 s p50 | ✅ Worker ~1.8 s per build (client-measured, 6 runs). Node + esbuild-wasm p50 1.6 s. Native esbuild reference: 0.19 s |
| Deterministic | ✅ Same input gives byte-identical output in Node and in the Worker (`main-3JUKQGKM.js`) |
| Correct output | ✅ Output is the same size as a native esbuild build of the same app (1075.8 KB). Tree-shaking works |
| Readable failures | ✅ Disallowed import, missing file, syntax error (with file:line:col), bad manifest, path traversal and unsupported file each fail with an actionable message |
| Output runs in the S1 harness | ✅ Renders in `WKWebView` under the CSP: heading, button, recharts chart and Tailwind theme colour. No errors |

### What it took
1. **Timers.** esbuild-wasm's in-thread mode (`worker: false`, the only option in a Worker) sends every JS↔Go
   message through `setTimeout(fn, 0)`. The ~10k plugin round-trips per build each hit the ≥1 ms clamp: **13 s
   per build in workerd, 7.8 s in Node.** Running zero-delay timers as microtasks (`src/fast-timers.ts`) brings
   it to 1.7–1.8 s.
2. **`sideEffects` flags.** The virtual FS hides each package's `package.json`, so the snapshot records the flag
   per file and the plugin passes it back. Without it, nothing tree-shakes (2 MB bundle).
3. **Abandoned approach.** Pre-bundling each dependency into one ESM file cut round-trips, but tree-shaking
   needed per-package fixes (lucide's un-annotated icon calls, namespace re-exports, `node` vs `import`
   conditions) and still produced 2–2.5 MB. The timer fix made it unnecessary, so it was deleted.

### Constraints this puts on the platform
- **Workers Paid is required.** A build uses ~1.5–2 s of CPU. The free plan allows 10 ms per request. Paid allows
  up to 5 minutes (`limits.cpu_ms`).
- **Worker upload is 5.2 MB gzipped** (esbuild.wasm + the 10 MB snapshot). That's within Paid's 10 MB limit but
  not the free plan's 3 MB. Production should load the snapshot from R2 at cold start (parsing takes about 25 ms).
- **No type checking.** esbuild strips types without checking them. Type errors become runtime errors, which
  `get_runtime_errors` must surface. `tsc` in a Worker is a separate question for later.
- **Dependency weight is the template's problem.** zod's `z` namespace is 444 KB minified and can't be
  tree-shaken. recharts is 243 KB. The Meds mockup is 1.1 MB of JS (about 300 KB gzipped). Fine for a
  cached iOS bundle, but the template should prefer `zod/mini` (or leave zod out) and treat recharts as opt-in.
- **zod probes `new Function`** on first use, which logs a CSP `script-src eval` violation (caught, harmless).
  The SDK/template should call `z.config({ jitless: true })` so it doesn't pollute runtime error reports.
- Changing the allowlist means regenerating the snapshot and redeploying the builder, and the snapshot is
  versioned with it. Old deployments are unaffected because their bundles are immutable.

### Not covered
A deployed Worker on Cloudflare (local workerd only, which doesn't enforce CPU limits), cold-start cost of
compiling the 14 MB wasm module in production, concurrent builds, memory ceiling (128 MB per isolate).
