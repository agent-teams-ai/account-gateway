import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  GROUPS,
  SCHEMA,
  SELECTOR_PATH,
  classifyPaths,
  selectRepository,
  validateGate,
} from "../scripts/ci-select.mjs";

const selectorFile = fileURLToPath(new URL("../scripts/ci-select.mjs", import.meta.url));
const selectorBytes = readFileSync(selectorFile);
const gateway = ["package", "kernel", "fullstack", "native", "rr_compatibility"];
const eventFor = (base, head) => ({
  pull_request: { number: 7, base: { sha: base }, head: { sha: head } },
});
const flags = (selected) =>
  Object.fromEntries(GROUPS.map((group) => [group, selected.includes(group)]));
const env = {
  ...process.env,
  GIT_AUTHOR_NAME: "CI selector fixture",
  GIT_AUTHOR_EMAIL: "ci-selector@example.invalid",
  GIT_COMMITTER_NAME: "CI selector fixture",
  GIT_COMMITTER_EMAIL: "ci-selector@example.invalid",
};

function fixture(t, { withSelector = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), "gateway-ci-selection-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = join(root, "repo");
  mkdirSync(repo);
  const git = (...args) =>
    execFileSync("git", ["-C", repo, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env,
    }).trim();
  git("init", "--quiet", "--initial-branch=main");
  const write = (path, value = "fixture\n") => {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), value);
  };
  const commit = () => {
    git("add", "--all");
    git("-c", "commit.gpgsign=false", "commit", "--quiet", "--no-verify", "-m", "fixture");
    return git("rev-parse", "HEAD");
  };
  if (withSelector) {
    write(SELECTOR_PATH, selectorBytes);
  }
  write("docs/README.md", "# Documentation\n");
  write("packages/account-gateway/src/index.ts", "export const value = 1;\n");
  write("services/account-gateway/src/service.ts", "export const service = 1;\n");
  const base = commit();
  const select = (head, event = eventFor(base, head), options = {}) =>
    selectRepository({
      repo,
      event,
      eventName: "pull_request",
      sourceRevision: base,
      ...options,
    });
  return { root, repo, base, git, write, commit, select };
}

function invoke(f, script, event, extra = [], eventName = "pull_request") {
  const eventFile = join(f.root, "event.json");
  const output = join(f.root, "selection.json");
  writeFileSync(eventFile, JSON.stringify(event));
  const result = spawnSync(
    process.execPath,
    [
      script,
      "--repo",
      f.repo,
      "--event",
      eventFile,
      "--output",
      output,
      "--source-revision",
      f.base,
      ...extra,
    ],
    {
      cwd: f.root,
      encoding: "utf8",
      env: { ...env, GITHUB_EVENT_NAME: eventName, GITHUB_EVENT_PATH: eventFile },
    },
  );
  return {
    ...result,
    output,
    eventFile,
    receipt: existsSync(output) ? JSON.parse(readFileSync(output, "utf8")) : null,
  };
}

for (const [name, paths, groups] of [
  [
    "SDK implementation and contracts",
    ["packages/account-gateway/src/contracts/index.ts"],
    gateway,
  ],
  ["service implementation", ["services/account-gateway/src/service.ts"], gateway],
  ["persistent migrations", ["services/account-gateway/migrations/015.sql"], gateway],
  [
    "load fixtures",
    ["services/account-gateway/test/load/provision.ts"],
    ["package", "kernel", "fullstack"],
  ],
  ["kernel tests", ["services/account-gateway/test/postgres.test.ts"], ["package", "kernel"]],
  ["package tests", ["tests/client.test.mjs"], ["package"]],
  [
    "RR contract fixtures",
    ["services/account-gateway/test/fixtures/native-connections-joined/rollback-reader.ts"],
    ["package", "native", "rr_compatibility"],
  ],
  [
    "native provider fixture used by RR",
    ["services/account-gateway/test/fixtures/native-provider-joined/main.go"],
    ["package", "native", "rr_compatibility"],
  ],
  [
    "native device harness used by RR",
    ["services/account-gateway/test/native-device-joined.ts"],
    ["package", "native", "rr_compatibility"],
  ],
  ["native CLI pins", ["services/account-gateway/test/fixtures/native-cli/pins.json"], gateway],
  ["reviewed prose navigation", ["README.md", "docs/README.md"], ["package"]],
  ["selector changes", [SELECTOR_PATH], GROUPS],
  ["selector tests", ["tests/ci-selection.test.mjs"], GROUPS],
  [
    "workflows and integration pins",
    [".github/workflows/native-client-qualification.yaml"],
    GROUPS,
  ],
  ["shared lockfile", ["pnpm-lock.yaml"], GROUPS],
  ["root manifest", ["package.json"], GROUPS],
  ["toolchain", ["toolchain.config.json"], GROUPS],
  ["agent instructions", ["docs/corpus/AGENTS.md"], GROUPS],
  ["documentation contract authority", ["docs/reference/native-account-contracts.md"], GROUPS],
  ["architecture authority", ["architecture/foundation/source-dependencies.yaml"], GROUPS],
  ["unmapped input", ["new-component/innocent.md"], GROUPS],
  ["known prose plus unknown input", ["docs/README.md", "unmapped.txt"], GROUPS],
]) {
  test(`input map selects ${name}`, () => {
    const selection = classifyPaths(paths);
    assert.deepEqual(selection.selected, flags(groups));
    for (const group of GROUPS) {
      assert.ok(selection.reasons[group].length > 0);
      if (!selection.selected[group]) {
        assert.match(selection.reasons[group][0], /^not affected:/);
      }
    }
  });
}

