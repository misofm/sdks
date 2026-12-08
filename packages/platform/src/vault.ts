// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import type { BcsType } from "@mysten/sui/bcs";
import type {
  Transaction,
  TransactionArgument,
  TransactionObjectArgument,
} from "@mysten/sui/transactions";
import { deriveObjectID, normalizeStructTag } from "@mysten/sui/utils";
import { Effect, Schema } from "effect";
import { ObjectId, Sui, SuiSchema, type BatchItemError, type DecodeError, type ObjectUnavailable, type TransportError } from "@unconfirmed/sui-effect";
import * as vault from "./contracts/vault/vault.ts";
import * as releaseRevenueDistributor from "./contracts/release_revenue_distributor/release_revenue_distributor.ts";
import * as compositionRoyaltyPoolPlugin from "./contracts/composition_royalty_pool_plugin/composition_royalty_pool_plugin.ts";
import * as recordingRoyaltyPoolPlugin from "./contracts/recording_royalty_pool_plugin/recording_royalty_pool_plugin.ts";
import * as releaseRevenueDistributorPlugin from "./contracts/release_revenue_distributor_plugin/release_revenue_distributor_plugin.ts";
import * as routedStake from "./contracts/routed_stake/routed_stake.ts";

export type ObjectInput = string | TransactionObjectArgument;

export const SUI_ACCUMULATOR_ROOT_OBJECT_ID = "0xacc";

function object(tx: Transaction, value: ObjectInput): TransactionObjectArgument {
  return typeof value === "string" ? tx.object(value) : value;
}

export interface DirectAdminCapAuthority {
  readonly kind: "direct";
  readonly adminCap: ObjectInput;
}

export interface VaultAdminCapAuthority {
  readonly kind: "vault";
  readonly vault: ObjectInput;
  readonly vaultAdminCap: ObjectInput;
  readonly capType: string;
  readonly vaultPackageId: string;
}

export type AdminCapAuthority =
  | DirectAdminCapAuthority
  | VaultAdminCapAuthority;

export function directAdminCap(
  adminCap: ObjectInput,
): DirectAdminCapAuthority {
  return { kind: "direct", adminCap };
}

function requiredVaultResult<T>(
  result: { readonly [index: number]: T | undefined },
  index: number,
  command: string,
): T {
  const value = result[index];
  if (value === undefined) throw new Error(`${command} did not return result ${index}`);
  return value;
}

export function vaultAdminCap(
  authority: Omit<VaultAdminCapAuthority, "kind">,
): VaultAdminCapAuthority {
  return { kind: "vault", ...authority };
}

export interface AdminCapMoveCall {
  readonly target: string;
  readonly typeArguments?: string[];
  readonly arguments: TransactionArgument[];
  readonly adminCapIndex: number;
}

export function invokeWithAdminCap(
  tx: Transaction,
  authority: AdminCapAuthority,
  call: AdminCapMoveCall,
): TransactionObjectArgument {
  if (call.adminCapIndex < 0 || call.adminCapIndex > call.arguments.length) {
    throw new Error("admin cap argument index is out of range");
  }

  const invoke = (adminCap: TransactionArgument) => tx.moveCall({
    target: call.target,
    typeArguments: call.typeArguments,
    arguments: [
      ...call.arguments.slice(0, call.adminCapIndex),
      adminCap,
      ...call.arguments.slice(call.adminCapIndex),
    ],
  });
  if (authority.kind === "direct") return invoke(object(tx, authority.adminCap));

  const borrowed = tx.add(
    vault.borrowAsAdmin({
      package: authority.vaultPackageId,
      typeArguments: [authority.capType],
      arguments: [object(tx, authority.vault), object(tx, authority.vaultAdminCap)],
    }),
  );
  const adminCap = borrowed[0];
  const receipt = borrowed[1];
  if (adminCap === undefined || receipt === undefined) {
    throw new Error("vault::borrow_as_admin returned an incomplete result");
  }
  const result = invoke(adminCap);
  tx.add(
    vault.putBack({
      package: authority.vaultPackageId,
      typeArguments: [authority.capType],
      arguments: [authority.vault, adminCap, receipt],
    }),
  );
  return result;
}

