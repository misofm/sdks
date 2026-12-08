// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { bcs } from "@mysten/sui/bcs";
import { deriveDynamicFieldID, deriveObjectID, normalizeSuiObjectId } from "@mysten/sui/utils";
import type { Transaction, TransactionObjectArgument } from "@mysten/sui/transactions";
import { Effect, Schema } from "effect";
import { ObjectId, Sui, type ObjectUnavailable, type DecodeError, type TransportError, type Recipe } from "@unconfirmed/sui-effect";
import { directAdminCap, invokeWithAdminCap, type AdminCapAuthority, type ObjectInput } from "./vault.ts";
import { PlatformDeployment } from "./deployments.ts";
import type { ReleaseExtensionTarget } from "./release-extensions.ts";
import type { RecordingExtensionTarget } from "./recording-extensions.ts";
import * as genre from "./contracts/genre/genre.ts";
import * as releaseGenre from "./contracts/release_genre/release_genre.ts";
import * as recordingGenre from "./contracts/recording_genre/recording_genre.ts";

const GENRE_NAME_RE = /^[A-Z]+(?:_[A-Z]+)*$/;

export function assertCanonicalGenreName(name: string): void {
  const bytes = new TextEncoder().encode(name).length;
  if (bytes === 0 || bytes > 64 || !GENRE_NAME_RE.test(name)) {
    throw new Error(
      `Genre name must be 1-64 bytes of uppercase A-Z and underscores; got ${JSON.stringify(name)}`,
    );
  }
}

export function deriveGenreAddress(
  genreRegistryId: string,
  genrePackageId: string,
  canonicalName: string,
): string {
  assertCanonicalGenreName(canonicalName);
  return deriveObjectID(
    genreRegistryId,
    `${genrePackageId}::genre::GenreKey`,
    genre.GenreKey.serialize([canonicalName]).toBytes(),
  );
}

export class Genre extends Schema.Class<Genre>("@misofm/platform/Genre")({
  id: Schema.String,
  name: Schema.String,
}) {
  static readonly derive = Effect.fn("Genre.derive")(function* (
    canonicalName: string,
  ): Effect.fn.Return<Genre, never, PlatformDeployment> {
    const deployment = yield* PlatformDeployment;
    const id = deriveGenreAddress(deployment.objects.genreRegistry, deployment.packages.genre, canonicalName);
    return new Genre({ id, name: canonicalName });
  });
}

export const MAX_GENRES = 6;

function validateGenreIds(op: string, genreIds: readonly string[]): string[] {
  if (genreIds.length === 0) {
    throw new Error(`${op}: genreIds must not be empty`);
  }
  if (genreIds.length > MAX_GENRES) {
    throw new Error(`${op}: at most ${MAX_GENRES} genres (got ${genreIds.length})`);
  }
  const seen = new Set<string>();
  for (const id of genreIds) {
    const normalized = normalizeSuiObjectId(id);
    if (seen.has(normalized)) {
      throw new Error(`${op}: duplicate genre id ${id}`);
    }
    seen.add(normalized);
  }
  return [...genreIds];
}

function releaseAuthorityOf(p: ReleaseExtensionTarget): AdminCapAuthority {
  if (p.authority !== undefined) return p.authority;
  if (p.releaseAdminCapId !== undefined) return directAdminCap(p.releaseAdminCapId);
  throw new Error("release authority is required");
}

function object(tx: Transaction, value: ObjectInput): TransactionObjectArgument {
  return typeof value === "string" ? tx.object(value) : value;
}

export type SetReleaseGenresParams = ReleaseExtensionTarget & {
  genreIds: readonly string[];
  releaseGenrePackageId: string;
};

export function setReleaseGenres(p: SetReleaseGenresParams): Recipe {
  const genreIds = validateGenreIds("setReleaseGenres", p.genreIds);
  return (tx) => {
    const authority = releaseAuthorityOf(p);
    invokeWithAdminCap(tx, authority, {
      target: `${p.releaseGenrePackageId}::release_genre::clear_genres`,
      arguments: [object(tx, p.releaseId)],
      adminCapIndex: 1,
    });
    for (const genreId of genreIds) {
      invokeWithAdminCap(tx, authority, {
        target: `${p.releaseGenrePackageId}::release_genre::add_genre`,
        arguments: [object(tx, p.releaseId), tx.object(genreId)],
        adminCapIndex: 1,
      });
    }
  };
}

export type ClearReleaseGenresParams = ReleaseExtensionTarget & {
  releaseGenrePackageId: string;
};

export function clearReleaseGenres(p: ClearReleaseGenresParams): Recipe {
  return (tx) => {
    invokeWithAdminCap(tx, releaseAuthorityOf(p), {
      target: `${p.releaseGenrePackageId}::release_genre::clear_genres`,
      arguments: [object(tx, p.releaseId)],
      adminCapIndex: 1,
    });
  };
}

export type ReleaseGenreMutationParams = ReleaseExtensionTarget & {
  genreId: string;
  releaseGenrePackageId: string;
};

export function addReleaseGenre(p: ReleaseGenreMutationParams): Recipe {
  return (tx) => {
    invokeWithAdminCap(tx, releaseAuthorityOf(p), {
      target: `${p.releaseGenrePackageId}::release_genre::add_genre`,
      arguments: [object(tx, p.releaseId), tx.object(p.genreId)],
      adminCapIndex: 1,
    });
  };
}