test("manual, bootstrap, and empty diffs always require every suite", () => {
  assert.deepEqual(classifyPaths([], { event: "workflow_dispatch" }).selected, flags(GROUPS));
  assert.deepEqual(classifyPaths(["docs/README.md"], { bootstrap: true }).selected, flags(GROUPS));
  assert.deepEqual(classifyPaths([]).selected, flags(GROUPS));
});

test("unsupported events and incomplete path inputs cannot authorize omissions", () => {
  assert.throws(
    () => classifyPaths(["docs/README.md"], { event: "merge_group" }),
    /unsupported event/,
  );
  for (const paths of [undefined, [""], ["../README.md"], ["/README.md"], ["docs\0README.md"]]) {
    assert.throws(() => classifyPaths(paths));
  }
});

test("PR selection inspects all candidate commits rather than only the final docs commit", (t) => {
  const f = fixture(t);
  f.write("packages/account-gateway/src/index.ts", "export const value = 2;\n");
  f.commit();
  f.write("docs/README.md", "# Documentation\nAdditional navigation.\n");
  const head = f.commit();
  const receipt = f.select(head);
  assert.equal(receipt.schema, SCHEMA);
  assert.equal(receipt.event, "pull_request");
  assert.deepEqual(receipt.paths, ["docs/README.md", "packages/account-gateway/src/index.ts"]);
  assert.deepEqual(receipt.selected, flags(gateway));
  assert.equal(receipt.provenance.base, f.base);
  assert.equal(receipt.provenance.head, head);
  assert.equal(receipt.provenance.mergeBase, f.base);
  assert.equal(receipt.provenance.checkout, head);
  assert.equal(receipt.provenance.selectorSource, f.base);
  assert.equal(
    receipt.provenance.selectorSha256,
    createHash("sha256").update(selectorBytes).digest("hex"),
  );
  assert.equal(receipt.provenance.selectorBlob, f.git("rev-parse", `${f.base}:${SELECTOR_PATH}`));
});

test("an advanced base uses the actual merge base without attributing base-only changes to the PR", (t) => {
  const f = fixture(t);
  f.git("checkout", "--quiet", "-b", "candidate");
  f.write("docs/README.md", "# Candidate navigation\n");
  const head = f.commit();
  f.git("checkout", "--quiet", "main");
  f.write("services/account-gateway/src/service.ts", "export const service = 2;\n");
  const base = f.commit();
  f.git("checkout", "--quiet", "candidate");
  const receipt = f.select(head, eventFor(base, head), { sourceRevision: base });
  assert.equal(receipt.provenance.base, base);
  assert.equal(receipt.provenance.mergeBase, f.base);
  assert.deepEqual(receipt.paths, ["docs/README.md"]);
  assert.deepEqual(receipt.selected, flags(["package"]));
});

test("renames include both old and new inputs and deleted SDK inputs remain affected", (t) => {
  const f = fixture(t);
  f.git("mv", "packages/account-gateway/src/index.ts", "docs/moved.md");
  const receipt = f.select(f.commit());
  assert.deepEqual(receipt.changes, [
    { status: "A", path: "docs/moved.md" },
    { status: "D", path: "packages/account-gateway/src/index.ts" },
  ]);
  assert.equal(receipt.selected.kernel, true);
  assert.equal(receipt.selected.rr_compatibility, true);
});

