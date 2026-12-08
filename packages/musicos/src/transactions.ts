// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import {
  Transaction,
  type TransactionObjectArgument,
} from "@mysten/sui/transactions";

import * as composition from "./contracts/musicos/composition.ts";
import * as recording from "./contracts/musicos/recording.ts";
import * as release from "./contracts/musicos/release.ts";
import { asU256, type UnsignedInput } from "./numeric.ts";
import * as track from "./contracts/musicos/track.ts";

export interface ShareCurrencyBinding {
  shareType: string;
  shareCurrencyId: string;
  shareTreasuryCapId: string;
}

export interface CompositionParts {
  composition: TransactionObjectArgument;
  adminCap: TransactionObjectArgument;
  balance: TransactionObjectArgument;
}

export interface CreateCompositionParams extends ShareCurrencyBinding {
  title: string;
  royaltyRateBps: number;
  misoPackageId: string;
}

export function createComposition(tx: Transaction, params: CreateCompositionParams): CompositionParts {
  const result = tx.add(
    composition._new({
      package: params.misoPackageId,
      typeArguments: [params.shareType],
      arguments: [tx.pure.string(params.title), tx.pure.u16(params.royaltyRateBps), tx.object(params.shareCurrencyId), tx.object(params.shareTreasuryCapId)],
    }),
  );
  return { composition: result[0]!, adminCap: result[1]!, balance: result[2]! };
}

export interface RecordingParts {
  recording: TransactionObjectArgument;
  adminCap: TransactionObjectArgument;
  balance: TransactionObjectArgument;
}

export interface CreateRecordingParams extends ShareCurrencyBinding {
  compositionShareType: string;
  composition: TransactionObjectArgument;
  misoPackageId: string;
}

export function createRecording(tx: Transaction, params: CreateRecordingParams): RecordingParts {
  const result = tx.add(
    recording._new({
      package: params.misoPackageId,
      typeArguments: [params.shareType, params.compositionShareType],
      arguments: [params.composition, tx.object(params.shareCurrencyId), tx.object(params.shareTreasuryCapId)],
    }),
  );
  return { recording: result[0]!, adminCap: result[1]!, balance: result[2]! };
}

export interface CreateTrackParams {
  recordingId?: string;
  recording?: TransactionObjectArgument;
  recordingAdminCapId?: string;
  recordingAdminCap?: TransactionObjectArgument;
  recordingShareType: string;
  compositionShareType: string;
  targetReleaseId: string;
  trackSplitBps: number;
  misoPackageId: string;
}

export function createTrack(tx: Transaction, params: CreateTrackParams): TransactionObjectArgument {
  if (!params.recordingAdminCap && !params.recordingAdminCapId) {
    throw new Error("createTrack: recordingAdminCapId or recordingAdminCap required");
  }
  if (!params.recording && !params.recordingId) {
    throw new Error("createTrack: recordingId or recording required");
  }
  const adminCapArg = params.recordingAdminCap ?? tx.object(params.recordingAdminCapId!);
  const recordingArg = params.recording ?? tx.object(params.recordingId!);
  return tx.add(
    track._new({
      package: params.misoPackageId,
      typeArguments: [params.recordingShareType, params.compositionShareType],
      arguments: [
        adminCapArg,
        recordingArg,
        tx.pure.id(params.targetReleaseId),
        tx.pure.u16(params.trackSplitBps),
      ],
    }),
  );
}

export function publishComposition(
  tx: Transaction,
  params: {
    composition: TransactionObjectArgument;
    adminCap: TransactionObjectArgument;
    shareType: string;
    misoPackageId: string;
  },
): void {
  tx.add(
    composition.publish({
      package: params.misoPackageId,
      typeArguments: [params.shareType],
      arguments: [params.composition, params.adminCap],
    }),
  );
}

export function publishRecording(
  tx: Transaction,
  params: {
    recording: TransactionObjectArgument;
    adminCap: TransactionObjectArgument;
    recordingShareType: string;
    compositionShareType: string;
    misoPackageId: string;
  },
): void {
  tx.add(
    recording.publish({
      package: params.misoPackageId,
      typeArguments: [params.recordingShareType, params.compositionShareType],
      arguments: [params.recording, params.adminCap],
    }),
  );
}

export function publishRelease(
  tx: Transaction,
  params: {
    release: TransactionObjectArgument;
    adminCap: TransactionObjectArgument;
    misoPackageId: string;
  },
): void {
  tx.add(
    release.publish({
      package: params.misoPackageId,
      arguments: [params.release, params.adminCap],
    }),
  );
}

export interface ReleaseParts {
  release: TransactionObjectArgument;
  adminCap: TransactionObjectArgument;
}

export interface CreateReleaseParams {
  releaseRegistryId: string;
  title: string;
  tracks: readonly TransactionObjectArgument[];
  nonce: UnsignedInput;
  misoPackageId: string;
}

export function createRelease(
  tx: Transaction,
  params: CreateReleaseParams,
): ReleaseParts {
  const tracks = tx.makeMoveVec({
    type: `${params.misoPackageId}::track::Track`,
    elements: [...params.tracks],
  });
  const result = tx.add(
    release._new({
      package: params.misoPackageId,
      arguments: [
        tx.object(params.releaseRegistryId),
        tx.pure.string(params.title),
        tracks,
        tx.pure.u256(asU256("release nonce", params.nonce)),
      ],
    }),
  );
  return { release: result[0]!, adminCap: result[1]! };
}
