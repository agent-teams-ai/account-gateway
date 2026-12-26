import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const fail = (code: string): never => {
  throw new Error(`cms.pin.${code}`);
};
const approved = {
  commit: "053f0577e363ffce7dfd0375d5aefe8824ab6ec5",
  sha256: "10ab5f59997da8163b24fdab534d73782ef3bfe0af6365f110f99ad1b8a2de4c",
  gitBlob: "8a0c128400f90a65dd7385b9e6153042414bb418",
};
function record(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return fail("invalid-record");
  }
  return value as Record<string, unknown>;
}
async function json(path: string): Promise<Record<string, unknown>> {
  return record(JSON.parse(await readFile(path, "utf8")) as unknown);
}

// Offline integrity of reviewed evidence only; this does not certify CMS adoption.
export async function checkConsumerPin(root: string): Promise<void> {
  const profile = await json(resolve(root, "architecture/consumer-module-adoption.json"));
  if (profile.status !== "pending") {
    fail("adoption-pending");
  }
  const pin = record(profile.standard);
  const review = await json(resolve(root, "architecture/evidence/cms-pin-review.json"));
  const reviewed = record(review.standard);
  for (const key of ["repository", "path", "anchor", "commit", "sha256", "gitBlob"]) {
    if (typeof pin[key] !== "string" || pin[key] !== reviewed[key]) {
      fail("review-mismatch");
    }
  }
  for (const [key, value] of Object.entries(approved)) {
    if (pin[key] !== value) {
      fail("unreviewed-identity");
    }
  }
  if (
    pin.repository !== "agent-teams-ai/get-modular" ||
    pin.path !== "docs/architecture/common-assembly.md" ||
    pin.anchor !== "consumer-module-standard" ||
    !/^[a-f0-9]{40}$/.test(String(pin.commit)) ||
    !/^[a-f0-9]{64}$/.test(String(pin.sha256)) ||
    !/^[a-f0-9]{40}$/.test(String(pin.gitBlob))
  ) {
    fail("invalid-identity");
  }
  const deltaPath = "architecture/evidence/cms-pin-delta.patch";
  if (review.fullDocumentDiffPath !== deltaPath) {
    fail("delta-path");
  }
  const delta = await readFile(resolve(root, deltaPath));
  if (createHash("sha256").update(delta).digest("hex") !== review.fullDocumentDiffSha256) {
    fail("delta-drift");
  }
  const bytes = await readFile(resolve(root, "architecture/evidence/common-assembly.md"));
  if (createHash("sha256").update(bytes).digest("hex") !== pin.sha256) {
    fail("document-drift");
  }
  const blob = createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
  if (blob !== pin.gitBlob) {
    fail("blob-drift");
  }
}
