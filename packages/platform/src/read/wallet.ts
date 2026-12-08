// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { normalizeStructTag, normalizeSuiAddress, parseStructTag } from "@mysten/sui/utils";
import { Effect, Option, Result, Stream } from "effect";
import {
  contracts as networkContracts,
  getCompositionByShareType,
  getRecordingByShareType,
  Musicos,
  type MusicosDeploymentInvalid,
  type MusicosService,
  type MusicosWorkNotFound,
} from "@misofm/musicos";
import { party as partyContracts } from "@misofm/partyos/contracts";
import { derivePartyAdminCapId, Partyos, type PartyosDeploymentError, type PartyosService } from "@misofm/partyos";
import {
  CoinType,
  DecodeError,
  ObjectId,
  Sui,
  SuiAddress,
  SuiGraphQL,
  StructTag,
  type BatchItemError,
  type GraphQLUnavailable,
  type ObjectDeleted,
  type ObjectNotFound,
  type ObjectUnavailable,
  type TransportError,
} from "@unconfirmed/sui-effect";
import { OperationsUnavailableError } from "../errors.ts";
import type { MisoConfig } from "./config.ts";
import { int, u64 } from "./internal/scalars.ts";
import * as vaultContract from "../contracts/vault/vault.ts";
import * as recordContract from "../contracts/record/record.ts";
import { deriveRecordId } from "../pressing.ts";
import { requireRecordSalesDeployment } from "../deployments.ts";
import type {
  Balance,
  OwnedParty,
  OwnedRecord,
  OwnedWork,
  Ownership,
  PendingMembership,
  WorkDetail,
} from "./types.ts";
import { getRecordingTitles, getWorkAddressesByShareTypes, getWorksByIds } from "./works.ts";

const MAX_OWNED_OBJECTS = 1000;

function withMusicos<A, E>(
  packageId: string,
  effect: (musicos: MusicosService) => Effect.Effect<A, E, Sui>,
): Effect.Effect<A, E | MusicosDeploymentInvalid, Sui> {
  return Effect.gen(function* () {
    const musicos = yield* Musicos;
    return yield* effect(musicos);
  }).pipe(Effect.provide(Musicos.layer({ deployment: { packageId } })));
}

function withPartyos<A, E>(
  partyosPackageId: string,
  effect: (partyos: PartyosService) => Effect.Effect<A, E, Sui>,
): Effect.Effect<A, E | PartyosDeploymentError, Sui> {
  return Effect.gen(function* () {
    const partyos = yield* Partyos;
    return yield* effect(partyos);
  }).pipe(Effect.provide(Partyos.layer({ deployment: { partyos: partyosPackageId } })));
}

type WorkAdminCapType =
  | { kind: "composition"; shareType: string }
  | { kind: "recording"; shareType: string }
  | { kind: "release" };

type VaultedGenericCap = {
  id: string;
  shareType: string;
  vaultId: string;
};

type VaultedReleaseCap = {
  id: string;
  vaultId: string;
};

function classifyWorkAdminCapType(type: string, misoPackageId: string): WorkAdminCapType | null {
  let tag: ReturnType<typeof parseStructTag>;
  try {
    tag = parseStructTag(type);
  } catch {
    return null;
  }
  if (tag.address !== misoPackageId) return null;

  if (
    tag.module === "composition" &&
    tag.name === "CompositionAdminCap" &&
    tag.typeParams.length === 1
  ) {
    const share = tag.typeParams[0]!;
    return {
      kind: "composition",
      shareType: typeof share === "string" ? share : normalizeStructTag(share),
    };
  }
  if (
    tag.module === "recording" &&
    tag.name === "RecordingAdminCap" &&
    tag.typeParams.length === 1
  ) {
    const share = tag.typeParams[0]!;
    return {
      kind: "recording",
      shareType: typeof share === "string" ? share : normalizeStructTag(share),
    };
  }
  if (
    tag.module === "release" &&
    tag.name === "ReleaseAdminCap" &&
    tag.typeParams.length === 0
  ) {
    return { kind: "release" };
  }
  return null;
}