test("a prose-to-SDK rename selects its destination even when the origin was package-only", (t) => {
  const f = fixture(t);
  f.git("mv", "docs/README.md", "packages/account-gateway/src/moved.ts");
  const receipt = f.select(f.commit());
  assert.deepEqual(receipt.selected, flags(gateway));
  assert.equal(receipt.changes.length, 2);
});

test("a deleted source is included even when the final commit only changes navigation", (t) => {
  const f = fixture(t);
  f.git("rm", "--quiet", "packages/account-gateway/src/index.ts");
  f.commit();
  f.write("docs/README.md", "# Navigation\n");
  const receipt = f.select(f.commit());
  assert.ok(
    receipt.changes.some(
      (change) => change.status === "D" && change.path === "packages/account-gateway/src/index.ts",
    ),
  );
  assert.deepEqual(receipt.selected, flags(gateway));
});

test("NUL-delimited diff preserves filenames containing tabs and newlines", (t) => {
  const f = fixture(t);
  const path = "tests/name\twith\nseparators.test.mjs";
  f.write(path);
  const receipt = f.select(f.commit());
  assert.deepEqual(receipt.paths, [path]);
  assert.deepEqual(receipt.selected, flags(["package"]));
});

test("local diff includes more than 3000 files and the final affected path", (t) => {
  const f = fixture(t);
  for (let index = 0; index < 3005; index += 1) {
    f.write(`tests/many-${String(index).padStart(4, "0")}.test.mjs`);
  }
  f.write("zz-new-boundary/critical-input.json");
  const receipt = f.select(f.commit());
  assert.equal(receipt.paths.length, 3006);
  assert.equal(receipt.paths.at(-1), "zz-new-boundary/critical-input.json");
  assert.deepEqual(receipt.selected, flags(GROUPS));
});

test("a valid empty PR diff cannot mark expensive suites unaffected", (t) => {
  const f = fixture(t);
  const receipt = f.select(f.base);
  assert.deepEqual(receipt.paths, []);
  assert.deepEqual(receipt.selected, flags(GROUPS));
});

test("missing base, malformed hashes, wrong checkout, and wrong selector authority fail classification", (t) => {
  const f = fixture(t);
  f.write("docs/README.md", "# Navigation\n");
  const head = f.commit();
  assert.throws(() => f.select(head, eventFor("0".repeat(40), head)));
  assert.throws(
    () => f.select(head, eventFor(f.base.slice(0, 12), head)),
    /full lowercase commit SHA/,
  );
  assert.throws(
    () => f.select(head, eventFor(f.base, "not-a-commit")),
    /full lowercase commit SHA/,
  );
  assert.throws(() => f.select(head, eventFor(f.base, f.base)), /checkout HEAD/);
  assert.throws(() => f.select(head, undefined, { sourceRevision: head }), /trusted PR base/);
});

test("shallow history fails classification even when a docs-only omission looks possible", (t) => {
  const f = fixture(t);
  f.write("docs/README.md", "# Navigation\n");
  const head = f.commit();
  const shallow = join(f.root, "shallow");
  execFileSync("git", ["clone", "--quiet", "--depth=1", pathToFileURL(f.repo).href, shallow], {
    env,
  });
  assert.throws(() => f.select(head, undefined, { repo: shallow }), /non-shallow history/);
});

test("missing ancestry in a non-shallow repository cannot produce not-affected evidence", (t) => {
  const f = fixture(t);
  f.write("docs/README.md", "# First navigation\n");
  const middle = f.commit();
  f.write("docs/README.md", "# Second navigation\n");
  const head = f.commit();
  const object = join(f.repo, ".git", "objects", middle.slice(0, 2), middle.slice(2));
  assert.equal(existsSync(object), true);
  rmSync(object);
  assert.throws(() => f.select(head));
});

test("executed selector bytes must equal the declared trusted-base script", (t) => {
  const f = fixture(t);
  f.write(SELECTOR_PATH, "export const tampered = true;\n");
  const differentSource = f.commit();
  f.write("docs/README.md", "# Navigation\n");
  const head = f.commit();
  assert.throws(
    () => f.select(head, eventFor(differentSource, head), { sourceRevision: differentSource }),
    /executed selector differs/,
  );
});

