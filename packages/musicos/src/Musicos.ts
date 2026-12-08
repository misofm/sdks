// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { bcs } from "@mysten/sui/bcs";
import { Config, Context, Effect, Layer, Option, Result, Schema, Stream } from "effect";
import {
  BuildError,
  DecodeError,
  ObjectId,
  type Recipe,
  StructTag,
  Sui,
  SuiAddress,
  SuiSchema,
  type BatchItemError,
  type ObjectDeleted,
  type ObjectNotFound,
  type ObjectUnavailable,
  type SimulationFailed,
  type TransportError,
} from "@unconfirmed/sui-effect";
import * as release from "./contracts/musicos/release.ts";
import {
  MISO_DEPLOYMENTS,
  normalizeMisoDeployment,
  normalizeMisoProtocolDeployment,
  protocolDeployment,
  type MisoDeployment,
  type MisoProtocolDeployment,
} from "./deployments.ts";
import { MusicosDeploymentInvalid, MusicosTreasuryCapNotFound } from "./errors.ts";
import { asU64, asU256, type UnsignedInput } from "./numeric.ts";
import * as schema from "./schema.ts";
import { extractTypeParam, extractTypeParams2 } from "./type-params.ts";
import {
  Composition,
  CompositionAdminCap,
  Recording,
  RecordingAdminCap,
  Release,
  ReleaseAdminCap,
  ReleaseRegistry,
} from "./types.ts";

export interface MusicosOptions {
  readonly deployment?: MisoProtocolDeployment | MisoDeployment;
}

export type ReadError = ObjectNotFound | ObjectDeleted | ObjectUnavailable | DecodeError | TransportError;

export type OwnedReadError = DecodeError | TransportError;

export interface DeriveTargetReleaseIdParams {
  readonly sender: SuiAddress;
  readonly recordingIds: ReadonlyArray<ObjectId>;
  readonly splitBps: ReadonlyArray<UnsignedInput>;
  readonly nonce: UnsignedInput;
  readonly releaseRegistryId: ObjectId;
}

export interface MusicosService {
  readonly packageId: ObjectId;
  readonly deployment: MisoProtocolDeployment;

  readonly getCompositionById: (id: ObjectId) => Effect.Effect<Composition, ReadError>;
  readonly getCompositionsByIds: (
    ids: ReadonlyArray<ObjectId>,
  ) => Effect.Effect<ReadonlyArray<Result.Result<Composition, BatchItemError>>, TransportError>;
  readonly getCompositionShareType: (id: ObjectId) => Effect.Effect<string, ReadError>;
  readonly getCompositionAdminCapById: (id: ObjectId) => Effect.Effect<CompositionAdminCap, ReadError>;
  readonly getOwnedCompositionAdminCaps: (owner: SuiAddress) => Effect.Effect<ReadonlyArray<CompositionAdminCap>, OwnedReadError>;

  readonly getRecordingById: (id: ObjectId) => Effect.Effect<Recording, ReadError>;
  readonly getRecordingsByIds: (
    ids: ReadonlyArray<ObjectId>,
  ) => Effect.Effect<ReadonlyArray<Result.Result<Recording, BatchItemError>>, TransportError>;
  readonly getRecordingShareType: (id: ObjectId) => Effect.Effect<string, ReadError>;
  readonly getRecordingShareTypes: (id: ObjectId) => Effect.Effect<readonly [string, string], ReadError>;
  readonly getRecordingAdminCapById: (id: ObjectId) => Effect.Effect<RecordingAdminCap, ReadError>;
  readonly getOwnedRecordingAdminCaps: (owner: SuiAddress) => Effect.Effect<ReadonlyArray<RecordingAdminCap>, OwnedReadError>;

  readonly getReleaseById: (id: ObjectId) => Effect.Effect<Release, ReadError>;
  readonly getReleasesByIds: (
    ids: ReadonlyArray<ObjectId>,
  ) => Effect.Effect<ReadonlyArray<Result.Result<Release, BatchItemError>>, TransportError>;
  readonly getReleaseRegistryById: (id: ObjectId) => Effect.Effect<ReleaseRegistry, ReadError>;
  readonly getReleaseAdminCapById: (id: ObjectId) => Effect.Effect<ReleaseAdminCap, ReadError>;
  readonly getOwnedReleaseAdminCaps: (owner: SuiAddress) => Effect.Effect<ReadonlyArray<ReleaseAdminCap>, OwnedReadError>;

