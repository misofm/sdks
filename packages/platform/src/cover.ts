// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { bcs } from "@mysten/sui/bcs";
import { deriveDynamicFieldID } from "@mysten/sui/utils";
import type { Transaction, TransactionObjectArgument } from "@mysten/sui/transactions";
import { Effect, Result } from "effect";
import { ObjectId, Sui, type TransportError, type Recipe } from "@unconfirmed/sui-effect";
import { asU64, directAdminCap, invokeWithAdminCap, type AdminCapAuthority, type ObjectInput, type U64Input } from "./vault.ts";
import { OPTION_NONE, OPTION_SOME, unencryptedWalrusBlob } from "./internal.ts";
import * as coverArt from "./contracts/cover_art/cover_art.ts";
import * as releaseCoverArt from "./contracts/release_cover_art/release_cover_art.ts";

type ReleaseAuthorityInput =
  | { readonly authority: AdminCapAuthority; readonly releaseAdminCapId?: never }
  | { readonly authority?: never; readonly releaseAdminCapId: string };
function releaseAuthorityOf(input: ReleaseAuthorityInput): AdminCapAuthority {
  if (input.authority !== undefined) return input.authority;
  if (input.releaseAdminCapId !== undefined) return directAdminCap(input.releaseAdminCapId);
  throw new Error("release authority is required");
}

interface SetReleaseCoverParamsBase {
  releaseId: ObjectInput;
  stillBlobId: bigint | string;
  animatedBlobId?: bigint | string | null;
  coverArtPackageId: string;
  releaseCoverArtPackageId: string;
  oriPackageId: string;
}

function object(tx: Transaction, value: ObjectInput): TransactionObjectArgument {
  return typeof value === "string" ? tx.object(value) : value;
}
export type SetReleaseCoverParams = SetReleaseCoverParamsBase & ReleaseAuthorityInput;

export type SetReleaseTrackCoverParams = SetReleaseCoverParams & {
  trackIndex: U64Input;
};

function buildCover(tx: Parameters<Recipe>[0], p: SetReleaseCoverParams) {
  const walrusType = `${p.oriPackageId}::data::WalrusBlob`;
  const blob = (id: bigint | string) => unencryptedWalrusBlob(tx, p.oriPackageId, id);

  const still = blob(p.stillBlobId);
  const animated =
    p.animatedBlobId == null
      ? tx.moveCall({ target: OPTION_NONE, typeArguments: [walrusType] })
      : tx.moveCall({
          target: OPTION_SOME,
          typeArguments: [walrusType],
          arguments: [blob(p.animatedBlobId)],
        });

  return tx.add(
    coverArt._new({
      package: p.coverArtPackageId,
      arguments: [still, animated],
    }),
  );
}

export function setReleaseCover(p: SetReleaseCoverParams): Recipe {
  return (tx) => {
    const cover = buildCover(tx, p);
    invokeWithAdminCap(tx, releaseAuthorityOf(p), {
      target: `${p.releaseCoverArtPackageId}::release_cover_art::set_cover`,
      arguments: [object(tx, p.releaseId), cover],
      adminCapIndex: 1,
    });
  };
}

export function setReleaseTrackCover(p: SetReleaseTrackCoverParams): Recipe {
  return (tx) => {
    const cover = buildCover(tx, p);
    invokeWithAdminCap(tx, releaseAuthorityOf(p), {
      target: `${p.releaseCoverArtPackageId}::release_cover_art::set_track_cover`,
      arguments: [object(tx, p.releaseId), tx.pure.u64(asU64("trackIndex", p.trackIndex)), cover],
      adminCapIndex: 1,
    });
  };
}

export type CoverImageRef = { kind: "blob"; blobId: string };

export interface ReleaseCoverView {
  still: CoverImageRef;
  animated: CoverImageRef | null;
}

const CoverArtField = bcs.struct("Field", {
  id: bcs.Address,
  name: releaseCoverArt.ExtensionKey,
  value: releaseCoverArt.ReleaseCoverArt,
});
const COVER_ART_KEY_BYTES = releaseCoverArt.ExtensionKey.serialize([
  false,
]).toBytes();

interface ParsedWalrusBlob {
  blob_id: string | number | bigint;
}

function toCoverImageRef(blob: ParsedWalrusBlob): CoverImageRef {
  return { kind: "blob", blobId: String(blob.blob_id) };
}

export const getReleaseCover = Effect.fn("getReleaseCover")(function* (
  releaseId: string,
  releaseCoverArtPackageId: string,
): Effect.fn.Return<ReleaseCoverView | null, TransportError, Sui> {
  const found = yield* getReleaseCoversByIds([releaseId], releaseCoverArtPackageId);
  return found[releaseId] ?? null;
});

export function parseReleaseCoverContent(
  content: Uint8Array,
): ReleaseCoverView | null {
  const cover = CoverArtField.parse(content).value.cover as {
    still: ParsedWalrusBlob;
    animated: ParsedWalrusBlob | null;
  } | null;
  if (!cover) return null;

  return {
    still: toCoverImageRef(cover.still),
    animated: cover.animated ? toCoverImageRef(cover.animated) : null,
  };
}

export function releaseCoverFieldId(
  releaseId: string,
  releaseCoverArtPackageId: string,
): string {
  return deriveDynamicFieldID(
    releaseId,
    `${releaseCoverArtPackageId}::release_cover_art::ExtensionKey`,
    COVER_ART_KEY_BYTES,
  );
}

export const getReleaseCoversByIds = Effect.fn("getReleaseCoversByIds")(function* (
  releaseIdsInput: readonly string[],
  releaseCoverArtPackageId: string,
): Effect.fn.Return<Partial<Record<string, ReleaseCoverView>>, TransportError, Sui> {
  const releaseIds = [...new Set(releaseIdsInput)];
  const targets = releaseIds.map((releaseId) => ({
    releaseId,
    fieldId: releaseCoverFieldId(releaseId, releaseCoverArtPackageId),
  }));
  if (targets.length === 0) return {};

  const sui = yield* Sui;
  const results = yield* sui.getObjects(targets.map((target) => ObjectId.make(target.fieldId)));
  const out: Partial<Record<string, ReleaseCoverView>> = {};
  results.forEach((result, index) => {
    if (!Result.isSuccess(result)) return;
    const cover = parseReleaseCoverContent(result.success.content);
    if (cover) out[targets[index]!.releaseId] = cover;
  });
  return out;
});
