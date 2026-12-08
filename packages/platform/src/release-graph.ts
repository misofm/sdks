// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { Transaction, type TransactionObjectArgument } from "@mysten/sui/transactions";
import type { Recipe } from "@unconfirmed/sui-effect";
import { contracts } from "@misofm/musicos";
import { custodyOf, disperseShares, finalizeRelease, recordingAuthorityOf, requiredCommandResult, type AdminCustodyInput, type RecordingAuthorityInput, type ShareRecipient } from "./transactions.ts";
import { disposeNewAdminCap, invokeWithAdminCap } from "./vault.ts";

const { composition, recording, track } = contracts;

interface CompositionNodeBase {
  shareType: string;
  shareCurrencyId: string;
  shareTreasuryCapId: string;
  title: string;
  royaltyRateBps: number;
  shareRecipients: ShareRecipient[];
}
export type CompositionNode = CompositionNodeBase & AdminCustodyInput;

interface RecordingNodeBase {
  shareType: string;
  shareCurrencyId: string;
  shareTreasuryCapId: string;
  compositionShareType: string;
  shareRecipients: ShareRecipient[];
}
type RecordingParent =
  | { readonly parentCompositionIndex: number; readonly parentCompositionId?: never }
  | { readonly parentCompositionIndex?: never; readonly parentCompositionId: string };
export type RecordingNode = RecordingNodeBase & RecordingParent & AdminCustodyInput;

export interface FreshTrackNode {
  recordingIndex: number;
  splitBps: number;
}

interface CapTrackNodeBase {
  recordingId: string;
  recordingShareType: string;
  compositionShareType: string;
  splitBps: number;
}
export type CapTrackNode = CapTrackNodeBase & RecordingAuthorityInput;

export type TrackNode = FreshTrackNode | CapTrackNode;

const isFresh = (t: TrackNode): t is FreshTrackNode => "recordingIndex" in t;

function requiredAt<T>(items: readonly T[], index: number, description: string): T {
  const item = items[index];
  if (item === undefined) throw new Error(`${description} index ${index} is out of range`);
  return item;
}

interface ReleaseNodeBase {
  title: string;
  nonce: string;
  releaseRegistryId: string;
  tracks: TrackNode[];
}
export type ReleaseNode = ReleaseNodeBase & AdminCustodyInput;

export interface PublishReleaseGraphParams {
  compositions: CompositionNode[];
  recordings: RecordingNode[];
  release?: ReleaseNode;
  misoPackageId: string;
  minatoPackageId: string;
}

interface Parts {
  work: TransactionObjectArgument;
  adminCap: TransactionObjectArgument;
  balance: TransactionObjectArgument;
}

export function publishReleaseGraph(params: PublishReleaseGraphParams): Recipe {
  const { misoPackageId: pkg, minatoPackageId } = params;
  return (tx) => {
    const comps: Parts[] = params.compositions.map((c) => {
      const r = tx.add(
        composition._new({
          package: pkg,
          typeArguments: [c.shareType],
          arguments: [tx.pure.string(c.title), tx.pure.u16(c.royaltyRateBps), tx.object(c.shareCurrencyId), tx.object(c.shareTreasuryCapId)],
        }),
      );
      const parts: Parts = {
        work: requiredCommandResult(r, 0, "composition::_new"),
        adminCap: requiredCommandResult(r, 1, "composition::_new"),
        balance: requiredCommandResult(r, 2, "composition::_new"),
      };
      return parts;
    });

    const recTypeArgs = (i: number): [string, string] => {
      const n = requiredAt(params.recordings, i, "recording");
      return [n.shareType, n.compositionShareType];
    };

    const recs: Parts[] = params.recordings.map((rec, i) => {
      const parent = rec.parentCompositionIndex !== undefined
        ? requiredAt(comps, rec.parentCompositionIndex, "parent composition").work
        : tx.object(rec.parentCompositionId);
      const typeArgs = recTypeArgs(i);
      const r = tx.add(
        recording._new({ package: pkg, typeArguments: typeArgs, arguments: [parent, tx.object(rec.shareCurrencyId), tx.object(rec.shareTreasuryCapId)] }),
      );
      const parts: Parts = {
        work: requiredCommandResult(r, 0, "recording::_new"),
        adminCap: requiredCommandResult(r, 1, "recording::_new"),
        balance: requiredCommandResult(r, 2, "recording::_new"),
      };
      return parts;
    });

    if (params.release) {
      const rel = params.release;
      const ordered = rel.tracks;
      const idVec = tx.makeMoveVec({
        type: "0x2::object::ID",
        elements: ordered.map((t) =>
          isFresh(t)
            ? tx.moveCall({
                target: "0x2::object::id",
                typeArguments: [
                  `${pkg}::recording::Recording<${recTypeArgs(t.recordingIndex).join(",")}>`,
                ],
                arguments: [requiredAt(recs, t.recordingIndex, "fresh recording").work],
              })
            : tx.pure.id(t.recordingId),
        ),
      });
      const splitVec = tx.makeMoveVec({ type: "u64", elements: ordered.map((t) => tx.pure.u64(t.splitBps)) });
      const releaseId = tx.moveCall({
        target: `${pkg}::release::derive_target_release_id`,
        arguments: [tx.object(rel.releaseRegistryId), idVec, splitVec, tx.pure.u256(BigInt(rel.nonce))],
      });

      const trackArgs = ordered.map((t) => {
        if (isFresh(t)) {
          const typeArgs = recTypeArgs(t.recordingIndex);
          const parts = requiredAt(recs, t.recordingIndex, "fresh recording");
          return tx.add(track._new({ package: pkg, typeArguments: typeArgs, arguments: [parts.adminCap, parts.work, releaseId, tx.pure.u16(t.splitBps)] }));
        }
        const typeArgs: [string, string] = [t.recordingShareType, t.compositionShareType];
        const rec = tx.object(t.recordingId);
        return invokeWithAdminCap(tx, recordingAuthorityOf(t), {
          target: `${pkg}::track::new`,
          typeArguments: typeArgs,
          arguments: [rec, releaseId, tx.pure.u16(t.splitBps)],
          adminCapIndex: 0,
        });
      });
      const trackVec = tx.makeMoveVec({ type: `${pkg}::track::Track`, elements: trackArgs });
      const created = tx.moveCall({
        target: `${pkg}::release::new`,
        arguments: [tx.object(rel.releaseRegistryId), tx.pure.string(rel.title), trackVec, tx.pure.u256(BigInt(rel.nonce))],
      });
      const releaseParts = {
        release: requiredCommandResult(created, 0, "release::new"),
        adminCap: requiredCommandResult(created, 1, "release::new"),
      };
      finalizeRelease(tx, { ...releaseParts, adminCustody: custodyOf(rel), misoPackageId: pkg });
    }

    params.compositions.forEach((c, i) => {
      const parts = requiredAt(comps, i, "composition");
      disperseShares(tx, minatoPackageId, c.shareType, parts.balance, c.shareRecipients);
      tx.add(composition.publish({ package: pkg, typeArguments: [c.shareType], arguments: [parts.work, parts.adminCap] }));
      disposeNewAdminCap(tx, parts.adminCap, custodyOf(c));
    });
    params.recordings.forEach((rec, i) => {
      const parts = requiredAt(recs, i, "recording");
      tx.add(recording.publish({ package: pkg, typeArguments: recTypeArgs(i), arguments: [parts.work, parts.adminCap] }));
      disperseShares(tx, minatoPackageId, rec.shareType, parts.balance, rec.shareRecipients);
      disposeNewAdminCap(tx, parts.adminCap, custodyOf(rec));
    });
  };
}
