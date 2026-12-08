// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import * as listingContract from "../contracts/record_shop/listing.ts";
import { extractTypeParams2, Musicos, type MusicosDeploymentInvalid, type MusicosService, type MusicosWorkNotFound } from "@misofm/musicos";
import { normalizeStructTag, normalizeSuiAddress } from "@mysten/sui/utils";
import { Effect, Result } from "effect";
import {
  GraphQLUnavailable,
  ObjectId,
  Sui,
  SuiGraphQL,
  TransportError,
  type BatchItemError,
  type DecodeError,
  type TransactionNotFound,
} from "@unconfirmed/sui-effect";
import { getPressingDetail } from "./catalog.ts";
import { int } from "./internal/scalars.ts";
import { requireRecordSalesDeployment } from "../deployments.ts";
import { MalformedRecordSoldEventError, ReceiptNotFoundError, ReleaseNotFoundError, RecordPurchaseNotFoundError } from "../errors.ts";
import type { MisoConfig } from "./config.ts";
import type { Price, PressingDetail, PurchaseReceipt, RecordSale, TrackRoyalty } from "./types.ts";
import { getWorkAddressesByShareTypes } from "./works.ts";

const BPS = 10_000n;
const U64_MAX = (1n << 64n) - 1n;

const RECORD_SOLD_EVENT_NAME = "listing::RecordSoldEvent";

const FULLNODE_WAIT_MS = 5_000;

type CompositionRates = Record<string, number | undefined>;

const graphqlError = (method: string) => (cause: unknown): GraphQLUnavailable | TransportError =>
  cause instanceof GraphQLUnavailable ? cause : TransportError.fromUnknown(method, cause);

function withMusicos<A, E>(
  packageId: string,
  effect: (musicos: MusicosService) => Effect.Effect<A, E, Sui>,
): Effect.Effect<A, E | MusicosDeploymentInvalid, Sui> {
  return Effect.gen(function* () {
    const musicos = yield* Musicos;
    return yield* effect(musicos);
  }).pipe(Effect.provide(Musicos.layer({ deployment: { packageId } })));
}

function coerceU64(v: unknown): bigint | null {
  const value = typeof v === "bigint"
    ? v
    : typeof v === "number" && Number.isSafeInteger(v)
      ? BigInt(v)
      : typeof v === "string" && /^\d+$/.test(v)
        ? BigInt(v)
        : null;
  return value !== null && value >= 0n && value <= U64_MAX ? value : null;
}

function priceFromRichFields(
  pricingIsFixed: unknown,
  priceValue: unknown,
): Price | null {
  if (typeof pricingIsFixed !== "boolean") return null;
  const amount = coerceU64(priceValue);
  return amount == null || amount <= 0n
    ? null
    : { kind: pricingIsFixed ? "fixed" : "floor", amount: amount.toString() };
}

function utf8ByteVector(value: unknown): string | null {
  let bytes: number[];
  if (typeof value === "string") {
    if (value.length === 0 || value.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) return null;
    try {
      const binary = atob(value);
      const canonical = btoa(binary);
      if (canonical !== value) return null;
      bytes = Array.from(binary, (char) => char.charCodeAt(0));
    } catch {
      return null;
    }
  } else if (Array.isArray(value) || value instanceof Uint8Array) {
    bytes = Array.from(value);
  } else {
    return null;
  }
  if (!bytes.every((byte) => typeof byte === "number" && Number.isInteger(byte) && byte >= 0 && byte <= 255)) {
    return null;
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(bytes));
  } catch {
    return null;
  }
}

function typeName(value: unknown): string | null {
  const raw = typeof value === "string"
    ? value
    : value && typeof value === "object"
      ? (value as Record<string, unknown>).name
      : null;
  if (typeof raw !== "string" || !raw) return null;
  try { return normalizeStructTag(raw); } catch { return null; }
}

function positiveU32(value: unknown): number | null {
  const bigint = coerceU64(value);
  return bigint == null || bigint <= 0n || bigint > 0xffff_ffffn
    ? null
    : Number(bigint);
}

function positiveU16(value: unknown): number | null {
  const number = positiveU32(value);
  return number == null || number > 0xffff ? null : number;
}

function validPricingRelationship(purchasePrice: bigint, pricing: Price): boolean {
  const configured = BigInt(pricing.amount);
  return pricing.kind === "fixed"
    ? purchasePrice === configured
    : purchasePrice >= configured;
}

