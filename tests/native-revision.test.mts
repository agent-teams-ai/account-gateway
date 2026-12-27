import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  nativeRevision,
  nativeRevisionFiles,
  planNativeRevision,
} from "../scripts/native-revision.ts";

const sources = Object.fromEntries(
  nativeRevisionFiles.map((path) => [path, readFileSync(path, "utf8")]),
);
const revision = /account-gateway-native\.yml@([a-f0-9]{40})/.exec(
  sources[nativeRevisionFiles[0]],
)![1];
const next = "a".repeat(40);
// A stale/missing/ambiguous pin or wrong source must fail before any update is written.
const locations = [
  [nativeRevisionFiles[0], `account-gateway-native.yml@${revision}`],
  [nativeRevisionFiles[0], `source_revision: ${revision}`],
  [nativeRevisionFiles[1], `NATIVE_COMMIT: ${revision}`],
  [nativeRevisionFiles[2], `NATIVE_COMMIT: ${revision}`],
  [nativeRevisionFiles[3], `GATEWAY_NON_ENTRY_NATIVE_REVISION: "${revision}"`],
  [nativeRevisionFiles[4], `nativeSourceCommit = "${revision}"`],
] as const;
function mutate(path: string, before: string, after: string) {
  assert.ok(sources[path].includes(before));
  return { ...sources, [path]: sources[path].replace(before, after) };
}
for (const [path, text] of locations) {
  void test(`reject drift and non-SHA in ${text.split(revision)[0]}`, () => {
    assert.throws(
      () => planNativeRevision(mutate(path, text, text.replace(revision, next))),
      /differs/,
    );
    assert.throws(
      () => planNativeRevision(mutate(path, text, text.replace(revision, "main"))),
      /full lowercase commit SHA/,
    );
  });
}
for (const [path, text] of locations) {
  void test(`reject missing and ambiguous ${text.split(revision)[0]}`, () => {
    const line = sources[path].split("\n").find((candidate) => candidate.includes(text))!;
    assert.throws(() => planNativeRevision(mutate(path, line, ""), next), /expected one location/);
    assert.throws(
      () => planNativeRevision(mutate(path, line, `${line}\n${line}`), next),
      /expected one location/,
    );
  });
}
void test("reject retired repository at the workflow and each native checkout", () => {
  for (const path of nativeRevisionFiles.slice(0, 4)) {
    const changed = {
      ...sources,
      [path]: sources[path].replaceAll(
        "agent-teams-ai/sub2api-standalone",
        "agent-teams-ai/sub2api",
      ),
    };
    assert.throws(() => planNativeRevision(changed), /must use agent-teams-ai\/sub2api-standalone/);
  }
});
void test("preserve independent historical declaration comparison", () => {
  const path = nativeRevisionFiles[0];
  assert.throws(
    () => planNativeRevision(mutate(path, "330c3887febb011d9586375d94a905af90ce009e", revision)),
    /comparison base must remain/,
  );
  assert.throws(
    () => planNativeRevision(sources, "330c3887febb011d9586375d94a905af90ce009e"),
    /comparison base cannot equal/,
  );
});
void test("one input updates all six pins, preserves historical base, and repeats without writes", (t) => {
  const root = mkdtempSync(join(tmpdir(), "gateway-native-revision-TEST-"));
  t.after(() => {
    rmSync(root, { recursive: true, force: true });
  });
  for (const [path, bytes] of Object.entries(sources)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), bytes);
  }
  const result = nativeRevision(root, next);
  assert.equal(result.revision, next);
  assert.equal(result.changed.length, 5);
  const updated = Object.fromEntries(
    nativeRevisionFiles.map((path) => [path, readFileSync(join(root, path), "utf8")]),
  );
  for (const [path, text] of locations) {
    assert.ok(updated[path].includes(text.replace(revision, next)));
  }
  assert.ok(
    updated[nativeRevisionFiles[0]].includes(
      "base_revision: 330c3887febb011d9586375d94a905af90ce009e",
    ),
  );
  assert.deepEqual(nativeRevision(root, next).changed, []);
  assert.equal(nativeRevision(root).revision, next);
  const broken = nativeRevisionFiles.at(-1)!;
  writeFileSync(join(root, broken), updated[broken].replace(next, "main"));
  assert.throws(() => nativeRevision(root, "b".repeat(40)), /full lowercase commit SHA/);
  for (const path of nativeRevisionFiles.slice(0, -1)) {
    assert.equal(readFileSync(join(root, path), "utf8"), updated[path]);
  }
});