export interface CustodyNewAdminCapParams {
  readonly adminCap: TransactionObjectArgument;
  readonly vaultRegistry: ObjectInput;
  readonly capType: string;
  readonly vaultPackageId: string;
  readonly owner: string | TransactionArgument;
  readonly configure?: (
    vaultObject: TransactionObjectArgument,
    vaultAdminCapObject: TransactionObjectArgument,
  ) => void;
}

export type AdminCapCustody =
  | { readonly kind: "direct"; readonly owner: string | TransactionArgument }
  | {
      readonly kind: "vault";
      readonly owner: string | TransactionArgument;
      readonly vaultRegistry: ObjectInput;
      readonly capType: string;
      readonly vaultPackageId: string;
      readonly configure?: CustodyNewAdminCapParams["configure"];
    };

export function disposeNewAdminCap(
  tx: Transaction,
  adminCap: TransactionObjectArgument,
  custody: AdminCapCustody,
): void {
  if (custody.kind === "direct") {
    tx.transferObjects([adminCap], custody.owner);
    return;
  }
  custodyNewAdminCap(tx, {
    adminCap,
    vaultRegistry: custody.vaultRegistry,
    capType: custody.capType,
    vaultPackageId: custody.vaultPackageId,
    owner: custody.owner,
    configure: custody.configure,
  });
}

export function withdrawVaultCapability(
  tx: Transaction,
  params: {
    readonly vault: ObjectInput;
    readonly vaultAdminCap: ObjectInput;
    readonly capType: string;
    readonly vaultPackageId: string;
  },
): TransactionObjectArgument {
  return tx.add(vault.withdrawVaultedCap({
    package: params.vaultPackageId,
    typeArguments: [params.capType],
    arguments: [object(tx, params.vault), object(tx, params.vaultAdminCap)],
  }));
}

export function restoreVaultCapability(
  tx: Transaction,
  params: {
    readonly vault: ObjectInput;
    readonly vaultAdminCap: ObjectInput;
    readonly adminCap: ObjectInput;
    readonly capType: string;
    readonly vaultPackageId: string;
  },
): void {
  tx.add(vault.restoreVaultedCap({
    package: params.vaultPackageId,
    typeArguments: [params.capType],
    arguments: [
      object(tx, params.vault),
      object(tx, params.vaultAdminCap),
      object(tx, params.adminCap),
    ],
  }));
}

export function transferVaultAdminCap(
  tx: Transaction,
  params: {
    readonly vaultAdminCap: ObjectInput;
    readonly owner: string | TransactionArgument;
    readonly capType: string;
    readonly vaultPackageId: string;
  },
): void {
  tx.transferObjects([object(tx, params.vaultAdminCap)], params.owner);
}

export function custodyNewAdminCap(
  tx: Transaction,
  params: CustodyNewAdminCapParams,
): void {
  const created = tx.add(
    vault._new({
      package: params.vaultPackageId,
      typeArguments: [params.capType],
      arguments: [object(tx, params.vaultRegistry), params.adminCap],
    }),
  );
  const vaultObject = requiredVaultResult(created, 0, "vault::_new");
  const vaultAdminCap = requiredVaultResult(created, 1, "vault::_new");
  params.configure?.(vaultObject, vaultAdminCap);
  tx.add(
    vault.share({
      package: params.vaultPackageId,
      typeArguments: [params.capType],
      arguments: [vaultObject],
    }),
  );
  transferVaultAdminCap(tx, {
    vaultAdminCap,
    owner: params.owner,
    capType: params.capType,
    vaultPackageId: params.vaultPackageId,
  });
}

export interface VaultIdParams {
  readonly vaultRegistryId: string;
  readonly vaultedCapId: string;
  readonly capType: string;
  readonly vaultPackageId: string;
}

export function deriveVaultId(params: VaultIdParams): string {
  const keyType = normalizeStructTag(
    `${params.vaultPackageId}::vault::VaultKey<${params.capType}>`,
  );
  return deriveObjectID(
    params.vaultRegistryId,
    keyType,
    vault.VaultKey.serialize([params.vaultedCapId]).toBytes(),
  );
}

export function deriveVaultAdminCapId(
  vaultId: string,
  vaultPackageId: string,
): string {
  return deriveObjectID(
    vaultId,
    `${vaultPackageId}::vault::VaultAdminCapKey`,
    vault.VaultAdminCapKey.serialize([false]).toBytes(),
  );
}

