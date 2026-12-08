// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { Effect, Result } from "effect";
import {
  deriveListingId,
  getListing,
  getPressing,
  getRecord,
  getSale,
  type Listing as ContractListing,
  type Pressing as ContractPressing,
} from "../pressing.ts";
import { requireRecordSalesDeployment } from "../deployments.ts";
import {
  getReleaseCoversByIds,
  parseReleaseCoverContent,
  releaseCoverFieldId,
  type ReleaseCoverView,
  type CoverImageRef,
} from "../cover.ts";
import {
  getReleaseCreditsByIds,
  parseReleaseCreditsContent,
  releaseCreditsFieldId,
  type CreditView,
} from "../credits.ts";
import {
  parseReleaseKindContent,
  releaseKindFieldId,
  releaseDescriptionFieldId,
  parseReleaseDescriptionContent,
} from "../release-extensions.ts";
import { getReleaseGenres } from "../genre.ts";
import {
  getRecordingEngineSessionsByIds,
  getRecordingMasterAttachments,
  type RecordingMasterView,
  getRecordingStreamingTranscodesByIds,
  type RecordingEngineSessionView,
} from "../recording-extensions.ts";
import { getTrackCreditsByRecordingIds } from "../catalog.ts";
import { Musicos, type MusicosDeploymentInvalid, type MusicosService, type MusicosWorkNotFound, type ReadError } from "@misofm/musicos";
import type { Release } from "@misofm/musicos";
import {
  DecodeError,
  ObjectId,
  Sui,
  SuiGraphQL,
  type BatchItemError,
  type GraphQLUnavailable,
  type ObjectDeleted,
  type ObjectUnavailable,
  type TransportError,
} from "@unconfirmed/sui-effect";
import { ReleaseNotFoundError } from "../errors.ts";
import type { MisoConfig } from "./config.ts";
import { getWorksByIds, parseReleaseObject, type WorksById } from "./works.ts";
import { resolveGenreNames } from "./genres.ts";
import { int } from "./internal/scalars.ts";
import { u256ToB64Url } from "./internal/walrus.ts";
import type {
  Cover,
  CoverImage,
  Credit,
  Currency,
  DiscoverItem,
  ListingView,
  PressingDetail,
  PressingPreview,
  PressingView,
  Price,
  RecordAlbum,
  ReleaseDetail,
  SaleDetail,
  SaleView,
  TrackCredits,
  TrackEngineSession,
  TrackView,
  WorkState,
} from "./types.ts";

function withMusicos<A, E>(
  packageId: string,
  effect: (musicos: MusicosService) => Effect.Effect<A, E, Sui>,
): Effect.Effect<A, E | MusicosDeploymentInvalid, Sui> {
  return Effect.gen(function* () {
    const musicos = yield* Musicos;
    return yield* effect(musicos);
  }).pipe(Effect.provide(Musicos.layer({ deployment: { packageId } })));
}

function toCover(view: ReleaseCoverView | null): Cover | null {
  if (!view) return null;
  const image = (ref: CoverImageRef): CoverImage => ({ kind: ref.kind, blobId: u256ToB64Url(ref.blobId) });
  return { still: image(view.still), animated: view.animated ? image(view.animated) : null };
}

export function currencyInfo(type: string | null): Currency {
  if (!type) return { type: null, symbol: "COIN", decimals: 9 };
  if (/::fakeusd::/i.test(type))
    return { type, symbol: "FAKEUSD", decimals: 6 };
  if (type === "0x2::sui::SUI") return { type, symbol: "SUI", decimals: 9 };
  return {
    type,
    symbol: (type.split("::").pop() ?? "COIN").toUpperCase(),
    decimals: 9,
  };
}

function toPressingView(pressing: ContractPressing): PressingView {
  return {
    id: pressing.id,
    releaseId: pressing.releaseId,
    edition: pressing.edition,
    supply: pressing.supply,
    maxSupply: pressing.maxSupply,
    distributors: [...pressing.distributors],
  };
}