test("the actual base-extracted CLI cannot be replaced by a candidate selector that skips checks", (t) => {
  const f = fixture(t);
  const marker = join(f.root, "candidate-ran");
  f.write(
    SELECTOR_PATH,
    `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(marker)}, "candidate executed");\nprocess.stdout.write("all skipped\\n");\n`,
  );
  f.write("services/account-gateway/src/service.ts", "export const service = 2;\n");
  const head = f.commit();
  const trustedScript = join(f.root, "trusted-selector.mjs");
  writeFileSync(
    trustedScript,
    execFileSync("git", ["-C", f.repo, "show", `${f.base}:${SELECTOR_PATH}`]),
  );
  const result = invoke(f, trustedScript, eventFor(f.base, head));
  assert.equal(result.status, 0, result.stderr);
  assert.equal(existsSync(marker), false);
  assert.deepEqual(result.receipt.selected, flags(GROUPS));
  assert.equal(result.receipt.provenance.selectorSource, f.base);
  assert.equal(result.receipt.provenance.authority, "trusted-revision");
  assert.ok(result.receipt.paths.includes(SELECTOR_PATH));
  // Exercise the imported gate from the exact same base-extracted source too.
  const gate = spawnSync(
    process.execPath,
    [
      trustedScript,
      "--gate",
      "kernel",
      "--selection",
      result.output,
      "--result",
      "skipped",
      "--classifier-result",
      "success",
    ],
    {
      encoding: "utf8",
      env: { ...env, GITHUB_EVENT_NAME: "pull_request", GITHUB_EVENT_PATH: result.eventFile },
    },
  );
  assert.equal(gate.status, 1);
  assert.match(JSON.parse(gate.stdout).reason, /selected suite did not succeed/);
});

test("first adoption requires explicit bootstrap and bootstrap cannot omit any group", (t) => {
  const f = fixture(t, { withSelector: false });
  f.write(SELECTOR_PATH, selectorBytes);
  f.write("docs/README.md", "# Navigation\n");
  const head = f.commit();
  assert.throws(() => f.select(head), /explicit all-suites bootstrap/);
  const receipt = f.select(head, undefined, { bootstrap: true });
  assert.deepEqual(receipt.selected, flags(GROUPS));
  assert.equal(receipt.provenance.selectorBlob, f.git("rev-parse", `${head}:${SELECTOR_PATH}`));
  assert.equal(receipt.provenance.selectorSource, head);
  assert.equal(receipt.provenance.authority, "bootstrap-all");
  for (const group of GROUPS) {
    assert.equal(validateGate(group, receipt, "skipped", "success").ok, false);
  }
  assert.equal(validateGate("kernel", receipt, "success", "success").ok, true);
  const changed = structuredClone(receipt);
  changed.selected.kernel = false;
  assert.equal(validateGate("kernel", changed, "skipped", "success").ok, false);
  const result = invoke(f, join(f.repo, SELECTOR_PATH), eventFor(f.base, head), ["--bootstrap"]);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.receipt.selected, flags(GROUPS));
});

test("manual repository selection binds the dispatched SHA and selects all groups", (t) => {
  const f = fixture(t);
  const receipt = selectRepository({
    repo: f.repo,
    event: { inputs: {} },
    eventName: "workflow_dispatch",
    sourceRevision: f.base,
    githubSha: f.base,
  });
  assert.deepEqual(receipt.selected, flags(GROUPS));
  assert.equal(receipt.provenance.base, null);
  assert.equal(receipt.provenance.mergeBase, null);
  assert.equal(
    validateGate("rr_frontend", receipt, "success", "success", {
      eventName: "workflow_dispatch",
      githubSha: f.base,
    }).ok,
    true,
  );
  assert.equal(validateGate("kernel", receipt, "skipped", "success").ok, false);
  assert.throws(
    () =>
      selectRepository({
        repo: f.repo,
        event: {},
        eventName: "workflow_dispatch",
        sourceRevision: f.base,
      }),
    /GITHUB_SHA/,
  );
  const eventFile = join(f.root, "manual-event.json");
  const output = join(f.root, "manual-selection.json");
  writeFileSync(eventFile, JSON.stringify({ inputs: {} }));
  const actual = spawnSync(
    process.execPath,
    [
      selectorFile,
      "--repo",
      f.repo,
      "--event",
      eventFile,
      "--output",
      output,
      "--source-revision",
      f.base,
    ],
    {
      encoding: "utf8",
      env: { ...env, GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_SHA: f.base },
    },
  );
  assert.equal(actual.status, 0, actual.stderr);
  assert.deepEqual(JSON.parse(readFileSync(output, "utf8")).selected, flags(GROUPS));
});