export interface CompositionRoyaltyPoolPluginParams {
  readonly vault: TransactionObjectArgument;
  readonly vaultAdminCap: TransactionObjectArgument;
  readonly compositionShareType: string;
  readonly pluginPackageId: string;
}

export function installCompositionRoyaltyPoolPlugin(
  tx: Transaction,
  params: CompositionRoyaltyPoolPluginParams,
): void {
  tx.add(
    compositionRoyaltyPoolPlugin.install({
      package: params.pluginPackageId,
      typeArguments: [params.compositionShareType],
      arguments: [params.vault, params.vaultAdminCap],
    }),
  );
}

export function uninstallCompositionRoyaltyPoolPlugin(
  tx: Transaction,
  params: CompositionRoyaltyPoolPluginParams,
): void {
  tx.add(
    compositionRoyaltyPoolPlugin.uninstall({
      package: params.pluginPackageId,
      typeArguments: [params.compositionShareType],
      arguments: [params.vault, params.vaultAdminCap],
    }),
  );
}

export interface NewCompositionRoyaltyPoolParams {
  readonly authority: AdminCapAuthority;
  readonly composition: TransactionObjectArgument;
  readonly actionPackageId: string;
  readonly currencyType: string;
  readonly compositionShareType: string;
  readonly shareCurrency: TransactionObjectArgument;
}

export function newCompositionRoyaltyPool(
  tx: Transaction,
  params: NewCompositionRoyaltyPoolParams,
): TransactionObjectArgument {
  return invokeWithAdminCap(tx, params.authority, {
    target: `${params.actionPackageId}::composition_royalty_pool::new_pool`,
    typeArguments: [params.compositionShareType, params.currencyType],
    arguments: [params.composition, params.shareCurrency],
    adminCapIndex: 1,
  });
}

export interface CompositionRoyaltyPoolCrankParams {
  readonly vault: TransactionObjectArgument;
  readonly composition: TransactionObjectArgument;
  readonly pool: TransactionObjectArgument;
  readonly compositionShareType: string;
  readonly currencyType: string;
  readonly pluginPackageId: string;
}

export type U64Input = bigint | string | number;

export type U64Argument = U64Input | TransactionArgument;

export function asU64(name: string, value: U64Input): bigint {
  if (typeof value === "number" && (!Number.isSafeInteger(value) || value < 0)) {
    throw new Error(`${name}: number must be a non-negative safe integer; use bigint or decimal string`);
  }
  if (typeof value === "string" && !/^(0|[1-9][0-9]*)$/.test(value)) {
    throw new Error(`${name}: expected an unsigned decimal u64`);
  }
  const parsed = typeof value === "bigint" ? value : BigInt(value);
  if (parsed < 0n || parsed > 18_446_744_073_709_551_615n) {
    throw new Error(`${name}: value is outside u64`);
  }
  return parsed;
}

function asU64Argument(tx: Transaction, name: string, value: U64Argument): TransactionArgument {
  if (
    typeof value === "bigint" ||
    typeof value === "string" ||
    typeof value === "number"
  ) {
    return tx.pure.u64(asU64(name, value));
  }
  return value;
}

export function settledFundsValue(
  tx: Transaction,
  params: {
    readonly address: string | TransactionArgument;
    readonly currencyType: string;
    readonly accumulatorRoot?: ObjectInput;
  },
): TransactionArgument {
  return tx.moveCall({
    target: "0x2::balance::settled_funds_value",
    typeArguments: [params.currencyType],
    arguments: [
      object(tx, params.accumulatorRoot ?? SUI_ACCUMULATOR_ROOT_OBJECT_ID),
      typeof params.address === "string"
        ? tx.pure.address(params.address)
        : params.address,
    ],
  });
}

export function redeemAllAndDepositCompositionRoyaltyPool(
  tx: Transaction,
  params: CompositionRoyaltyPoolCrankParams & {
    readonly accumulatorRoot?: ObjectInput;
  },
): void {
  tx.moveCall({
    target: `${params.pluginPackageId}::composition_royalty_pool_plugin::redeem_all_and_deposit`,
    typeArguments: [params.compositionShareType, params.currencyType],
    arguments: [
      object(tx, params.vault),
      params.composition,
      params.pool,
      object(tx, params.accumulatorRoot ?? SUI_ACCUMULATOR_ROOT_OBJECT_ID),
    ],
  });
}

