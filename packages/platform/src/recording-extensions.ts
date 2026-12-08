// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { bcs } from "@mysten/sui/bcs";
import type { Transaction, TransactionArgument, TransactionObjectArgument } from "@mysten/sui/transactions";
import { deriveDynamicFieldID, fromHex, toHex } from "@mysten/sui/utils";
import { Effect, Option, Result } from "effect";
import { ObjectId, Sui, type DecodeError, type ObjectUnavailable, type TransportError, type Recipe } from "@unconfirmed/sui-effect";
import { invokeWithAdminCap, type AdminCapAuthority, type ObjectInput } from "./vault.ts";
import * as advisory from "./contracts/recording_advisory/recording_advisory.ts";
import * as language from "./contracts/recording_language/recording_language.ts";
import { Audio } from "./contracts/audio/audio.ts";
import * as recordingMaster from "./contracts/recording_master/recording_master.ts";
import * as engineSession from "./contracts/recording_engine_session/recording_engine_session.ts";
import * as streamingTranscode from "./contracts/recording_streaming_transcode/recording_streaming_transcode.ts";

export interface RecordingExtensionTarget {
  readonly recordingId: ObjectInput;
  readonly authority: AdminCapAuthority;
  readonly recordingShareType: string;
  readonly compositionShareType: string;
}

function object(tx: Transaction, value: ObjectInput): TransactionObjectArgument {
  return typeof value === "string" ? tx.object(value) : value;
}

type Rating = "Explicit" | "NotExplicit" | "Cleaned";
export interface SetRecordingAdvisoryParams extends RecordingExtensionTarget {
  readonly recordingAdvisoryPackageId: string;
  readonly rating: Rating;
}

export function setRecordingAdvisory(p: SetRecordingAdvisoryParams): Recipe {
  return (tx) => {
    const rating = tx.add(
      p.rating === "Explicit" ? advisory.explicit({ package: p.recordingAdvisoryPackageId })
        : p.rating === "NotExplicit" ? advisory.notExplicit({ package: p.recordingAdvisoryPackageId })
          : advisory.cleaned({ package: p.recordingAdvisoryPackageId }),
    );
    invokeWithAdminCap(tx, p.authority, {
      target: `${p.recordingAdvisoryPackageId}::recording_advisory::set_rating`,
      typeArguments: [p.recordingShareType, p.compositionShareType],
      arguments: [object(tx, p.recordingId), rating],
      adminCapIndex: 1,
    });
  };
}

export interface SetRecordingLanguagesParams extends RecordingExtensionTarget {
  readonly recordingLanguagePackageId: string;
  readonly languages: TransactionArgument;
}

export function setRecordingLanguages(p: SetRecordingLanguagesParams): Recipe {
  return (tx) => {
    invokeWithAdminCap(tx, p.authority, {
      target: `${p.recordingLanguagePackageId}::recording_language::set_languages`,
      typeArguments: [p.recordingShareType, p.compositionShareType],
      arguments: [object(tx, p.recordingId), p.languages],
      adminCapIndex: 1,
    });
  };
}

export function setRecordingInstrumental(p: Omit<SetRecordingLanguagesParams, "languages">): Recipe {
  return (tx) => {
    invokeWithAdminCap(tx, p.authority, {
      target: `${p.recordingLanguagePackageId}::recording_language::set_instrumental`,
      typeArguments: [p.recordingShareType, p.compositionShareType],
      arguments: [object(tx, p.recordingId)],
      adminCapIndex: 1,
    });
  };
}

export interface RecordingMasterInput {
  readonly blobId: bigint | string;
  readonly format: string;
  readonly channels: number;
  readonly bitDepth: number;
  readonly sampleRateHz: number;
  readonly samples: bigint | string;
  readonly pcmDigest: string;
}

export interface SetRecordingMasterParams extends RecordingExtensionTarget {
  readonly recordingMasterPackageId: string;
  readonly audioPackageId: string;
  readonly master: RecordingMasterInput;
}

