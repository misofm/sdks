// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { Context, Layer } from "effect";
import type { ClientWithCoreApi } from "@mysten/sui/client";
import type { SuiGraphQLClient } from "@mysten/sui/graphql";

/**
 * The unified Core API client (gRPC / JSON-RPC / GraphQL transports all satisfy it).
 *
 * @deprecated `@misofm/effect` is superseded by sui-effect. Use `Sui` over `SuiCore` instead — provide
 * `Sui.layerNoDeps.pipe(Layer.provideMerge(SuiCore.layerFromClient(client)))` — see the migration table in
 * this package's README.
 */
export class SuiClient extends Context.Service<SuiClient, ClientWithCoreApi>()("@misofm/effect/SuiClient") {
  static layer(client: ClientWithCoreApi): Layer.Layer<SuiClient> {
    return Layer.succeed(SuiClient, client);
  }
}

/**
 * The optional GraphQL client, required only by type-discovery reads.
 *
 * @deprecated `@misofm/effect` is superseded by sui-effect; use its `SuiGraphQL` service tag (one shared tag across packages). Until then this stays a
 * platform-owned concern — see the migration table in this package's README.
 */
export class SuiGraphQL extends Context.Service<SuiGraphQL, SuiGraphQLClient>()("@misofm/effect/SuiGraphQL") {
  static layer(client: SuiGraphQLClient): Layer.Layer<SuiGraphQL> {
    return Layer.succeed(SuiGraphQL, client);
  }
}