export function classifyVaultedWorkAdminCapType(
  type: string,
  vaultPackageId: string,
  misoPackageId: string,
): WorkAdminCapType | null {
  let tag: ReturnType<typeof parseStructTag>;
  try {
    tag = parseStructTag(type);
  } catch {
    return null;
  }
  if (
    tag.address !== vaultPackageId ||
    tag.module !== "vault" ||
    tag.name !== "VaultAdminCap" ||
    tag.typeParams.length !== 1
  ) {
    return null;
  }
  const wrapped = tag.typeParams[0];
  return wrapped && typeof wrapped !== "string"
    ? classifyWorkAdminCapType(normalizeStructTag(wrapped), misoPackageId)
    : null;
}

function isCanonicalRecordType(
  type: string,
  recordPackageId: string,
): boolean {
  let tag: ReturnType<typeof parseStructTag>;
  try {
    tag = parseStructTag(type);
  } catch {
    return false;
  }

  if (
    tag.address !== normalizeSuiAddress(recordPackageId) ||
    tag.module !== "record" ||
    tag.name !== "Record" ||
    tag.typeParams.length !== 0
  ) {
    return false;
  }
  return true;
}

export const getOwnedRecords = Effect.fn("getOwnedRecords")(function* (
  owner: string,
  config: MisoConfig,
): Effect.fn.Return<OwnedRecord[], TransportError, Sui> {
  const sui = yield* Sui;
  const sales = requireRecordSalesDeployment(config.recordSales);
  const recordType = StructTag.make(`${sales.recordPackageId}::record::Record`);
  const objects = yield* Stream.runCollect(
    sui.streamOwnedObjects(SuiAddress.make(normalizeSuiAddress(owner)), { type: recordType }).pipe(Stream.take(MAX_OWNED_OBJECTS)),
  );
  const out: OwnedRecord[] = [];
  for (const obj of objects) {
    if (!isCanonicalRecordType(obj.type, sales.recordPackageId)) {
      continue;
    }
    const record = recordContract.Record.parse(obj.content);
    if (normalizeSuiAddress(record.id) !== normalizeSuiAddress(obj.id)) {
      throw new Error(`Record ${obj.id} has mismatched embedded UID ${record.id}`);
    }
    const derived = deriveRecordId(record.pressing_id, record.number, sales.recordPackageId);
    if (normalizeSuiAddress(derived) !== normalizeSuiAddress(obj.id)) {
      throw new Error(`Record ${obj.id} is not derived from its Pressing and number`);
    }
    out.push({
      id: obj.id,
      type: obj.type,
      releaseId: record.release_id,
      pressingId: record.pressing_id,
      edition: record.edition,
      number: record.number,
      purchaseCurrency: normalizeStructTag(record.purchase_currency.name),
      purchasePrice: record.purchase_price,
      purchasedBy: record.purchased_by,
      purchasedTimestampMs: record.purchased_timestamp_ms,
    });
  }
  return out;
});

export const getOwnedParties = Effect.fn("getOwnedParties")(function* (
  owner: string,
  config: MisoConfig,
): Effect.fn.Return<OwnedParty[], TransportError | PartyosDeploymentError, Sui> {
  const sui = yield* Sui;
  const capType = StructTag.make(`${config.partyos.partyos}::party::PartyAdminCap`);

  const objects = yield* Stream.runCollect(sui.streamOwnedObjects(SuiAddress.make(normalizeSuiAddress(owner)), { type: capType }).pipe(Stream.take(50)));

  const caps = objects.flatMap((obj) => {
    try {
      const cap = partyContracts.PartyAdminCap.parse(obj.content);
      return [{ capId: obj.id, partyId: cap.party_id }];
    } catch {
      return [];
    }
  });
  if (caps.length === 0) return [];

  const results = yield* withPartyos(config.partyos.partyos, (partyos) =>
    partyos.getPartiesByIds(caps.map((c) => ObjectId.make(c.partyId))),
  );
  const parties = new Map(
    results.flatMap((result, index) => (Result.isSuccess(result) ? [[caps[index]!.partyId, result.success] as const] : [])),
  );
  return caps.flatMap(({ capId, partyId }) => {
    const p = parties.get(partyId);
    return p ? [{ partyId, capId, name: p.name, kind: p.kind }] : [];
  });
});

