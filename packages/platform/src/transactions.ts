// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { Transaction, type TransactionObjectArgument } from "@mysten/sui/transactions";
import { type Recipe } from "@unconfirmed/sui-effect";
import {
  contracts,
  createComposition,
  createRecording,
  type CompositionParts,
  type CreateCompositionParams,
  type CreateRecordingParams,
  type RecordingParts,
  type ShareCurrencyBinding,
  type TxThunk,
} from "@misofm/musicos";
import { asU64, directAdminCap, disposeNewAdminCap, invokeWithAdminCap, type AdminCapAuthority, type AdminCapCustody, type U64Input } from "./vault.ts";
import * as royaltyPool from "./contracts/royalty_pool/pool.ts";
import * as royaltyPoolStake from "./contracts/royalty_pool/stake.ts";

import { encodeMinatoDistribution } from "./minato-codec.ts";

const { track, release } = contracts;

interface ReleaseParts {
  release: TransactionObjectArgument;
  adminCap: TransactionObjectArgument;
}

/**
 * @deprecated `TxThunk` was the predecessor hand-written name for what
 * sui-effect calls `Recipe`. Kept as one minor for source compatibility
 * (misofm/sdks#35's migration map); every builder in this package is typed
 * `Recipe` directly (B8, misofm/sdks#35 verification — `git grep TxThunk
 * packages/platform/src` shows only this re-export). Import `Recipe` from
 * `@unconfirmed/sui-effect` instead.
 */
export type { TxThunk };

export type AdminCustodyInput =
  | { readonly adminCustody: AdminCapCustody; readonly adminAddress?: never }
  | { readonly adminCustody?: never; readonly adminAddress: string };
export type RecordingAuthorityInput =
  | { readonly recordingAuthority: AdminCapAuthority; readonly recordingAdminCapId?: never }
  | { readonly recordingAuthority?: never; readonly recordingAdminCapId: string };

export function custodyOf(input: AdminCustodyInput): AdminCapCustody {
  if (input.adminCustody !== undefined) return input.adminCustody;
  if (input.adminAddress !== undefined) return { kind: "direct", owner: input.adminAddress };
  throw new Error("admin custody is required");
}
export function recordingAuthorityOf(input: RecordingAuthorityInput): AdminCapAuthority {
  if (input.recordingAuthority !== undefined) return input.recordingAuthority;
  if (input.recordingAdminCapId !== undefined) return directAdminCap(input.recordingAdminCapId);
  throw new Error("recording authority is required");
}

export function requiredCommandResult<T>(
  result: { readonly [index: number]: T | undefined },
  index: number,
  command: string,
): T {
  const value = result[index];
  if (value === undefined) {
    throw new Error(`${command} did not return result ${index}`);
  }
  return value;
}

export interface ShareRecipient {
  address: string;
  value: U64Input;
}

export interface CreateShareStakeParams {
  readonly balance: TransactionObjectArgument;
  readonly shareType: string;
  readonly value: U64Input;
  readonly royaltyPoolPackageId: string;
}

export function createShareStake(
  tx: Transaction,
  params: CreateShareStakeParams,
): TransactionObjectArgument {
  const value = asU64("share stake value", params.value);
  if (value === 0n) throw new Error("share stake value must be greater than zero");
  const stakeBalance = tx.moveCall({
    target: "0x2::balance::split",
    typeArguments: [params.shareType],
    arguments: [params.balance, tx.pure.u64(value)],
  });
  return tx.add(
    royaltyPoolStake._new({
      package: params.royaltyPoolPackageId,
      typeArguments: [params.shareType],
      arguments: [stakeBalance],
    }),
  );
}

export interface RegisterShareStakeParams {
  readonly stake: TransactionObjectArgument;
  readonly pool: TransactionObjectArgument;
  readonly shareType: string;
  readonly currencyType: string;
  readonly royaltyPoolPackageId: string;
}

