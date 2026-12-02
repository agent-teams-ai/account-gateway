#!/usr/bin/env node
// Keep this file dependency-free: CI extracts and executes the trusted base copy.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const SCHEMA = "account-gateway-ci-selection/v1";
export const SELECTOR_PATH = "scripts/ci-select.mjs";
export const GROUPS = Object.freeze([
  "package",
  "kernel",
  "fullstack",
  "native",
  "native_pin",
  "rr_compatibility",
  "rr_frontend",
]);
const GATEWAY = ["package", "kernel", "fullstack", "native", "rr_compatibility"];
const SHA = /^[a-f0-9]{40}$/;
const SHA256 = /^[a-f0-9]{64}$/;
const METHOD = "git-merge-base-name-status-z-no-renames";
const own = (object, key) => Object.hasOwn(object, key);
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const sourceBytes = () => readFileSync(fileURLToPath(import.meta.url));
const blobIdentity = (bytes) =>
  createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");

// Complete reviewed inputs, not broad exclusions. Rules are ordered; unrecognized
// inputs select all. Fixed native-provider and RR-frontend sources have separate
// ownership: Gateway source cannot select those suites, but workflows/pins can.
export const INPUT_MAP = Object.freeze([
  {
    id: "selection-and-workflows",
    description: "workflow, selector, or selector qualification authority",
    exact: [SELECTOR_PATH, "tests/ci-selection.test.mjs"],
    prefixes: [".github/"],
    groups: GROUPS,
  },
  {
    id: "shared-configuration",
    description: "shared dependency, build, toolchain, or validation configuration",
    exact: [
      "package.json",
      "pnpm-lock.yaml",
      "pnpm-workspace.yaml",
      "package-lock.json",
      "npm-shrinkwrap.json",
      "yarn.lock",
      "bun.lock",
      "bun.lockb",
      "toolchain.config.json",
      "tsconfig.json",
      "tsconfig.build.json",
      "tsconfig.tests.json",
      "tsconfig.consumer-pin.json",
      "foundation.config.yaml",
      "docs.config.yaml",
      ".npmrc",
      ".nvmrc",
      ".node-version",
      ".tool-versions",
      ".oxlintrc.json",
      ".editorconfig",
      ".gitignore",
      ".gitattributes",
      "services/account-gateway/package.json",
      "services/account-gateway/tsconfig.json",
    ],
    prefixes: ["scripts/", "architecture/"],
    groups: GROUPS,
  },
  {
    id: "sdk",
    description: "SDK implementation, public contracts, package inputs, or consumer API",
    prefixes: ["packages/"],
    groups: GATEWAY,
  },
  {
    id: "gateway-service",
    description: "Gateway implementation or persistent schema used across its integrations",
    prefixes: ["services/account-gateway/src/", "services/account-gateway/migrations/"],
    groups: GATEWAY,
  },
  {
    id: "load-fixtures",
    description: "load fixture and provisioning inputs, including kernel load unit checks",
    prefixes: ["services/account-gateway/test/load/"],
    groups: ["package", "kernel", "fullstack"],
  },
  {
    id: "native-client-fixtures",
    description: "native client fixtures and evidence shared with load and consumer integration",
    prefixes: ["services/account-gateway/test/fixtures/native-cli/"],
    groups: GATEWAY,
  },
  {
    id: "rr-contract-fixtures",
    description: "joined Gateway/native/RR contract fixtures and compatibility readers",
    prefixes: ["services/account-gateway/test/fixtures/native-connections-joined/"],
    exact: ["services/account-gateway/test/native-connections-joined.ts"],
    groups: ["package", "native", "rr_compatibility"],
  },
  {
    id: "kernel-native-proof",
    description: "native custody and non-entry proofs used at the kernel boundary",
    exact: [
      "services/account-gateway/test/native-non-entry-joined.ts",
      "services/account-gateway/test/native-retained-custody-joined.ts",
    ],
    groups: ["package", "kernel", "native"],
  },
  {
    id: "native-fixtures",
    description: "native adapter and real client qualification fixtures",
    prefixes: [
      "services/account-gateway/test/fixtures/native-assembly/",
      "services/account-gateway/test/fixtures/native-claude-joined/",
      "services/account-gateway/test/fixtures/native-device-joined/",
      "services/account-gateway/test/fixtures/native-provider-joined/",
    ],
    exact: [
      "services/account-gateway/test/native-claude-joined.ts",
      "services/account-gateway/test/native-device-joined.ts",
      "services/account-gateway/test/native-provider-joined.ts",
      "services/account-gateway/test/native-runtime-assembly.test.ts",
    ],
    groups: ["package", "native", "rr_compatibility"],
  },
  {
    id: "kernel-tests",
    description: "kernel test inputs; package qualification also owns lint and formatting",
    prefixes: ["services/account-gateway/test/"],
    groups: ["package", "kernel"],
  },
  {
    id: "package-tests",
    description: "repository package, SDK, documentation, and integrity tests",
    prefixes: ["tests/"],
    groups: ["package"],
  },
  {
    id: "prose-navigation",
    description: "reviewed prose entry points and documentation navigation",
    exact: [
      "README.md",
      "docs/README.md",
      "docs/corpus/docs/README.md",
      "docs/corpus/docs/decisions/README.md",
      "docs/corpus/docs/explanation/README.md",
      "docs/corpus/docs/how-to/README.md",
      "docs/corpus/docs/reference/README.md",
      "docs/corpus/docs/tutorials/README.md",
    ],
    groups: ["package"],
  },
]);