  readonly getShareCurrencyType: (currencyId: ObjectId) => Effect.Effect<string, ReadError>;
  readonly getShareCurrencyTreasuryCap: (
    shareType: string,
    owner: SuiAddress,
  ) => Effect.Effect<ObjectId, MusicosTreasuryCapNotFound | DecodeError | TransportError>;

  readonly view: {
    readonly deriveTargetReleaseId: (
      params: DeriveTargetReleaseIdParams,
    ) => Effect.Effect<ObjectId, SimulationFailed | BuildError | DecodeError | TransportError>;
  };
}

const bareCompositionAdminCapType = (packageId: string) => `${packageId}::composition::CompositionAdminCap`;
const bareRecordingAdminCapType = (packageId: string) => `${packageId}::recording::RecordingAdminCap`;
const bareReleaseAdminCapType = (packageId: string) => `${packageId}::release::ReleaseAdminCap`;

const shareTypeError = (objectId: ObjectId, expectedType: string) => (cause: unknown) =>
  new DecodeError({ objectId, expectedType, issue: cause instanceof Error ? cause.message : String(cause) });

const make = (deployment: MisoProtocolDeployment): Effect.Effect<MusicosService, never, Sui> =>
  Effect.gen(function* () {
    const sui = yield* Sui;
    const packageId = ObjectId.make(deployment.packageId);

    const CompositionContent = schema.compositionContent(deployment.packageId);
    const CompositionAdminCapContent = schema.compositionAdminCapContent(deployment.packageId);
    const RecordingContent = schema.recordingContent(deployment.packageId);
    const RecordingAdminCapContent = schema.recordingAdminCapContent(deployment.packageId);
    const ReleaseContent = schema.releaseContent(deployment.packageId);
    const ReleaseRegistryContent = schema.releaseRegistryContent(deployment.packageId);
    const ReleaseAdminCapContent = schema.releaseAdminCapContent(deployment.packageId);

    const getCompositionById = Effect.fn("Musicos.getCompositionById")(function* (id: ObjectId) {
      const object = yield* sui.getObject(id, { schema: CompositionContent });
      return object.content;
    }, Effect.provideService(Sui, sui));

    const getCompositionsByIds = Effect.fn("Musicos.getCompositionsByIds")(function* (ids: ReadonlyArray<ObjectId>) {
      const results = yield* sui.getObjects(ids, { schema: CompositionContent });
      return results.map((result) => Result.map(result, (object) => object.content));
    }, Effect.provideService(Sui, sui));

    const getCompositionShareType = Effect.fn("Musicos.getCompositionShareType")(function* (id: ObjectId) {
      const object = yield* sui.getObject(id);
      return yield* Effect.try({
        try: () => extractTypeParam(object.type),
        catch: shareTypeError(id, `${deployment.packageId}::composition::Composition`),
      });
    }, Effect.provideService(Sui, sui));

    const getCompositionAdminCapById = Effect.fn("Musicos.getCompositionAdminCapById")(function* (id: ObjectId) {
      const object = yield* sui.getObject(id, { schema: CompositionAdminCapContent });
      const shareType = yield* Effect.try({
        try: () => extractTypeParam(object.type),
        catch: shareTypeError(id, bareCompositionAdminCapType(deployment.packageId)),
      });
      return new CompositionAdminCap({ id: object.id, shareType });
    }, Effect.provideService(Sui, sui));

    const getOwnedCompositionAdminCaps = Effect.fn("Musicos.getOwnedCompositionAdminCaps")(function* (owner: SuiAddress) {
      const capType = StructTag.make(bareCompositionAdminCapType(deployment.packageId));
      const objects = yield* Stream.runCollect(sui.streamOwnedObjects(owner, { type: capType }));
      return yield* Effect.forEach(objects, (object) =>
        Effect.gen(function* () {
          const content = yield* SuiSchema.decode(CompositionAdminCapContent, object.content, {
            objectId: object.id,
            actualType: object.type,
          });
          const shareType = yield* Effect.try({
            try: () => extractTypeParam(object.type),
            catch: shareTypeError(object.id, capType),
          });
          return new CompositionAdminCap({ id: content.id, shareType });
        }),
      );
    }, Effect.provideService(Sui, sui));

    const getRecordingById = Effect.fn("Musicos.getRecordingById")(function* (id: ObjectId) {
      const object = yield* sui.getObject(id, { schema: RecordingContent });
      return object.content;
    }, Effect.provideService(Sui, sui));

    const getRecordingsByIds = Effect.fn("Musicos.getRecordingsByIds")(function* (ids: ReadonlyArray<ObjectId>) {
      const results = yield* sui.getObjects(ids, { schema: RecordingContent });
      return results.map((result) => Result.map(result, (object) => object.content));
    }, Effect.provideService(Sui, sui));

    const getRecordingShareTypes = Effect.fn("Musicos.getRecordingShareTypes")(function* (id: ObjectId) {
      const object = yield* sui.getObject(id);
      return yield* Effect.try({
        try: () => extractTypeParams2(object.type),
        catch: shareTypeError(id, `${deployment.packageId}::recording::Recording`),
      });
    }, Effect.provideService(Sui, sui));

    const getRecordingShareType = Effect.fn("Musicos.getRecordingShareType")(function* (id: ObjectId) {
      const [recordingShareType] = yield* getRecordingShareTypes(id);
      return recordingShareType;
    }, Effect.provideService(Sui, sui));

    const getRecordingAdminCapById = Effect.fn("Musicos.getRecordingAdminCapById")(function* (id: ObjectId) {
      const object = yield* sui.getObject(id, { schema: RecordingAdminCapContent });
      const shareType = yield* Effect.try({
        try: () => extractTypeParam(object.type),
        catch: shareTypeError(id, bareRecordingAdminCapType(deployment.packageId)),
      });
      return new RecordingAdminCap({ id: object.id, shareType });
    }, Effect.provideService(Sui, sui));

    const getOwnedRecordingAdminCaps = Effect.fn("Musicos.getOwnedRecordingAdminCaps")(function* (owner: SuiAddress) {
      const capType = StructTag.make(bareRecordingAdminCapType(deployment.packageId));
      const objects = yield* Stream.runCollect(sui.streamOwnedObjects(owner, { type: capType }));
      return yield* Effect.forEach(objects, (object) =>
        Effect.gen(function* () {
          const content = yield* SuiSchema.decode(RecordingAdminCapContent, object.content, {
            objectId: object.id,
            actualType: object.type,
          });
          const shareType = yield* Effect.try({
            try: () => extractTypeParam(object.type),
            catch: shareTypeError(object.id, capType),
          });
          return new RecordingAdminCap({ id: content.id, shareType });
        }),
      );
    }, Effect.provideService(Sui, sui));

    const getReleaseById = Effect.fn("Musicos.getReleaseById")(function* (id: ObjectId) {
      const object = yield* sui.getObject(id, { schema: ReleaseContent });
      return object.content;
    }, Effect.provideService(Sui, sui));

    const getReleasesByIds = Effect.fn("Musicos.getReleasesByIds")(function* (ids: ReadonlyArray<ObjectId>) {
      const results = yield* sui.getObjects(ids, { schema: ReleaseContent });
      return results.map((result) => Result.map(result, (object) => object.content));
    }, Effect.provideService(Sui, sui));

    const getReleaseRegistryById = Effect.fn("Musicos.getReleaseRegistryById")(function* (id: ObjectId) {
      const object = yield* sui.getObject(id, { schema: ReleaseRegistryContent });
      return object.content;
    }, Effect.provideService(Sui, sui));

    const getReleaseAdminCapById = Effect.fn("Musicos.getReleaseAdminCapById")(function* (id: ObjectId) {
      const object = yield* sui.getObject(id, { schema: ReleaseAdminCapContent });
      return object.content;
    }, Effect.provideService(Sui, sui));

    const getOwnedReleaseAdminCaps = Effect.fn("Musicos.getOwnedReleaseAdminCaps")(function* (owner: SuiAddress) {
      const capType = StructTag.make(bareReleaseAdminCapType(deployment.packageId));
      const objects = yield* Stream.runCollect(sui.streamOwnedObjects(owner, { type: capType }));
      return yield* Effect.forEach(objects, (object) =>
        SuiSchema.decode(ReleaseAdminCapContent, object.content, { objectId: object.id, actualType: object.type }),
      );
    }, Effect.provideService(Sui, sui));

    const getShareCurrencyType = Effect.fn("Musicos.getShareCurrencyType")(function* (id: ObjectId) {
      const object = yield* sui.getObject(id, { expectedType: "0x2::coin::Currency" });
      return yield* Effect.try({
        try: () => extractTypeParam(object.type),
        catch: shareTypeError(id, "0x2::coin::Currency"),
      });
    }, Effect.provideService(Sui, sui));

    const getShareCurrencyTreasuryCap = Effect.fn("Musicos.getShareCurrencyTreasuryCap")(function* (
      shareType: string,
      owner: SuiAddress,
    ) {
      const capType = yield* Schema.decodeUnknownEffect(StructTag)(`0x2::coin::TreasuryCap<${shareType}>`).pipe(
        Effect.mapError((issue) => new DecodeError({ expectedType: "0x2::coin::TreasuryCap<_>", issue: issue.message })),
      );
      const objects = yield* Stream.runCollect(sui.streamOwnedObjects(owner, { type: capType }));
      const first = objects[0];
      if (first === undefined) {
        return yield* new MusicosTreasuryCapNotFound({ shareType, owner });
      }
      return first.id;
    }, Effect.provideService(Sui, sui));

    const deriveTargetReleaseId = Effect.fn("Musicos.view.deriveTargetReleaseId")(function* (
      params: DeriveTargetReleaseIdParams,
    ) {
      const recipe: Recipe = (tx) => {
        if (params.recordingIds.length !== params.splitBps.length) {
          throw new Error(
            `deriveTargetReleaseId: recordingIds (${params.recordingIds.length}) and splitBps (${params.splitBps.length}) length mismatch.`,
          );
        }
        tx.add(
          release.deriveTargetReleaseId({
            package: deployment.packageId,
            arguments: [
              params.releaseRegistryId,
              [...params.recordingIds],
              params.splitBps.map((v) => asU64("track split bps", v)),
              asU256("release nonce", params.nonce),
            ],
          }),
        );
      };
      const address = yield* sui.view(recipe, bcs.Address, { sender: params.sender });
      return ObjectId.make(address);
    }, Effect.provideService(Sui, sui));

    return {
      packageId,
      deployment,
      getCompositionById,
      getCompositionsByIds,
      getCompositionShareType,
      getCompositionAdminCapById,
      getOwnedCompositionAdminCaps,
      getRecordingById,
      getRecordingsByIds,
      getRecordingShareType,
      getRecordingShareTypes,
      getRecordingAdminCapById,
      getOwnedRecordingAdminCaps,
      getReleaseById,
      getReleasesByIds,
      getReleaseRegistryById,
      getReleaseAdminCapById,
      getOwnedReleaseAdminCaps,
      getShareCurrencyType,
      getShareCurrencyTreasuryCap,
      view: { deriveTargetReleaseId },
    };
  });

