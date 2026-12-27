# Scoped static composition decision

Scope is the new SDK's optional construction entry only. Consumer application
ports and policy stay consumer-owned; safe wire DTOs belong in adapters. The
management/execution roots complete their profiles from typed config inputs and HTTP
client entries. Credentials are borrowed run inputs, never entry closures or preparation data.
Invalid slots are rejected by Core; missing module entries are rejected by Assembly
before any Host or client constructor runs. The Host owns stream cancellation.

Selected exact packages: Core/Assembly 0.9.0, ESM Node26.11.1 by
default with the required Node24.21.0 compatibility lane, and TypeScript7.0.2
with skipLibCheck false. SDK build/public dependencies and registry integrity
are pinned in the generated pnpm-lock.yaml. Artifact behavior still requires the
exact packed SDK to pass the installed-consumer gate.

The reviewed Get Modular Consumer Module Standard source revision is
a89136533ee2fbb3072dcb116efcf25f920ebe2e, full-document SHA-256
2fd49347b46b6b32c57cf3c04021c66116bbfd21311ef7491e38601918920317.
The [pending CMS profile](../architecture/consumer-module-adoption.json) and
[full-document delta review](../architecture/evidence/cms-pin-review.json) bind
that exact revision to retained non-authoritative bytes. This pin update reviews
current guidance; it does not activate CMS adoption. The separately qualified
Core/Assembly 0.9.0 migration retains this reviewed standard pin. The offline
topology gate rejects pin/evidence drift, and `pnpm test:consumer-pin` checks its TypeScript and rejecting fixtures in both
`test:static` and `test`. These checks qualify document integrity only.
The gate owns the approved revision tuple in code; changing it requires a reviewed pin update.

The 2026-12-27 delta review covers declared resource-scope admission before
Promise construction, scope requirements retained through groups and preparation,
the reserved factory validator property, and the new context failure.
None requires an execution-model change for these passive borrowed-input roots.
The retained patch is checked alongside the full document; producer command examples
do not change Gateway's pinned pnpm package manager.

The root `tsconfig.json` is the real solution discovery index over SDK emission,
root tests, consumer-pin checks and the private service. SDK emission keeps its
existing options and source/output boundaries in `tsconfig.build.json`; the
existing build script still invokes the pinned official compiler on that project.
Stack checks the three standalone test, pin and service projects separately.
`pnpm check:toolchain-config` rejects missing/duplicate discovery edges, coordinated
service-scope deletion and broadened or weakened SDK emission settings.

