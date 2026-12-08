// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { Effect, Result } from "effect";
import {
  extractTypeParams2,
  getWorkAddressesByShareTypes,
  Musicos,
  MusicosWorkNotFound,
  type MusicosDeploymentInvalid,
  type MusicosService,
  type OwnedReadError,
  type ReadError,
  type Recording,
} from "@misofm/musicos";
import { ObjectId, Sui, SuiAddress, SuiGraphQL, type BatchItemError, type GraphQLUnavailable, type TransportError } from "@unconfirmed/sui-effect";
import {
  getCompositionCreditsByIds,
  getRecordingCreditsByIds,
  type CreditView,
  type RecordingCreditsView,
} from "./credits.ts";

export interface GetReleaseTrackCreditsOptions {
  misoPackageId: string;
  compositionCreditsPackageId: string;
  recordingCreditsPackageId: string;
}

export interface ReleaseTrackCredits {
  compositionCredits: CreditView[];
  recordingCredits: RecordingCreditsView;
}

const EMPTY_RECORDING_CREDITS: RecordingCreditsView = {
  credits: [],
  primaryArtistIds: [],
  featuredArtistIds: [],
};

function withMusicos<A, E>(
  packageId: string,
  effect: (musicos: MusicosService) => Effect.Effect<A, E, Sui>,
): Effect.Effect<A, E | MusicosDeploymentInvalid, Sui> {
  return Effect.gen(function* () {
    const musicos = yield* Musicos;
    return yield* effect(musicos);
  }).pipe(Effect.provide(Musicos.layer({ deployment: { packageId } })));
}

export const getReleaseTrackCredits = Effect.fn("getReleaseTrackCredits")(function* (
  releaseId: string,
  options: GetReleaseTrackCreditsOptions,
): Effect.fn.Return<
  Record<string, ReleaseTrackCredits>,
  ReadError | MusicosDeploymentInvalid | MusicosWorkNotFound | GraphQLUnavailable | TransportError,
  Sui | SuiGraphQL
> {
  const release = yield* withMusicos(options.misoPackageId, (musicos) => musicos.getReleaseById(ObjectId.make(releaseId)));
  return yield* getTrackCreditsByRecordingIds(
    release.tracks.map((track) => track.recordingId),
    options,
  );
});

export const getTrackCreditsByRecordingIds = Effect.fn("getTrackCreditsByRecordingIds")(function* (
  recordingIdsInput: readonly string[],
  options: GetReleaseTrackCreditsOptions,
): Effect.fn.Return<
  Record<string, ReleaseTrackCredits>,
  BatchItemError | GraphQLUnavailable | MusicosWorkNotFound | TransportError,
  Sui | SuiGraphQL
> {
  const recordingIds = [...new Set(recordingIdsInput)];
  if (recordingIds.length === 0) return {};

  const sui = yield* Sui;
  const [recordingCreditsById, recordingObjects] = yield* Effect.all([
    getRecordingCreditsByIds(recordingIds, options.recordingCreditsPackageId),
    sui.getObjectsStrict(recordingIds.map((id) => ObjectId.make(id))),
  ]);
  const recordingReads = recordingObjects.map((object) => {
    const [, compositionShareType] = extractTypeParams2(object.type);
    return {
      recordingId: object.id,
      recordingCredits: recordingCreditsById[object.id] ?? null,
      compositionShareType,
    };
  });

  const compositionShareTypes = [...new Set(recordingReads.map((read) => read.compositionShareType))];
  const addresses = yield* getWorkAddressesByShareTypes(
    { compositions: compositionShareTypes, recordings: [] },
    options.misoPackageId,
  );
  for (const shareType of compositionShareTypes) {
    if (!addresses.compositions[shareType]) {
      return yield* Effect.fail(new MusicosWorkNotFound({ kind: "composition", shareType }));
    }
  }
  const compositionIds = [
    ...new Set(Object.values(addresses.compositions).filter((id): id is string => id !== undefined)),
  ];
  const compositionCreditsById = yield* getCompositionCreditsByIds(
    compositionIds,
    options.compositionCreditsPackageId,
  );

  return Object.fromEntries(
    recordingReads.map((read) => {
      const compositionId = addresses.compositions[read.compositionShareType]!;
      return [
        read.recordingId,
        {
          compositionCredits: compositionCreditsById[compositionId] ?? [],
          recordingCredits: read.recordingCredits ?? EMPTY_RECORDING_CREDITS,
        },
      ];
    }),
  );
});

export interface GetAdministeredRecordingsOptions {
  /**
   * @deprecated Resolution is batched; this option is retained for source
   * compatibility and no longer affects request concurrency.
   */
  concurrency?: number;
}

export const getAdministeredRecordings = Effect.fn("getAdministeredRecordings")(function* (
  owner: string,
  misoPackageId: string,
  options: GetAdministeredRecordingsOptions = {},
): Effect.fn.Return<
  Recording[],
  MusicosDeploymentInvalid | OwnedReadError | GraphQLUnavailable | TransportError,
  Sui | SuiGraphQL
> {
  void options;
  const caps = yield* withMusicos(misoPackageId, (musicos) => musicos.getOwnedRecordingAdminCaps(SuiAddress.make(owner)));
  if (caps.length === 0) return [];
  const addresses = yield* getWorkAddressesByShareTypes(
    { compositions: [], recordings: caps.map((cap) => cap.shareType) },
    misoPackageId,
  );
  const ids = Object.values(addresses.recordings).filter((id): id is string => id !== undefined);
  const results = yield* withMusicos(misoPackageId, (musicos) => musicos.getRecordingsByIds(ids.map((id) => ObjectId.make(id))));
  const byId = new Map(
    results.flatMap((result, index) => (Result.isSuccess(result) ? [[ids[index]!, result.success] as const] : [])),
  );
  return caps.flatMap((cap) => {
    const id = addresses.recordings[cap.shareType];
    const recording = id ? byId.get(id) : undefined;
    return recording ? [recording] : [];
  });
});
