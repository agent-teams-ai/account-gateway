// Consumer ownership transfer between real owner processes (#88, migration 015).
// Each owner is `node src/serve.ts` with its own production native engine, all
// sharing one kernel and one native PostgreSQL 17.10 database and the controlled
// TLS provider. One consumer only: two native engines serving different
// consumers from one native database is not an established topology.
// AG_LOAD_MANIFEST=/protected/fixture.json node --test --test-isolation=none test/load/owner-failover.ts
import test from "node:test";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { Pool } from "pg";
import {
  createManagementClient,
  createConsumerControlClient,
  createExecutionClient,
  GatewayError,
} from "@agent-teams/account-gateway/http";
import type { Admission, Prepare } from "@agent-teams/account-gateway/contracts";
import { close as closeInput } from "@agent-teams/account-gateway/contracts";
import type { ServiceConfig } from "../../src/service-config.ts";
import {
  bounds,
  bounded,
  check,
  entries,
  identifier,
  isNonemptyString,
  ownerFailoverScenarios,
  safeError,
} from "./model.ts";
import type { Outcome, OwnerFailoverScenario } from "./model.ts";
import { loadFixture, sourceManifest, sha256 } from "./fixture.ts";
import { body, freeOrigin, provider, sdkArtifactManifest, terminal, until } from "./support.ts";

interface Execution {
  executionRef: string;
  accountRef: string;
  bearer: string;
  admission: Admission;
}
interface OwnerConfig {
  name: string;
  file: string;
  authorityDir: string;
  originRef: string;
  facadeOrigin: string;
  callbackOrigin: string;
  inferenceOrigin: string;
}
interface Owner {
  config: OwnerConfig;
  child: ChildProcess;
  startedAt: number;
  readyAt?: number;
  exitedAt?: number;
  exitCode?: number | null;
  stdout: string[];
  stderr: unknown[];
  exited: Promise<number | null>;
}
interface OwnerAttempt {
  requestId: string;
  executionRef: string;
  scenario: OwnerFailoverScenario;
  owner: string;
  providerMode: "complete" | "held";
  startedAt: number;
  firstByteAt?: number;
  finishedAt?: number;
  bytes: number;
  response?: "stream" | "status" | "error";
  error?: string;
  safeCode?: string;
  validatedStream?: boolean;
  effect?: string;
  occupied?: boolean;
  providerEntries?: number;
}
interface RequestRow {
  effect: string;
  transport_occupied: boolean;
  worker: string | null;
  closure_token: string | null;
  native_origin_ref: string | null;
  engine_incarnation: string | null;
  request_nonce: string | null;
  descriptor_generation: string | null;
}
interface OwnerRow {
  worker: string | null;
  epoch: number;
  originRef: string | null;
  incarnation: string | null;
}
interface ScenarioResult {
  scenario: OwnerFailoverScenario;
  outcome: Outcome;
  startedAt: number;
  finishedAt: number;
  faults: string[];
  details: Record<string, unknown>;
}

const workspace = fileURLToPath(new URL("../../../../", import.meta.url));
const serviceDirectory = fileURLToPath(new URL("../../", import.meta.url));
const serveEntry = fileURLToPath(new URL("../../src/serve.ts", import.meta.url));
const profileId = "openai-responses-apikey-v1",
  model = "mimo-test",
  consumerId = "owner-failover-fixture",
  ownerRef = "owner-failover-owner";
const token = () => randomBytes(32).toString("base64url");
const key = () => randomBytes(32).toString("base64");
// The service's default worker lease (kernel defaults); the fixture does not
// override it. The kernel-domain boundary is not imported by load fixtures.
const leaseMs = 30_000;
const proofFields = [
  "worker",
  "closure_token",
  "native_origin_ref",
  "engine_incarnation",
  "request_nonce",
  "descriptor_generation",
] as const;

