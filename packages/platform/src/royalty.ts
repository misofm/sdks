// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { Transaction, type TransactionArgument, type TransactionObjectArgument } from "@mysten/sui/transactions";
import { deriveObjectID, normalizeStructTag } from "@mysten/sui/utils";
import { Effect, Schema } from "effect";
import { ObjectId, Sui, SuiSchema, type DecodeError, type ObjectUnavailable, type TransportError } from "@unconfirmed/sui-effect";

import { RoyaltyPool as RoyaltyPoolBcs } from "./contracts/royalty_pool/pool.ts";
import { Stake as RoyaltyStakeBcs } from "./contracts/royalty_pool/stake.ts";
import { RoutedStake as RoutedStakeBcs } from "./contracts/routed_stake/routed_stake.ts";
import * as royaltyPool from "./contracts/royalty_pool/pool.ts";
import * as royaltyStake from "./contracts/royalty_pool/stake.ts";
import * as routedStake from "./contracts/routed_stake/routed_stake.ts";

const UNIT_STRUCT_KEY_BYTES = new Uint8Array([0x00]);

export class RoyaltyStakeRegistration extends Schema.Class<RoyaltyStakeRegistration>(
  "@misofm/platform/RoyaltyStakeRegistration",
)({
  currencyType: Schema.String,
  poolId: Schema.String,
  debt: Schema.String,
}) {}

export class RoyaltyPool extends Schema.Class<RoyaltyPool>("@misofm/platform/RoyaltyPool")({
  id: Schema.String,
  balance: Schema.String,
  stakedShares: Schema.String,
  cumulativeRewardPerShare: Schema.String,
  carry: Schema.String,
  cumulativeDeposits: Schema.String,
}) {}

export class RoyaltyStake extends Schema.Class<RoyaltyStake>("@misofm/platform/RoyaltyStake")({
  id: Schema.String,
  balance: Schema.String,
  registrations: Schema.Array(RoyaltyStakeRegistration),
}) {}

export class RoutedStake extends Schema.Class<RoutedStake>("@misofm/platform/RoutedStake")({
  id: Schema.String,
  stake: Schema.NullOr(RoyaltyStake),
}) {}

function mapRegistration(currencyType: string, poolId: string, debt: string): typeof RoyaltyStakeRegistration.Encoded {
  return { currencyType: normalizeStructTag(currencyType), poolId, debt };
}

function mapRoyaltyPool(poolId: string, parsed: ReturnType<typeof RoyaltyPoolBcs.parse>): typeof RoyaltyPool.Encoded {
  return {
    id: poolId,
    balance: String(parsed.balance.value),
    stakedShares: String(parsed.staked_shares),
    cumulativeRewardPerShare: String(parsed.cumulative_reward_per_share),
    carry: String(parsed.carry),
    cumulativeDeposits: String(parsed.cumulative_deposits),
  };
}

function mapRoyaltyStake(stakeId: string, parsed: ReturnType<typeof RoyaltyStakeBcs.parse>): typeof RoyaltyStake.Encoded {
  return {
    id: stakeId,
    balance: String(parsed.balance.value),
    registrations: parsed.registrations.contents.map((entry) =>
      mapRegistration(entry.key.name, entry.value.pool_id, String(entry.value.debt)),
    ),
  };
}

function mapRoutedStake(
  routedStakeId: string,
  parsed: ReturnType<typeof RoutedStakeBcs.parse>,
): typeof RoutedStake.Encoded {
  return {
    id: routedStakeId,
    stake: parsed.stake ? mapRoyaltyStake(parsed.stake.id, parsed.stake) : null,
  };
}

export const getRoyaltyPoolById = Effect.fn("getRoyaltyPoolById")(function* (
  poolId: string,
): Effect.fn.Return<RoyaltyPool | null, DecodeError | ObjectUnavailable | TransportError, Sui> {
  const sui = yield* Sui;
  const id = ObjectId.make(poolId);
  const found = yield* sui.getObjectOption(id);
  if (found._tag === "None") return null;
  const parsed = yield* SuiSchema.decode(SuiSchema.bcs(RoyaltyPoolBcs), found.value.content, { objectId: id, actualType: found.value.type });
  return new RoyaltyPool(mapRoyaltyPool(poolId, parsed));
});