export function registerShareStake(
  tx: Transaction,
  params: RegisterShareStakeParams,
): void {
  tx.add(
    royaltyPool.registerStake({
      package: params.royaltyPoolPackageId,
      typeArguments: [params.shareType, params.currencyType],
      arguments: [params.pool, params.stake],
    }),
  );
}

export interface CreateShareStakesParams {
  readonly balance: TransactionObjectArgument;
  readonly shareType: string;
  readonly recipients: readonly ShareRecipient[];
  readonly royaltyPoolPackageId: string;
}

export function createShareStakes(
  tx: Transaction,
  params: CreateShareStakesParams,
): TransactionObjectArgument[] {
  if (params.recipients.length === 0) {
    throw new Error("share stake recipients must not be empty");
  }
  const values = params.recipients.map((recipient) => {
    const value = asU64("share stake value", recipient.value);
    if (value === 0n) throw new Error("share stake value must be greater than zero");
    return value;
  });
  const stakes = params.recipients.map((recipient, index) => createShareStake(tx, {
    balance: params.balance,
    shareType: params.shareType,
    value: values[index]!,
    royaltyPoolPackageId: params.royaltyPoolPackageId,
  }));
  tx.moveCall({
    target: "0x2::balance::destroy_zero",
    typeArguments: [params.shareType],
    arguments: [params.balance],
  });
  return stakes;
}

export interface ShareRoyaltyPoolParams {
  readonly pool: TransactionObjectArgument;
  readonly shareType: string;
  readonly currencyType: string;
  readonly royaltyPoolPackageId: string;
}

export function shareRoyaltyPool(tx: Transaction, params: ShareRoyaltyPoolParams): void {
  tx.add(
    royaltyPool.share({
      package: params.royaltyPoolPackageId,
      typeArguments: [params.shareType, params.currencyType],
      arguments: [params.pool],
    }),
  );
}

export function disperseShares(
  tx: Transaction,
  minatoPackageId: string,
  shareType: string,
  balance: TransactionObjectArgument,
  recipients: ShareRecipient[],
) {
  const distribution = encodeMinatoDistribution(recipients);
  tx.moveCall({
    target: `${minatoPackageId}::minato::disperse`,
    typeArguments: [shareType],
    arguments: [
      balance,
      tx.pure.vector("address", distribution.recipients),
      tx.pure.vector("u8", distribution.runs),
    ],
  });
  tx.moveCall({ target: "0x2::balance::destroy_zero", typeArguments: [shareType], arguments: [balance] });
}

export interface PackageBytecode {
  modules: string[];
  dependencies: string[];
  digest: number[];
}

export function publishShareCurrency(bytecode: PackageBytecode): Recipe {
  return (tx) => {
    const upgradeCap = tx.publish(bytecode);
    tx.moveCall({ target: "0x2::package::make_immutable", arguments: [upgradeCap] });
  };
}

const SUI_COIN_REGISTRY_ID = "0xc";

export interface InitializeShareCurrencyParams {
  shareCurrencyPackageId: string;
  name: string;
  description: string;
  iconUrl: string;
  treasuryCapRecipient: string;
}

export function initializeShareCurrency(params: InitializeShareCurrencyParams): Recipe {
  const { shareCurrencyPackageId, name, description, iconUrl, treasuryCapRecipient } = params;
  return (tx) => {
    const treasuryCap = tx.moveCall({
      target: `${shareCurrencyPackageId}::share::initialize`,
      arguments: [tx.pure.string(name), tx.pure.string(description), tx.pure.string(iconUrl), tx.object(SUI_COIN_REGISTRY_ID)],
    });
    tx.transferObjects([treasuryCap], treasuryCapRecipient);
  };
}

interface FinalizeCompositionParamsBase extends CompositionParts {
  shareType: string;
  shareRecipients: ShareRecipient[];
  misoPackageId: string;
  minatoPackageId: string;
}
export type FinalizeCompositionParams = FinalizeCompositionParamsBase & AdminCustodyInput;