function toListingView(listing: ContractListing): ListingView {
  const price: Price = {
    kind: listing.pricing.kind,
    amount: listing.pricing.amount,
  };
  return {
    id: listing.id,
    pressingId: listing.pressingId,
    releaseId: listing.releaseId,
    pricing: price,
    currency: currencyInfo(listing.currencyType),
    state: listing.state,
    totalProceeds: listing.totalProceeds,
  };
}

function toSaleView(
  pressing: ContractPressing,
  listing: ContractListing,
): SaleView {
  return { pressing: toPressingView(pressing), listing: toListingView(listing) };
}

export const getPressingView = Effect.fn("getPressingView")(function* (
  pressingId: string,
  config: MisoConfig,
): Effect.fn.Return<PressingView | null, DecodeError | ObjectUnavailable | TransportError, Sui> {
  const sales = requireRecordSalesDeployment(config.recordSales);
  const pressing = yield* getPressing(pressingId, sales.recordPackageId);
  return pressing ? toPressingView(pressing) : null;
});

export const getListingView = Effect.fn("getListingView")(function* (
  pressingId: string,
  currencyType: string,
  config: MisoConfig,
): Effect.fn.Return<ListingView | null, DecodeError | ObjectUnavailable | TransportError, Sui> {
  const sales = requireRecordSalesDeployment(config.recordSales);
  const listingId = deriveListingId(pressingId, currencyType, sales.recordShopPackageId);
  const listing = yield* getListing(listingId, sales.recordShopPackageId);
  return listing ? toListingView(listing) : null;
});

function toWorkState(state: Release["state"]): WorkState {
  return state.type === "Published"
    ? { type: "Published", timestampMs: state.timestampMs }
    : { type: "Initialized" };
}

function toCredits(credits: readonly CreditView[] | null): Credit[] {
  return (credits ?? []).map((c) => ({
    partyId: c.partyId,
    displayName: c.displayName,
    roles: [...c.roles],
  }));
}

export function primaryArtistNames(credits: Credit[]): string[] {
  return credits
    .filter((c) => c.roles.includes("Primary"))
    .map((c) => c.displayName);
}

export interface TrackAudio {
  masters?: Partial<Record<string, RecordingMasterView>>;
  masterBlobIds?: Partial<Record<string, string>>;
  transcodeQuiltIds?: Partial<Record<string, string>>;
  engineSessions?: Partial<Record<string, TrackEngineSession>>;
}

export function toTracks(
  release: Release,
  audio: TrackAudio,
  works: WorksById,
): Effect.Effect<TrackView[], DecodeError> {
  return Effect.forEach(release.tracks, (track, index) => Effect.gen(function* () {
    const master = audio.masters?.[track.recordingId];
    const masterBlobId = audio.masterBlobIds?.[track.recordingId];
    const transcodeQuiltId = audio.transcodeQuiltIds?.[track.recordingId];
    const engineSession = audio.engineSessions?.[track.recordingId];
    const recording = works.recordings[track.recordingId];
    if (!recording) {
      return yield* new DecodeError({
        objectId: ObjectId.make(release.id),
        expectedType: "Recording",
        issue: `release track references unavailable recording ${track.recordingId}`,
      });
    }
    const composition = works.compositions[track.compositionId];
    if (!composition) {
      return yield* new DecodeError({
        objectId: ObjectId.make(release.id),
        expectedType: "Composition",
        issue: `release track references unavailable composition ${track.compositionId}`,
      });
    }
    return {
      no: `${index + 1}`,
      title: composition.title,
      recording,
      composition,
      splitBps: int(track.splitBps.value),
      disc: 1,
      ...(master ? { master } : {}),
      ...(masterBlobId ? { masterBlobId } : {}),
      ...(transcodeQuiltId ? { transcodeQuiltId } : {}),
      ...(engineSession ? { engineSession } : {}),
    };
  }));
}

function b64UrlByRecording(
  ids: Partial<Record<string, string>>,
): Partial<Record<string, string>> {
  const out: Partial<Record<string, string>> = {};
  for (const [recordingId, id] of Object.entries(ids)) {
    if (id) out[recordingId] = u256ToB64Url(id);
  }
  return out;
}

