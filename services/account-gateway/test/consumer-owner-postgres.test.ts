// Two real kernels over separate pools model two service owners of one consumer.
// SQL ownership only: no native process, callback or provider is launched here.
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { Pool } from "pg";
import { PostgresKernel } from "../src/postgres.ts";
import { KernelError, defaults } from "../src/domain.ts";
import { waitForOwnership } from "../src/service.ts";
import type { NativeReservation, PrivateAdmission, TrustedContext } from "../src/domain.ts";

function safeDsn(): string {
  const dsn = process.env.AG_KERNEL_TEST_DSN,
    database = process.env.AG_KERNEL_DISPOSABLE_DB;
  if (
    dsn === undefined ||
    database === undefined ||
    !/^ag_kernel_test_[a-z0-9_]+$/.test(database) ||
    process.env.AG_KERNEL_TEST_ALLOW !== "disposable_pg17_10"
  ) {
    throw new Error("NOT_RUN: explicit NEW disposable PG17.10 owner database required");
  }
  const url = new URL(dsn);
  if (
    !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
    url.pathname !== "/" + database ||
    url.search !== "" ||
    url.hash !== ""
  ) {
    throw new Error("refusing unspecified or remote DB");
  }
  return dsn;
}
let admin: Pool, poolA: Pool, poolB: Pool, a: PostgresKernel, b: PostgresKernel;
before(async () => {
  const connectionString = safeDsn();
  admin = new Pool({ connectionString, max: 2 });
  poolA = new Pool({ connectionString, max: 2 });
  poolB = new Pool({ connectionString, max: 2 });
  const exists = await admin.query("SELECT 1 FROM pg_namespace WHERE nspname='ag_kernel'");
  assert.equal(exists.rowCount, 0, "requires NEW disposable database");
  const directory = new URL("../migrations/", import.meta.url);
  for (const name of (await readdir(directory))
    .filter((file) => /^\d{3}_.*\.sql$/.test(file))
    .toSorted()) {
    await admin.query(await readFile(new URL(name, directory), "utf8"));
  }
  const bounds = { ...defaults, maxConcurrent: 4 };
  a = new PostgresKernel(poolA, bounds);
  b = new PostgresKernel(poolB, bounds);
});
after(async () => {
  await Promise.all([admin, poolA, poolB].filter(Boolean).map((pool) => pool.end()));
});

const isCode =
  (code: string) =>
  (error: unknown): boolean =>
    error instanceof KernelError && error.code === code;
const context = (): TrustedContext => ({ consumerId: "owner-" + randomUUID() });
const reservation = (originRef: string): NativeReservation => ({
  originRef,
  engineIncarnation: randomUUID(),
  requestNonce: randomUUID(),
});
const noReceipt = async (): Promise<undefined> => {};
async function expire(ctx: TrustedContext, worker: string): Promise<void> {
  await admin.query(
    `UPDATE ag_kernel.workers SET lease_until=clock_timestamp()-interval '1 second'
    WHERE consumer=$1 AND worker=$2`,
    [ctx.consumerId, worker],
  );
}
async function owner(ctx: TrustedContext): Promise<{ worker: string | null; epoch: string }> {
  return (
    await admin.query<{ worker: string | null; epoch: string }>(
      "SELECT owner_worker AS worker,owner_epoch AS epoch FROM ag_kernel.consumers WHERE consumer=$1",
      [ctx.consumerId],
    )
  ).rows[0];
}
// A owns the consumer, one account and one open execution.
async function owned() {
  const ctx = context(),
    worker = randomUUID();
  await a.acquireOwnership(ctx, worker);
  const staged = await a.beginAccount(ctx, {
    operationId: randomUUID(),
    kind: "create",
    intentDigest: "safe-" + randomUUID(),
    ownerRef: "workspace-fixture",
    profile: "mimo-test",
    displayName: "Disposable",
  });
  const candidate = await a.startCandidate(ctx, staged.operationRef, worker);
  assert.ok(candidate);
  const account = await a.acknowledgeCandidate(ctx, staged.operationRef, worker, {
    generation: candidate.candidate,
    nativePhysicalIdentity: randomUUID(),
    profile: candidate.profile,
  });
  const input = {
    operationId: randomUUID(),
    intentDigest: "safe-" + randomUUID(),
    invocationRef: randomUUID(),
    attemptRef: "attempt-a",
    permittedAccounts: [account.accountRef!],
    profile: "mimo-test",
    policySubject: "binding-fixture",
    policyRevision: 1,
    bindingRevision: 0,
    issuerEpoch: await a.issuer(ctx),
    deadline: new Date(Date.now() + 60_000),
    limits: { requests: 4, concurrency: 2, requestBytes: 4096, outputBytes: 8192, tokens: 5000 },
  };
  const prepared = await a.prepare(ctx, input);
  const admission: PrivateAdmission = {
    executionRef: prepared.executionRef!,
    accountRef: account.accountRef!,
    subjectRef: input.policySubject,
    invocationRef: input.invocationRef,
    attemptRef: input.attemptRef,
    profileId: input.profile,
    issuerEpoch: input.issuerEpoch,
    authorizationEpoch: prepared.epoch!,
    policyRevision: 1,
    bindingRevision: 0,
    limits: input.limits,
    expiresAt: input.deadline.toISOString(),
  };
  return { ctx, worker, ref: prepared.executionRef!, admission };
}