function saleFromJson(
  json: Record<string, unknown>,
  currencyType: string,
): RecordSale | null {
  const edition = positiveU16(json.edition);
  const number = positiveU32(json.number);
  const purchasePrice = coerceU64(json.purchase_price);
  const purchasedTimestampMs = coerceU64(json.purchased_timestamp_ms);
  const recordId = json.record_id;
  const pricing = priceFromRichFields(json.pricing_is_fixed, json.price);
  const currencyText = utf8ByteVector(json.purchase_currency);
  const embeddedCurrency = json.purchase_currency === undefined
    ? currencyType
    : currencyText == null ? null : typeName(currencyText);
  const maxSupply = positiveU32(json.max_supply);
  if (
    edition == null ||
    number == null ||
    purchasePrice == null || purchasePrice <= 0n ||
    purchasedTimestampMs == null ||
    !pricing || !validPricingRelationship(purchasePrice, pricing) ||
    embeddedCurrency !== currencyType ||
    maxSupply == null ||
    typeof recordId !== "string" || !recordId ||
    typeof json.listing_id !== "string" || !json.listing_id ||
    typeof json.pressing_id !== "string" || !json.pressing_id ||
    typeof json.release_id !== "string" || !json.release_id ||
    typeof json.purchased_by !== "string" || !json.purchased_by
  ) return null;
  return {
    listingId: json.listing_id,
    pressingId: json.pressing_id,
    releaseId: json.release_id,
    recordId,
    edition,
    number,
    purchaseCurrency: embeddedCurrency,
    purchasePrice: purchasePrice.toString(),
    pricing,
    currencyType,
    purchasedBy: json.purchased_by,
    purchasedTimestampMs: purchasedTimestampMs.toString(),
  };
}

export function recordSoldCurrencyType(
  eventType: string,
  recordShopPackageId: string,
): string | null {
  let tag: string;
  try {
    tag = normalizeStructTag(eventType);
  } catch {
    return null;
  }

  const prefix = `${normalizeSuiAddress(recordShopPackageId)}::${RECORD_SOLD_EVENT_NAME}`;
  if (!tag.startsWith(`${prefix}<`) || !tag.endsWith(">")) return null;

  const typeArgument = tag.slice(prefix.length + 1, -1);
  if (!typeArgument) return null;
  let depth = 0;
  for (const char of typeArgument) {
    if (char === "<") depth += 1;
    else if (char === ">") {
      depth -= 1;
      if (depth < 0) return null;
    } else if (char === "," && depth === 0) {
      return null;
    }
  }
  return depth === 0 ? typeArgument : null;
}

export function isRecordSoldEventType(
  eventType: string,
  recordShopPackageId: string,
): boolean {
  return recordSoldCurrencyType(eventType, recordShopPackageId) !== null;
}

export function findRecordSales(
  events: {
    eventType: string;
    bcs: Uint8Array;
    json: Record<string, unknown> | null;
  }[],
  recordShopPackageId: string,
): RecordSale[] {
  const sales: RecordSale[] = [];
  for (const e of events) {
    const currencyType = recordSoldCurrencyType(
      e.eventType,
      recordShopPackageId,
    );
    if (!currencyType) continue;
    try {
      const s = listingContract.RecordSoldEvent.parse(e.bcs);
      if (listingContract.RecordSoldEvent.serialize(s).toBytes().length !== e.bcs.length) {
        throw new MalformedRecordSoldEventError({ reason: "RecordSoldEvent has unexpected trailing bytes" });
      }
      const pricing = priceFromRichFields(s.pricing_is_fixed, s.price);
      const purchasePrice = coerceU64(s.purchase_price);
      if (
        !pricing || purchasePrice == null ||
        purchasePrice <= 0n || !validPricingRelationship(purchasePrice, pricing) ||
        s.edition <= 0 || s.number <= 0 || s.max_supply <= 0
      ) throw new MalformedRecordSoldEventError({ reason: "malformed canonical RecordSoldEvent" });
      sales.push({
        listingId: s.listing_id,
        pressingId: s.pressing_id,
        releaseId: s.release_id,
        recordId: s.record_id,
        edition: s.edition,
        number: s.number,
        purchaseCurrency: currencyType,
        purchasePrice: purchasePrice.toString(),
        pricing,
        currencyType,
        purchasedBy: s.purchased_by,
        purchasedTimestampMs: s.purchased_timestamp_ms,
      });
      continue;
    } catch (error) {
      if (e.bcs.length > 0) {
        if (error instanceof MalformedRecordSoldEventError) throw error;
        throw new MalformedRecordSoldEventError({
          reason: `malformed canonical RecordSoldEvent BCS: ${error instanceof Error ? error.message : String(error)}`,
        });
      }
    }
    const fromJson = e.json && saleFromJson(e.json, currencyType);
    if (!fromJson) throw new MalformedRecordSoldEventError({ reason: "malformed canonical RecordSoldEvent JSON" });
    sales.push(fromJson);
  }
  return sales;
}