export function setRecordingMaster(p: SetRecordingMasterParams): Recipe {
  if (!/^[0-9a-fA-F]{64}$/.test(p.master.pcmDigest)) throw new Error("Master PCM digest must be 32-byte BLAKE3 hex");
  return (tx) => {
    const m = p.master;
    const audio = tx.moveCall({ target: `${p.audioPackageId}::audio::new`, arguments: [
      tx.pure.string(m.format), tx.pure.u8(m.channels), tx.pure.u8(m.bitDepth),
      tx.pure.u32(m.sampleRateHz), tx.pure.u64(m.samples), tx.pure.vector("u8", Array.from(fromHex(m.pcmDigest))),
      tx.pure.u256(m.blobId),
    ] });
    invokeWithAdminCap(tx, p.authority, {
      target: `${p.recordingMasterPackageId}::recording_master::set_master`,
      typeArguments: [p.recordingShareType, p.compositionShareType],
      arguments: [object(tx, p.recordingId), audio], adminCapIndex: 1,
    });
  };
}

const MasterField = bcs.struct("Field", { id: bcs.Address, name: recordingMaster.ExtensionKey, value: Audio });
export function recordingMasterFieldId(recordingId: string, packageId: string): string {
  return deriveDynamicFieldID(recordingId, `${packageId}::recording_master::ExtensionKey`, recordingMaster.ExtensionKey.serialize([false]).toBytes());
}
export function parseRecordingMasterContent(content: Uint8Array) {
  return MasterField.parse(content).value;
}
export function getRecordingMastersByIds(recordingIds: readonly string[], packageId: string) {
  return readSoftFields(recordingIds, (id) => recordingMasterFieldId(id, packageId), parseRecordingMasterContent);
}
export const getRecordingMaster = Effect.fn("getRecordingMaster")(function* (recordingId: string, packageId: string) {
  const masters = yield* getRecordingMastersByIds([recordingId], packageId);
  return masters[recordingId] ?? null;
});

export type RecordingMasterView = ReturnType<typeof parseRecordingMasterContent>;

export function getRecordingMasterAttachments(recordingIds: readonly string[], packageId?: string) {
  return Effect.gen(function* () {
    const masters = packageId ? yield* getRecordingMastersByIds(recordingIds, packageId)
      : ({} as Partial<Record<string, RecordingMasterView>>);
    const blobIds: Partial<Record<string, string>> = Object.fromEntries(
      Object.entries(masters).map(([id, audio]) => [id, String(audio!.blob_id)]),
    );
    return { masters, blobIds };
  });
}

export function getRecordingMasterBlobIds(recordingIds: readonly string[], packageId?: string) {
  return getRecordingMasterAttachments(recordingIds, packageId).pipe(Effect.map(({ blobIds }) => blobIds));
}

export interface SetRecordingStreamingTranscodeParams extends RecordingExtensionTarget {
  readonly recordingStreamingTranscodePackageId: string;
  readonly oriPackageId: string;
  readonly quiltId: bigint | string;
}

export function setRecordingStreamingTranscode(
  p: SetRecordingStreamingTranscodeParams,
): Recipe {
  return (tx) => {
    const quilt = tx.moveCall({
      target: `${p.oriPackageId}::data::new_quilt`,
      arguments: [tx.pure.u256(p.quiltId)],
    });
    const transcode = tx.add(streamingTranscode._new({
      package: p.recordingStreamingTranscodePackageId,
      arguments: [quilt],
    }));
    invokeWithAdminCap(tx, p.authority, {
      target: `${p.recordingStreamingTranscodePackageId}::recording_streaming_transcode::set_streaming_transcode`,
      typeArguments: [p.recordingShareType, p.compositionShareType],
      arguments: [object(tx, p.recordingId), transcode],
      adminCapIndex: 1,
    });
  };
}

export type UnsetRecordingStreamingTranscodeParams = Omit<
  SetRecordingStreamingTranscodeParams,
  "oriPackageId" | "quiltId"
>;

export interface RecordingEngineSessionStemInput {
  readonly digest: Uint8Array | string;
  readonly blobId: bigint | string;
}