export const getPendingMemberships = Effect.fn("getPendingMemberships")(function* (
  owner: string,
  config: MisoConfig,
): Effect.fn.Return<PendingMembership[], DecodeError | TransportError | PartyosDeploymentError, Sui> {
  const controlled = yield* getOwnedParties(owner, config);
  const individuals = controlled.filter((party) => party.kind === "individual");
  if (individuals.length === 0) return [];

  const invitations = yield* withPartyos(config.partyos.partyos, (partyos) =>
    Effect.forEach(
      individuals,
      (member) => partyos.getPendingMemberships(ObjectId.make(member.partyId)).pipe(Effect.map((groupIds) => ({ member, groupIds }))),
      { concurrency: "unbounded" },
    ),
  );
  const groupIds = [...new Set(invitations.flatMap(({ groupIds }) => groupIds))];
  if (groupIds.length === 0) return [];

  const groupResults = yield* withPartyos(config.partyos.partyos, (partyos) => partyos.getPartiesByIds(groupIds));
  const groups = new Map(
    groupResults.flatMap((result, index) => (Result.isSuccess(result) ? [[groupIds[index]!, result.success] as const] : [])),
  );
  return invitations.flatMap(({ member, groupIds: memberGroupIds }) =>
    memberGroupIds.flatMap((groupId): PendingMembership[] => {
      const group = groups.get(groupId);
      return group?.kind === "group"
        ? [{ memberPartyId: member.partyId, memberCapId: member.capId, groupId, groupName: group.name }]
        : [];
    }),
  );
});

const ownedGenericCaps = Effect.fn("ownedGenericCaps")(function* (
  owner: string,
  capType: string,
): Effect.fn.Return<{ id: string; shareType: string }[], TransportError, Sui> {
  const sui = yield* Sui;
  const objects = yield* Stream.runCollect(
    sui.streamOwnedObjects(SuiAddress.make(normalizeSuiAddress(owner)), { type: StructTag.make(capType) }).pipe(Stream.take(MAX_OWNED_OBJECTS)),
  );
  const caps: { id: string; shareType: string }[] = [];
  for (const obj of objects) {
    const match = /<(.+)>$/.exec(obj.type);
    if (match?.[1]) caps.push({ id: obj.id, shareType: match[1] });
  }
  return caps;
});

const ownedVaultedWorkCaps = Effect.fn("ownedVaultedWorkCaps")(function* (
  owner: string,
  config: MisoConfig,
): Effect.fn.Return<
  { compositions: VaultedGenericCap[]; recordings: VaultedGenericCap[]; releases: VaultedReleaseCap[] },
  TransportError | OperationsUnavailableError,
  Sui
> {
  if (config.protocol.vault === null) {
    return yield* new OperationsUnavailableError({ reason: "no current Vault package id is configured for this deployment" });
  }
  const out: {
    compositions: VaultedGenericCap[];
    recordings: VaultedGenericCap[];
    releases: VaultedReleaseCap[];
  } = { compositions: [], recordings: [], releases: [] };
  const vaultPackageId = config.protocol.vault;
  const misoPackageId = config.deployment.musicos;
  const capType = StructTag.make(`${vaultPackageId}::vault::VaultAdminCap`);

  const sui = yield* Sui;
  const objects = yield* Stream.runCollect(
    sui.streamOwnedObjects(SuiAddress.make(normalizeSuiAddress(owner)), { type: capType }).pipe(Stream.take(MAX_OWNED_OBJECTS)),
  );
  for (const object of objects) {
    const work = classifyVaultedWorkAdminCapType(object.type, vaultPackageId, misoPackageId);
    if (!work) continue;
    try {
      const { vault_id: vaultId } = vaultContract.VaultAdminCap.parse(object.content);
      if (work.kind === "composition") {
        out.compositions.push({ id: object.id, shareType: work.shareType, vaultId });
      } else if (work.kind === "recording") {
        out.recordings.push({ id: object.id, shareType: work.shareType, vaultId });
      } else {
        out.releases.push({ id: object.id, vaultId });
      }
    } catch {
    }
  }
  return out;
});