export function settleCompositionRoyaltyPool(
  tx: Transaction,
  params: Omit<CompositionRoyaltyPoolCrankParams, "composition"> & {
    readonly compositionId: string;
    readonly accumulatorRoot?: ObjectInput;
  },
): void {
  redeemAllAndDepositCompositionRoyaltyPool(tx, {
    ...params,
    composition: tx.object(params.compositionId),
  });
}

export function receiveCompositionRoyaltyPool(
  tx: Transaction,
  params: CompositionRoyaltyPoolCrankParams & { readonly coins: readonly ReceivingObjectRef[] },
): void {
  tx.add(
    compositionRoyaltyPoolPlugin.receiveAndDeposit({
      package: params.pluginPackageId,
      typeArguments: [params.compositionShareType, params.currencyType],
      arguments: [
        params.vault,
        params.composition,
        params.pool,
        receivingCoins(tx, params.currencyType, params.coins),
      ],
    }),
  );
}

export interface RecordingRoyaltyPoolPluginParams {
  readonly vault: TransactionObjectArgument;
  readonly vaultAdminCap: TransactionObjectArgument;
  readonly recordingShareType: string;
  readonly compositionShareType: string;
  readonly pluginPackageId: string;
}

export function installRecordingRoyaltyPoolPlugin(
  tx: Transaction,
  params: RecordingRoyaltyPoolPluginParams,
): void {
  tx.add(
    recordingRoyaltyPoolPlugin.install({
      package: params.pluginPackageId,
      typeArguments: [params.recordingShareType],
      arguments: [params.vault, params.vaultAdminCap],
    }),
  );
}

export interface PartyWalletFundsParams {
  readonly authority: AdminCapAuthority;
  readonly party: TransactionObjectArgument;
  readonly currencyType: string;
  readonly actionPackageId: string;
}

export function receivePartyWalletBalance(
  tx: Transaction,
  params: PartyWalletFundsParams & { readonly coins: readonly ReceivingObjectRef[] },
): TransactionArgument {
  return invokeWithAdminCap(tx, params.authority, {
    target: `${params.actionPackageId}::party_wallet::receive_balance`,
    typeArguments: [params.currencyType],
    arguments: [params.party, receivingCoins(tx, params.currencyType, params.coins)],
    adminCapIndex: 1,
  });
}

export function redeemPartyWalletBalance(
  tx: Transaction,
  params: PartyWalletFundsParams & { readonly value: U64Argument },
): TransactionArgument {
  return invokeWithAdminCap(tx, params.authority, {
    target: `${params.actionPackageId}::party_wallet::redeem_balance`,
    typeArguments: [params.currencyType],
    arguments: [params.party, asU64Argument(tx, "value", params.value)],
    adminCapIndex: 1,
  });
}

export function settlePartyWalletBalance(
  tx: Transaction,
  params: Omit<PartyWalletFundsParams, "party"> & {
    readonly partyId: string;
    readonly accumulatorRoot?: ObjectInput;
  },
): TransactionArgument {
  const value = settledFundsValue(tx, {
    address: params.partyId,
    currencyType: params.currencyType,
    accumulatorRoot: params.accumulatorRoot,
  });
  return redeemPartyWalletBalance(tx, {
    ...params,
    party: tx.object(params.partyId),
    value,
  });
}

export function uninstallRecordingRoyaltyPoolPlugin(
  tx: Transaction,
  params: RecordingRoyaltyPoolPluginParams,
): void {
  tx.add(
    recordingRoyaltyPoolPlugin.uninstall({
      package: params.pluginPackageId,
      typeArguments: [params.recordingShareType],
      arguments: [params.vault, params.vaultAdminCap],
    }),
  );
}

export interface NewRecordingRoyaltyPoolParams {
  readonly authority: AdminCapAuthority;
  readonly recording: TransactionObjectArgument;
  readonly actionPackageId: string;
  readonly currencyType: string;
  readonly recordingShareType: string;
  readonly compositionShareType: string;
  readonly shareCurrency: TransactionObjectArgument;
}