export interface SetRecordingEngineSessionParams extends RecordingExtensionTarget {
  readonly recordingEngineSessionPackageId: string;
  readonly sessionBlobId: bigint | string;
  readonly stems: readonly RecordingEngineSessionStemInput[];
}

const STEM_DIGEST_BYTES = 32;

function stemDigestBytes(digest: Uint8Array | string): Uint8Array {
  const bytes = typeof digest === "string" ? fromHex(digest) : digest;
  if (bytes.length !== STEM_DIGEST_BYTES) {
    throw new Error(`stem digest must be ${STEM_DIGEST_BYTES} bytes`);
  }
  return bytes;
}

function compareBytes(a: Uint8Array, b: Uint8Array): number {
  for (let index = 0; index < a.length; index += 1) {
    if (a[index] !== b[index]) return a[index]! - b[index]!;
  }
  return 0;
}

export function setRecordingEngineSession(p: SetRecordingEngineSessionParams): Recipe {
  const stems = p.stems
    .map((stem) => ({ digest: stemDigestBytes(stem.digest), blobId: stem.blobId }))
    .sort((a, b) => compareBytes(a.digest, b.digest));
  for (let index = 1; index < stems.length; index += 1) {
    if (compareBytes(stems[index - 1]!.digest, stems[index]!.digest) === 0) {
      throw new Error(`duplicate stem digest ${toHex(stems[index]!.digest)}`);
    }
  }
  return (tx) => {
    const pkg = p.recordingEngineSessionPackageId;
    const sessionBlob = tx.pure.u256(p.sessionBlobId);
    const stemValues = stems.map((stem) => tx.add(engineSession.newStem({
      package: pkg,
      arguments: [
        tx.pure.vector("u8", Array.from(stem.digest)),
        tx.pure.u256(stem.blobId),
      ],
    })));
    const stemVector = tx.makeMoveVec({
      type: `${pkg}::recording_engine_session::Stem`,
      elements: stemValues,
    });
    const session = tx.add(engineSession._new({
      package: pkg,
      arguments: [sessionBlob, stemVector],
    }));
    invokeWithAdminCap(tx, p.authority, {
      target: `${pkg}::recording_engine_session::set_engine_session`,
      typeArguments: [p.recordingShareType, p.compositionShareType],
      arguments: [object(tx, p.recordingId), session],
      adminCapIndex: 1,
    });
  };
}

export type UnsetRecordingEngineSessionParams = Omit<
  SetRecordingEngineSessionParams,
  "sessionBlobId" | "stems"
>;

export function unsetRecordingEngineSession(p: UnsetRecordingEngineSessionParams): Recipe {
  return (tx) => {
    invokeWithAdminCap(tx, p.authority, {
      target: `${p.recordingEngineSessionPackageId}::recording_engine_session::unset_engine_session`,
      typeArguments: [p.recordingShareType, p.compositionShareType],
      arguments: [object(tx, p.recordingId)],
      adminCapIndex: 1,
    });
  };
}

export function unsetRecordingStreamingTranscode(
  p: UnsetRecordingStreamingTranscodeParams,
): Recipe {
  return (tx) => {
    invokeWithAdminCap(tx, p.authority, {
      target: `${p.recordingStreamingTranscodePackageId}::recording_streaming_transcode::unset_streaming_transcode`,
      typeArguments: [p.recordingShareType, p.compositionShareType],
      arguments: [object(tx, p.recordingId)],
      adminCapIndex: 1,
    });
  };
}

const StreamingTranscodeField = bcs.struct("Field", {
  id: bcs.Address,
  name: streamingTranscode.ExtensionKey,
  value: streamingTranscode.StreamingTranscode,
});
const STREAMING_TRANSCODE_KEY_BYTES = streamingTranscode.ExtensionKey.serialize([false]).toBytes();

export function parseRecordingStreamingTranscodeContent(content: Uint8Array): string {
  return String(StreamingTranscodeField.parse(content).value.quilt.quilt_id);
}

export function recordingStreamingTranscodeFieldId(
  recordingId: string,
  recordingStreamingTranscodePackageId: string,
): string {
  return deriveDynamicFieldID(
    recordingId,
    `${recordingStreamingTranscodePackageId}::recording_streaming_transcode::ExtensionKey`,
    STREAMING_TRANSCODE_KEY_BYTES,
  );
}