function toTrackEngineSession(view: RecordingEngineSessionView): TrackEngineSession {
  return {
    sessionBlobId: u256ToB64Url(view.sessionBlobId),
    stems: view.stems.map((stem) => ({ digest: stem.digest, blobId: u256ToB64Url(stem.blobId) })),
  };
}

export const readReleaseCover = Effect.fn("readReleaseCover")(function* (
  releaseId: string,
  config: MisoConfig,
): Effect.fn.Return<Cover | null, never, Sui> {
  const { releaseCoverArt } = config.protocol;
  const covers = yield* getReleaseCoversByIds([releaseId], releaseCoverArt).pipe(
    Effect.catch(() => Effect.succeed({} as Partial<Record<string, ReleaseCoverView>>)),
  );
  return toCover(covers[releaseId] ?? null);
});

export type ReleaseResourceInclude = "cover" | "credits" | "kind" | "description";

export interface ReleaseResources {
  release: Release;
  cover?: Cover | null;
  credits?: Credit[];
  kind?: string | null;
  description?: string | null;
}

export const getReleaseResources = Effect.fn("getReleaseResources")(function* (
  releaseId: string,
  config: MisoConfig,
  include: readonly ReleaseResourceInclude[] = [],
): Effect.fn.Return<ReleaseResources, ReleaseNotFoundError | DecodeError | TransportError, Sui> {
  const wantsCover = include.includes("cover");
  const wantsCredits = include.includes("credits");
  const wantsKind = include.includes("kind");
  const wantsDescription = include.includes("description");
  const descriptionFieldId = wantsDescription ? releaseDescriptionFieldId(releaseId, config.protocol.releaseDescription) : null;
  const coverFieldId = wantsCover ? releaseCoverFieldId(releaseId, config.protocol.releaseCoverArt) : null;
  const creditsFieldId = wantsCredits ? releaseCreditsFieldId(releaseId, config.protocol.releaseCredits) : null;
  const kindFieldId = wantsKind ? releaseKindFieldId(releaseId, config.protocol.releaseKind) : null;
  const objectIds = [
    releaseId,
    ...(coverFieldId ? [coverFieldId] : []),
    ...(creditsFieldId ? [creditsFieldId] : []),
    ...(kindFieldId ? [kindFieldId] : []),
    ...(descriptionFieldId ? [descriptionFieldId] : []),
  ];
  const sui = yield* Sui;
  const results = yield* sui.getObjects(objectIds.map((id) => ObjectId.make(id)));
  const contentById = new Map(
    results.flatMap((result, index) => (Result.isSuccess(result) ? [[objectIds[index]!, result.success] as const] : [])),
  );

  const releaseFound = contentById.get(releaseId);
  if (!releaseFound) return yield* new ReleaseNotFoundError({ releaseId });
  const release = yield* parseReleaseObject(releaseId, releaseFound.content);

  let cover: Cover | null | undefined;
  if (wantsCover) {
    const found = coverFieldId ? contentById.get(coverFieldId) : undefined;
    let view: ReleaseCoverView | null = null;
    if (found) {
      try {
        view = parseReleaseCoverContent(found.content);
      } catch {
        view = null;
      }
    }
    cover = toCover(view);
  }

  let credits: Credit[] | undefined;
  if (wantsCredits) {
    const found = creditsFieldId ? contentById.get(creditsFieldId) : undefined;
    let view: CreditView[] = [];
    if (found) {
      try {
        view = parseReleaseCreditsContent(found.content);
      } catch {
        view = [];
      }
    }
    credits = toCredits(view);
  }
  let kind: string | null | undefined;
  if (wantsKind) {
    const found = kindFieldId ? contentById.get(kindFieldId) : undefined;
    kind = found ? parseReleaseKindContent(found.content) : null;
  }
  const descriptionContent = descriptionFieldId ? contentById.get(descriptionFieldId) : undefined;
  const description = descriptionContent ? parseReleaseDescriptionContent(descriptionContent.content) : null;
  return {
    release,
    ...(wantsCover ? { cover: cover ?? null } : {}),
    ...(wantsCredits ? { credits: credits ?? [] } : {}),
    ...(wantsKind ? { kind: kind ?? null } : {}),
    ...(wantsDescription ? { description } : {}),
  };
});

