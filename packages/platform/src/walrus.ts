// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

export const WALRUS_N_SHARDS = 1000;

export const WALRUS_STORAGE_EPOCHS = 4;

export const WALRUS_BLOBS_DELETABLE = false;
export const WALRUS_BLOBS_SHARED = true;

export type WalrusNetwork = "testnet" | "mainnet";

export function walrusAggregatorUrl(network: WalrusNetwork): string {
  return `https://aggregator.${network}.walrus.mirai.cloud`;
}

export function walrusPublisherUrl(network: WalrusNetwork): string {
  return `http://walrus-publisher-${network}.flycast`;
}

export function walrusPublishQuery(): string {
  return `epochs=${WALRUS_STORAGE_EPOCHS}&permanent=true&share=true`;
}