export function newRecordingRoyaltyPool(
  tx: Transaction,
  params: NewRecordingRoyaltyPoolParams,
): TransactionObjectArgument {
  return invokeWithAdminCap(tx, params.authority, {
    target: `${params.actionPackageId}::recording_royalty_pool::new_pool`,
    typeArguments: [
      params.recordingShareType,
      params.compositionShareType,
      params.currencyType,
    ],
    arguments: [params.recording, params.shareCurrency],
    adminCapIndex: 1,
  });
}

export interface RecordingRoyaltyPoolCrankParams {
  readonly vault: TransactionObjectArgument;
  readonly recording: TransactionObjectArgument;
  readonly pool: TransactionObjectArgument;
  readonly recordingShareType: string;
  readonly compositionShareType: string;
  readonly currencyType: string;
  readonly pluginPackageId: string;
}

export function redeemAllAndDepositRecordingRoyaltyPool(
  tx: Transaction,
  params: RecordingRoyaltyPoolCrankParams & {
    readonly accumulatorRoot?: ObjectInput;
  },
): void {
  tx.moveCall({
    target: `${params.pluginPackageId}::recording_royalty_pool_plugin::redeem_all_and_deposit`,
    typeArguments: [
      params.recordingShareType,
      params.compositionShareType,
      params.currencyType,
    ],
    arguments: [
      object(tx, params.vault),
      params.recording,
      params.pool,
      object(tx, params.accumulatorRoot ?? SUI_ACCUMULATOR_ROOT_OBJECT_ID),
    ],
  });
}

export function settleRecordingRoyaltyPool(
  tx: Transaction,
  params: Omit<RecordingRoyaltyPoolCrankParams, "recording"> & {
    readonly recordingId: string;
    readonly accumulatorRoot?: ObjectInput;
  },
): void {
  redeemAllAndDepositRecordingRoyaltyPool(tx, {
    ...params,
    recording: tx.object(params.recordingId),
  });
}

export function receiveRecordingRoyaltyPool(
  tx: Transaction,
  params: RecordingRoyaltyPoolCrankParams & { readonly coins: readonly ReceivingObjectRef[] },
): void {
  tx.add(
    recordingRoyaltyPoolPlugin.receiveAndDeposit({
      package: params.pluginPackageId,
      typeArguments: [
        params.recordingShareType,
        params.compositionShareType,
        params.currencyType,
      ],
      arguments: [
        params.vault,
        params.recording,
        params.pool,
        receivingCoins(tx, params.currencyType, params.coins),
      ],
    }),
  );
}

export interface ReleaseRevenueDistributorPluginParams {
  readonly vault: TransactionObjectArgument;
  readonly vaultAdminCap: TransactionObjectArgument;
  readonly pluginPackageId: string;
}

export function installReleaseRevenueDistributorPlugin(
  tx: Transaction,
  params: ReleaseRevenueDistributorPluginParams,
): void {
  tx.add(
    releaseRevenueDistributorPlugin.install({
      package: params.pluginPackageId,
      arguments: [params.vault, params.vaultAdminCap],
    }),
  );
}

export function uninstallReleaseRevenueDistributorPlugin(
  tx: Transaction,
  params: ReleaseRevenueDistributorPluginParams,
): void {
  tx.add(releaseRevenueDistributorPlugin.uninstall({ package: params.pluginPackageId, arguments: [params.vault, params.vaultAdminCap] }));
}

export function redeemAllAndDistributeReleaseRevenue(
  tx: Transaction,
  params: Omit<ReleaseRevenueDistributorPluginParams, "vaultAdminCap"> & {
    readonly release: TransactionObjectArgument;
    readonly currencyType: string;
    readonly accumulatorRoot?: ObjectInput;
  },
): void {
  tx.moveCall({
    target: `${params.pluginPackageId}::release_revenue_distributor_plugin::redeem_all_and_distribute`,
    typeArguments: [params.currencyType],
    arguments: [
      object(tx, params.vault),
      params.release,
      object(tx, params.accumulatorRoot ?? SUI_ACCUMULATOR_ROOT_OBJECT_ID),
    ],
  });
}

export function settleAndDistributeReleaseRevenue(
  tx: Transaction,
  params: Omit<ReleaseRevenueDistributorPluginParams, "vaultAdminCap"> & {
    readonly releaseId: string;
    readonly currencyType: string;
    readonly accumulatorRoot?: ObjectInput;
  },
): void {
  redeemAllAndDistributeReleaseRevenue(tx, {
    ...params,
    release: tx.object(params.releaseId),
  });
}

