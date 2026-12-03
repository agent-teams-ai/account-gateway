---
id: docs.reference.multi-owner-consumer-sharding
type: reference
status: proposed
owner: gateway-maintainers
summary: Proposed shard-per-consumer topology, routing, failover and qualification plan for multiple gateway owners.
---

# Multi-owner consumer sharding and failover

## Overview

This proposal is the design step that
[#88](https://github.com/agent-teams-ai/account-gateway/issues/88) requires
before any multi-owner implementation. It is not a qualification claim. The
deployment stays single-owner until the end-to-end evidence in
[Qualification plan](#qualification-plan) passes. Merging this document does
not accept the topology or authorize deployment.

The proposal is shard-per-consumer. Each consumer has exactly one live owner
process at a time. Several owner processes may run at once, each owning a
different consumer, and a consumer may move to another process or host by an
explicit ownership transfer. One consumer is never served by two processes at
once.

The limit this accepts: one consumer cannot scale past one owner process.
Review Router, for example, is one consumer, so its capacity is the capacity of
one process and its native engine. Scaling a single consumer horizontally needs
shard-per-execution, which this proposal rejects for now (see
[Rejected alternative](#rejected-alternative-shard-per-execution)).

### Why this shape

The current code already has this shape:

- One service process serves exactly one configured consumer
  (`services/account-gateway/src/service-config.ts`, `consumer.consumerId`),
  and it composes exactly one native engine child.
- Every write transaction for a consumer takes that consumer's advisory lock
  first (`migrations/009_consumer_local_accounting.sql`). So writes for one
  consumer are already serial, even across processes.
- Migration 015 (from [#129](https://github.com/agent-teams-ai/account-gateway/pull/129))
  records one durable owner and a monotonic epoch per consumer. SQL triggers
  refuse a live lease for any other worker, whatever the writer's version.

Sharding by consumer therefore changes topology and operations, not the kernel
ownership model.

## Contract

### Ownership

- The authoritative owner of a consumer is the row
  `ag_kernel.consumers(owner_worker, owner_epoch, owner_origin_ref, owner_incarnation)`.
  No process-local flag, routing table or PID overrides it.
- A process becomes owner only through `acquireOwnership`. It starts listening
  only after that succeeds. The epoch advances by exactly one per transfer.
- The owner keeps its worker lease (30 s by default) through the maintenance
  heartbeat. Every request claim, dispatch, effect, acknowledgement and cleanup
  claim requires a live lease of the current owner, so a superseded owner is
  fenced in SQL even if it is still running.
- An owner that cannot renew fences itself. A failed or timed-out heartbeat ends
  the maintenance tick (bounded to 15 s, each SQL statement to 5 s). The tick
  failure denies admission and stops the service before the 30 s lease expires.
  This ordering is a design requirement; the qualification below must measure
  it, not assume it.

### Routing

Routing is by consumer, outside the gateway.

- Each owner process exposes its own control origin and its own Go inference
  origin, as today. An edge maps a consumer to the current origins of that
  consumer's owner.
- The edge is an availability component, not an authority. A request routed to
  the wrong process fails closed: execution bearers are bound to issuer,
  consumer and execution, and native callbacks are authenticated per consumer
  and checked against the process's own enrolled worker. Nothing is forwarded
  between owners.
- Native callbacks never cross processes. The Go engine calls back only its own
  parent service on the private loopback listener.
- After a transfer the edge moves the consumer's routes to the new owner. Until
  it does, requests to the old origins fail. The gateway and SDK do not retry or
  replay them.

### Credentials across a transfer

- Protected HMAC keys stay stable across processes that may own the same
  consumer. An execution bearer issued by the previous owner is still valid
  against the new owner, and the new owner revalidates current durable
  authority (issuer epoch, execution state, lease) on every use.
- A bearer for another consumer is refused by consumer binding.
- Issuer and policy changes keep their existing fences; a transfer does not
  reset them.

### Failover

Ownership moves in one of three ways:

| Case | How the epoch ends | New owner ready |
| --- | --- | --- |
| Clean shutdown | Owner releases after positive engine retirement | Immediately |
| Crash, same host | New process reads the exact retirement receipt of the recorded engine from the same protected authority directory | Immediately |
| Crash or partition, other host | Lease expiry | After the lease, up to 30 s |

In every case:

- In-flight work of the previous owner stays `effect_unknown` and occupied. It
  is not replayed, settled or acknowledged by the new owner.
- No budget is released early. A foreign incarnation's transport is closed only
  with that engine's retirement receipt.

Positive engine retirement establishes technical closure, not final provider
charges or proof that no billable dispatch occurred. A missing usage receipt
remains accounting uncertainty: it is neither an invented zero nor a confirmed
spend breach, and timeout alone does not release monetary allowance. Keep
technical occupancy and Gateway-owned limits separate from the consuming
product's monetary policy; Orchestrator Consumption Governance owns its budget
policy. Reconcile each kind of evidence through its existing owner.

### Recovery classification

The expected outcome per kill point. These are the assertions of the
end-to-end qualification, not yet measured behaviour.

| Kill point | Durable state | Expected new owner behaviour |
| --- | --- | --- |
| Before dispatch | No dispatch claim | Execution remains usable; no provider entry exists |
| After durable SQL claim | Claimed, no effect | Remains claimed by the old worker; never re-dispatched |
| After SSE headers | Accepted effect, unknown outcome | `effect_unknown`, occupied until closure is proven |
| After final usage, before ACK | Usage journaled, no ACK | Not acknowledged by the new owner; stays unknown until closure is proven |

### Admission and capacity isolation

- Capacity limits are per process (data, control and callback lanes, SQL pool
  of 8 with control reservation). With one consumer per process, one consumer's
  load cannot take another consumer's process capacity.
- Shared resources remain: the PostgreSQL server and the global service budget
  row. The global budget row is the cross-consumer contention point. The
  qualification must measure its lock wait with many consumers.
- Account concurrency stays a protected profile setting from 1 to 64 per
  account. Sub2API remains the source of truth for account state, quota and
  cooldown; this proposal adds no gateway-side scheduling.

### Bootstrap, migration and rolling upgrade

- Migrations remain an operator prerequisite applied in order before new
  writers start. Startup only verifies access.
- A rolling upgrade proceeds per consumer: stop the old owner cleanly (positive
  retirement, release), start the new version, let it acquire. The migration-015
  triggers refuse an older binary that tries to enroll beside a newer owner.
- A migration that changes lock order still requires stopping every old writer
  of every consumer first, as migration 009 did. Such migrations cannot roll per
  consumer and must say so.

### Open questions

1. **Cross-host retirement evidence.** After a cross-host failover, the old
   engine's transports stay occupied until someone closes them with its
   retirement receipt, and that receipt lives in the old host's protected
   authority directory. Either the old host must come back and retire, or a new
   trusted path must carry the receipt to the new owner. Until this is
   decided, cross-host failover leaves occupied slots that only the old host can
   free.
2. **Edge ownership discovery.** The edge needs the current owner of each
   consumer. Options are reading the owner row (adds a reader of kernel state),
   or each owner publishing its routes after acquisition.
3. **Global budget contention.** Whether the global budget row stays one row or
   becomes per-consumer reservations, depending on measured lock waits.
4. **Native database per owner.** Each owner composes its own native engine.
   Whether two engines, each owning a different consumer, may share one native
   (Sub2API) database at the same time is not established; the qualified
   topology has one engine per native database. Until the native side
   qualifies it, independent consumers on separate owners need separate native
   databases, or this becomes a native-side change.

### Rejected alternative: shard-per-execution

Several processes would own executions of the same consumer, each with its own
epoch. That needs per-execution ownership and routing by execution, and it
needs the per-consumer advisory lock replaced. Every write path and lock-order
proof would have to change. It stays out of scope until a single consumer
exceeds what one owner process can carry.

## Qualification plan

Nothing above counts as supported until these pass in CI on the final source:

1. **Two real owners.** Two `serve.ts` processes, each with its own Go engine
   and listeners, on one PostgreSQL. Two independent consumers make parallel
   progress. A deliberate second owner for the same consumer is refused while
   the first serves.
2. **Kill points.** Kill one owner at each point in the recovery table. The
   other owner, or a replacement, takes over. Verify: zero duplicate provider
   entries in the controlled TLS provider ledger, no false success, no replay,
   correct `effect_unknown` classification, and traffic and account controls
   still working on the surviving owner. A missing usage receipt on owner A
   must not block independent owner B except through a genuinely shared
   exhausted allowance or another applicable safety constraint; control and
   reconciliation remain available. Verify technical retirement separately
   from final usage and monetary reconciliation.
3. **Self-fencing.** Cut one owner's PostgreSQL connection. Measure the time
   from cut to denied admission and compare it with the lease.
4. **Load across consumers.** At least 1,024 concurrent connections spread
   across owners and consumers, with offered, accepted and completed rates
   reported separately, plus SQL lock waits on the global budget row.
5. **Soak.** A separate multi-hour run with continuous prepare, close, revoke
   and retirement, ending with zero open, occupied or unresolved items.

Items 1–3 are the next implementation step. Items 4–5 need a dedicated load
host; single-machine results are not evidence of horizontal safety.

## Examples

Two consumers on two hosts:

```text
edge ── consumer=review-router ──▶ host A: serve.ts (owner, epoch 7) + Go engine A
     └─ consumer=social-monitor ─▶ host B: serve.ts (owner, epoch 3) + Go engine B
                                     both ──▶ one PostgreSQL
```

Host A crashes. Host B cannot read engine A's receipt, so a replacement for
`review-router` (on host B or a new host C) waits out the lease, acquires
epoch 8, and the edge moves the route. Requests already accepted on engine A
stay `effect_unknown` and their slots stay occupied until engine A's
retirement is proven (open question 1).