void test("a live owner excludes a second owner from dispatch, cleanup and enrollment", async () => {
  const f = await owned(),
    intruder = randomUUID();
  const claimed = await a.claim(
    f.ctx,
    f.ref,
    "first",
    f.worker,
    f.admission,
    reservation("origin-a"),
  );
  assert.ok(claimed.dispatch);
  await assert.rejects(b.acquireOwnership(f.ctx, intruder), isCode("conflict"));
  await assert.rejects(b.heartbeat(f.ctx, intruder), isCode("denied"));
  await assert.rejects(
    b.claim(f.ctx, f.ref, "second", intruder, f.admission, reservation("origin-b")),
    isCode("denied"),
  );
  await a.close(f.ctx, randomUUID(), f.ref);
  await assert.rejects(b.claimCleanup(f.ctx, intruder), isCode("denied"));
  const job = await a.claimCleanup(f.ctx, f.worker);
  assert.equal(job?.scope.kind, "execution", "the rightful owner keeps its own cleanup");
  assert.deepEqual(await owner(f.ctx), { worker: f.worker, epoch: "1" });
});

void test("SQL independently refuses a foreign lease and an unearned owner change", async () => {
  const f = await owned();
  const refused = async (sql: string, values: unknown[]): Promise<void> => {
    await assert.rejects(admin.query(sql, values), { code: "23514" });
  };
  // An older binary enrolls with exactly this insert and knows no ownership.
  await refused(
    "INSERT INTO ag_kernel.workers VALUES ($1,$2,clock_timestamp()+interval '30 seconds')",
    [f.ctx.consumerId, randomUUID()],
  );
  await refused(
    "UPDATE ag_kernel.consumers SET owner_worker=$2,owner_epoch=owner_epoch+1 WHERE consumer=$1",
    [f.ctx.consumerId, randomUUID()],
  );
  await expire(f.ctx, f.worker);
  for (const change of ["owner_worker=$2", "owner_worker=$2,owner_epoch=owner_epoch+2"]) {
    await refused(`UPDATE ag_kernel.consumers SET ${change} WHERE consumer=$1`, [
      f.ctx.consumerId,
      randomUUID(),
    ]);
  }
  await refused("UPDATE ag_kernel.consumers SET owner_worker=NULL WHERE consumer=$1", [
    f.ctx.consumerId,
  ]);
  assert.deepEqual(await owner(f.ctx), { worker: f.worker, epoch: "1" });
});