export function receiveAndDistributeReleaseRevenue(
  tx: Transaction,
  params: Omit<ReleaseRevenueDistributorPluginParams, "vaultAdminCap"> & {
    readonly release: TransactionObjectArgument;
    readonly currencyType: string;
    readonly coins: readonly ReceivingObjectRef[];
  },
): void {
  tx.add(
    releaseRevenueDistributorPlugin.receiveAndDistribute({
      package: params.pluginPackageId,
      typeArguments: [params.currencyType],
      arguments: [
        params.vault,
        params.release,
        receivingCoins(tx, params.currencyType, params.coins),
      ],
    }),
  );
}

export interface CompositionRoutedStakeActionParams {
  readonly authority: AdminCapAuthority;
  readonly compositionShareType: string;
  readonly actionPackageId: string;
}

export interface CreateCompositionRoutedStakeParams
  extends CompositionRoutedStakeActionParams {
  readonly recording: TransactionObjectArgument;
  readonly composition: TransactionObjectArgument;
  readonly recordingShareType: string;
  readonly value: U64Input;
}

export function createCompositionRoutedStake(
  tx: Transaction,
  params: CreateCompositionRoutedStakeParams,
): TransactionObjectArgument {
  return invokeWithAdminCap(tx, params.authority, {
    target: `${params.actionPackageId}::composition_routed_stake::create_stake`,
    typeArguments: [params.recordingShareType, params.compositionShareType],
    arguments: [params.composition, params.recording, tx.pure.u64(asU64("value", params.value))],
    adminCapIndex: 1,
  });
}

export interface ManageCompositionRoutedStakeParams
  extends CompositionRoutedStakeActionParams {
  readonly composition: TransactionObjectArgument;
  readonly recording: TransactionObjectArgument;
  readonly routedStake: TransactionObjectArgument;
  readonly royaltyPool: TransactionObjectArgument;
  readonly recordingShareType: string;
  readonly currencyType: string;
}

export function registerCompositionRoutedStake(
  tx: Transaction,
  params: ManageCompositionRoutedStakeParams,
): void {
  invokeWithAdminCap(tx, params.authority, {
    target: `${params.actionPackageId}::composition_routed_stake::register`,
    typeArguments: [params.recordingShareType, params.compositionShareType, params.currencyType],
    arguments: [params.composition, params.recording, params.routedStake, params.royaltyPool],
    adminCapIndex: 1,
  });
}

export function shareRoutedStake(
  tx: Transaction,
  params: {
    readonly routedStake: TransactionObjectArgument;
    readonly routedStakePackageId: string;
    readonly stakeShareType: string;
    readonly poolShareType: string;
  },
): void {
  tx.add(routedStake.share({
    package: params.routedStakePackageId,
    typeArguments: [params.stakeShareType, params.poolShareType],
    arguments: [params.routedStake],
  }));
}

export function unregisterCompositionRoutedStake(
  tx: Transaction,
  params: ManageCompositionRoutedStakeParams,
): void {
  invokeWithAdminCap(tx, params.authority, {
    target: `${params.actionPackageId}::composition_routed_stake::unregister`,
    typeArguments: [params.recordingShareType, params.compositionShareType, params.currencyType],
    arguments: [params.composition, params.recording, params.routedStake, params.royaltyPool],
    adminCapIndex: 1,
  });
}

export function unstakeCompositionRoutedStake(
  tx: Transaction,
  params: Omit<ManageCompositionRoutedStakeParams, "recording" | "royaltyPool" | "currencyType">,
): TransactionObjectArgument {
  return invokeWithAdminCap(tx, params.authority, {
    target: `${params.actionPackageId}::composition_routed_stake::unstake`,
    typeArguments: [params.recordingShareType, params.compositionShareType],
    arguments: [params.composition, params.routedStake],
    adminCapIndex: 1,
  });
}

export function restakeCompositionRoutedStake(
  tx: Transaction,
  params: Omit<ManageCompositionRoutedStakeParams, "recording" | "royaltyPool" | "currencyType"> & {
    readonly shares: TransactionArgument;
  },
): void {
  invokeWithAdminCap(tx, params.authority, {
    target: `${params.actionPackageId}::composition_routed_stake::restake`,
    typeArguments: [params.recordingShareType, params.compositionShareType],
    arguments: [params.composition, params.routedStake, params.shares],
    adminCapIndex: 1,
  });
}