export const getRoyaltyStakeById = Effect.fn("getRoyaltyStakeById")(function* (
  stakeId: string,
): Effect.fn.Return<RoyaltyStake | null, DecodeError | ObjectUnavailable | TransportError, Sui> {
  const sui = yield* Sui;
  const id = ObjectId.make(stakeId);
  const found = yield* sui.getObjectOption(id);
  if (found._tag === "None") return null;
  const parsed = yield* SuiSchema.decode(SuiSchema.bcs(RoyaltyStakeBcs), found.value.content, { objectId: id, actualType: found.value.type });
  return new RoyaltyStake(mapRoyaltyStake(stakeId, parsed));
});

export const getRoutedStakeById = Effect.fn("getRoutedStakeById")(function* (
  routedStakeId: string,
): Effect.fn.Return<RoutedStake | null, DecodeError | ObjectUnavailable | TransportError, Sui> {
  const sui = yield* Sui;
  const id = ObjectId.make(routedStakeId);
  const found = yield* sui.getObjectOption(id);
  if (found._tag === "None") return null;
  const parsed = yield* SuiSchema.decode(SuiSchema.bcs(RoutedStakeBcs), found.value.content, { objectId: id, actualType: found.value.type });
  return new RoutedStake(mapRoutedStake(routedStakeId, parsed));
});

export function deriveRoyaltyPoolId(
  parentId: string,
  shareType: string,
  currencyType: string,
  royaltyPoolPackageId: string,
): string {
  return deriveObjectID(
    parentId,
    `${royaltyPoolPackageId}::pool::RoyaltyPoolKey<${shareType}, ${currencyType}>`,
    UNIT_STRUCT_KEY_BYTES,
  );
}

export function deriveRoutedStakeId(
  parentId: string,
  stakeShareType: string,
  routedStakePackageId: string,
): string {
  return deriveObjectID(
    parentId,
    `${routedStakePackageId}::routed_stake::RoutedStakeKey<${stakeShareType}>`,
    UNIT_STRUCT_KEY_BYTES,
  );
}

export function createRoyaltyStake(
  tx: Transaction,
  params: {
    balance: TransactionArgument;
    shareType: string;
    royaltyPoolPackageId: string;
  },
): TransactionObjectArgument {
  return tx.add(
    royaltyStake._new({
      package: params.royaltyPoolPackageId,
      typeArguments: [params.shareType],
      arguments: [params.balance],
    }),
  );
}

export function destroyRoyaltyStake(
  tx: Transaction,
  params: {
    stake: TransactionObjectArgument;
    shareType: string;
    royaltyPoolPackageId: string;
  },
): TransactionObjectArgument {
  return tx.add(
    royaltyStake.destroy({
      package: params.royaltyPoolPackageId,
      typeArguments: [params.shareType],
      arguments: [params.stake],
    }),
  );
}

export function registerRoyaltyStake(
  tx: Transaction,
  params: {
    poolId: string;
    stakeId?: string;
    stake?: TransactionObjectArgument;
    shareType: string;
    currencyType: string;
    royaltyPoolPackageId: string;
  },
): void {
  if (!params.stake && !params.stakeId) {
    throw new Error("registerRoyaltyStake: stakeId or stake required");
  }
  tx.add(
    royaltyPool.registerStake({
      package: params.royaltyPoolPackageId,
      typeArguments: [params.shareType, params.currencyType],
      arguments: [tx.object(params.poolId), params.stake ?? tx.object(params.stakeId!)],
    }),
  );
}

export function claimRoyaltyRewards(
  tx: Transaction,
  params: {
    poolId: string;
    stakeId: string;
    shareType: string;
    currencyType: string;
    royaltyPoolPackageId: string;
  },
): TransactionObjectArgument {
  return tx.add(
    royaltyPool.claimRewards({
      package: params.royaltyPoolPackageId,
      typeArguments: [params.shareType, params.currencyType],
      arguments: [tx.object(params.poolId), tx.object(params.stakeId)],
    }),
  );
}