const resolveVaultedReleaseCaps = Effect.fn("resolveVaultedReleaseCaps")(function* (
  caps: readonly VaultedReleaseCap[],
  config: MisoConfig,
): Effect.fn.Return<{ id: string; releaseId: string }[], TransportError | OperationsUnavailableError, Sui> {
  if (caps.length === 0) return [];
  if (config.protocol.vault === null) {
    return yield* new OperationsUnavailableError({ reason: "no current Vault package id is configured for this deployment" });
  }
  const releaseCapType = `${config.deployment.musicos}::release::ReleaseAdminCap`;
  const vaultType = normalizeStructTag(`${config.protocol.vault}::vault::Vault<${releaseCapType}>`);
  const sui = yield* Sui;
  const results = yield* sui.getObjects(caps.map((cap) => ObjectId.make(cap.vaultId)));
  const releasesByVault = new Map<string, string>();
  results.forEach((result, index) => {
    if (!Result.isSuccess(result)) return;
    const object = result.success;
    try {
      if (normalizeStructTag(object.type) !== vaultType) return;
      const vault = vaultContract.Vault(networkContracts.release.ReleaseAdminCap).parse(object.content);
      const releaseId = vault.vaulted_cap?.value?.release_id;
      if (releaseId) releasesByVault.set(caps[index]!.vaultId, releaseId);
    } catch {
    }
  });
  return caps.flatMap((cap) => {
    const releaseId = releasesByVault.get(cap.vaultId);
    return releaseId ? [{ id: cap.id, releaseId }] : [];
  });
});

export const getOwnedWorks = Effect.fn("getOwnedWorks")(function* (
  owner: string,
  config: MisoConfig,
): Effect.fn.Return<
  OwnedWork[],
  MusicosDeploymentInvalid | DecodeError | BatchItemError | GraphQLUnavailable | TransportError | OperationsUnavailableError,
  Sui | SuiGraphQL
> {
  const miso = config.deployment.musicos;

  const [directCompCaps, directRecCaps, directRelCaps, vaulted] = yield* Effect.all([
    ownedGenericCaps(owner, `${miso}::composition::CompositionAdminCap`),
    ownedGenericCaps(owner, `${miso}::recording::RecordingAdminCap`),
    withMusicos(miso, (musicos) => musicos.getOwnedReleaseAdminCaps(SuiAddress.make(normalizeSuiAddress(owner)))),
    ownedVaultedWorkCaps(owner, config),
  ]);
  const vaultedRelCaps = yield* resolveVaultedReleaseCaps(vaulted.releases, config);
  const compCaps = [...directCompCaps, ...vaulted.compositions];
  const recCaps = [...directRecCaps, ...vaulted.recordings];
  const relCaps = [...directRelCaps.map((cap) => ({ id: String(cap.id), releaseId: String(cap.id) })), ...vaultedRelCaps];

  const addresses = yield* getWorkAddressesByShareTypes(
    { compositions: compCaps.map((c) => c.shareType), recordings: recCaps.map((c) => c.shareType) },
    miso,
  );
  const works = yield* getWorksByIds({
    compositions: Object.values(addresses.compositions).filter((id): id is string => id !== undefined),
    recordings: Object.values(addresses.recordings).filter((id): id is string => id !== undefined),
    releases: relCaps.map((c) => c.releaseId),
  });
  const recordingTitles = yield* getRecordingTitles(
    Object.values(addresses.recordings).filter((id): id is string => id !== undefined),
    miso,
  );

  const comps = compCaps.flatMap((cap): OwnedWork[] => {
    const workId = addresses.compositions[cap.shareType];
    const composition = workId ? works.compositions[workId] : undefined;
    if (!workId || !composition) return [];
    return [{ capId: cap.id, kind: "composition", workId, title: composition.title, state: composition.state.type }];
  });
  const recs = recCaps.flatMap((cap): OwnedWork[] => {
    const workId = addresses.recordings[cap.shareType];
    const recording = workId ? works.recordings[workId] : undefined;
    if (!workId || !recording) return [];
    return [{
      capId: cap.id,
      kind: "recording",
      workId,
      title: recordingTitles[workId] ?? "Untitled",
      state: recording.state.type,
    }];
  });
  const rels = relCaps.flatMap((cap): OwnedWork[] => {
    const release = works.releases[cap.releaseId];
    if (!release) return [];
    return [{ capId: cap.id, kind: "release", workId: release.id, title: release.title, state: release.state.type }];
  });

  return [...comps, ...recs, ...rels];
});

