// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import type { ClientWithCoreApi, SuiClientRegistration } from "@mysten/sui/client";
import type { SuiGraphQLClient } from "@mysten/sui/graphql";
import { Effect, Layer } from "effect";
import { Sui, SuiGraphQL } from "@unconfirmed/sui-effect";
import { SuiExtension, type ExtensionFace, type PromiseFace } from "@unconfirmed/sui-effect/extension";
import { getMisoPlatformDeployment, type MisoPlatformDeployment } from "./deployments.ts";
import { Miso, type MisoService } from "./Miso.ts";
import { MisoPlatformDeploymentInvalidError } from "./errors.ts";

export { MisoChainIdentifierMismatchError, MisoNetworkMismatchError, MisoPlatformDeploymentInvalidError } from "./errors.ts";

export type MisoClient = PromiseFace<MisoService> & ExtensionFace;

export interface MisoOptions<Name extends string = "miso"> {
  readonly name?: Name;
  readonly deployment?: MisoPlatformDeployment;
  readonly chainId?: string;
  readonly graphqlClient?: SuiGraphQLClient;
}

export const miso = <const Name extends string = "miso">(
  options: MisoOptions<Name> = {},
): SuiClientRegistration<ClientWithCoreApi, Name, PromiseFace<MisoService> & ExtensionFace> => {
  const chainId = options.chainId ?? options.deployment?.chainIdentifier;
  return SuiExtension.fromService(Miso, {
    name: (options.name ?? "miso") as Name,
    layer: Layer.unwrap(
      Effect.gen(function* () {
        const sui = yield* Sui;
        if (options.deployment) return Miso.layer(options.deployment);
        const deployment = yield* Effect.try({
          try: () => getMisoPlatformDeployment(sui.network),
          catch: (cause) => new MisoPlatformDeploymentInvalidError({ message: cause instanceof Error ? cause.message : String(cause) }),
        });
        return Miso.layer(deployment);
      }),
    ).pipe(Layer.provide(options.graphqlClient ? SuiGraphQL.layer(options.graphqlClient) : SuiGraphQL.layerUnavailable)),
    ...(chainId === undefined ? {} : { sui: { chainId } }),
    warm: { chainId },
  });
};
