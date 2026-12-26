import {
  assemblyFor,
  declareModule,
  defineContract,
  input,
  type CapabilitiesOf,
  type FactoryDependencies,
} from "@get-modular/assembly";
import type {
  ManagementConfig,
  ManagementClient,
} from "../packages/account-gateway/dist/http/index.js";
import {
  composeManagement,
  constructManagementClient,
  managementClient,
  managementConfig,
  managementDeclaration,
  type ClientCapabilities,
} from "../packages/account-gateway/dist/get-modular/index.js";

// RED if a revision mismatch, a role mixup, an undeclared slot or a missing await loses its type error.
const incompatible = defineContract<ManagementConfig>()({
  id: "account-gateway/management-config",
  revision: 2,
});
interface IncompatibleCapabilities extends CapabilitiesOf<typeof incompatible> {}
const wrongConfig = input<IncompatibleCapabilities>()(
  declareModule({
    moduleId: "test/config",
    implementationId: "test/config/input",
    owner: { authority: "test", path: ["config"] },
    provides: [incompatible.provide()],
    slots: [],
  }),
);
void assemblyFor<ClientCapabilities>().prepare({
  profileId: "test/wrong-revision",
  modules: [managementClient],
  roots: { client: managementClient },
  // @ts-expect-error revision 2 cannot be injected into the revision 1 client.
  inputs: { config: wrongConfig },
});
void composeManagement(assemblyFor<ClientCapabilities>());
const wrongDependencies: FactoryDependencies<ClientCapabilities, typeof managementDeclaration> = {
  config: { origin: "http://127.0.0.1:1", role: "management", token: "fixture" },
  // @ts-expect-error the factory receives only its declared config dependency.
  unknown: {},
};
void wrongDependencies;
// @ts-expect-error construction is asynchronous.
const notAwaited: ManagementClient = constructManagementClient({
  origin: "http://127.0.0.1:1",
  role: "management",
  token: "fixture",
});
void notAwaited;
void assemblyFor<ClientCapabilities>()
  .prepare({
    profileId: "test/input-role",
    modules: [managementClient],
    roots: { client: managementClient },
    inputs: { config: managementConfig },
  })
  .then((preparation) => {
    if (preparation.status !== "prepared") {
      return null;
    }
    return preparation.prepared.run({
      inputs: {
        config: {
          "account-gateway/management-config": {
            origin: "http://127.0.0.1:1",
            token: "fixture",
            // @ts-expect-error management config cannot borrow execution authority.
            role: "execution",
          },
        },
      },
    });
  });