export const getWorkByCap = Effect.fn("getWorkByCap")(function* (
  capId: string,
  config: MisoConfig,
): Effect.fn.Return<
  WorkDetail | null,
  | ObjectNotFound
  | ObjectDeleted
  | ObjectUnavailable
  | DecodeError
  | MusicosDeploymentInvalid
  | MusicosWorkNotFound
  | BatchItemError
  | GraphQLUnavailable
  | TransportError
  | OperationsUnavailableError,
  Sui | SuiGraphQL
> {
  const miso = config.deployment.musicos;

  const sui = yield* Sui;
  const found = yield* sui.getObjectOption(ObjectId.make(normalizeSuiAddress(capId)));
  if (Option.isNone(found)) return null;
  const { content, type } = found.value;

  const direct = classifyWorkAdminCapType(type, miso);
  if (direct?.kind === "composition") {
    const { shareType } = direct;
    const c = yield* getCompositionByShareType(shareType, miso);
    return {
      capId,
      kind: "composition",
      workId: c.id,
      title: c.title,
      state: c.state.type,
      royaltyRateBps: int(c.royaltyRate.value),
      shareType,
    };
  }

  if (direct?.kind === "recording") {
    const { shareType } = direct;
    const r = yield* getRecordingByShareType(shareType, miso);
    const titles = yield* getRecordingTitles([r.id], miso);
    return {
      capId,
      kind: "recording",
      workId: r.id,
      title: titles[r.id] ?? "Untitled",
      state: r.state.type,
      shareType,
    };
  }

  if (direct?.kind === "release") {
    const { release_id: releaseId } = networkContracts.release.ReleaseAdminCap.parse(content);
    const r = yield* withMusicos(miso, (musicos) => musicos.getReleaseById(ObjectId.make(releaseId)));
    return {
      capId,
      kind: "release",
      workId: r.id,
      title: r.title,
      state: r.state.type,
      discCount: r.tracks.length > 0 ? 1 : 0,
      trackCount: r.tracks.length,
    };
  }

  if (config.protocol.vault === null) {
    return yield* new OperationsUnavailableError({ reason: "no current Vault package id is configured for this deployment" });
  }
  const vaulted = classifyVaultedWorkAdminCapType(type, config.protocol.vault, miso);
  if (!vaulted) {
    return null;
  }
  const { vault_id: vaultId } = vaultContract.VaultAdminCap.parse(content);

  if (vaulted.kind === "composition") {
    const c = yield* getCompositionByShareType(vaulted.shareType, miso);
    return {
      capId,
      kind: "composition",
      workId: c.id,
      title: c.title,
      state: c.state.type,
      royaltyRateBps: int(c.royaltyRate.value),
      shareType: vaulted.shareType,
    };
  }

  if (vaulted.kind === "recording") {
    const r = yield* getRecordingByShareType(vaulted.shareType, miso);
    const titles = yield* getRecordingTitles([r.id], miso);
    return {
      capId,
      kind: "recording",
      workId: r.id,
      title: titles[r.id] ?? "Untitled",
      state: r.state.type,
      shareType: vaulted.shareType,
    };
  }

  const [releaseCap] = yield* resolveVaultedReleaseCaps([{ id: capId, vaultId }], config);
  if (!releaseCap) throw new Error(`Release vault ${vaultId} carries no release admin cap`);
  const r = yield* withMusicos(miso, (musicos) => musicos.getReleaseById(ObjectId.make(releaseCap.releaseId)));
  return {
    capId,
    kind: "release",
    workId: r.id,
    title: r.title,
    state: r.state.type,
    discCount: r.tracks.length > 0 ? 1 : 0,
    trackCount: r.tracks.length,
  };
});