export function finalizeComposition(tx: Transaction, params: FinalizeCompositionParams): void {
  disperseShares(tx, params.minatoPackageId, params.shareType, params.balance, params.shareRecipients);
  tx.add(contracts.composition.publish({ package: params.misoPackageId, typeArguments: [params.shareType], arguments: [params.composition, params.adminCap] }));
  disposeNewAdminCap(tx, params.adminCap, custodyOf(params));
}

interface PublishCompositionParamsBase extends ShareCurrencyBinding {
  title: string;
  royaltyRateBps: number;
  shareRecipients: ShareRecipient[];
  misoPackageId: string;
  minatoPackageId: string;
}
export type PublishCompositionParams = PublishCompositionParamsBase & AdminCustodyInput;

export function publishComposition(params: PublishCompositionParams): Recipe {
  return (tx) => {
    const parts = createComposition(tx, {
      shareType: params.shareType,
      shareCurrencyId: params.shareCurrencyId,
      shareTreasuryCapId: params.shareTreasuryCapId,
      title: params.title,
      royaltyRateBps: params.royaltyRateBps,
      misoPackageId: params.misoPackageId,
    } satisfies CreateCompositionParams);
    finalizeComposition(tx, {
      ...parts,
      shareType: params.shareType,
      shareRecipients: params.shareRecipients,
      adminCustody: custodyOf(params),
      misoPackageId: params.misoPackageId,
      minatoPackageId: params.minatoPackageId,
    });
  };
}

interface FinalizeRecordingParamsBase extends RecordingParts {
  recordingShareType: string;
  compositionShareType: string;
  shareRecipients: ShareRecipient[];
  misoPackageId: string;
  minatoPackageId: string;
}
export type FinalizeRecordingParams = FinalizeRecordingParamsBase & AdminCustodyInput;

export function finalizeRecording(tx: Transaction, params: FinalizeRecordingParams): void {
  const typeArguments: [string, string] = [params.recordingShareType, params.compositionShareType];
  tx.add(contracts.recording.publish({ package: params.misoPackageId, typeArguments, arguments: [params.recording, params.adminCap] }));
  disperseShares(tx, params.minatoPackageId, params.recordingShareType, params.balance, params.shareRecipients);
  disposeNewAdminCap(tx, params.adminCap, custodyOf(params));
}

interface PublishRecordingParamsBase extends ShareCurrencyBinding {
  compositionId: string;
  compositionShareType: string;
  shareRecipients: ShareRecipient[];
  misoPackageId: string;
  minatoPackageId: string;
}
export type PublishRecordingParams = PublishRecordingParamsBase & AdminCustodyInput;

export function publishRecording(params: PublishRecordingParams): Recipe {
  return (tx) => {
    const parts = createRecording(tx, {
      shareType: params.shareType,
      shareCurrencyId: params.shareCurrencyId,
      shareTreasuryCapId: params.shareTreasuryCapId,
      compositionShareType: params.compositionShareType,
      composition: tx.object(params.compositionId),
      misoPackageId: params.misoPackageId,
    } satisfies CreateRecordingParams);
    finalizeRecording(tx, {
      ...parts,
      recordingShareType: params.shareType,
      compositionShareType: params.compositionShareType,
      shareRecipients: params.shareRecipients,
      adminCustody: custodyOf(params),
      misoPackageId: params.misoPackageId,
      minatoPackageId: params.minatoPackageId,
    });
  };
}

export interface PublishCompositionAndRecordingParams {
  title: string;
  royaltyRateBps: number;
  composition: ShareCurrencyBinding & { shareRecipients: ShareRecipient[] } & AdminCustodyInput;
  recording: ShareCurrencyBinding & { shareRecipients: ShareRecipient[] } & AdminCustodyInput;
  misoPackageId: string;
  minatoPackageId: string;
}