export function sweepRoutedStake(
  tx: Transaction,
  params: {
    readonly routedStake: ObjectInput;
    readonly stakePool: ObjectInput;
    readonly parentId: string;
    readonly royaltyPool: ObjectInput;
    readonly routedStakePackageId: string;
    readonly stakeShareType: string;
    readonly poolShareType: string;
    readonly currencyType: string;
  },
): void {
  tx.add(routedStake.sweep({
    package: params.routedStakePackageId,
    typeArguments: [params.stakeShareType, params.poolShareType, params.currencyType],
    arguments: [object(tx, params.routedStake), object(tx, params.stakePool), object(tx, params.royaltyPool), params.parentId],
  }));
}

export function parseVaultAdminCap(content: Uint8Array) {
  return vault.VaultAdminCap.parse(content);
}

export function parseVaultCreatedEvent(content: Uint8Array) {
  return vault.VaultCreatedEvent.parse(content);
}

export function parseReleaseRevenueDistributedEvent(content: Uint8Array) {
  const event = releaseRevenueDistributor.ReleaseRevenueDistributedEvent.parse(
    content,
  );
  return {
    releaseId: event.release_id,
    trackCount: event.track_count.toString(),
    totalInput: event.total_input.toString(),
    totalDistributed: event.total_distributed.toString(),
    remainder: event.remainder.toString(),
  };
}

export function parseReleaseTrackRevenueDistributedEvent(content: Uint8Array) {
  const event = releaseRevenueDistributor.ReleaseTrackRevenueDistributedEvent.parse(content);
  return {
    releaseId: event.release_id,
    trackIndex: event.track_index.toString(),
    compositionId: event.composition_id,
    recordingId: event.recording_id,
    splitBps: event.split_bps,
    totalInput: event.total_input.toString(),
    amount: event.amount.toString(),
  };
}

export class VaultAdminCap extends Schema.Class<VaultAdminCap>("@misofm/platform/VaultAdminCap")({
  id: Schema.String,
  vaultId: Schema.String,
}) {}

function mapVaultAdminCap(id: string, parsed: ReturnType<typeof vault.VaultAdminCap.parse>): typeof VaultAdminCap.Encoded {
  return { id, vaultId: parsed.vault_id };
}

export const getVaultAdminCap = Effect.fn("getVaultAdminCap")(function* (
  vaultAdminCapId: string,
  expected: { readonly vaultPackageId: string; readonly capType: string },
): Effect.fn.Return<VaultAdminCap | null, DecodeError | ObjectUnavailable | TransportError, Sui> {
  const sui = yield* Sui;
  const id = ObjectId.make(vaultAdminCapId);
  const expectedType = normalizeStructTag(`${expected.vaultPackageId}::vault::VaultAdminCap<${expected.capType}>`);
  const found = yield* sui.getObjectOption(id, { expectedType });
  if (found._tag === "None") return null;
  const parsed = yield* SuiSchema.decode(SuiSchema.bcs(vault.VaultAdminCap), found.value.content, {
    objectId: id,
    actualType: found.value.type,
  });
  return new VaultAdminCap(mapVaultAdminCap(vaultAdminCapId, parsed));
});

export interface ReceivingObjectRef {
  readonly objectId: string;
  readonly version: string | number;
  readonly digest: string;
}

export const resolveReceivingCoins = Effect.fn("resolveReceivingCoins")(function* (
  coinIds: readonly string[],
): Effect.fn.Return<ReceivingObjectRef[], BatchItemError | TransportError, Sui> {
  const sui = yield* Sui;
  const objects = yield* sui.getObjectsStrict(coinIds.map((id) => ObjectId.make(id)));
  return objects.map((object) => ({ objectId: object.id, version: String(object.version), digest: object.digest }));
});

export function receivingCoins(
  tx: Transaction,
  currencyType: string,
  coins: readonly ReceivingObjectRef[],
): TransactionArgument {
  return tx.makeMoveVec({
    type: `0x2::transfer::Receiving<0x2::coin::Coin<${currencyType}>>`,
    elements: coins.map((coin) => tx.receivingRef(coin)),
  });
}

export type VaultCapBcs<Cap extends BcsType<unknown>> = Cap;