function isFullDeployment(deployment: MisoProtocolDeployment | MisoDeployment): deployment is MisoDeployment {
  return "musicos" in deployment;
}

const deploymentInvalid = (cause: unknown): MusicosDeploymentInvalid =>
  new MusicosDeploymentInvalid({ message: cause instanceof Error ? cause.message : String(cause) });

const resolveDeployment = (options: MusicosOptions): Effect.Effect<MisoProtocolDeployment, MusicosDeploymentInvalid, Sui> =>
  Effect.gen(function* () {
    const supplied = options.deployment;
    if (supplied !== undefined) {
      return yield* Effect.try({
        try: () =>
          isFullDeployment(supplied) ? protocolDeployment(normalizeMisoDeployment(supplied)) : normalizeMisoProtocolDeployment(supplied),
        catch: deploymentInvalid,
      });
    }
    const sui = yield* Sui;
    const bundled = (MISO_DEPLOYMENTS as Partial<Record<string, MisoDeployment>>)[sui.network];
    if (bundled === undefined) {
      return yield* new MusicosDeploymentInvalid({
        message: `@misofm/musicos: no verified Miso deployment is bundled for network "${sui.network}". Pass an explicit deployment.`,
      });
    }
    return protocolDeployment(bundled);
  });

const TEST_PACKAGE_ID = `0x${"7".repeat(64)}`;

export class Musicos extends Context.Service<Musicos, MusicosService>()("@misofm/musicos/Musicos") {
  static readonly layer = (options: MusicosOptions = {}): Layer.Layer<Musicos, MusicosDeploymentInvalid, Sui> =>
    Layer.unwrap(Effect.map(resolveDeployment(options), (deployment) => Layer.effect(Musicos, make(deployment))));

  static readonly layerConfig: Layer.Layer<Musicos, Config.ConfigError | MusicosDeploymentInvalid, Sui> = Layer.unwrap(
    Effect.gen(function* () {
      const packageId = yield* Config.NonEmptyString("PACKAGE_ID").pipe(Config.nested("MUSICOS"), Config.option);
      return Musicos.layer(Option.isSome(packageId) ? { deployment: { packageId: packageId.value } } : undefined);
    }),
  );

  static readonly layerTest = (state: { readonly packageId?: string } = {}): Layer.Layer<Musicos, never, Sui> =>
    Layer.effect(Musicos, make(protocolDeployment(normalizeMisoDeployment({ musicos: state.packageId ?? TEST_PACKAGE_ID }))));
}