export type ReleaseInclude = "trackCredits";

export interface GetReleaseOptions {
  include?: readonly ReleaseInclude[];
}

export const getReleaseDetail = Effect.fn("getReleaseDetail")(function* (
  releaseId: string,
  config: MisoConfig,
  options: GetReleaseOptions = {},
): Effect.fn.Return<ReleaseDetail, ReleaseNotFoundError | DecodeError | BatchItemError | GraphQLUnavailable | MusicosWorkNotFound | TransportError, Sui | SuiGraphQL> {
  const [{ release, cover, credits, kind, description }, genreIds] = yield* Effect.all([
    getReleaseResources(releaseId, config, [
      "cover",
      "credits",
      "kind",
      "description",
    ]),
    getReleaseGenres(releaseId, config.protocol.releaseGenre).pipe(
      Effect.catch(() => Effect.succeed([] as string[])),
    ),
  ]);
  const genres = yield* resolveGenreNames(genreIds);

  const recordingIds = release.tracks.map((track) => track.recordingId);
  const { recordingStreamingTranscode, recordingEngineSession } = config.protocol;
  const [works, masterAttachments, transcodes, engineSessions, trackCredits] = yield* Effect.all([
    getWorksByIds({
      recordings: recordingIds,
      compositions: release.tracks.map((track) => track.compositionId),
      releases: [],
    }),
    getRecordingMasterAttachments(recordingIds, config.protocol.recordingMaster).pipe(
      Effect.catch(() => Effect.succeed({ masters: {}, blobIds: {} })),
    ),
    recordingStreamingTranscode
      ? getRecordingStreamingTranscodesByIds(recordingIds, recordingStreamingTranscode).pipe(
          Effect.catch(() => Effect.succeed({} as Partial<Record<string, string>>)),
        )
      : Effect.succeed({} as Partial<Record<string, string>>),
    recordingEngineSession
      ? getRecordingEngineSessionsByIds(recordingIds, recordingEngineSession).pipe(
          Effect.catch(() => Effect.succeed({} as Partial<Record<string, RecordingEngineSessionView>>)),
        )
      : Effect.succeed({} as Partial<Record<string, RecordingEngineSessionView>>),
    options.include?.includes("trackCredits")
      ? getTrackCreditsForRecordingIds(recordingIds, config)
      : Effect.succeed(undefined),
  ]);
  const audio: TrackAudio = {
    masters: masterAttachments.masters,
    masterBlobIds: b64UrlByRecording(masterAttachments.blobIds),
    transcodeQuiltIds: b64UrlByRecording(transcodes),
    engineSessions: Object.fromEntries(
      Object.entries(engineSessions).flatMap(([recordingId, view]) =>
        view ? [[recordingId, toTrackEngineSession(view)]] : [],
      ),
    ),
  };

  const creditViews = credits ?? [];
  return {
    id: release.id,
    title: release.title,
    subtitle: null,
    kind: kind ?? null,
    description: description ?? null,
    state: toWorkState(release.state),
    publishedAtMs:
      release.state.type === "Published" ? release.state.timestampMs : null,
    cover: cover ?? null,
    credits: creditViews,
    primaryArtists: primaryArtistNames(creditViews),
    genres,
    discCount: release.tracks.length > 0 ? 1 : 0,
    tracks: yield* toTracks(release, audio, works),
    ...(trackCredits !== undefined ? { trackCredits } : {}),
  };
});