export function publishCompositionAndRecording(params: PublishCompositionAndRecordingParams): Recipe {
  return (tx) => {
    const comp = createComposition(tx, {
      shareType: params.composition.shareType,
      shareCurrencyId: params.composition.shareCurrencyId,
      shareTreasuryCapId: params.composition.shareTreasuryCapId,
      title: params.title,
      royaltyRateBps: params.royaltyRateBps,
      misoPackageId: params.misoPackageId,
    } satisfies CreateCompositionParams);

    const rec = createRecording(tx, {
      shareType: params.recording.shareType,
      shareCurrencyId: params.recording.shareCurrencyId,
      shareTreasuryCapId: params.recording.shareTreasuryCapId,
      compositionShareType: params.composition.shareType,
      composition: comp.composition,
      misoPackageId: params.misoPackageId,
    } satisfies CreateRecordingParams);

    finalizeComposition(tx, {
      ...comp,
      shareType: params.composition.shareType,
      shareRecipients: params.composition.shareRecipients,
      adminCustody: custodyOf(params.composition),
      misoPackageId: params.misoPackageId,
      minatoPackageId: params.minatoPackageId,
    });

    finalizeRecording(tx, {
      ...rec,
      recordingShareType: params.recording.shareType,
      compositionShareType: params.composition.shareType,
      shareRecipients: params.recording.shareRecipients,
      adminCustody: custodyOf(params.recording),
      misoPackageId: params.misoPackageId,
      minatoPackageId: params.minatoPackageId,
    });
  };
}

interface FinalizeReleaseParamsBase extends ReleaseParts {
  misoPackageId: string;
}
export type FinalizeReleaseParams = FinalizeReleaseParamsBase & AdminCustodyInput;

export function finalizeRelease(tx: Transaction, params: FinalizeReleaseParams): void {
  tx.add(release.publish({ package: params.misoPackageId, arguments: [params.release, params.adminCap] }));
  disposeNewAdminCap(tx, params.adminCap, custodyOf(params));
}

interface TrackInputBase {
  recordingId: string;
  recordingShareType: string;
  compositionShareType: string;
  splitBps: number;
}
export type TrackInput = TrackInputBase & RecordingAuthorityInput;

interface PublishReleaseParamsBase {
  title: string;
  tracks: TrackInput[];
  releaseRegistryId: string;
  releaseId: string;
  releaseNonce: string;
  misoPackageId: string;
}
export type PublishReleaseParams = PublishReleaseParamsBase & AdminCustodyInput;

function buildTrackVec(
  tx: Transaction,
  misoPackageId: string,
  trackArgs: TransactionObjectArgument[],
) {
  return tx.makeMoveVec({ type: `${misoPackageId}::track::Track`, elements: trackArgs });
}

export function publishRelease(params: PublishReleaseParams): Recipe {
  return (tx) => {
    const { misoPackageId } = params;
    const trackArgs = params.tracks.map((t) => {
      const typeArguments: [string, string] = [t.recordingShareType, t.compositionShareType];
      return invokeWithAdminCap(tx, recordingAuthorityOf(t), {
        target: `${misoPackageId}::track::new`,
        typeArguments,
        arguments: [tx.object(t.recordingId), tx.pure.id(params.releaseId), tx.pure.u16(t.splitBps)],
        adminCapIndex: 0,
      });
    });
    const created = tx.moveCall({
      target: `${misoPackageId}::release::new`,
      arguments: [tx.object(params.releaseRegistryId), tx.pure.string(params.title), buildTrackVec(tx, misoPackageId, trackArgs), tx.pure.u256(BigInt(params.releaseNonce))],
    });
    const parts: ReleaseParts = {
      release: requiredCommandResult(created, 0, "release::new"),
      adminCap: requiredCommandResult(created, 1, "release::new"),
    };
    finalizeRelease(tx, { ...parts, ...params, misoPackageId });
  };
}