Oxlint typed lint discovers `tsconfig.json` and follows project references. Its
[`--tsconfig` flag](https://oxc.rs/docs/guide/usage/linter/cli.html) controls import
resolution and does not select typed-lint programs. Named ordinary projects must
therefore remain reachable through this solution index; inferred error-typed
Node imports are not source-any debt to hide with assertions.

`scripts/consumer-limits-check.mts` remains the unchanged exact-archive consumer
checker owned by `scripts/qualify-consumers.sh`. The private root declares its
public SDK workspace dev dependency, and the existing consumer-pin strict project
owns the whole checker. The SDK build must precede root type and typed-lint checks;
no root typed exclusion or external delegation replaces that ownership.

Fresh NodeNext and ESNext/Bundler archive consumers passed public installed Stack
doctor, whole-checker and generated-closure typechecks, typed lint and the original
runtime assertions. The retained installed Node 26 root result also covers the
whole checker on the reviewed `0ea19fe`-based prepared source. These results bind
their exact source and archive; a changed main tuple requires new validation.
Checkpoint A runs public lint and format checks after SDK emission, and the
configuration guard rejects removing either command or moving them before build.

Current CMS activation remains pending: complete the exact legacy/exception inventory,
map the existing layout to CMS rules, and activate conformance-kit and layout checks.
This delivery qualifies the bounded descriptor/input/profileId migration, independent
binding expectations, typed rejection and concurrent credential isolation. It does not
claim complete CMS adoption. The four-key `ClientCapabilities` map now derives from
its complete `ClientContracts` descriptor union with no handwritten token map.

Feature Module Standard v1 authority is organization .github commit
eef92e7fd40f538b4e9ba03e01bbd4e2d23f12f2, declared full-byte digest
851653f96643cf0466b67ab22963661976b00de44840fa3144a48a8c054f95fa.
The retained immutable document at organization docs/architecture/feature-module-standard/v1.md was checked against that digest. The scoped
[adoption profile](../architecture/feature-module-adoption.json) classifies
packages/account-gateway as an SDK. Its facade-client feature owns
contracts and HTTP (including private server ingress); get-modular owns optional
module composition. The public indexes are curated export surfaces.
Management and execution factories expose different authorities while sharing
private transport. No product domain model is introduced.

The experimental llm feature owns one bounded model call over those clients:
domain holds the task, result and failure vocabulary; application holds the
attempt lifecycle and its ports; adapters hold the OpenAI Responses request codec
and stream reduction. The llm index wires that adapter and the HTTP connector.
The execution ports are the facade client capabilities
themselves (`Pick` of the consumer-control and execution clients), so a fake and
the HTTP client share one contract and GatewayError effect semantics. The llm
application imports only facade public entries. Layers are declared per feature
in the adoption profile; one feature's layer name grants nothing to another.

The supported source-dependencies v2 gate owns import parsing, public entrypoint
direction and cycles. The topology gate owns module inventory, feature placement
and empty-layer rejection. Root black-box tests are an explicit ownership
exception over built public entries, reviewed when a third feature or a service
is added. This is bounded
adoption, with native engine and RR excluded; their owners revisit adoption at
B/C/D. Creating another module, layer or dependency requires updating the local
profile and its negative checks.
Boundary inventory: facade contracts (Zod only), facade HTTP (contracts and Zod), curated indexes, optional
composition (HTTP and public Core/Assembly), llm domain (no dependencies), llm
application (llm domain and facade public entries), llm adapters (llm domain and
application) and the llm index (llm layers and facade HTTP). Source-dependencies v2 discovers
unowned roots under the governed SDK root and rejects forbidden imports,
including type-only imports. Source policy, curated package exports and dev-only
Foundation guard are the executable local checks. No independent import parser
is introduced. Tests use an independent HTTP expectation table, not another
production construction path. Exact-archive consumers must exercise public
exports and factory parity, never source aliases.

RR service/domain/UI/CI and native Sub2API are not adopted in this repository.
Their owners activate those seams at B/C/D with native mapping, product
membership and runner qualification. No production second-product integration
is claimed by the two disposable consumer fixtures.

Documentation uses the repository portable v4 profile with authoring v3 over
actual docs/ and the SDK README under packages/. Sidecar metadata preserves
bootstrap first-slice prose; the documentation index reaches authored documents.
AGENTS routes documentation work to the installed portable skill. New-document
preview/apply and stale-preimage tests exercise the same unchanged profile.

The root README and AGENTS remain bootstrap-owned inputs outside the catalog.
Docs Protocol 0.6.2 cannot express a repository-root file collection: a file root
requires a directory, and dot roots are rejected. This is an explicit adoption
limit, not repository-wide document coverage. Revisit when the supported tool
adds root-file catalogs; do not change its parser or provide a substitute check.

## Descriptor and input composition migration (2026-12-26)

The optional `/get-modular` adapter retains passive static construction. Its explicit
`composeManagement(api)` and `composeExecution(api)` roots use `prepare({ profileId })`.
Assembly owns completion and compilation; there is no second direct assembly or
handwritten profile table. Each root has one immutable HTTP client entry and one
borrowed configuration input. Prepared instructions are shared; credentials are
supplied afresh to every `run({ inputs })` and are absent from plans and declarations.

The native `@get-modular/effect` adapter was explicitly evaluated. These roots acquire
no resources, subscriptions or background work, and client construction does no I/O.
There is no construction typed-failure or Layer requirement to justify adding an
executor. Promise construction therefore stays lightweight. The HTTP adapter keeps
validation and the existing safe `GatewayError("invalid_input", "not_dispatched")`
construction failure; the Host still owns request/stream cancellation. No second
lifetime owner or live replacement guarantee is introduced.

The narrow reusable mechanism is already owned by `@get-modular/assembly`:
descriptors, declared inputs and profile completion. Reusing it removes duplicate
wire tokens, host factories and profile rows. Product roles, credential validation
and safe errors stay in Gateway. A new shared factory framework or local resolver
would add indirection without a distinct contract.

This private 0.1.0 adapter deliberately breaks its low-level authoring API:

- `bindManagementFactory(assembly)` and `bindExecutionFactory(assembly)` become
  top-level `managementClient` and `executionClient` entries.
- `managementHost` / `executionHost` declarations become `managementConfig` /
  `executionConfig` input entries. They have no factory; provide the matching
  capability record under the root's `config` input alias on every run.
- `managementProfile` / `executionProfile` are removed. Call `composeManagement(api)` /
  `composeExecution(api)` and inspect the returned `composition` instead.
- The former shared `account-gateway/v1` token becomes descriptor-derived
  `<capability-id>/r1` for each of the four permanent capability IDs. Custom providers
  and consumers must use the exported descriptors together; mixing the old token
  or another revision is rejected before construction. No compatibility alias remains.
- The high-level `constructManagementClient(settings)` and
  `constructExecutionClient(settings)` signatures and HTTP behavior stay unchanged.

The adapter's current `get-modular/` placement remains the exact existing FMS v1
composition mapping. Moving the whole facade to current CMS layout is still pending.
The localized existing black-box `.mjs` regression and installed-consumer template
rename are retained because migrating those large suites would expand this bounded
change; new runtime and strict type probes
are `.ts` and included in the existing test/typecheck commands. Both roots remain
independently selectable same-release SDK adapter boundaries, not separately published
plugin contracts or a qualified live-update profile.

That descriptor-migration checkpoint kept the Core/Assembly 0.8.0 pins and lockfile.
The coordinated 0.9 migration below advances them together. Tests exercise
both actual roots and HTTP clients only against disposable local TEST servers.
Required installed NodeNext/Bundler archive qualification, source-policy, topology,
document integrity and safe-error checks remain in force. No product cutover,
public package publication or downstream digest replacement is included.


## Core/Assembly 0.9 resource-scope migration

The two SDK factories are passive and borrow their configuration. They use raw
async factories without a context adapter, acquire no resource, and retain
inferred `NoScope` entries and prepared roots. No implementation or high-level
constructor signature change is needed. Native Effect was reconsidered: these
roots gain no acquisition, Layer, interruption or structured concurrency benefit,
so they keep ordinary Promise construction with no additional lifetime owner.

Advance the SDK and a composing Host's exact Core/Assembly pair together.
An old SDK 0.8 entry does not authenticate in a Host using Assembly 0.9;
complete strict typechecking and an actual prepared graph must reject that mix.
Do not hide separate package identities through dependency overrides.
HTTP/contracts and convenience constructor callers retain their existing API.
These statements concern this SDK boundary, not adoption by another product.

A downstream Host's own resource-owning entries still follow the coordinated
migration: bind the raw factory with `scoped`, pass `scope.resources`, preserve
the concrete scope type, review the reserved `validateRunScope` property and
handle `assembly.run.invalid-context` in exhaustive switches. Preparation checks
invalid, foreign or closing scopes before any selected factory. It is not a
lifetime lease or proof of physical cleanup. Gateway's safe constructors already
map every non-success to a bounded invalid-input result without exposing causes.

Registry artifacts, the generated product lock and both independently installed
resolver profiles must be qualified together before this migration is delivered.
Historical TEST tarball receipts do not prove public npm installation. Existing
`check:native-revision`, full/static gates and strict test discovery remain owned
by the repository and are not narrowed by this dependency migration.