function requireValue(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function assertSha(value, name) {
  requireValue(
    typeof value === "string" && SHA.test(value),
    `${name} must be a full lowercase commit SHA`,
  );
  return value;
}

function assertEvent(eventName) {
  requireValue(
    eventName === "pull_request" || eventName === "workflow_dispatch",
    `unsupported event: ${String(eventName)}`,
  );
}

function normalizePaths(paths) {
  requireValue(Array.isArray(paths), "changed paths must be an array");
  for (const path of paths) {
    requireValue(
      typeof path === "string" &&
        path.length > 0 &&
        !path.includes("\0") &&
        !path.startsWith("/") &&
        path.split("/").every((part) => part !== "" && part !== "." && part !== ".."),
      "changed paths must be complete repository-relative names",
    );
  }
  return [...new Set(paths)].toSorted();
}

export function classifyPaths(paths, context = {}) {
  const { event = "pull_request", bootstrap = false } =
    typeof context === "string" ? { event: context } : context;
  assertEvent(event);
  requireValue(typeof bootstrap === "boolean", "bootstrap must be a boolean");
  const changed = normalizePaths(paths);
  const selected = Object.fromEntries(GROUPS.map((group) => [group, false]));
  const reasons = Object.fromEntries(GROUPS.map((group) => [group, []]));
  const matched = new Map();
  const select = (groups, rule, path) => {
    if (!matched.has(rule)) {
      matched.set(rule, { count: 0, example: path });
    }
    matched.get(rule).count += 1;
    for (const group of groups) {
      selected[group] = true;
    }
  };
  if (bootstrap || event === "workflow_dispatch" || changed.length === 0) {
    const reason = bootstrap
      ? "bootstrap: full qualification before the selector has trusted-base authority"
      : event === "workflow_dispatch"
        ? "workflow_dispatch: explicitly requested full qualification"
        : "empty diff: no omission can be established; full qualification required";
    for (const group of GROUPS) {
      selected[group] = true;
      reasons[group].push(reason);
    }
    return { selected, reasons };
  }
  for (const path of changed) {
    if (path.split("/").includes("AGENTS.md") || path.startsWith("docs/.agents/")) {
      select(GROUPS, "agent-and-documentation-authority", path);
      continue;
    }
    const rule = INPUT_MAP.find(
      (input) =>
        input.exact?.includes(path) || input.prefixes?.some((prefix) => path.startsWith(prefix)),
    );
    select(rule?.groups ?? GROUPS, rule?.id ?? "unmapped-or-authoritative-input", path);
  }
  for (const [id, match] of matched) {
    const rule = INPUT_MAP.find((input) => input.id === id);
    const explanation = rule?.description ?? "uncertain or authoritative input; run every suite";
    for (const group of rule?.groups ?? GROUPS) {
      reasons[group].push(
        `${id}: ${explanation} (${match.count} paths; example ${JSON.stringify(match.example)})`,
      );
    }
  }
  for (const group of GROUPS) {
    if (!selected[group]) {
      reasons[group].push(
        `not affected: none of ${changed.length} changed paths selects ${group}; matched inputs: ${[...matched.keys()].join(", ")}`,
      );
    }
  }
  return { selected, reasons };
}

function git(repo, args, encoding = "utf8") {
  return execFileSync("git", ["-C", repo, ...args], {
    encoding,
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, GIT_NO_REPLACE_OBJECTS: "1", GIT_NO_LAZY_FETCH: "1" },
  });
}

