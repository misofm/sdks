// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { MASTER_PLAYLIST, quiltItemUrl } from "@misofm/streaming";
import { walrusAggregatorUrl, type WalrusNetwork } from "./walrus.ts";

export * from "@misofm/streaming";

export function streamUrl(network: WalrusNetwork, quiltId: string): string {
  return quiltItemUrl(walrusAggregatorUrl(network), quiltId, MASTER_PLAYLIST);
}