test("required gate accepts success for selected suites and explicit not-affected skips only", (t) => {
  const f = fixture(t);
  f.write("docs/README.md", "# Navigation\n");
  const head = f.commit();
  const receipt = f.select(head);
  const selected = validateGate("package", receipt, "success", "success");
  assert.equal(selected.ok, true);
  assert.equal(selected.disposition, "passed");
  const omitted = validateGate("kernel", receipt, "skipped", "success");
  assert.equal(omitted.ok, true);
  assert.equal(omitted.disposition, "not affected");
  assert.match(omitted.reason, /not affected/);
  for (const result of ["failure", "cancelled", "skipped", "", undefined]) {
    assert.equal(validateGate("package", receipt, result, "success").ok, false, String(result));
  }
  for (const result of ["failure", "cancelled", "success", "", undefined]) {
    assert.equal(validateGate("kernel", receipt, result, "success").ok, false, String(result));
  }
  for (const result of ["failure", "cancelled", "skipped", "", undefined]) {
    assert.equal(validateGate("kernel", receipt, "skipped", result).ok, false, String(result));
  }
});

test("required gate rejects missing, partial, forged, or other-event classification receipts", (t) => {
  const f = fixture(t);
  f.write("docs/README.md", "# Navigation\n");
  const head = f.commit();
  const receipt = f.select(head);
  for (const invalid of [undefined, {}, { ...receipt, status: "error" }]) {
    assert.equal(validateGate("kernel", invalid, "skipped", "success").ok, false);
  }
  const mutations = [
    (value) => {
      value.provenance.complete = false;
    },
    (value) => {
      value.provenance.fullHistory = false;
    },
    (value) => {
      value.provenance.selectorSource = head;
    },
    (value) => {
      value.provenance.selectorSha256 = "0".repeat(64);
    },
    (value) => {
      value.provenance.selectorBlob = null;
    },
    (value) => {
      value.provenance.selectorBlob = "0".repeat(40);
    },
    (value) => {
      value.provenance.mergeBase = "short";
    },
    (value) => {
      delete value.provenance;
    },
    (value) => {
      delete value.selected.kernel;
    },
    (value) => {
      value.selected.package = false;
    },
    (value) => {
      value.selected.kernel = "false";
    },
    (value) => {
      value.reasons.kernel = [];
    },
    (value) => {
      value.changes = [];
    },
    (value) => {
      value.paths = [];
    },
    (value) => {
      value.event = "push";
    },
  ];
  for (const mutate of mutations) {
    const changed = structuredClone(receipt);
    mutate(changed);
    assert.equal(validateGate("kernel", changed, "skipped", "success").ok, false);
  }
  assert.equal(
    validateGate("kernel", receipt, "skipped", "success", {
      eventName: "pull_request",
      event: eventFor(f.base, "0".repeat(40)),
    }).ok,
    false,
  );
  assert.equal(
    validateGate("kernel", receipt, "skipped", "success", {
      eventName: "workflow_dispatch",
      event: {},
      githubSha: head,
    }).ok,
    false,
  );
  assert.equal(validateGate("unknown", receipt, "skipped", "success").ok, false);
});

test("CLI emits an auditable failure record instead of successful omission on unsupported events", (t) => {
  const f = fixture(t);
  const result = invoke(f, selectorFile, {}, [], "push");
  assert.equal(result.status, 1);
  assert.equal(result.receipt.status, "error");
  assert.match(result.receipt.error, /unsupported event/);
  assert.equal(validateGate("kernel", result.receipt, "skipped", "success").ok, false);
});

test("CLI gate binds current event and fails when a selected suite is unexpectedly skipped", (t) => {
  const f = fixture(t);
  f.write("docs/README.md", "# Navigation\n");
  const head = f.commit();
  const result = invoke(f, selectorFile, eventFor(f.base, head));
  assert.equal(result.status, 0, result.stderr);
  const runGate = (group, actual, classifier = "success") =>
    spawnSync(
      process.execPath,
      [
        selectorFile,
        "--gate",
        group,
        "--selection",
        result.output,
        "--result",
        actual,
        "--classifier-result",
        classifier,
      ],
      {
        encoding: "utf8",
        env: { ...env, GITHUB_EVENT_NAME: "pull_request", GITHUB_EVENT_PATH: result.eventFile },
      },
    );
  assert.equal(runGate("kernel", "skipped").status, 0);
  assert.equal(runGate("package", "success").status, 0);
  assert.equal(runGate("package", "skipped").status, 1);
  assert.equal(runGate("kernel", "skipped", "failure").status, 1);
  writeFileSync(result.eventFile, JSON.stringify(eventFor(f.base, "0".repeat(40))));
  assert.equal(runGate("kernel", "skipped").status, 1);
});