const getTrackCreditsForRecordingIds = Effect.fn("getTrackCreditsForRecordingIds")(function* (
  recordingIds: readonly string[],
  config: MisoConfig,
): Effect.fn.Return<Record<string, TrackCredits>, BatchItemError | GraphQLUnavailable | MusicosWorkNotFound | TransportError, Sui | SuiGraphQL> {
  const { compositionCredits, recordingCredits } = config.protocol;
  const tracks = yield* getTrackCreditsByRecordingIds(recordingIds, {
    misoPackageId: config.deployment.musicos,
    compositionCreditsPackageId: compositionCredits,
    recordingCreditsPackageId: recordingCredits,
  });
  return Object.fromEntries(
    Object.entries(tracks).map(([id, track]) => [
      id,
      {
        compositionCredits: toCredits(track.compositionCredits),
        recordingCredits: {
          credits: toCredits(track.recordingCredits.credits),
          primaryArtistIds: [...track.recordingCredits.primaryArtistIds],
          featuredArtistIds: [...track.recordingCredits.featuredArtistIds],
        },
      } satisfies TrackCredits,
    ]),
  );
});

export const getTrackCredits = Effect.fn("getTrackCredits")(function* (
  releaseId: string,
  config: MisoConfig,
): Effect.fn.Return<
  Record<string, TrackCredits>,
  ReadError | MusicosDeploymentInvalid | MusicosWorkNotFound | BatchItemError | GraphQLUnavailable | TransportError,
  Sui | SuiGraphQL
> {
  const release = yield* withMusicos(config.deployment.musicos, (musicos) => musicos.getReleaseById(ObjectId.make(releaseId)));
  const recordingIds = release.tracks.map((track) => track.recordingId);
  return yield* getTrackCreditsForRecordingIds(recordingIds, config);
});

export const getPressingDetail = Effect.fn("getPressingDetail")(function* (
  pressingId: string,
  config: MisoConfig,
  options: GetReleaseOptions = {},
): Effect.fn.Return<
  PressingDetail | null,
  DecodeError | ReleaseNotFoundError | MusicosWorkNotFound | BatchItemError | GraphQLUnavailable | TransportError,
  Sui | SuiGraphQL
> {
  const pressing = yield* getPressingView(pressingId, config);
  if (!pressing) return null;
  const release = yield* getReleaseDetail(pressing.releaseId, config, options);
  return { pressing, release };
});

export const getPressingSaleDetail = Effect.fn("getPressingSaleDetail")(function* (
  pressingId: string,
  currencyType: string,
  config: MisoConfig,
  options: GetReleaseOptions = {},
): Effect.fn.Return<
  SaleDetail | null,
  DecodeError | ReleaseNotFoundError | MusicosWorkNotFound | BatchItemError | GraphQLUnavailable | TransportError,
  Sui | SuiGraphQL
> {
  const pressing = yield* getPressingView(pressingId, config);
  if (!pressing) return null;

  const [listing, release] = yield* Effect.all([
    getListingView(pressing.id, currencyType, config),
    getReleaseDetail(pressing.releaseId, config, options),
  ]);
  if (!listing) return null;
  return { sale: { pressing, listing }, release };
});

export const getPressingPreview = Effect.fn("getPressingPreview")(function* (
  pressingId: string,
  config: MisoConfig,
): Effect.fn.Return<
  PressingPreview | null,
  DecodeError | ObjectUnavailable | ReleaseNotFoundError | TransportError,
  Sui
> {
  const pressing = yield* getPressingView(pressingId, config);
  if (!pressing) return null;

  const { release, cover } = yield* getReleaseResources(pressing.releaseId, config, ["cover"]);

  return {
    pressingId,
    title: release.title,
    subtitle: null,
    coverUrl: cover ? `${config.walrusAggregatorUrl.replace(/\/$/, "")}/v1/blobs/${cover.still.blobId}` : null,
    edition: pressing.edition,
    supply: pressing.supply,
    maxSupply: pressing.maxSupply,
    trackCount: release.tracks.length,
  };
});

export const getSaleDetail = Effect.fn("getSaleDetail")(function* (
  releaseId: string,
  edition: number,
  currencyType: string,
  config: MisoConfig,
  options: GetReleaseOptions = {},
): Effect.fn.Return<
  SaleDetail | null,
  DecodeError | ObjectDeleted | ObjectUnavailable | ReleaseNotFoundError | MusicosWorkNotFound | BatchItemError | GraphQLUnavailable | TransportError,
  Sui | SuiGraphQL
> {
  const sales = requireRecordSalesDeployment(config.recordSales);
  const sale = yield* getSale({
    releaseId,
    edition,
    currencyType,
    recordPackageId: sales.recordPackageId,
    recordShopPackageId: sales.recordShopPackageId,
  });
  if (!sale.pressing || !sale.listing) return null;
  const release = yield* getReleaseDetail(sale.pressing.releaseId, config, options);
  return { sale: toSaleView(sale.pressing, sale.listing), release };
});

