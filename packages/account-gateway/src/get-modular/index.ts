import { required } from "@get-modular/core";
import {
  assemblyFor,
  declareModule,
  defineContract,
  implement,
  input,
  type Assembly,
  type CapabilitiesOf,
} from "@get-modular/assembly";
import { createManagementClient, createExecutionClient, GatewayError } from "../http/index.js";
import type {
  ManagementConfig,
  ExecutionConfig,
  ManagementClient,
  ExecutionClient,
} from "../http/index.js";

export const ManagementConfigContract = defineContract<ManagementConfig>()({
  id: "account-gateway/management-config",
  revision: 1,
});
export const ExecutionConfigContract = defineContract<ExecutionConfig>()({
  id: "account-gateway/execution-config",
  revision: 1,
});
export const Management = defineContract<ManagementClient>()({
  id: "account-gateway/management",
  revision: 1,
});
export const Execution = defineContract<ExecutionClient>()({
  id: "account-gateway/execution",
  revision: 1,
});
export type ClientContracts =
  | typeof ManagementConfigContract
  | typeof ExecutionConfigContract
  | typeof Management
  | typeof Execution;
export interface ClientCapabilities extends CapabilitiesOf<ClientContracts> {}

const managementInputDeclaration = declareModule({
  moduleId: "account-gateway/management-host",
  implementationId: "account-gateway/management-host/static",
  owner: { authority: "account-gateway", path: ["gateway"] },
  slots: [],
  provides: [ManagementConfigContract.provide()],
});
const executionInputDeclaration = declareModule({
  moduleId: "account-gateway/execution-host",
  implementationId: "account-gateway/execution-host/static",
  owner: { authority: "account-gateway", path: ["gateway"] },
  slots: [],
  provides: [ExecutionConfigContract.provide()],
});
export const managementDeclaration = declareModule({
  moduleId: "account-gateway/management",
  implementationId: "account-gateway/management/http-v1",
  owner: { authority: "account-gateway", path: ["account-gateway"] },
  slots: [ManagementConfigContract.slot("config", required())],
  provides: [Management.provide()],
});
export const executionDeclaration = declareModule({
  moduleId: "account-gateway/execution",
  implementationId: "account-gateway/execution/http-v1",
  owner: { authority: "account-gateway", path: ["account-gateway"] },
  slots: [ExecutionConfigContract.slot("config", required())],
  provides: [Execution.provide()],
});
export const managementConfig = input<ClientCapabilities>()(managementInputDeclaration);
export const executionConfig = input<ClientCapabilities>()(executionInputDeclaration);
export const managementClient = implement<ClientCapabilities>()(
  managementDeclaration,
  async ({ config }) => {
    const client = createManagementClient(config);
    return { instance: client, capabilities: { "account-gateway/management": client } };
  },
);
export const executionClient = implement<ClientCapabilities>()(
  executionDeclaration,
  async ({ config }) => {
    const client = createExecutionClient(config);
    return { instance: client, capabilities: { "account-gateway/execution": client } };
  },
);

export function composeManagement(api: Assembly<ClientCapabilities>) {
  return api.prepare({
    profileId: "account-gateway/management-static",
    modules: [managementClient],
    roots: { client: managementClient },
    inputs: { config: managementConfig },
  });
}
export function composeExecution(api: Assembly<ClientCapabilities>) {
  return api.prepare({
    profileId: "account-gateway/execution-static",
    modules: [executionClient],
    roots: { client: executionClient },
    inputs: { config: executionConfig },
  });
}

// Preparation is inert and shared; every run receives its own borrowed credentials.
const managementPreparation = composeManagement(assemblyFor<ClientCapabilities>());
const executionPreparation = composeExecution(assemblyFor<ClientCapabilities>());
type Construction<Client> =
  | { readonly status: "succeeded"; readonly roots: { readonly client: Client } }
  | { readonly status: "failed" | "cancelled" };
function clientFrom<Client>(result: Construction<Client>): Client {
  if (result.status !== "succeeded") {
    throw new GatewayError("invalid_input", "not_dispatched");
  }
  return result.roots.client;
}
/** Host supplies credentials only to the run, never to declarations or preparation. */
export async function constructManagementClient(
  settings: ManagementConfig,
): Promise<ManagementClient> {
  const preparation = await managementPreparation;
  if (preparation.status !== "prepared") {
    throw new GatewayError("invalid_input", "not_dispatched");
  }
  return clientFrom(
    await preparation.prepared.run({
      inputs: { config: { "account-gateway/management-config": settings } },
    }),
  );
}
export async function constructExecutionClient(
  settings: ExecutionConfig,
): Promise<ExecutionClient> {
  const preparation = await executionPreparation;
  if (preparation.status !== "prepared") {
    throw new GatewayError("invalid_input", "not_dispatched");
  }
  return clientFrom(
    await preparation.prepared.run({
      inputs: { config: { "account-gateway/execution-config": settings } },
    }),
  );
}