export function removeReleaseGenre(p: ReleaseGenreMutationParams): Recipe {
  return (tx) => {
    invokeWithAdminCap(tx, releaseAuthorityOf(p), {
      target: `${p.releaseGenrePackageId}::release_genre::remove_genre`,
      arguments: [object(tx, p.releaseId), tx.pure.id(p.genreId)],
      adminCapIndex: 1,
    });
  };
}

export interface SetRecordingGenresParams extends RecordingExtensionTarget {
  readonly recordingGenrePackageId: string;
  readonly genreIds: readonly string[];
}

export function setRecordingGenres(p: SetRecordingGenresParams): Recipe {
  const genreIds = validateGenreIds("setRecordingGenres", p.genreIds);
  return (tx) => {
    invokeWithAdminCap(tx, p.authority, {
      target: `${p.recordingGenrePackageId}::recording_genre::clear_genres`,
      typeArguments: [p.recordingShareType, p.compositionShareType],
      arguments: [object(tx, p.recordingId)],
      adminCapIndex: 1,
    });
    for (const genreId of genreIds) {
      invokeWithAdminCap(tx, p.authority, {
        target: `${p.recordingGenrePackageId}::recording_genre::add_genre`,
        typeArguments: [p.recordingShareType, p.compositionShareType],
        arguments: [object(tx, p.recordingId), tx.object(genreId)],
        adminCapIndex: 1,
      });
    }
  };
}

export interface ClearRecordingGenresParams extends RecordingExtensionTarget {
  readonly recordingGenrePackageId: string;
}

export function clearRecordingGenres(p: ClearRecordingGenresParams): Recipe {
  return (tx) => {
    invokeWithAdminCap(tx, p.authority, {
      target: `${p.recordingGenrePackageId}::recording_genre::clear_genres`,
      typeArguments: [p.recordingShareType, p.compositionShareType],
      arguments: [object(tx, p.recordingId)],
      adminCapIndex: 1,
    });
  };
}

export interface RecordingGenreMutationParams extends RecordingExtensionTarget {
  readonly recordingGenrePackageId: string;
  readonly genreId: string;
}

export function addRecordingGenre(p: RecordingGenreMutationParams): Recipe {
  return (tx) => {
    invokeWithAdminCap(tx, p.authority, {
      target: `${p.recordingGenrePackageId}::recording_genre::add_genre`,
      typeArguments: [p.recordingShareType, p.compositionShareType],
      arguments: [object(tx, p.recordingId), tx.object(p.genreId)],
      adminCapIndex: 1,
    });
  };
}

export function removeRecordingGenre(p: RecordingGenreMutationParams): Recipe {
  return (tx) => {
    invokeWithAdminCap(tx, p.authority, {
      target: `${p.recordingGenrePackageId}::recording_genre::remove_genre`,
      typeArguments: [p.recordingShareType, p.compositionShareType],
      arguments: [object(tx, p.recordingId), tx.pure.id(p.genreId)],
      adminCapIndex: 1,
    });
  };
}

const ReleaseGenresField = bcs.struct("Field", {
  id: bcs.Address,
  name: releaseGenre.ExtensionKey,
  value: bcs.vector(bcs.Address),
});
const RELEASE_GENRES_KEY_BYTES = releaseGenre.ExtensionKey.serialize([false]).toBytes();

const RecordingGenresField = bcs.struct("Field", {
  id: bcs.Address,
  name: recordingGenre.ExtensionKey,
  value: bcs.vector(bcs.Address),
});
const RECORDING_GENRES_KEY_BYTES = recordingGenre.ExtensionKey.serialize([false]).toBytes();

export function parseReleaseGenresContent(content: Uint8Array): string[] {
  return ReleaseGenresField.parse(content).value;
}

export function parseRecordingGenresContent(content: Uint8Array): string[] {
  return RecordingGenresField.parse(content).value;
}

export function releaseGenresFieldId(
  releaseId: string,
  releaseGenrePackageId: string,
): string {
  return deriveDynamicFieldID(
    releaseId,
    `${releaseGenrePackageId}::release_genre::ExtensionKey`,
    RELEASE_GENRES_KEY_BYTES,
  );
}

export function recordingGenresFieldId(
  recordingId: string,
  recordingGenrePackageId: string,
): string {
  return deriveDynamicFieldID(
    recordingId,
    `${recordingGenrePackageId}::recording_genre::ExtensionKey`,
    RECORDING_GENRES_KEY_BYTES,
  );
}

export const getReleaseGenres = Effect.fn("getReleaseGenres")(function* (
  releaseId: string,
  releaseGenrePackageId: string,
): Effect.fn.Return<string[], ObjectUnavailable | DecodeError | TransportError, Sui> {
  const sui = yield* Sui;
  const found = yield* sui.getObjectOption(ObjectId.make(releaseGenresFieldId(releaseId, releaseGenrePackageId)));
  return found._tag === "None" ? [] : parseReleaseGenresContent(found.value.content);
});

export const getRecordingGenres = Effect.fn("getRecordingGenres")(function* (
  recordingId: string,
  recordingGenrePackageId: string,
): Effect.fn.Return<string[], ObjectUnavailable | DecodeError | TransportError, Sui> {
  const sui = yield* Sui;
  const found = yield* sui.getObjectOption(ObjectId.make(recordingGenresFieldId(recordingId, recordingGenrePackageId)));
  return found._tag === "None" ? [] : parseRecordingGenresContent(found.value.content);
});