export function findRecordSale(
  events: Parameters<typeof findRecordSales>[0],
  recordShopPackageId: string,
  recordId: string,
): RecordSale | null {
  const sales = findRecordSales(events, recordShopPackageId);
  return sales.find(
    (sale) => normalizeSuiAddress(sale.recordId) === normalizeSuiAddress(recordId),
  ) ?? null;
}

const salesFromFullnode = Effect.fn("salesFromFullnode")(function* (
  txDigest: string,
  config: MisoConfig,
): Effect.fn.Return<
  RecordSale[],
  ReceiptNotFoundError | RecordPurchaseNotFoundError | MalformedRecordSoldEventError | TransactionNotFound | TransportError,
  Sui
> {
  const sui = yield* Sui;
  const result = yield* sui.core.waitForTransaction({
    digest: txDigest,
    include: { events: true },
    timeout: FULLNODE_WAIT_MS,
  });
  if (result.$kind !== "Transaction" || !result.Transaction.status.success) {
    return yield* new ReceiptNotFoundError({ digest: txDigest });
  }
  const sales = requireRecordSalesDeployment(config.recordSales);
  const found = yield* Effect.try({
    try: () => findRecordSales(result.Transaction.events, sales.recordShopPackageId),
    catch: (cause) => cause as MalformedRecordSoldEventError,
  });
  if (found.length === 0) return yield* new RecordPurchaseNotFoundError({ digest: txDigest });
  return found;
});

const TX_EVENTS_QUERY = `query TransactionEvents($digest: String!) {
  transaction(digest: $digest) {
    effects {
      status
      events { nodes { contents { type { repr } json } } }
    }
  }
}`;

interface TxEventsResult {
  transaction: {
    effects: {
      status: string;
      events: { nodes: { contents: { type: { repr: string }; json: unknown } | null }[] } | null;
    } | null;
  } | null;
}

const salesFromIndexer = Effect.fn("salesFromIndexer")(function* (
  txDigest: string,
  config: MisoConfig,
): Effect.fn.Return<
  RecordSale[],
  ReceiptNotFoundError | RecordPurchaseNotFoundError | MalformedRecordSoldEventError | GraphQLUnavailable | TransportError,
  SuiGraphQL
> {
  const client = yield* SuiGraphQL;
  const { data, errors } = yield* Effect.tryPromise({
    try: () =>
      client.query<TxEventsResult, { digest: string }>({
        query: TX_EVENTS_QUERY,
        variables: { digest: txDigest },
      }),
    catch: graphqlError("transactionEvents"),
  });
  if (errors?.length) {
    return yield* TransportError.fromUnknown(
      "transactionEvents",
      new AggregateError(errors.map((e) => new Error(e.message)), "Transaction events query failed"),
    );
  }

  const effects = data?.transaction?.effects;
  if (!effects) return yield* new ReceiptNotFoundError({ digest: txDigest });
  if (effects.status !== "SUCCESS") return yield* new ReceiptNotFoundError({ digest: txDigest });

  const salesDeployment = requireRecordSalesDeployment(config.recordSales);
  const sales: RecordSale[] = [];
  for (const node of effects.events?.nodes ?? []) {
    const contents = node.contents;
    if (!contents) continue;
    const currencyType = recordSoldCurrencyType(
      contents.type.repr,
      salesDeployment.recordShopPackageId,
    );
    if (!currencyType) continue;
    const sale =
      typeof contents.json === "object" && contents.json !== null
        ? saleFromJson(contents.json as Record<string, unknown>, currencyType)
        : null;
    if (!sale) return yield* new MalformedRecordSoldEventError({ digest: txDigest, reason: "malformed canonical RecordSoldEvent JSON" });
    sales.push(sale);
  }
  if (sales.length > 0) return sales;
  return yield* new RecordPurchaseNotFoundError({ digest: txDigest });
});

const salesFromChain = Effect.fn("salesFromChain")(function* (
  txDigest: string,
  config: MisoConfig,
): Effect.fn.Return<
  RecordSale[],
  ReceiptNotFoundError | RecordPurchaseNotFoundError | MalformedRecordSoldEventError | GraphQLUnavailable | TransportError,
  Sui | SuiGraphQL
> {
  return yield* salesFromFullnode(txDigest, config).pipe(
    Effect.catchIf(
      (error): error is ReceiptNotFoundError | RecordPurchaseNotFoundError | TransactionNotFound | TransportError =>
        error._tag !== "MalformedRecordSoldEventError",
      () => salesFromIndexer(txDigest, config),
    ),
  );
});