function commit(repo, revision, name) {
  assertSha(revision, name);
  requireValue(
    git(repo, ["rev-parse", "--verify", `${revision}^{commit}`]).trim() === revision,
    `${name} does not identify the exact available commit`,
  );
  return revision;
}

function parseChanges(bytes) {
  const fields = new TextDecoder("utf-8", { fatal: true }).decode(bytes).split("\0");
  requireValue(fields.pop() === "", "git diff did not provide complete NUL-delimited output");
  requireValue(fields.length % 2 === 0, "git diff contains incomplete name-status pairs");
  const changes = [];
  for (let index = 0; index < fields.length; index += 2) {
    requireValue(/^[ADMT]$/.test(fields[index]), "unsupported or incomplete git change status");
    changes.push({ status: fields[index], path: fields[index + 1] });
  }
  normalizePaths(changes.map((change) => change.path));
  return changes;
}

export function selectRepository({
  repo,
  event,
  eventName,
  sourceRevision,
  bootstrap = false,
  githubSha,
}) {
  assertEvent(eventName);
  requireValue(typeof repo === "string" && isAbsolute(repo), "repo must be an absolute path");
  requireValue(
    event && typeof event === "object" && !Array.isArray(event),
    "event payload must be an object",
  );
  requireValue(typeof bootstrap === "boolean", "bootstrap must be a boolean");
  requireValue(
    git(repo, ["rev-parse", "--show-toplevel"]).trim() === resolve(repo),
    "repo must be the checkout root",
  );
  requireValue(
    git(repo, ["rev-parse", "--is-shallow-repository"]).trim() === "false",
    "complete non-shallow history is required",
  );
  const checkout = git(repo, ["rev-parse", "HEAD"]).trim();
  let base = null;
  let head;
  let mergeBase = null;
  let changes = [];
  if (eventName === "pull_request") {
    base = commit(repo, event.pull_request?.base?.sha, "event base");
    head = commit(repo, event.pull_request?.head?.sha, "event head");
    requireValue(
      sourceRevision === base,
      "selector source revision must equal the trusted PR base",
    );
    // A missing ancestor must fail rather than turn partial history into an omission.
    git(repo, ["rev-list", "--count", base, head]);
    const bases = git(repo, ["merge-base", "--all", base, head]).trim().split("\n");
    requireValue(bases.length === 1 && SHA.test(bases[0]), "one complete merge base is required");
    mergeBase = bases[0];
    changes = parseChanges(
      git(
        repo,
        [
          "diff",
          "--no-ext-diff",
          "--no-textconv",
          "--ignore-submodules=none",
          "--name-status",
          "-z",
          "--no-renames",
          mergeBase,
          head,
          "--",
        ],
        null,
      ),
    );
  } else {
    head = commit(repo, githubSha, "workflow_dispatch GITHUB_SHA");
    requireValue(
      sourceRevision === head,
      "manual selector source must equal the dispatched revision",
    );
    git(repo, ["rev-list", "--count", head]);
  }
  requireValue(checkout === head, "checkout HEAD must equal the exact event head");
  commit(repo, sourceRevision, "selector source revision");
  const baseEntry = git(repo, ["ls-tree", sourceRevision, "--", SELECTOR_PATH]).trim();
  const initialAdoption = baseEntry === "";
  let selectorSource = sourceRevision;
  if (initialAdoption) {
    requireValue(
      bootstrap,
      "trusted base has no selector; an explicit all-suites bootstrap is required",
    );
    selectorSource = head;
  }
  const sourceEntry = initialAdoption
    ? git(repo, ["ls-tree", selectorSource, "--", SELECTOR_PATH]).trim()
    : baseEntry;
  requireValue(
    sourceEntry.startsWith("100644 blob ") || sourceEntry.startsWith("100755 blob "),
    "selector source must be a regular tracked file",
  );
  const selectorBlob = git(repo, ["rev-parse", `${selectorSource}:${SELECTOR_PATH}`]).trim();
  requireValue(SHA.test(selectorBlob), "selector source blob is invalid");
  const trustedBytes = git(repo, ["show", `${selectorSource}:${SELECTOR_PATH}`], null);
  requireValue(
    trustedBytes.equals(sourceBytes()),
    "executed selector differs from the trusted source revision",
  );
  const paths = normalizePaths(changes.map((change) => change.path));
  return {
    schema: SCHEMA,
    status: "complete",
    event: eventName,
    provenance: {
      base,
      head,
      mergeBase,
      checkout,
      selectorSource,
      selectorPath: SELECTOR_PATH,
      selectorBlob,
      selectorSha256: digest(sourceBytes()),
      authority: initialAdoption ? "bootstrap-all" : "trusted-revision",
      bootstrap,
      complete: true,
      fullHistory: true,
      method: METHOD,
    },
    changes,
    paths,
    ...classifyPaths(paths, { event: eventName, bootstrap }),
  };
}