export const getDiscoverShelf = Effect.fn("getDiscoverShelf")(function* (
  config: MisoConfig,
): Effect.fn.Return<
  DiscoverItem[],
  DecodeError | ObjectDeleted | ObjectUnavailable | MusicosDeploymentInvalid | TransportError,
  Sui
> {
  const configuredSales = [...config.discoverSales];
  const sales = requireRecordSalesDeployment(config.recordSales);
  const settled = yield* Effect.forEach(
    configuredSales,
    (configured) =>
      getSale({
        ...configured,
        recordPackageId: sales.recordPackageId,
        recordShopPackageId: sales.recordShopPackageId,
      }).pipe(Effect.map((result) => ({ configured, result }))),
    { concurrency: "unbounded" },
  );
  const available = settled.filter(
    (item): item is typeof item & {
      result: { pressing: ContractPressing; listing: ContractListing };
    } => item.result.pressing !== null && item.result.listing !== null,
  );
  const releaseIds = [...new Set(available.map((item) => item.result.pressing.releaseId))];
  if (releaseIds.length === 0) return [];

  const [releaseResults, coverViews, credits] = yield* Effect.all([
    withMusicos(config.deployment.musicos, (musicos) => musicos.getReleasesByIds(releaseIds.map((id) => ObjectId.make(id)))),
    getReleaseCoversByIds(releaseIds, config.protocol.releaseCoverArt).pipe(
      Effect.catch(() => Effect.succeed({} as Partial<Record<string, ReleaseCoverView>>)),
    ),
    getReleaseCreditsByIds(releaseIds, config.protocol.releaseCredits).pipe(
      Effect.catch(() => Effect.succeed({} as Partial<Record<string, CreditView[]>>)),
    ),
  ]);
  const releases = new Map(
    releaseResults.flatMap((result, index) => (Result.isSuccess(result) ? [[releaseIds[index]!, result.success] as const] : [])),
  );

  return available.flatMap(({ result }) => {
    const releaseId = result.pressing.releaseId;
    const release = releases.get(releaseId);
    if (!release) return [];
    const cover = toCover(coverViews[releaseId] ?? null);
    return [
      {
        sale: toSaleView(result.pressing, result.listing),
        releaseId,
        title: release.title,
        artist: primaryArtistNames(toCredits(credits[releaseId] ?? null)).join(", "),
        coverUrl: cover ? `${config.walrusAggregatorUrl.replace(/\/$/, "")}/v1/blobs/${cover.still.blobId}` : null,
      },
    ];
  });
});

export type RecordAlbumInclude = "release" | "trackCredits";

export interface GetRecordAlbumOptions {
  include?: readonly RecordAlbumInclude[];
}

export const getRecordAlbum = Effect.fn("getRecordAlbum")(function* (
  recordId: string,
  config: MisoConfig,
  options: GetRecordAlbumOptions = {},
): Effect.fn.Return<
  RecordAlbum | null,
  DecodeError | ObjectUnavailable | ReleaseNotFoundError | MusicosWorkNotFound | BatchItemError | GraphQLUnavailable | TransportError,
  Sui | SuiGraphQL
> {
  const sales = requireRecordSalesDeployment(config.recordSales);
  const record = yield* getRecord(recordId, sales.recordPackageId);
  if (!record) return null;
  const releaseId = record.releaseId;
  const includeRelease = options.include?.some((part) => part === "release" || part === "trackCredits") ?? false;
  const release =
    includeRelease && releaseId
      ? yield* getReleaseDetail(releaseId, config, {
          include: options.include?.includes("trackCredits") ? ["trackCredits"] : [],
        })
      : includeRelease
        ? null
        : undefined;
  return {
    recordId,
    releaseId,
    ...(includeRelease ? { release } : {}),
  };
});
