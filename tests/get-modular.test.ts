import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { assemblyFor } from "@get-modular/assembly";
import {
  composeManagement,
  composeExecution,
  constructManagementClient,
  constructExecutionClient,
  type ClientCapabilities,
} from "../packages/account-gateway/dist/get-modular/index.js";
import { createExecutionClient } from "../packages/account-gateway/dist/http/index.js";

const safeNotFound = (value: unknown): boolean => {
  assert.ok(value instanceof Error && "code" in value && "effect" in value);
  assert.equal(value.code, "safe_error");
  assert.equal(value.effect, "not_dispatched");
  return true;
};

// RED if a root changes authority, the completed edge or the selected config provider.
void test("completed SDK roots match independent ownership decisions", async () => {
  for (const [role, compose] of [
    ["management", composeManagement],
    ["execution", composeExecution],
  ] as const) {
    const result = await compose(assemblyFor<ClientCapabilities>());
    assert.equal(result.status, "prepared");
    const plan = result.composition.plan;
    assert.deepEqual(plan.roots, [`account-gateway/${role}`]);
    assert.deepEqual(plan.selections, [
      { moduleId: `account-gateway/${role}`, implementationId: `account-gateway/${role}/http-v1` },
      {
        moduleId: `account-gateway/${role}-host`,
        implementationId: `account-gateway/${role}-host/static`,
      },
    ]);
    assert.deepEqual(plan.bindings, [
      {
        consumerImplementationId: `account-gateway/${role}/http-v1`,
        slotId: "config",
        capabilityId: `account-gateway/${role}-config`,
        compatibility: {
          family: "exact",
          familyVersion: 1,
          token: `account-gateway/${role}-config/r1`,
        },
        providerImplementationIds: [`account-gateway/${role}-host/static`],
      },
    ]);
  }
});

// RED if preparation captures the first credentials, makes HTTP calls or leaks validation causes.
void test("shared SDK preparation keeps concurrent credentials isolated and errors safe", async (t) => {
  const tokens: (string | undefined)[] = [];
  const server = createServer((req, res) => {
    tokens.push(req.headers.authorization);
    res.writeHead(404, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        code: "not_found",
        traceRef: "trace-test",
        effect: "not_dispatched",
        retry: { kind: "readback" },
      }),
    );
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const address = server.address();
  assert.ok(address !== null && typeof address === "object");
  const origin = `http://127.0.0.1:${address.port}`;
  const clients = await Promise.all(
    ["fixture-first", "fixture-second"].map((token) =>
      constructManagementClient({ origin, role: "management", token }),
    ),
  );
  const execution = await constructExecutionClient({
    origin,
    role: "execution",
    token: "fixture-execution",
  });
  assert.equal(tokens.length, 0);
  await Promise.all(clients.map((client) => assert.rejects(client.get("account-a"))));
  assert.deepEqual(
    tokens.toSorted((a, b) => (a ?? "").localeCompare(b ?? "")),
    ["Bearer fixture-first", "Bearer fixture-second"],
  );
  const direct = createExecutionClient({ origin, role: "execution", token: "fixture-execution" });
  const request: Parameters<typeof execution.request>[1] = {
    requestId: "request-a",
    body: new TextEncoder().encode("{}"),
    admission: {
      invocationRef: "run-a",
      attemptRef: "attempt-a",
      accountRef: "account-a",
      authorizationEpoch: 1,
      subjectRef: "policy-a",
      policyRevision: 1,
      bindingRevision: 1,
      profileId: "mimo",
      limits: { requests: 5, requestBytes: 4096, outputBytes: 4096, tokens: 1000, concurrency: 1 },
      expiresAt: "2027-01-01T00:00:00Z",
    },
  };
  await assert.rejects(execution.request("execution-a", request), safeNotFound);
  await assert.rejects(direct.request("execution-a", request), safeNotFound);
  assert.deepEqual(tokens.slice(2), ["Bearer fixture-execution", "Bearer fixture-execution"]);
  for (const construct of [
    () => constructManagementClient({ origin, role: "management", token: "" }),
    () => constructExecutionClient({ origin, role: "execution", token: "" }),
  ]) {
    await assert.rejects(construct, (value: unknown) => {
      assert.ok(value instanceof Error && "code" in value && "effect" in value);
      assert.equal(value.code, "invalid_input");
      assert.equal(value.effect, "not_dispatched");
      assert.ok(!JSON.stringify(value).includes(origin));
      return true;
    });
  }
});