export const getBalance = Effect.fn("getBalance")(function* (
  address: string,
  config: MisoConfig,
  coinType?: string,
): Effect.fn.Return<Balance, DecodeError | TransportError, Sui> {
  const sui = yield* Sui;
  const type = coinType ?? config.money.usdCoinType;
  const [balance, metadata] = yield* Effect.all([
    sui.getBalance(SuiAddress.make(normalizeSuiAddress(address)), CoinType.make(normalizeStructTag(type))),
    sui.core.getCoinMetadata({ coinType: normalizeStructTag(type) }),
  ]);
  const rawDecimals = metadata.coinMetadata?.decimals;
  if (!Number.isSafeInteger(rawDecimals) || rawDecimals! < 0 || rawDecimals! > 18) {
    return yield* new DecodeError({ expectedType: type, issue: `coin metadata for ${type} has no supported decimal precision` });
  }
  const decimals: number = rawDecimals!;
  return {
    address: normalizeSuiAddress(address),
    coinType: type,
    balance: u64(balance.balance),
    coinBalance: u64(balance.coinBalance),
    addressBalance: u64(balance.addressBalance),
    decimals,
  };
});

function isAddressOwner(owner: unknown, address: string): boolean {
  const o = owner as { $kind?: string; AddressOwner?: string } | undefined;
  return (
    o?.$kind === "AddressOwner" && !!o.AddressOwner && normalizeSuiAddress(o.AddressOwner) === normalizeSuiAddress(address)
  );
}

export const ownsParty = Effect.fn("ownsParty")(function* (
  address: string,
  partyId: string,
  config: MisoConfig,
): Effect.fn.Return<Ownership, never, Sui> {
  const capId = derivePartyAdminCapId(partyId, config.partyos.partyos);
  const sui = yield* Sui;
  const isOwner = yield* sui.getObject(ObjectId.make(capId)).pipe(
    Effect.map((object) => isAddressOwner(object.owner, address)),
    Effect.catch(() => Effect.succeed(false)),
  );
  return { address: normalizeSuiAddress(address), objectId: partyId, isOwner, capId: String(capId) };
});

export const ownsRecord = Effect.fn("ownsRecord")(function* (
  address: string,
  recordId: string,
): Effect.fn.Return<Ownership, never, Sui> {
  const sui = yield* Sui;
  const isOwner = yield* sui.getObject(ObjectId.make(normalizeSuiAddress(recordId))).pipe(
    Effect.map((object) => isAddressOwner(object.owner, address)),
    Effect.catch(() => Effect.succeed(false)),
  );
  return { address: normalizeSuiAddress(address), objectId: recordId, isOwner };
});
