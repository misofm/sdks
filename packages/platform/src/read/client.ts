// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { SuiGrpcClient } from "@mysten/sui/grpc";
import { SuiGraphQLClient } from "@mysten/sui/graphql";
import { Layer } from "effect";
import { Sui, SuiCore, SuiGraphQL, type NetworkMismatch, type TransportError } from "@unconfirmed/sui-effect";
import { miso, type MisoClient as MisoExtensionClient } from "../client.ts";
import { Miso, type MisoLayerError } from "../Miso.ts";
import { getMisoPlatformDeployment, type MisoPlatformDeployment } from "../deployments.ts";
import { misoConfig, networkFrom, type MisoConfig, type MisoConfigOverrides, type Network } from "./config.ts";

function definedOverrides<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as Partial<T>;
}

export interface MisoClient {
  config: MisoConfig;
  sui: SuiGrpcClient;
  graphql: SuiGraphQLClient;
  graphqlRaw: SuiGraphQLClient;
  client: SuiGrpcClient & { readonly miso: MisoExtensionClient };
  layer: Layer.Layer<Miso | Sui | SuiCore | SuiGraphQL, MisoLayerError | NetworkMismatch | TransportError>;
}

export interface CreateMisoClientOptions extends MisoConfigOverrides {
  network?: Network | string;
  config?: MisoConfig;
  deployment?: MisoPlatformDeployment;
  chainId?: string;
}

export function createMisoClient(options: CreateMisoClientOptions = {}): MisoClient {
  const { network, config: providedConfig, deployment: providedDeployment, chainId, ...overrides } = options;
  const requestedNetwork = networkFrom(network);
  const config = providedConfig
    ? { ...providedConfig, ...definedOverrides(overrides) }
    : misoConfig(requestedNetwork, overrides);
  if (network !== undefined && config.network !== requestedNetwork) {
    throw new Error(
      `@misofm/platform/read: provided config is for ${config.network}, not ${requestedNetwork}.`,
    );
  }
  const deployment = providedDeployment ?? getMisoPlatformDeployment(requestedNetwork);

  const sui = new SuiGrpcClient({ baseUrl: config.grpcUrl, network: config.network });
  const graphqlRaw = new SuiGraphQLClient({ url: config.graphqlUrl, network: config.network });

  const suiLayer = chainId !== undefined ? Sui.layerNoDepsWith({ chainId }) : Sui.layerNoDeps;
  const suiPlusCore = suiLayer.pipe(Layer.provideMerge(SuiCore.layerFromClient(sui)));
  const base = Layer.merge(suiPlusCore, SuiGraphQL.layer(graphqlRaw));
  const layer = Miso.layer(deployment).pipe(Layer.provideMerge(base));

  const client = sui.$extend(miso({ deployment, graphqlClient: graphqlRaw, chainId }));

  return {
    config,
    sui,
    graphql: graphqlRaw,
    graphqlRaw,
    client,
    layer,
  };
}
