# CI Reference

The local gate (`lint && typecheck && test && knip`) is the same work CI runs.
CI's only extra job is doing it in parallel, once, with a cache.

## Rules

1. **One job per check.** Lint, typecheck, test, and build never wait on each other.
2. **Coverage once.** Shards run without coverage; a separate job runs the full
   suite with `--coverage` so the threshold stays meaningful. (Sharded coverage
   needs `--reporter=blob` plus `--merge-reports` — reach for it only when the
   duplicate full run costs more than the plumbing.)
3. **Build once, download it.** Tests and e2e consume the build artifact; nothing
   builds twice.
4. **Affected-only on PRs, full suite on main.** Monorepos only — with Turbo,
   `--filter='...[origin/main]'`. A single package has no reachability graph; the
   whole suite is the affected set.
5. **Cache the store, not `node_modules`.** `actions/setup-node` `cache: pnpm`
   plus Turbo's cache when present.

## Vitest sharding

Vitest shards by file, not by recorded duration, so shard count is the only
lever: raise it until the slowest shard runs about as long as install. Two
shards is the usual win; past four you pay more in runner setup than you save.

## .github/workflows/ci.yml

```yaml
name: CI
on:
  push:
    branches: [main]
  pull_request:

permissions:
  contents: read

concurrency:
  group: ${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true

env:
  NODE_VERSION: 24.x

jobs:
  lint:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v4
        with:
          node-version: ${{ env.NODE_VERSION }}
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - run: pnpm lint
      - run: pnpm knip

  typecheck:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v4
        with:
          node-version: ${{ env.NODE_VERSION }}
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - run: pnpm typecheck

  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v4
        with:
          node-version: ${{ env.NODE_VERSION }}
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - run: pnpm build
      - uses: actions/upload-artifact@v4
        with:
          name: dist
          path: dist/

  test:
    runs-on: ubuntu-latest
    strategy:
      fail-fast: false
      matrix:
        shard: [1, 2]
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v4
        with:
          node-version: ${{ env.NODE_VERSION }}
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - run: pnpm vitest run --shard=${{ matrix.shard }}/2

  coverage:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v4
        with:
          node-version: ${{ env.NODE_VERSION }}
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - run: pnpm test

  node-next:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 26.x
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - run: pnpm vitest run

  gate:
    if: always()
    needs: [lint, typecheck, build, test, coverage, node-next]
    runs-on: ubuntu-latest
    steps:
      - if: contains(needs.*.result, 'failure') || contains(needs.*.result, 'cancelled')
        run: exit 1
```

`gate` is the only required status check — add or drop jobs above without
touching branch protection.

## Monorepo

Swap the per-job commands for Turbo, and let Turbo's cache do the rest:

```yaml
- uses: actions/cache@v4
  with:
    path: .turbo
    key: turbo-${{ github.sha }}
    restore-keys: turbo-
- run: pnpm turbo run lint typecheck test build --filter='...[origin/main]'
```

`--filter='...[origin/main]'` is the affected-only rule; drop it on `push`.
Check in `turbo.json`'s `gate` task so the task graph stays in the repo, not in
the workflow file. Sharding and Turbo do not compose well (Turbo wants the whole
task graph), so pick one: Turbo cache for monorepos, shard matrix for single
packages.