function validateRecord(selection, expected) {
  requireValue(
    selection?.schema === SCHEMA && selection.status === "complete",
    "classification is missing or incomplete",
  );
  assertEvent(selection.event);
  const proof = selection.provenance;
  requireValue(
    proof?.complete === true && proof.fullHistory === true && proof.method === METHOD,
    "complete local history provenance is required",
  );
  assertSha(proof.head, "provenance head");
  assertSha(proof.selectorSource, "selector source");
  requireValue(proof.checkout === proof.head, "qualified checkout is not the event head");
  requireValue(proof.selectorPath === SELECTOR_PATH, "unexpected selector source path");
  requireValue(typeof proof.bootstrap === "boolean", "bootstrap provenance is missing");
  requireValue(
    SHA256.test(proof.selectorSha256 ?? "") && proof.selectorSha256 === digest(sourceBytes()),
    "gate and classifier selector identities differ",
  );
  requireValue(
    SHA.test(proof.selectorBlob ?? "") && proof.selectorBlob === blobIdentity(sourceBytes()),
    "trusted selector blob identity is missing or differs from the executed source",
  );
  const initialAdoption = proof.authority === "bootstrap-all";
  requireValue(
    initialAdoption
      ? proof.bootstrap && proof.selectorSource === proof.head
      : proof.authority === "trusted-revision",
    "invalid selector authority",
  );
  if (selection.event === "pull_request") {
    assertSha(proof.base, "provenance base");
    assertSha(proof.mergeBase, "provenance merge base");
    requireValue(
      initialAdoption || proof.selectorSource === proof.base,
      "selector did not come from the trusted PR base",
    );
  } else {
    requireValue(
      proof.base === null && proof.mergeBase === null && proof.selectorSource === proof.head,
      "manual full-run provenance is invalid",
    );
  }
  const paths = normalizePaths(selection.paths);
  requireValue(
    JSON.stringify(paths) === JSON.stringify(selection.paths),
    "changed paths must be complete, unique, and sorted",
  );
  requireValue(Array.isArray(selection.changes), "complete name-status changes are missing");
  for (const change of selection.changes) {
    requireValue(/^[ADMT]$/.test(change?.status ?? ""), "change status is invalid");
  }
  requireValue(
    JSON.stringify(normalizePaths(selection.changes.map((change) => change.path))) ===
      JSON.stringify(paths),
    "changed-path and name-status evidence differ",
  );
  const calculated = classifyPaths(paths, { event: selection.event, bootstrap: proof.bootstrap });
  for (const key of ["selected", "reasons"]) {
    requireValue(
      selection[key] &&
        Object.keys(selection[key]).toSorted().join(",") === [...GROUPS].toSorted().join(","),
      `${key} must name every suite exactly once`,
    );
    for (const group of GROUPS) {
      requireValue(
        JSON.stringify(selection[key][group]) === JSON.stringify(calculated[key][group]),
        `${key} differs from trusted input classification for ${group}`,
      );
    }
  }
  if (expected) {
    requireValue(selection.event === expected.eventName, "selection belongs to another event type");
    if (selection.event === "pull_request") {
      requireValue(
        proof.base === expected.event?.pull_request?.base?.sha &&
          proof.head === expected.event?.pull_request?.head?.sha,
        "selection belongs to another PR base or head",
      );
    } else {
      requireValue(
        proof.head === assertSha(expected.githubSha, "expected GITHUB_SHA"),
        "selection belongs to another dispatched revision",
      );
    }
  }
}