const compositionRatesByRecording = Effect.fn("compositionRatesByRecording")(function* (
  recordingIds: string[],
  config: MisoConfig,
): Effect.fn.Return<CompositionRates, MusicosDeploymentInvalid | GraphQLUnavailable | TransportError, Sui | SuiGraphQL> {
  if (recordingIds.length === 0) return {};

  const sui = yield* Sui;
  const shareTypeByRecording: Record<string, string> = {};
  const results = yield* sui.getObjects([...new Set(recordingIds)].map((id) => ObjectId.make(id)));
  for (const result of results) {
    if (!Result.isSuccess(result)) continue;
    const object = result.success;
    try {
      const [, compositionShareType] = extractTypeParams2(object.type);
      shareTypeByRecording[object.id] = compositionShareType;
    } catch {
    }
  }

  const shareTypes = Object.values(shareTypeByRecording);
  if (shareTypes.length === 0) return {};

  const addresses = yield* getWorkAddressesByShareTypes(
    { compositions: shareTypes, recordings: [] },
    config.deployment.musicos,
  );
  const compositionIds = Object.values(addresses.compositions).filter((id): id is string => !!id);
  const compositionResults = yield* withMusicos(config.deployment.musicos, (musicos) =>
    musicos.getCompositionsByIds(compositionIds.map((id) => ObjectId.make(id))),
  );
  const compositions = new Map(
    compositionResults.flatMap((result, index) => (Result.isSuccess(result) ? [[compositionIds[index]!, result.success] as const] : [])),
  );

  const rates: CompositionRates = {};
  for (const [recordingId, shareType] of Object.entries(shareTypeByRecording)) {
    const compositionId = addresses.compositions[shareType];
    const composition = compositionId ? compositions.get(compositionId) : undefined;
    if (composition) rates[recordingId] = int(composition.royaltyRate.value);
  }
  return rates;
});

export function breakdown(
  tracks: PressingDetail["release"]["tracks"],
  paid: string,
  compositionRates: CompositionRates,
): TrackRoyalty[] {
  const paidUnits = BigInt(paid);
  return tracks.map((track) => {
    const amount = (paidUnits * BigInt(track.splitBps)) / BPS;
    const rate = compositionRates[track.recording.id];
    const base = {
      no: track.no,
      title: track.title,
      recordingId: track.recording.id,
      splitBps: track.splitBps,
      amount: amount.toString(),
    };
    if (rate == null) return { ...base, composition: null, recording: null };
    const composition = (amount * BigInt(rate)) / BPS;
    return { ...base, composition: composition.toString(), recording: (amount - composition).toString() };
  });
}

type ReceiptError =
  | ReceiptNotFoundError
  | RecordPurchaseNotFoundError
  | MalformedRecordSoldEventError
  | DecodeError
  | ReleaseNotFoundError
  | MusicosWorkNotFound
  | BatchItemError
  | GraphQLUnavailable
  | TransportError;

const hydratePurchaseReceipt = Effect.fn("hydratePurchaseReceipt")(function* (
  sale: RecordSale,
  config: MisoConfig,
): Effect.fn.Return<
  PurchaseReceipt | null,
  DecodeError | ReleaseNotFoundError | MusicosWorkNotFound | BatchItemError | GraphQLUnavailable | TransportError,
  Sui | SuiGraphQL
> {
  const detail = yield* getPressingDetail(sale.pressingId, config);
  if (!detail) return null;

  const rates = yield* compositionRatesByRecording(
    detail.release.tracks.map((t) => t.recording.id),
    config,
  ).pipe(Effect.catch(() => Effect.succeed({} as CompositionRates)));

  return {
    sale,
    detail,
    price: sale.pricing.amount,
    tracks: breakdown(detail.release.tracks, sale.purchasePrice, rates),
  };
});

export const getPurchaseReceipts = Effect.fn("getPurchaseReceipts")(function* (
  txDigest: string,
  config: MisoConfig,
): Effect.fn.Return<PurchaseReceipt[], ReceiptError, Sui | SuiGraphQL> {
  const sales = yield* salesFromChain(txDigest, config);
  const hydrated = yield* Effect.forEach(sales, (sale) => hydratePurchaseReceipt(sale, config), {
    concurrency: "unbounded",
  });
  if (hydrated.some((receipt) => receipt === null)) {
    throw new Error(`A canonical Record sale in transaction ${txDigest} references an unreadable Pressing`);
  }
  return hydrated as PurchaseReceipt[];
});

export const getPurchaseReceipt = Effect.fn("getPurchaseReceipt")(function* (
  txDigest: string,
  recordId: string,
  config: MisoConfig,
): Effect.fn.Return<PurchaseReceipt | null, ReceiptError, Sui | SuiGraphQL> {
  const sales = yield* salesFromChain(txDigest, config);
  const wanted = normalizeSuiAddress(recordId);
  const sale = sales.find((candidate) => normalizeSuiAddress(candidate.recordId) === wanted);
  return sale ? yield* hydratePurchaseReceipt(sale, config) : null;
});
