// Shared full-stack fixture helpers: SDK artifact identity, free loopback
// origins, bounded polling, the controlled TLS provider and SSE validation.
import { readFileSync, readdirSync, lstatSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { createServer } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import { bounds, check, bounded } from "./model.ts";
import type { LedgerEvent } from "./model.ts";
import { sha256 } from "./fixture.ts";
import type { Fixture } from "./fixture.ts";

export function sdkArtifactManifest() {
  const entrypoints = {
    http: fileURLToPath(import.meta.resolve("@agent-teams/account-gateway/http")),
    contracts: fileURLToPath(import.meta.resolve("@agent-teams/account-gateway/contracts")),
  };
  const root = dirname(dirname(entrypoints.contracts)),
    files: { path: string; sha256: string }[] = [];
  let inspected = 0;
  const walk = (directory: string) => {
    for (const name of readdirSync(directory).toSorted()) {
      if (name === "node_modules") {
        continue;
      }
      const path = join(directory, name),
        state = lstatSync(path);
      check(++inspected <= 512 && !state.isSymbolicLink(), "sdk-artifact-layout");
      if (state.isDirectory()) {
        walk(path);
      } else if (state.isFile() && name.endsWith(".js")) {
        check(files.length < 256 && state.size < bounds.streamBytes, "sdk-artifact-bound");
        files.push({ path: relative(root, path), sha256: sha256(readFileSync(path)) });
      }
    }
  };
  walk(root);
  check(
    files.length > 0 &&
      Object.values(entrypoints).every((path) =>
        files.some((f) => f.path === relative(root, path)),
      ),
    "actual-sdk-entrypoints",
  );
  return {
    entrypoints: {
      http: relative(root, entrypoints.http),
      contracts: relative(root, entrypoints.contracts),
    },
    files,
    sha256: sha256(files.map((f) => f.path + "\0" + f.sha256 + "\n").join("")),
  };
}
export async function freeOrigin() {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  check(address !== null && typeof address === "object", "free-origin");
  await new Promise<void>((resolve) => {
    server.close(() => {
      resolve();
    });
  });
  return "http://127.0.0.1:" + address.port;
}
export async function until(
  predicate: () => boolean | Promise<boolean>,
  ms: number,
  phase: string,
) {
  const end = Date.now() + ms;
  while (!(await predicate())) {
    check(Date.now() < end, phase);
    await delay(20);
  }
}
export function provider(f: Fixture, credential: string, model: string) {
  const child = spawn(
    process.execPath,
    [fileURLToPath(new URL("./provider.ts", import.meta.url))],
    { cwd: "/", env: {}, stdio: ["pipe", "pipe", "ignore"], detached: false },
  );
  child.stdin.on("error", () => {});
  const events: LedgerEvent[] = [],
    armed = new Set<string>();
  let ready = "",
    failed = false,
    received = 0;
  const exited = new Promise<number | null>((resolve) => {
    child.once("error", () => {
      failed = true;
      resolve(-1);
    });
    child.once("close", resolve);
  });
  const lines = createInterface({ input: child.stdout });
  lines.on("line", (line) => {
    try {
      received += Buffer.byteLength(line);
      check(line.length < 4096 && received <= bounds.artifactBytes / 4, "provider-control-bound");
      const value = JSON.parse(line) as LedgerEvent & { origin?: string };
      if ((value.event as string) === "ready") {
        ready = value.origin!;
        return;
      }
      if ((value.event as string) === "armed") {
        armed.add(value.requestId);
        return;
      }
      if ((value.event as string) === "failed") {
        failed = true;
        return;
      }
      check(
        ["entry", "headers", "blocked", "drain", "end", "close", "budget", "violation"].includes(
          value.event,
        ) &&
          Number.isSafeInteger(value.sequence) &&
          value.sequence === events.length + 1,
        "provider-ledger-sequence",
      );
      events.push(value);
    } catch {
      failed = true;
    }
  });
  const send = (value: object) => {
    check(!failed && child.stdin.writable, "provider-unavailable");
    child.stdin.write(JSON.stringify(value) + "\n");
  };
  send({
    runId: f.runId,
    cert: f.tls.cert,
    key: f.tls.key,
    ledger: join(f.artifacts, "provider-ledger.ndjson"),
    credential,
    model,
  });
  return {
    events,
    get failed() {
      return failed;
    },
    async origin() {
      await until(() => !!ready || failed, 5000, "provider-start");
      check(!failed, "provider-start");
      return ready;
    },
    async arm(
      requestId: string,
      mode: "complete" | "held" | "flood" | "heavy-held",
      delayMs: number,
    ) {
      send({ command: "arm", plan: { requestId, mode, delayMs } });
      await until(() => armed.has(requestId) || failed, 5000, "provider-arm");
      check(!failed, "provider-arm");
    },
    release(requestId: string) {
      send({ command: "release", requestId });
    },
    async stop() {
      if (child.stdin.writable) {
        child.stdin.end('{"command":"stop"}\n');
      }
      try {
        check((await bounded(exited, 5000, "provider-stop")) === 0, "provider-exit");
      } catch (error) {
        child.kill("SIGKILL");
        await bounded(exited, 1000, "provider-kill").catch(() => {});
        throw error;
      }
    },
  };
}
export function body(model: string, runId: string, requestId: string, paddingBytes = 0) {
  return Buffer.from(
    JSON.stringify({
      model,
      stream: true,
      store: false,
      service_tier: "default",
      input: [
        {
          role: "user",
          content:
            "load-fixture:" +
            runId +
            ":" +
            requestId +
            (paddingBytes ? "\n" + "x".repeat(paddingBytes) : ""),
        },
      ],
    }),
  );
}
export function terminal(
  model: string,
  bytes: Buffer,
  expectedText = "controlled fixture completion",
) {
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes).replaceAll("\r\n", "\n");
  check(text.endsWith("\n\n"), "sse-complete-frame");
  const events = text
    .split("\n\n")
    .filter(Boolean)
    .map((frame) => {
      const data = frame
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).replace(/^ /, ""))
        .join("\n");
      return data && data !== "[DONE]" ? (JSON.parse(data) as Record<string, unknown>) : undefined;
    })
    .filter((x) => x !== undefined);
  const end = events.filter((e) => e.type === "response.completed");
  check(
    end.length === 1 &&
      !events.some((e) =>
        ["error", "response.failed", "response.incomplete"].includes(String(e.type)),
      ),
    "sse-terminal",
  );
  const response = end[0].response as Record<string, unknown>,
    usage = response.usage as Record<string, unknown>;
  check(
    response.model === model &&
      response.status === "completed" &&
      usage.input_tokens === 3 &&
      usage.output_tokens === 2 &&
      usage.total_tokens === 5,
    "sse-content-usage",
  );
  const output = response.output as { content?: { text?: string }[] }[] | undefined;
  check(
    Array.isArray(output) && output.length === 1 && output[0].content?.[0]?.text === expectedText,
    "sse-complete-output-text",
  );
  check(
    events
      .filter((e) => e.type === "response.output_text.delta")
      .map((e) => e.delta)
      .join("") === expectedText,
    "sse-delta",
  );
}