void test("takeover fences the stale owner and never invents closure or completion", async () => {
  const f = await owned(),
    successor = randomUUID();
  const native = reservation("origin-a");
  const claimed = await a.claim(f.ctx, f.ref, "held", f.worker, f.admission, native);
  assert.ok(claimed.dispatch);
  await expire(f.ctx, f.worker);
  assert.equal(await b.acquireOwnership(f.ctx, successor), 2);
  await assert.rejects(a.heartbeat(f.ctx, f.worker), isCode("denied"));
  await assert.rejects(a.acquireOwnership(f.ctx, f.worker), isCode("conflict"));
  await assert.rejects(a.claimCleanup(f.ctx, f.worker), isCode("denied"));
  const late = await a.effect(f.ctx, f.ref, "held", f.worker, "response_started");
  assert.equal(late.effect, "effect_unknown");
  const row = async () =>
    (
      await admin.query<{ effect: string; occupied: boolean; worker: string }>(
        `SELECT effect,transport_occupied AS occupied,worker FROM ag_kernel.requests
        WHERE consumer=$1 AND id='held'`,
        [f.ctx.consumerId],
      )
    ).rows[0];
  const unknown = { effect: "effect_unknown", occupied: true, worker: f.worker };
  assert.deepEqual(await row(), unknown);
  await assert.rejects(
    b.acknowledgeTransportClosed(f.ctx, successor, claimed.dispatch.closure),
    isCode("denied"),
  );
  const job = await b.claimCleanup(f.ctx, successor);
  assert.ok(job);
  await assert.rejects(
    b.settleCleanup(f.ctx, job.cleanupRef, successor, job.token, true),
    isCode("conflict"),
  );
  // A repeated request ID reads back the unknown effect; it never dispatches.
  const replay = await b.claim(f.ctx, f.ref, "held", successor, f.admission, native);
  assert.equal(replay.dispatch, undefined);
  assert.deepEqual(await row(), unknown);
});

void test("concurrent acquisition after expiry yields exactly one owner", async () => {
  const f = await owned();
  await expire(f.ctx, f.worker);
  const contenders = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  const raced = await Promise.allSettled(
    contenders.map((id, n) => (n % 2 ? a : b).acquireOwnership(f.ctx, id)),
  );
  const winners = contenders.filter((_, n) => raced[n].status === "fulfilled");
  assert.equal(winners.length, 1);
  for (const result of raced) {
    if (result.status === "rejected") {
      assert.ok(isCode("conflict")(result.reason));
    }
  }
  assert.deepEqual(await owner(f.ctx), { worker: winners[0], epoch: "2" });
});

void test("release permits an immediate successor and cannot be used by a stale owner", async () => {
  const f = await owned(),
    successor = randomUUID();
  assert.equal(await a.acquireOwnership(f.ctx, f.worker), 1, "reacquire is idempotent");
  await b.releaseOwnership(f.ctx, successor);
  await assert.rejects(b.acquireOwnership(f.ctx, successor), isCode("conflict"));
  await a.releaseOwnership(f.ctx, f.worker);
  await assert.rejects(a.heartbeat(f.ctx, f.worker), isCode("denied"));
  assert.equal(await b.acquireOwnership(f.ctx, successor), 2);
  await a.releaseOwnership(f.ctx, f.worker);
  await b.heartbeat(f.ctx, successor);
  assert.ok(await b.currentWorkerLease(f.ctx, successor));
});

void test("ownership waits for a live pre-migration worker and is scoped to one consumer", async () => {
  const ctx = context(),
    legacy = randomUUID(),
    next = randomUUID();
  await a.heartbeat(ctx, legacy);
  await assert.rejects(b.acquireOwnership(ctx, next), isCode("conflict"));
  assert.equal(await b.acquireOwnership(context(), next), 1, "other consumers are unaffected");
  // Release is owner authority; an enrolled non-owner keeps its exact lease.
  const lease = await a.currentWorkerLease(ctx, legacy);
  await a.releaseOwnership(ctx, legacy);
  assert.equal(await a.currentWorkerLease(ctx, legacy), lease);
  await expire(ctx, legacy);
  assert.equal(await b.acquireOwnership(ctx, next), 1);
});

void test("startup waits out a crashed predecessor but denies beside a live one", async () => {
  const short = new PostgresKernel(poolA, { ...defaults, workerLeaseMs: 1000 });
  const crashed = context(),
    first = randomUUID(),
    second = randomUUID(),
    signal = new AbortController().signal;
  await short.acquireOwnership(crashed, first);
  let calls = 0;
  const epoch = await waitForOwnership(
    () => {
      calls++;
      return b.acquireOwnership(crashed, second);
    },
    noReceipt,
    () => {},
    5000,
    signal,
  );
  assert.equal(epoch, 2);
  assert.ok(calls > 1, "the predecessor lease was actually observed live");
  await assert.rejects(
    waitForOwnership(
      () => a.acquireOwnership(crashed, first),
      noReceipt,
      () => {},
      600,
      signal,
    ),
    isCode("conflict"),
  );
  let denials = 0;
  await assert.rejects(
    waitForOwnership(
      () => {
        denials++;
        return Promise.reject(new KernelError("denied"));
      },
      noReceipt,
      () => {},
      5000,
      signal,
    ),
    isCode("denied"),
  );
  assert.equal(denials, 1, "only a live predecessor is retried");
  assert.deepEqual(await owner(crashed), { worker: second, epoch: "2" });
});

