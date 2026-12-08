// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

export {
  Musicos,
  type DeriveTargetReleaseIdParams,
  type MusicosOptions,
  type MusicosService,
  type OwnedReadError,
  type ReadError,
} from "./Musicos.ts";
export { musicos } from "./extension.ts";
export { MusicosDeploymentInvalid, MusicosTreasuryCapNotFound, MusicosWorkNotFound } from "./errors.ts";

export * from "./types.ts";
export * from "./transactions.ts";
export * from "./numeric.ts";
export * from "./derive.ts";

export {
  parseCompositionPublishedEvent,
  parseRecordingPublishedEvent,
  parseReleasePublishedEvent,
  parseReleaseRegistryCreatedEvent,
  type EventDecoder,
} from "./parsers.ts";
export { eventParsers } from "./events.ts";

export * from "./deployments.ts";

export * from "./packages.ts";

export {
  extractTypeParam,
  extractTypeParams2,
  getCompositionByShareType,
  getRecordingByShareType,
  getWorkAddressesByShareTypes,
  type WorkAddressesByShareType,
  type WorkShareTypes,
} from "./queries.ts";

export * as contracts from "./contracts.ts";

import type { Recipe } from "@unconfirmed/sui-effect";

/** @deprecated Use `Recipe` from `sui-effect`; every builder in `./transactions.ts` is already one. Kept for platform's `packages/platform/src/transactions.ts`. */
export type TxThunk = Recipe;