// Process identity from /proc: pid plus start time, so a reused pid is never
// mistaken for the killed owner. Zombies count as exited.
function processStat(pid: number) {
  try {
    const stat = readFileSync("/proc/" + pid + "/stat", "utf8"),
      fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
    return { state: fields[0], birthTicks: fields[19] };
  } catch {
    return;
  }
}
function processTree(root: number): { pid: number; birthTicks: string }[] {
  const found: { pid: number; birthTicks: string }[] = [],
    queue = [root];
  while (queue.length) {
    const pid = queue.shift()!,
      stat = processStat(pid);
    if (!stat || stat.state === "Z") {
      continue;
    }
    found.push({ pid, birthTicks: stat.birthTicks });
    check(found.length <= 64, "owner-process-tree-bound");
    let tasks: string[] = [];
    try {
      tasks = readdirSync("/proc/" + pid + "/task");
    } catch {
      continue;
    }
    for (const task of tasks) {
      try {
        for (const child of readFileSync("/proc/" + pid + "/task/" + task + "/children", "utf8")
          .trim()
          .split(/\s+/)
          .filter(Boolean)) {
          queue.push(Number(child));
        }
      } catch {
        /* exited task */
      }
    }
  }
  return found;
}
function alive(p: { pid: number; birthTicks: string }) {
  const stat = processStat(p.pid);
  return stat !== undefined && stat.state !== "Z" && stat.birthTicks === p.birthTicks;
}