export const getRecordingStreamingTranscode = Effect.fn("getRecordingStreamingTranscode")(function* (
  recordingId: string,
  recordingStreamingTranscodePackageId: string,
): Effect.fn.Return<string | null, TransportError, Sui> {
  const found = yield* getRecordingStreamingTranscodesByIds([recordingId], recordingStreamingTranscodePackageId);
  return found[recordingId] ?? null;
});

export function getRecordingStreamingTranscodesByIds(
  recordingIdsInput: readonly string[],
  recordingStreamingTranscodePackageId: string,
): Effect.Effect<Partial<Record<string, string>>, TransportError, Sui> {
  return readSoftFields(
    recordingIdsInput,
    (recordingId) => recordingStreamingTranscodeFieldId(recordingId, recordingStreamingTranscodePackageId),
    parseRecordingStreamingTranscodeContent,
  );
}

const readSoftFields = Effect.fn("readSoftFields")(function* <T>(
  recordingIdsInput: readonly string[],
  fieldIdOf: (recordingId: string) => string,
  parse: (content: Uint8Array) => T,
): Effect.fn.Return<Partial<Record<string, T>>, TransportError, Sui> {
  const recordingIds = [...new Set(recordingIdsInput)];
  if (recordingIds.length === 0) return {};
  const fieldIds = recordingIds.map(fieldIdOf);
  const sui = yield* Sui;
  const results = yield* sui.getObjects(fieldIds.map((id) => ObjectId.make(id)));
  const out: Partial<Record<string, T>> = {};
  recordingIds.forEach((recordingId, index) => {
    const found = results[index]!;
    if (!Result.isSuccess(found)) return;
    try {
      out[recordingId] = parse(found.success.content);
    } catch {
    }
  });
  return out;
});

export interface RecordingEngineSessionView {
  readonly sessionBlobId: string;
  readonly stems: readonly { readonly digest: string; readonly blobId: string }[];
}

const EngineSessionField = bcs.struct("Field", {
  id: bcs.Address,
  name: engineSession.ExtensionKey,
  value: engineSession.EngineSession,
});
const ENGINE_SESSION_KEY_BYTES = engineSession.ExtensionKey.serialize([false]).toBytes();

export function parseRecordingEngineSessionContent(content: Uint8Array): RecordingEngineSessionView {
  const { value } = EngineSessionField.parse(content);
  return {
    sessionBlobId: String(value.blob_id),
    stems: value.stems.map((stem) => ({ digest: toHex(Uint8Array.from(stem.digest)), blobId: String(stem.blob_id) })),
  };
}

export function recordingEngineSessionFieldId(
  recordingId: string,
  recordingEngineSessionPackageId: string,
): string {
  return deriveDynamicFieldID(
    recordingId,
    `${recordingEngineSessionPackageId}::recording_engine_session::ExtensionKey`,
    ENGINE_SESSION_KEY_BYTES,
  );
}

export const getRecordingEngineSession = Effect.fn("getRecordingEngineSession")(function* (
  recordingId: string,
  recordingEngineSessionPackageId: string,
): Effect.fn.Return<RecordingEngineSessionView | null, DecodeError | ObjectUnavailable | TransportError, Sui> {
  const fieldId = recordingEngineSessionFieldId(recordingId, recordingEngineSessionPackageId);
  const sui = yield* Sui;
  const found = yield* sui.getObjectOption(ObjectId.make(fieldId));
  if (Option.isNone(found)) return null;
  return parseRecordingEngineSessionContent(found.value.content);
});

export function getRecordingEngineSessionsByIds(
  recordingIdsInput: readonly string[],
  recordingEngineSessionPackageId: string,
): Effect.Effect<Partial<Record<string, RecordingEngineSessionView>>, TransportError, Sui> {
  return readSoftFields(
    recordingIdsInput,
    (recordingId) => recordingEngineSessionFieldId(recordingId, recordingEngineSessionPackageId),
    parseRecordingEngineSessionContent,
  );
}
