# Agent Instructions

**Live-update-first:** before applicable module design, implementation or review,
read the [organization Engineering Quality Standard](https://github.com/agent-teams-ai/.github/blob/main/docs/engineering-quality-standard.md), including the
[live-update-first rule and maintained executable examples](https://github.com/agent-teams-ai/.github/blob/main/docs/engineering-quality-standard.md#live-update-first-start-here).
Check current source, contracts and qualification before using an example.
Preserve this repository's existing ownership and accepted scope.

For new or materially changed launch paths for finite external commands in maintained JS/TS code, follow the [shared node-or-bun rule](https://github.com/agent-teams-ai/.github/blob/main/docs/development-tools.md#node-or-bun-process-execution): use node-or-bun directly or an existing qualified runner that delegates the actual launch to it. A runner is qualified only if it preserves bounded stdout/stderr, timeout/cancellation and direct-child cleanup semantics, has real-process consumer tests on the target runtime, and does not reimplement those mechanisms. Select the Node/Bun adapter explicitly at the existing entrypoint; never autodetect. Exceptions are limited to capabilities outside the current contract (PTY, interactive stdin, live streaming, supervision, detached descendants/process-tree control, OS-specific or Electron/Host lifecycle); record the exact gap and existing owner. Develop reusable gaps upstream. Preserve existing specialized owners; do not install the package without a real use. Do not migrate unrelated code.

Use the [documentation map](docs/README.md) to select the owning contract, integration reference or historical evidence.

- Keep consumer policy independent of framework/vendor DTOs. Compose concrete
  adapters at the outer boundary. Reuse one versioned wire schema authority.
- Credentials are write-only. Never log/export keys, OAuth material, native
  admin responses or provider prompt/output bodies in diagnostics.
- Use only sandbox/test projects for agent runtime/launch/provisioning checks.
  Never use real user projects as smoke fixtures.
- Hosted workers use explicit gpt-6.1-sol and serviceTier default. PR review uses
  xhigh effort. Return patches/evidence; the orchestrator commits after checking
  the actual author and committer identities and preserving existing contributor
  attribution. Follow the [central authorship policy](https://github.com/agent-teams-ai/.github/blob/main/GOVERNANCE.md#contributor-identity-and-agent-environments).
- Preserve others' changes. Use conventional branch prefixes and commits.
- Use Node 26.11.1 as the active default and retain the required Node 24.21.0
  compatibility lanes. Existing engine ranges accept both; dependency versions
  and historical qualification receipts remain unchanged.
- Node 26 does not bundle Corepack. For hosted qualification, invoke the existing
  `/opt/nodejs/node-v24.21.0-linux-x64/lib/node_modules/corepack/dist/corepack.js`
  with the selected Node executable and the pinned pnpm 11.28.2. Use a job-owned
  nested pnpm shim, external scratch for dependencies/builds/caches/TMPDIR, and
  frozen installs with engine-strict; never install globally or waive engines.
- Add tests for observable behavior or an independent security/lifecycle
  contract with a plausible regression; no source-string or mock-only assertions.
- No independent SDK paid retry, hidden failover or replay after an ambiguous
  dispatch. Accepted effects survive revoke/expiry/cleanup classification.
- Verify current stable dependency releases and supported toolchain before
  installing; pin qualified versions and retain one native lockfile.
- Stage release changes as bounded dependency-safe PRs. Product production
  cutover and public package release require their applicable owner approval.
- Sub2API is the single source of truth for account state, quota, rate-limit
  and cooldown. Do not rebuild account scheduling, rotation, cooldown or
  failover in the gateway service, the SDK or any consumer. If the native layer
  lacks a behavior, extend Sub2API (for example mark an account paused
  with its native `rate_limit_reset_at` on a provider 429 and skip paused
  accounts at admission) and expose the result through the existing contract as
  a typed busy outcome with a retry-after. Consumers only list candidate
  accounts; they never keep their own copy of account health.
- Provider logic is owned by Sub2API, not by this repository or its
  consumers. Since 2026-11-21 the Sub2API source lives in
  `agent-teams-ai/sub2api-standalone` (not a GitHub fork, same `main`
  history); the old `agent-teams-ai/sub2api` fork is retired and gets
  archived, so do not open PRs there. Provider HTTP, parsers, codecs, model
  catalogs and provider-specific request admission live in native. The
  Gateway keeps contracts, identity, fences and policy, and its own admission
  checks stay. Reuse an existing Sub2API capability before writing anything;
  if it is missing, extend Sub2API. A model joins a catalog only with evidence it
  belongs to the plan, except where the owner chose the provider's own list
  (the coding plans and NVIDIA Build), and the catalog has exactly one source
  in native. Design: `ai-docs/architecture/64-gateway-native-ownership-and-model-catalog.md`,
  `65-live-coding-plan-model-catalog.md` and `68-nvidia-live-model-catalog.md`
  in the ReviewRouter repository (777genius/review-router-ai).

For CI work, follow the mandatory [change selection and project boundaries](https://github.com/agent-teams-ai/.github/blob/main/docs/engineering-quality-standard.md#ci-selection-and-project-boundaries)
rule and its linked implementation guide. Keep adoption evidence in this repository.

Use [docs/.agents/skills/docs-authoring/SKILL.md](docs/.agents/skills/docs-authoring/SKILL.md) for documentation.

## Required persistence stack

Follow the [central MikroORM rule](https://github.com/agent-teams-ai/.github/blob/main/docs/backend-stack.md#orm-first-persistence-and-direct-driver-exceptions).
Existing Gateway PostgreSQL repositories are an owner-approved legacy pg
exception. Preserve their transaction and connection ownership; no migration
of the existing implementation is required. New ordinary persistence features
use the newest compatible qualified stable MikroORM family, pinned exactly.
Do not add a competing implementation for an existing capability or extend
raw-pg CRUD for new features. Native operations require an explicit exception.
Keep ORM types in owned adapters and avoid a second transaction owner.
See [adoption issue #136](https://github.com/agent-teams-ai/account-gateway/issues/136).