void test(
  "owner failover: real serve.ts owners, production native CLI, PG17.10 and controlled TLS",
  { timeout: 600_000 },
  async (t) => {
    const manifestPath = process.env.AG_LOAD_MANIFEST;
    check(isNonemptyString(manifestPath), "explicit-manifest-required");
    const f = loadFixture(manifestPath),
      source = sourceManifest(workspace),
      sdkArtifact = sdkArtifactManifest(),
      startedAt = Date.now();
    const limits = Object.freeze({
      requests: 256,
      concurrency: 1,
      requestBytes: 4096,
      outputBytes: bounds.streamBytes,
      tokens: 32,
    });
    let sequence = 0;
    const next = () => identifier(f.runId, f.seed, ++sequence);
    const attempts: OwnerAttempt[] = [],
      results: ScenarioResult[] = [],
      owners: Owner[] = [],
      heldRequests: string[] = [];
    const kernel = new Pool({
      connectionString: f.kernelDSN,
      max: 4,
      connectionTimeoutMillis: 5000,
      query_timeout: 5000,
      statement_timeout: 5000,
    });
    kernel.on("error", () => {});
    const dummy = token(),
      upstream = provider(f, dummy, model);
    let stopped: string | undefined, setupFailure: string | undefined;
    const managementToken = token(),
      controlToken = token();
    const consumer = {
      consumerId,
      managementCredential: token(),
      executionCredential: token(),
      cleanupCredential: token(),
      callbackCredential: token(),
    };
    // Every owner of the consumer shares the protected keys and the native
    // custody key; only listeners, authority directory and origin differ.
    const keys = { intentAEAD: key(), intentHMAC: key(), facadeHMAC: key() },
      custodyKey = key();
    const host1 = {
        authorityDir: join(f.root, "authority-host-1"),
        originRef: "host-1-" + f.runId,
      },
      host2 = { authorityDir: join(f.root, "authority-host-2"), originRef: "host-2-" + f.runId },
      secondOwner = {
        authorityDir: join(f.root, "authority-second-owner"),
        originRef: "second-owner-" + f.runId,
      };
    let baseURL = "";

    function save(name: string, value: unknown) {
      const bytes = Buffer.from(JSON.stringify(value, null, 2) + "\n");
      check(bytes.length <= bounds.artifactBytes / 4, "artifact-file-bound");
      writeFileSync(join(f.artifacts, name), bytes, { mode: 0o600 });
    }
    async function ownerConfig(
      name: string,
      host: { authorityDir: string; originRef: string },
    ): Promise<OwnerConfig> {
      const directory = join(f.root, "owner-" + name);
      mkdirSync(directory, { mode: 0o700 });
      if (!existsSync(host.authorityDir)) {
        mkdirSync(host.authorityDir, { mode: 0o700 });
      }
      const facadeOrigin = await freeOrigin(),
        callbackOrigin = await freeOrigin(),
        nativeOrigin = await freeOrigin(),
        inferenceOrigin = await freeOrigin();
      const profile = {
        profile: profileId,
        model,
        baseURL,
        qualificationRef: "controlled-owner-failover-v1",
        limits,
        providerTokenUpperBound: 100,
      };
      const config: ServiceConfig = {
        kernelDSN: f.kernelDSN,
        durableFacts: {
          maxServiceFacts: 32768,
          maxConsumerFacts: 16384,
          maxAccountFacts: 2048,
          workerSlots: 8,
          issuerSlots: 8,
        },
        facadeOrigin,
        callbackOrigin,
        native: {
          executable: f.native.executable,
          sha256: f.native.sha256,
          bootstrapFile: join(directory, "bootstrap.json"),
          authorityDir: host.authorityDir,
          origin: nativeOrigin,
          originRef: host.originRef,
          uid: 65534,
          gid: 65534,
        },
        consumer,
        profile,
        bearers: [
          {
            role: "management",
            token: managementToken,
            consumerId,
            ownerRefs: [ownerRef],
            preparation: {
              accountRefs: [],
              subjectRef: "owner-failover-management",
              policyRevision: 1,
              bindingRevision: 1,
              profileId,
              limits,
              maxRunMs: bounds.wallMs,
            },
          },
          {
            role: "consumer-control",
            token: controlToken,
            consumerId,
            profileIds: [profileId],
            limits,
            maxRunMs: bounds.wallMs,
          },
        ],
        keys,
      };
      const nativeConnection = new URL(f.nativeDSN);
      nativeConnection.searchParams.set("sslmode", "disable");
      const bootstrap = {
        listenAddress: new URL(nativeOrigin).host,
        publicListenAddress: new URL(inferenceOrigin).host,
        publicMaxActive: 16,
        postgresDSN: nativeConnection.href,
        authority: { origin: callbackOrigin, credential: consumer.callbackCredential },
        custody: {
          activeKeyId: "owner-failover",
          keys: [{ id: "owner-failover", key: custodyKey }],
        },
        peers: [
          { consumerId, role: "management", credential: consumer.managementCredential },
          { consumerId, role: "execution", credential: consumer.executionCredential },
          { consumerId, role: "cleanup", credential: consumer.cleanupCredential },
        ],
        profile: {
          model,
          baseURL,
          qualificationRef: profile.qualificationRef,
          requestBytes: limits.requestBytes,
          outputBytes: limits.outputBytes,
          tokens: limits.tokens,
          providerTokenUpperBound: profile.providerTokenUpperBound,
        },
        maxEntries: bounds.attempts,
      };
      writeFileSync(join(directory, "bootstrap.json"), JSON.stringify(bootstrap), {
        mode: 0o600,
        flag: "wx",
      });
      const file = join(directory, "service.json");
      writeFileSync(file, JSON.stringify(config), { mode: 0o600, flag: "wx" });
      return {
        name,
        file,
        authorityDir: host.authorityDir,
        originRef: host.originRef,
        facadeOrigin,
        callbackOrigin,
        inferenceOrigin,
      };
    }
    function startOwner(config: OwnerConfig): Owner {
      const env = { ...process.env };
      delete env.NODE_TEST_CONTEXT;
      const child = spawn(process.execPath, [serveEntry, "--config-file", config.file], {
        cwd: serviceDirectory,
        env,
        stdio: ["ignore", "pipe", "pipe"],
        detached: true,
      });
      const owner: Owner = {
        config,
        child,
        startedAt: Date.now(),
        stdout: [],
        stderr: [],
        exited: new Promise((resolve) => {
          child.once("error", () => {
            resolve(-1);
          });
          child.once("close", (code) => {
            resolve(code);
          });
        }),
      };
      void owner.exited.then((code) => {
        owner.exitCode = code;
        owner.exitedAt = Date.now();
        return code;
      });
      createInterface({ input: child.stdout }).on("line", (line) => {
        check(owner.stdout.length < 16 && line.length < 256, "owner-stdout-bound");
        owner.stdout.push(line);
        if (line === "ready") {
          owner.readyAt ??= Date.now();
        }
      });
      // serve.ts writes only closed codes and redacted runtime diagnostics.
      createInterface({ input: child.stderr }).on("line", (line) => {
        if (owner.stderr.length >= 16 || line.length > 4096) {
          return;
        }
        try {
          owner.stderr.push(/^[a-z_]{1,40}$/.test(line) ? line : JSON.parse(line));
        } catch {
          owner.stderr.push("unparsed-diagnostic");
        }
      });
      owners.push(owner);
      return owner;
    }
    async function ready(owner: Owner) {
      await until(
        () => owner.readyAt !== undefined || owner.exitCode !== undefined,
        leaseMs + 60_000,
        "owner-start-" + owner.config.name,
      );
      check(owner.readyAt !== undefined, "owner-ready-" + owner.config.name);
      return owner;
    }
    // SIGKILL the owner and every descendant (its native supervisor and
    // engine) at once: an abrupt host-level loss, not a graceful shutdown.
    async function crash(owner: Owner) {
      const tree = processTree(owner.child.pid!);
      check(tree.length >= 2, "owner-tree-includes-native");
      for (const p of tree) {
        if (alive(p)) {
          process.kill(p.pid, "SIGKILL");
        }
      }
      await until(() => tree.every((p) => !alive(p)), 10_000, "owner-tree-exit");
      await bounded(owner.exited, 10_000, "owner-exit");
      return tree.length;
    }
    async function ownerRow(): Promise<OwnerRow> {
      const rows = (
        await kernel.query<{
          owner_worker: string | null;
          owner_epoch: string;
          owner_origin_ref: string | null;
          owner_incarnation: string | null;
        }>(
          `SELECT owner_worker,owner_epoch::text AS owner_epoch,owner_origin_ref,owner_incarnation
          FROM ag_kernel.consumers WHERE consumer=$1`,
          [consumerId],
        )
      ).rows;
      check(rows.length === 1, "consumer-row");
      const r = rows[0];
      return {
        worker: r.owner_worker,
        epoch: Number(r.owner_epoch),
        originRef: r.owner_origin_ref,
        incarnation: r.owner_incarnation,
      };
    }
    async function liveWorkers(): Promise<string[]> {
      return (
        await kernel.query<{ worker: string }>(
          `SELECT worker FROM ag_kernel.workers WHERE consumer=$1 AND lease_until>clock_timestamp()`,
          [consumerId],
        )
      ).rows.map((r) => r.worker);
    }
    async function liveLeaseDeadline(owner: OwnerRow) {
      const { rows } = await kernel.query<{ deadline: string }>(
        `SELECT lease_until::text AS deadline FROM ag_kernel.workers
         WHERE consumer=$1 AND worker=$2 AND lease_until>clock_timestamp()`,
        [consumerId, owner.worker],
      );
      check(rows.length === 1, "predecessor-lease-still-live");
      return rows[0].deadline;
    }
    async function transferTiming(owner: OwnerRow, leaseUntil: string) {
      const { rows } = await kernel.query<{ assignedAt: string; beforeExpiry: boolean }>(
        `SELECT assigned_at::text AS "assignedAt", assigned_at<$3::timestamptz AS "beforeExpiry"
         FROM public.fixture_owner_transfers WHERE consumer=$1 AND epoch=$2`,
        [consumerId, owner.epoch, leaseUntil],
      );
      check(rows.length === 1, "ownership-transfer-observed");
      return { leaseUntil, ...rows[0] };
    }
    async function requestRow(id: string): Promise<RequestRow | undefined> {
      return (
        await kernel.query<RequestRow>(
          `SELECT effect,transport_occupied,worker,closure_token,native_origin_ref,
          engine_incarnation,request_nonce,descriptor_generation
          FROM ag_kernel.requests WHERE consumer=$1 AND id=$2`,
          [consumerId, id],
        )
      ).rows[0];
    }
    async function cleanupRows(executionRef: string) {
      return (
        await kernel.query<{ state: string; worker: string | null }>(
          `SELECT state,worker FROM ag_kernel.cleanup WHERE consumer=$1 AND execution_ref=$2`,
          [consumerId, executionRef],
        )
      ).rows;
    }
    function control(owner: Owner) {
      return createConsumerControlClient({
        role: "consumer-control",
        origin: owner.config.facadeOrigin,
        token: controlToken,
        timeoutMs: 10_000,
      });
    }
    async function connectAccount(owner: Owner, index: number) {
      const created = await createManagementClient({
        role: "management",
        origin: owner.config.facadeOrigin,
        token: managementToken,
        timeoutMs: 10_000,
      }).connect({
        operationId: next(),
        ownerRef,
        profileId,
        displayName: "Synthetic owner failover account " + index,
        credential: { kind: "api_key", value: dummy },
      });
      check(created.state === "applied" && created.result?.kind === "account", "account-connect");
      return created.result.accountRef;
    }
    async function prepare(owner: Owner, accountRef: string): Promise<Execution> {
      const input: Prepare = {
        operationId: next(),
        invocationRef: next(),
        attemptRef: next(),
        accountRefs: [accountRef],
        subjectRef: "owner-failover-subject-" + next(),
        policyRevision: 1,
        bindingRevision: 1,
        profileId,
        limits: { ...limits },
        deadline: new Date(startedAt + bounds.wallMs - 30_000).toISOString(),
      };
      const access = await control(owner).runAccess(input);
      check(
        access.operation.state === "applied" && access.operation.result?.kind === "execution",
        "execution-result",
      );
      return {
        executionRef: access.operation.result.executionRef,
        accountRef,
        bearer: access.bearer,
        admission: access.admission,
      };
    }
    async function request(
      owner: Owner,
      execution: Execution,
      scenario: OwnerFailoverScenario,
      providerMode: "complete" | "held",
    ) {
      check(attempts.length < 64, "attempt-bound");
      const a: OwnerAttempt = {
        requestId: next(),
        executionRef: execution.executionRef,
        scenario,
        owner: owner.config.name,
        providerMode,
        startedAt: Date.now(),
        bytes: 0,
      };
      attempts.push(a);
      if (providerMode === "held") {
        heldRequests.push(a.requestId);
      }
      await upstream.arm(a.requestId, providerMode, 0);
      const client = createExecutionClient({
        role: "execution",
        origin: owner.config.facadeOrigin,
        inferenceOrigin: owner.config.inferenceOrigin,
        token: execution.bearer,
        timeoutMs: 60_000,
      });
      const work = (async () => {
        try {
          a.startedAt = Date.now();
          const response = await client.request(execution.executionRef, {
            requestId: a.requestId,
            admission: execution.admission,
            body: body(model, f.runId, a.requestId),
          });
          a.response = response.kind;
          if (response.kind === "stream") {
            const chunks: Buffer[] = [];
            for await (const chunk of response.body) {
              a.firstByteAt ??= Date.now();
              a.bytes += chunk.byteLength;
              check(a.bytes <= bounds.streamBytes, "consumer-byte-bound");
              chunks.push(Buffer.from(chunk));
            }
            terminal(model, Buffer.concat(chunks));
            a.validatedStream = true;
          }
        } catch (error) {
          a.response = "error";
          a.error = safeError(error);
          if (error instanceof GatewayError) {
            a.safeCode = error.diagnostic?.code;
          }
        }
        a.finishedAt = Date.now();
        return a;
      })();
      return { attempt: a, work };
    }
    async function observe(a: OwnerAttempt) {
      const r = await requestRow(a.requestId);
      a.providerEntries = entries(upstream.events, a.requestId);
      a.effect = r?.effect;
      a.occupied = r?.transport_occupied;
      return r;
    }
    // One complete request through the given owner: validated SSE, durable
    // completed effect, released transport and exactly one provider entry.
    async function complete(owner: Owner, execution: Execution, scenario: OwnerFailoverScenario) {
      const run = await request(owner, execution, scenario, "complete");
      await bounded(run.work, 70_000, "complete-request");
      check(run.attempt.validatedStream === true, "complete-validated-stream");
      await until(
        async () => {
          const r = await observe(run.attempt);
          return r?.effect === "completed" && !r.transport_occupied;
        },
        15_000,
        "complete-durable-effect",
      );
      check(run.attempt.providerEntries === 1, "complete-one-provider-entry");
      return run.attempt.requestId;
    }
    async function hold(owner: Owner, execution: Execution, scenario: OwnerFailoverScenario) {
      const run = await request(owner, execution, scenario, "held");
      await until(
        () =>
          run.attempt.firstByteAt !== undefined &&
          entries(upstream.events, run.attempt.requestId) === 1,
        15_000,
        "held-provider-entry",
      );
      const original = await observe(run.attempt);
      check(original?.transport_occupied === true, "held-original-occupied");
      for (const field of proofFields) {
        check(isNonemptyString(original[field]), "held-original-proof");
      }
      return { ...run, original };
    }
    async function closeExecution(owner: Owner, execution: Execution) {
      const closed = await createExecutionClient({
        role: "execution",
        origin: owner.config.callbackOrigin,
        token: execution.bearer,
        timeoutMs: 10_000,
      }).close(
        execution.executionRef,
        closeInput.parse({ operationId: next(), reason: "cancelled" }),
      );
      check(closed.state === "applied", "execution-close-applied");
      return closed;
    }
    async function runScenario(
      name: OwnerFailoverScenario,
      work: (details: Record<string, unknown>) => Promise<void>,
    ) {
      const began = Date.now(),
        details: Record<string, unknown> = {},
        faults: string[] = [];
      let outcome: Outcome = "pass";
      await t.test(name, { timeout: 240_000 }, async () => {
        try {
          await work(details);
        } catch (error) {
          outcome = "fail";
          faults.push(safeError(error));
          throw new Error("load:" + name + "-fail", { cause: error });
        } finally {
          results.push({
            scenario: name,
            outcome,
            startedAt: began,
            finishedAt: Date.now(),
            faults,
            details,
          });
          save("attempts.json", attempts);
          save("scenarios.json", results);
        }
      });
    }

    try {
      const state = (
        await kernel.query<{ db: string; version: string }>(
          "SELECT current_database() AS db,current_setting('server_version') AS version",
        )
      ).rows[0];
      check(
        state.db === new URL(f.kernelDSN).pathname.slice(1) && /^17\.10(?:$| )/.test(state.version),
        "kernel-pg-identity",
      );
      check(
        (
          await kernel.query(
            "SELECT 1 FROM pg_namespace WHERE nspname IN ('ag_kernel','ag_management')",
          )
        ).rowCount === 0,
        "new-kernel-database",
      );
      const directory = new URL("../../migrations/", import.meta.url),
        migrationFiles = readdirSync(directory)
          .filter((name) => /^\d{3}_.*\.sql$/.test(name))
          .toSorted();
      check(
        migrationFiles.some((name) => name.startsWith("015_")),
        "consumer-ownership-migration",
      );
      for (const name of migrationFiles) {
        await kernel.query(readFileSync(new URL(name, directory), "utf8"));
      }
      // Record the assignment on the database clock, in the ownership transaction.
      // Readiness can lag behind the transfer; later heartbeats can change the lease.
      await kernel.query(`CREATE TABLE public.fixture_owner_transfers (
          consumer text, epoch bigint, assigned_at timestamptz NOT NULL DEFAULT clock_timestamp(),
          PRIMARY KEY (consumer, epoch));
        CREATE FUNCTION public.record_fixture_owner_transfer() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          INSERT INTO public.fixture_owner_transfers (consumer, epoch) VALUES (NEW.consumer, NEW.owner_epoch);
          RETURN NEW;
        END; $$;
        CREATE TRIGGER fixture_owner_transfer AFTER UPDATE OF owner_worker ON ag_kernel.consumers
          FOR EACH ROW WHEN (OLD.owner_worker IS DISTINCT FROM NEW.owner_worker)
          EXECUTE FUNCTION public.record_fixture_owner_transfer();`);
      baseURL = await upstream.origin();
      save("source-manifest.json", {
        runId: f.runId,
        seed: f.seed,
        gatewayCommit: f.gatewayCommit,
        gateway: source,
        native: {
          sourceCommit: f.native.sourceCommit,
          sha256: f.native.sha256,
          migrationsSha256: f.native.migrationsSha256,
          migrationFiles: f.native.migrationFiles,
        },
        kernelMigrations: migrationFiles.map((name) => ({
          name,
          sha256: sha256(readFileSync(new URL(name, directory))),
        })),
        sdkArtifact,
        node: process.version,
        network: f.network,
        suite: "owner-failover",
        workerLeaseMs: leaseMs,
        history: "fresh-reimplementation-no-inherited-receipts",
      });

      // Owner A on host 1. Accounts and executions are prepared through A; the
      // later owners serve the same bearers without re-preparation.
      const a = await ready(startOwner(await ownerConfig("a", host1)));
      const accounts = [
        await connectAccount(a, 0),
        await connectAccount(a, 1),
        await connectAccount(a, 2),
      ];
      const heldOnA = await prepare(a, accounts[0]),
        heldOnC = await prepare(a, accounts[1]),
        served = await prepare(a, accounts[2]);
      const first = await ownerRow();
      check(first.epoch === 1 && first.originRef === host1.originRef, "first-owner-epoch");

      await runScenario("second-owner-refusal", async (details) => {
        const before = await ownerRow();
        const b = startOwner(await ownerConfig("b", secondOwner));
        // A keeps serving while B waits on the live lease.
        await complete(a, served, "second-owner-refusal");
        await bounded(b.exited, leaseMs + 90_000, "second-owner-exit");
        details.refusalMs = b.exitedAt! - b.startedAt;
        details.exitCode = b.exitCode;
        details.stderr = b.stderr;
        check(b.readyAt === undefined && b.exitCode !== 0, "second-owner-never-ready");
        check(b.stderr.includes("startup_denied"), "second-owner-startup-denied");
        const after = await ownerRow();
        check(JSON.stringify(after) === JSON.stringify(before), "owner-row-unchanged");
        const live = await liveWorkers();
        check(live.length === 1 && live[0] === before.worker, "only-owner-lease-live");
        await complete(a, served, "second-owner-refusal");
        details.ownerEpoch = after.epoch;
        details.servedDuringAndAfter = 2;
      });

      let c: Owner | undefined, d: Owner | undefined;
      await runScenario("same-host-crash-takeover", async (details) => {
        const held = await hold(a, heldOnA, "same-host-crash-takeover"),
          before = await ownerRow();
        const killedAt = Date.now();
        details.killedProcesses = await crash(a);
        await bounded(held.work, 15_000, "held-client-observes-loss");
        const lost = await observe(held.attempt);
        check(lost?.transport_occupied === true, "death-is-not-closure");
        const config = await ownerConfig("c", host1),
          leaseUntil = await liveLeaseDeadline(before);
        c = await ready(startOwner(config));
        details.takeoverMs = c.readyAt! - killedAt;
        const after = await ownerRow();
        details.epochBefore = before.epoch;
        details.epochAfter = after.epoch;
        check(
          after.epoch === before.epoch + 1 &&
            after.worker !== before.worker &&
            after.originRef === host1.originRef &&
            after.incarnation !== before.incarnation,
          "epoch-advanced-once",
        );
        const transfer = await transferTiming(after, leaseUntil);
        details.ownershipTransfer = transfer;
        check(transfer.beforeExpiry, "receipt-takeover-before-lease");
        await complete(c, served, "same-host-crash-takeover");
        const preparedOnC = await prepare(c, accounts[2]);
        await complete(c, preparedOnC, "same-host-crash-takeover");
        let closure = "automatic";
        const deadline = Date.now() + 15_000;
        let row = await observe(held.attempt);
        while (row?.transport_occupied === true && Date.now() < deadline) {
          await delay(250);
          row = await observe(held.attempt);
        }
        if (row?.transport_occupied === true) {
          closure = "after-execution-close";
          const closed = await closeExecution(c, heldOnA);
          details.closeState = closed.state;
          await until(
            async () => (await observe(held.attempt))?.transport_occupied === false,
            60_000,
            "receipt-backed-closure",
          );
          row = await requestRow(held.attempt.requestId);
        }
        details.closure = closure;
        check(
          row && !row.transport_occupied && row.effect === "effect_unknown",
          "old-effect-unknown",
        );
        for (const field of proofFields) {
          check(row[field] === held.original[field], "original-proof-" + field);
        }
        check(entries(upstream.events, held.attempt.requestId) === 1, "held-no-replay");
        const cleanup = await cleanupRows(heldOnA.executionRef);
        details.cleanup = cleanup.map((r) => ({
          state: r.state,
          originalWorker: r.worker === held.original.worker,
        }));
        details.heldEffect = row.effect;
      });

      await runScenario("foreign-directory-takeover", async (details) => {
        check(c, "previous-owner");
        const held = await hold(c, heldOnC, "foreign-directory-takeover"),
          before = await ownerRow();
        const killedAt = Date.now();
        details.killedProcesses = await crash(c);
        await bounded(held.work, 15_000, "held-client-observes-loss");
        const config = await ownerConfig("d", host2),
          leaseUntil = await liveLeaseDeadline(before);
        d = await ready(startOwner(config));
        details.takeoverMs = d.readyAt! - killedAt;
        const after = await ownerRow();
        details.epochBefore = before.epoch;
        details.epochAfter = after.epoch;
        check(
          after.epoch === before.epoch + 1 &&
            after.worker !== before.worker &&
            after.originRef === host2.originRef,
          "epoch-advanced-once",
        );
        // No receipt from another directory: only lease expiry ends the epoch.
        const transfer = await transferTiming(after, leaseUntil);
        details.ownershipTransfer = transfer;
        check(!transfer.beforeExpiry, "foreign-takeover-waits-lease");
        await complete(d, served, "foreign-directory-takeover");
        const closed = await closeExecution(d, heldOnC);
        details.closeState = closed.state;
        await delay(20_000);
        const row = await observe(held.attempt);
        check(row && row.effect === "effect_unknown", "old-effect-unknown");
        // Open question 1 of the #134 proposal: without the old engine's receipt
        // the new owner cannot close the old transport, and does not try to.
        details.oldTransportOccupied = row.transport_occupied;
        details.cleanup = (await cleanupRows(heldOnC.executionRef)).map((r) => r.state);
        check(row.transport_occupied, "foreign-transport-stays-occupied");
        check(entries(upstream.events, held.attempt.requestId) === 1, "held-no-replay");
        for (const field of proofFields) {
          check(row[field] === held.original[field], "original-proof-" + field);
        }
      });

      await runScenario("clean-retirement", async (details) => {
        check(d, "previous-owner");
        d.child.kill("SIGTERM");
        await bounded(d.exited, 60_000, "owner-stop");
        stopped = d.stdout.at(-1);
        details.stdout = d.stdout.slice(1);
        details.exitCode = d.exitCode;
        check(stopped === "retired" && d.exitCode === 0, "clean-owner-retired");
        details.liveWorkers = (await liveWorkers()).length;
        check(details.liveWorkers === 0, "released-lease");
      });
    } catch (error) {
      setupFailure = safeError(error);
      throw new Error("load:" + setupFailure, { cause: error });
    } finally {
      for (const owner of owners) {
        if (owner.exitCode === undefined) {
          try {
            await crash(owner);
          } catch {
            setupFailure ??= "owner-cleanup";
          }
        }
      }
      for (const requestId of heldRequests) {
        try {
          upstream.release(requestId);
        } catch {
          /* stopped provider */
        }
      }
      for (const attempt of attempts) {
        await observe(attempt).catch(() => {});
      }
      await upstream.stop().catch(() => {
        setupFailure ??= "provider-stop";
      });
      await kernel.end().catch(() => {});
      const actualIds = upstream.events.filter((e) => e.event === "entry").map((e) => e.requestId),
        expectedIds = attempts.map((a) => a.requestId),
        duplicates = new Set(actualIds.filter((id, i) => actualIds.indexOf(id) !== i)).size;
      // Compare every entry, including IDs the driver never issued.
      const providerAttemptsMatch =
        JSON.stringify(actualIds.toSorted()) === JSON.stringify(expectedIds.toSorted()) &&
        !upstream.failed &&
        !upstream.events.some((e) => e.event === "violation");
      let ledgerMatches = false;
      try {
        const disk = readFileSync(join(f.artifacts, "provider-ledger.ndjson"), "utf8")
          .trim()
          .split("\n")
          .filter(Boolean)
          .map((line) => JSON.parse(line) as unknown);
        ledgerMatches = JSON.stringify(disk) === JSON.stringify(upstream.events);
      } catch {
        setupFailure ??= "provider-ledger-file";
      }
      const finalSource = sourceManifest(workspace),
        finalSDKArtifact = sdkArtifactManifest();
      save("attempts.json", attempts);
      save("scenarios.json", results);
      const artifactBytes = readdirSync(f.artifacts).reduce(
        (n, name) => n + statSync(join(f.artifacts, name)).size,
        0,
      );
      const pass =
        !isNonemptyString(setupFailure) &&
        ledgerMatches &&
        providerAttemptsMatch &&
        duplicates === 0 &&
        stopped === "retired" &&
        results.length === ownerFailoverScenarios.length &&
        results.every((r) => r.outcome === "pass") &&
        finalSource.sha256 === source.sha256 &&
        finalSDKArtifact.sha256 === sdkArtifact.sha256 &&
        artifactBytes < bounds.artifactBytes - 65_536;
      save("summary.json", {
        kind: "actual-owner-failover-v1",
        runId: f.runId,
        seed: f.seed,
        outcome: pass ? "pass" : "fail",
        startedAt,
        finishedAt: Date.now(),
        node: process.version,
        sourceSha256: source.sha256,
        sourceUnchanged: finalSource.sha256 === source.sha256,
        sdkArtifactSha256: sdkArtifact.sha256,
        sdkArtifactUnchanged: finalSDKArtifact.sha256 === sdkArtifact.sha256,
        nativeSha256: f.native.sha256,
        workerLeaseMs: leaseMs,
        scenarios: results,
        expectedScenarios: ownerFailoverScenarios,
        owners: owners.map((o) => ({
          name: o.config.name,
          originRef: o.config.originRef,
          authorityDir: o.config.authorityDir.slice(f.root.length + 1),
          readyMs: o.readyAt === undefined ? null : o.readyAt - o.startedAt,
          exitCode: o.exitCode ?? null,
          stdout: o.stdout,
          stderr: o.stderr,
        })),
        attempts: attempts.length,
        providerEntries: actualIds.length,
        duplicateProviderEntries: duplicates,
        providerAttemptsMatch,
        ledgerMatches,
        stopped,
        setupFailure,
        dataRoute: "public-native-go",
        bounds,
        history: "fresh-reimplementation-no-inherited-receipts",
      });
      check(pass, "qualification-incomplete-or-failed");
    }
  },
);