void test("only the exact retired engine of the current epoch ends a live lease early", async () => {
  const ctx = context(),
    first = randomUUID(),
    second = randomUUID(),
    old = { originRef: "origin-a", incarnation: randomUUID() },
    fresh = { originRef: "origin-a", incarnation: randomUUID() };
  assert.equal(await a.acquireOwnership(ctx, first, old), 1);
  assert.deepEqual(await a.currentOwner(ctx), { epoch: 1, ...old });
  for (const wrong of [
    { ...old, epoch: 2 },
    { ...old, epoch: 1, incarnation: randomUUID() },
  ]) {
    await assert.rejects(b.acquireOwnership(ctx, second, fresh, wrong), isCode("conflict"));
  }
  // Another authority directory can never vouch for this engine, nor can an
  // engine vouch for itself.
  for (const engine of [undefined, { ...fresh, originRef: "origin-b" }, old]) {
    await assert.rejects(
      b.acquireOwnership(ctx, second, engine, { ...old, epoch: 1 }),
      isCode("invalid"),
    );
  }
  await a.heartbeat(ctx, first);
  assert.equal(await b.acquireOwnership(ctx, second, fresh, { ...old, epoch: 1 }), 2);
  // The old control process may survive its engine; it has no authority left.
  await assert.rejects(a.heartbeat(ctx, first), isCode("denied"));
  await assert.rejects(a.claimCleanup(ctx, first), isCode("denied"));
  await assert.rejects(a.acquireOwnership(ctx, first, old), isCode("conflict"));
  // A receipt is spent with its epoch and cannot evict the successor.
  await assert.rejects(
    a.acquireOwnership(
      ctx,
      randomUUID(),
      { ...fresh, incarnation: randomUUID() },
      { ...old, epoch: 1 },
    ),
    isCode("conflict"),
  );
  await b.heartbeat(ctx, second);
});

void test("a receipt never ends an unrelated live pre-migration lease", async () => {
  const ctx = context(),
    old = { originRef: "origin-a", incarnation: randomUUID() },
    fresh = { originRef: "origin-a", incarnation: randomUUID() };
  const legacy = randomUUID();
  await a.heartbeat(ctx, legacy);
  await assert.rejects(
    b.acquireOwnership(ctx, randomUUID(), fresh, { ...old, epoch: 1 }),
    isCode("conflict"),
  );
  assert.ok(await a.currentWorkerLease(ctx, legacy));
});

void test("takeover by receipt keeps in-flight work unknown, occupied and unreplayed", async () => {
  const f = await owned(),
    old = { originRef: "origin-a", incarnation: randomUUID() },
    middle = randomUUID(),
    last = randomUUID();
  await a.releaseOwnership(f.ctx, f.worker);
  await a.acquireOwnership(f.ctx, middle, old);
  const native = reservation("origin-a");
  const claimed = await a.claim(f.ctx, f.ref, "held", middle, f.admission, native);
  assert.ok(claimed.dispatch);
  const epoch = await waitForOwnership(
    (retired) => b.acquireOwnership(f.ctx, last, { ...old, incarnation: randomUUID() }, retired),
    () => b.currentOwner(f.ctx),
    () => {},
    5000,
    new AbortController().signal,
  );
  assert.equal(epoch, 3);
  const late = await a.effect(f.ctx, f.ref, "held", middle, "response_started");
  assert.equal(late.effect, "effect_unknown");
  // The execution is fenced, so the stale owner's next request cannot dispatch.
  const refused = await a.claim(
    f.ctx,
    f.ref,
    "later",
    middle,
    f.admission,
    reservation("origin-a"),
  );
  assert.equal(refused.dispatch, undefined);
  const row = await admin.query(
    "SELECT effect,transport_occupied FROM ag_kernel.requests WHERE consumer=$1 AND id='held'",
    [f.ctx.consumerId],
  );
  assert.deepEqual(row.rows, [{ effect: "effect_unknown", transport_occupied: true }]);
});