export function validateGate(group, selection, result, classifierResult, expected) {
  try {
    requireValue(GROUPS.includes(group), "unknown suite group");
    requireValue(classifierResult === "success", "classifier job did not succeed");
    validateRecord(selection, expected);
    const selected = selection.selected[group];
    requireValue(
      result === (selected ? "success" : "skipped"),
      selected ? "selected suite did not succeed" : "unselected suite must report skipped",
    );
    return {
      ok: true,
      group,
      selected,
      disposition: selected ? "passed" : "not affected",
      reason: selection.reasons[group].join("; "),
    };
  } catch (error) {
    return { ok: false, group, disposition: "failed", reason: error.message };
  }
}

function argumentsFor(argv) {
  const options = {};
  const allowed = new Set([
    "repo",
    "event",
    "output",
    "source-revision",
    "bootstrap",
    "gate",
    "selection",
    "result",
    "classifier-result",
  ]);
  for (let index = 0; index < argv.length; index += 1) {
    const name = argv[index].startsWith("--") ? argv[index].slice(2) : "";
    requireValue(
      allowed.has(name) && !own(options, name),
      `unknown or duplicate argument: ${argv[index]}`,
    );
    if (name === "bootstrap") {
      options[name] = true;
    } else {
      const value = argv[++index];
      requireValue(
        typeof value === "string" && !value.startsWith("--"),
        `missing value for --${name}`,
      );
      options[name] = value;
    }
  }
  return options;
}

function readJson(path, name) {
  requireValue(typeof path === "string" && isAbsolute(path), `${name} must be an absolute path`);
  return JSON.parse(readFileSync(path, "utf8"));
}

function main() {
  let options;
  try {
    options = argumentsFor(process.argv.slice(2));
    const eventName = process.env.GITHUB_EVENT_NAME;
    if (options.gate) {
      const selection = readJson(options.selection, "selection");
      const event = readJson(options.event ?? process.env.GITHUB_EVENT_PATH, "event");
      const result = validateGate(
        options.gate,
        selection,
        options.result,
        options["classifier-result"],
        {
          eventName,
          event,
          githubSha: process.env.GITHUB_SHA,
        },
      );
      process.stdout.write(JSON.stringify(result) + "\n");
      if (!result.ok) {
        process.exitCode = 1;
      }
      return;
    }
    requireValue(
      typeof options.output === "string" && isAbsolute(options.output),
      "output must be an absolute path",
    );
    const selection = selectRepository({
      repo: options.repo,
      event: readJson(options.event, "event"),
      eventName,
      sourceRevision: options["source-revision"],
      bootstrap: options.bootstrap === true,
      githubSha: process.env.GITHUB_SHA,
    });
    writeFileSync(options.output, JSON.stringify(selection, null, 2) + "\n");
    process.stdout.write(JSON.stringify(selection.selected) + "\n");
  } catch (error) {
    const failure = {
      schema: SCHEMA,
      status: "error",
      event: process.env.GITHUB_EVENT_NAME ?? null,
      error: error.message,
    };
    if (options?.output && isAbsolute(options.output)) {
      writeFileSync(options.output, JSON.stringify(failure, null, 2) + "\n");
    }
    process.stderr.write(`CI classification/gate failed: ${error.message}\n`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main();
}
