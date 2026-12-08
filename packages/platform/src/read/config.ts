// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import type { MisoDeployment } from "@misofm/musicos/deployments";
import type { PartyDeployment } from "@misofm/partyos/deployments";
import { getMisoPlatformDeployment, type MisoPlatformDeployment, type PartyExtensionsDeployment, type RecordSalesDeployment } from "../deployments.ts";
import { walrusAggregatorUrl } from "../walrus.ts";

export type Network = "testnet" | "mainnet";

export function networkFrom(value: string | undefined): Network {
  if (value === undefined || value === "testnet") return "testnet";
  if (value === "mainnet") return "mainnet";
  throw new Error(`@misofm/platform/read: unsupported network "${value}".`);
}

export interface ProtocolIds {
  vault: string | null;
  releaseCoverArt: string;
  releaseKind: string;
  releaseDescription: string;
  genre: string;
  releaseGenre: string;
  recordingMaster?: string;
  recordingStreamingTranscode: string | null;
  recordingEngineSession: string | null;
  compositionCredits: string;
  recordingCredits: string;
  releaseCredits: string;
  credit: string;
  royaltyPool: string;
}

export interface MoneyIds {
  usdCoinType: string;
  usdDecimals: number;
}

export interface MisoConfig {
  network: Network;
  deployment: MisoDeployment;
  protocol: ProtocolIds;
  partyos: PartyDeployment;
  party: PartyExtensionsDeployment;
  recordSales: RecordSalesDeployment;
  money: MoneyIds;
  grpcUrl: string;
  graphqlUrl: string;
  walrusAggregatorUrl: string;
  apiBaseUrl: string;
  discoverSales: readonly DiscoverSale[];
}

export interface DiscoverSale {
  releaseId: string;
  edition: number;
  currencyType: string;
}

export type MisoConfigOverrides = Partial<
  Pick<MisoConfig, "grpcUrl" | "graphqlUrl" | "walrusAggregatorUrl" | "apiBaseUrl" | "discoverSales">
>;

export function configFromDeployment(deployment: MisoPlatformDeployment, overrides: MisoConfigOverrides = {}): MisoConfig {
  const vaultPackageId = deployment.operations.status === "available"
    ? deployment.operations.vault.packageId
    : null;
  const config: MisoConfig = {
    network: deployment.network,
    deployment: deployment.protocol,
    partyos: deployment.partyos,
    party: deployment.party,
    recordSales: deployment.recordSales,
    protocol: {
      vault: vaultPackageId,
      releaseCoverArt: deployment.packages.releaseCoverArt,
      releaseKind: deployment.packages.releaseKind,
      releaseDescription: deployment.packages.releaseDescription,
      genre: deployment.packages.genre,
      releaseGenre: deployment.packages.releaseGenre,
      recordingMaster: deployment.packages.recordingMaster,
      recordingStreamingTranscode: deployment.packages.recordingStreamingTranscode ?? null,
      recordingEngineSession: deployment.packages.recordingEngineSession ?? null,
      compositionCredits: deployment.packages.compositionCredits,
      recordingCredits: deployment.packages.recordingCredits,
      releaseCredits: deployment.packages.releaseCredits,
      credit: deployment.packages.credit,
      royaltyPool: deployment.packages.royaltyPool,
    },
    money: {
      usdCoinType: deployment.network === "mainnet"
        ? "0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC"
        : "0x77774cb7b8cb5622b4ef2658101bf5f1e965418297fe874b683df8f760b6e749::fakeusd::FakeUsd",
      usdDecimals: 6,
    },
    grpcUrl: `https://fullnode.${deployment.network}.sui.io`,
    graphqlUrl: `https://graphql.${deployment.network}.sui.io/graphql`,
    walrusAggregatorUrl: walrusAggregatorUrl(deployment.network),
    apiBaseUrl: `https://api.${deployment.network}.miso.fm/v1`,
    discoverSales: [],
  };
  return { ...config, ...stripUndefined(overrides) };
}

export function misoConfig(network: Network, overrides: MisoConfigOverrides = {}): MisoConfig {
  return configFromDeployment(getMisoPlatformDeployment(network), overrides);
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}
