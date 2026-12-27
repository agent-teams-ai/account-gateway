#!/usr/bin/env node
// Gateway owns this six-location relationship. The reusable workflow ref is authority.
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const sha = /^[a-f0-9]{40}$/;
const repository = "agent-teams-ai/sub2api-standalone";
const comparisonBase = "330c3887febb011d9586375d94a905af90ce009e";
const qualification = ".github/workflows/native-client-qualification.yaml";
const lane = ".github/workflows/native-client-lane.yaml";
const load = ".github/workflows/fullstack-load.yaml";
const kernel = ".github/workflows/checkpoint-b-kernel.yaml";
const fixture = "services/account-gateway/test/load/build-native-fixture.ts";
export const nativeRevisionFiles = [qualification, lane, load, kernel, fixture] as const;
type Sources = Record<string, string>;
type Slot = { path: string; pattern: RegExp; name: string };
const slots: Slot[] = [
  {
    path: qualification,
    pattern: /^(\s*uses: )(\S+\/\.github\/workflows\/account-gateway-native\.yml@\S+)(\s*)$/gm,
    name: "workflow ref",
  },
  { path: qualification, pattern: /^(\s*source_revision: )(\S+)(\s*)$/gm, name: "source_revision" },
  { path: lane, pattern: /^(\s*NATIVE_COMMIT: )(\S+)(\s*)$/gm, name: "client NATIVE_COMMIT" },
  { path: load, pattern: /^(\s*NATIVE_COMMIT: )(\S+)(\s*)$/gm, name: "load NATIVE_COMMIT" },
  {
    path: kernel,
    pattern: /^(\s*GATEWAY_NON_ENTRY_NATIVE_REVISION: ")(.*)("\s*)$/gm,
    name: "kernel revision",
  },
  {
    path: fixture,
    pattern: /^(export const nativeSourceCommit = ")(.*)(";\s*)$/gm,
    name: "load receipt revision",
  },
];
function requireValue(condition: boolean, message: string): asserts condition {
  if (!condition) {
    throw new Error(`native-revision: ${message}`);
  }
}
function unique(source: string, pattern: RegExp, name: string): RegExpMatchArray {
  const matches = [...source.matchAll(pattern)];
  requireValue(matches.length === 1, `${name}: expected one location, found ${matches.length}`);
  return matches[0];
}
export function planNativeRevision(
  sources: Sources,
  target?: string,
): { revision: string; sources: Sources } {
  if (target !== undefined) {
    requireValue(sha.test(target), "write target must be a full lowercase commit SHA");
  }
  for (const path of nativeRevisionFiles) {
    requireValue(typeof sources[path] === "string", `missing ${path}`);
  }
  const values = slots.map((slot, index) => {
    const match = unique(sources[slot.path], slot.pattern, slot.name);
    let value = match[2];
    if (index === 0) {
      const prefix = `${repository}/.github/workflows/account-gateway-native.yml@`;
      requireValue(value.startsWith(prefix), `workflow ref must use ${repository}`);
      value = value.slice(prefix.length);
    }
    requireValue(sha.test(value), `${slot.name} must be a full lowercase commit SHA`);
    return value;
  });
  const base = unique(
    sources[qualification],
    /^(\s*base_revision: )(\S+)(\s*)$/gm,
    "comparison base",
  )[2];
  requireValue(base === comparisonBase, `comparison base must remain ${comparisonBase}`);
  for (const path of [lane, load, kernel]) {
    const clone = unique(
      sources[path],
      /^.*git clone[^\n]*https:\/\/github\.com\/([^\s]+)\.git[^\n]*\/(?:native-source|native)"[^\n]*$/gm,
      `${path} native checkout`,
    );
    requireValue(clone[1] === repository, `${path} checkout must use ${repository}`);
  }
  const revision = target ?? values[0];
  requireValue(base !== revision, "comparison base cannot equal current revision");
  if (target === undefined) {
    slots.forEach((slot, index) => {
      requireValue(
        values[index] === revision,
        `${slot.name} differs from workflow ref ${revision}`,
      );
    });
  }
  const result = { ...sources };
  slots.forEach((slot, index) => {
    result[slot.path] = result[slot.path].replace(
      slot.pattern,
      (_match, before: string, _value: string, after: string) =>
        `${before}${index === 0 ? `${repository}/.github/workflows/account-gateway-native.yml@` : ""}${revision}${after}`,
    );
  });
  return { revision, sources: result };
}
export function nativeRevision(
  root: string,
  target?: string,
): { revision: string; changed: string[] } {
  const original = Object.fromEntries(
    nativeRevisionFiles.map((path) => [path, readFileSync(resolve(root, path), "utf8")]),
  );
  // Parse every location and validate the complete proposed result before any write.
  const planned = planNativeRevision(original, target);
  planNativeRevision(planned.sources);
  const changed = nativeRevisionFiles.filter((path) => planned.sources[path] !== original[path]);
  if (target !== undefined) {
    for (const path of changed) {
      writeFileSync(resolve(root, path), planned.sources[path]);
    }
  }
  return { revision: planned.revision, changed };
}
if (import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const args = process.argv.slice(2);
    requireValue(
      (args.length === 1 && args[0] === "--check") || (args.length === 2 && args[0] === "--write"),
      "usage: node scripts/native-revision.ts --check | --write FULL_SHA",
    );
    process.stdout.write(
      `${JSON.stringify(nativeRevision(process.cwd(), args[0] === "--write" ? args[1] : undefined))}\n`,
    );
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : "native-revision: failed"}\n`);
    process.exitCode = 1;
  }
}
