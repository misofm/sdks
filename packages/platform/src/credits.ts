// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { Effect, Option, Result } from "effect";
import { bcs } from "@mysten/sui/bcs";
import { deriveDynamicFieldID } from "@mysten/sui/utils";
import { ObjectId, Sui, type TransportError, type Recipe } from "@unconfirmed/sui-effect";
import type {
  Transaction,
  TransactionArgument,
  TransactionObjectArgument,
} from "@mysten/sui/transactions";
import { OPTION_NONE, OPTION_SOME } from "./internal.ts";
import * as compositionCredits from "./contracts/composition_credits/composition_credits.ts";
import * as compositionPartyRole from "./contracts/composition_credits/composition_party_role.ts";
import * as recordingCredits from "./contracts/recording_credits/recording_credits.ts";
import * as recordingPartyRole from "./contracts/recording_credits/recording_party_role.ts";
import * as releaseCredits from "./contracts/release_credits/release_credits.ts";
import * as releasePartyRole from "./contracts/release_credits/release_party_role.ts";
import { directAdminCap, invokeWithAdminCap, type AdminCapAuthority, type ObjectInput } from "./vault.ts";

function object(tx: Transaction, value: ObjectInput): TransactionObjectArgument {
  return typeof value === "string" ? tx.object(value) : value;
}

type CompositionAuthorityInput =
  | { readonly authority: AdminCapAuthority; readonly compositionAdminCapId?: never }
  | { readonly authority?: never; readonly compositionAdminCapId: string };
type RecordingAuthorityInput =
  | { readonly authority: AdminCapAuthority; readonly recordingAdminCapId?: never }
  | { readonly authority?: never; readonly recordingAdminCapId: string };
type ReleaseAuthorityInput =
  | { readonly authority: AdminCapAuthority; readonly releaseAdminCapId?: never }
  | { readonly authority?: never; readonly releaseAdminCapId: string };

function compositionAuthorityOf(input: CompositionAuthorityInput): AdminCapAuthority {
  if (input.authority !== undefined) return input.authority;
  return directAdminCap(input.compositionAdminCapId);
}
function recordingAuthorityOf(input: RecordingAuthorityInput): AdminCapAuthority {
  if (input.authority !== undefined) return input.authority;
  return directAdminCap(input.recordingAdminCapId);
}
function releaseAuthorityOf(input: ReleaseAuthorityInput): AdminCapAuthority {
  if (input.authority !== undefined) return input.authority;
  return directAdminCap(input.releaseAdminCapId);
}

export type CompositionRole =
  | {
      type:
        | "Adapter"
        | "Arranger"
        | "Composer"
        | "Lyricist"
        | "Songwriter"
        | "Translator";
    }
  | { type: "Custom"; name: string };

export type RecordingRoleLevel =
  | "Additional"
  | "Assistant"
  | "Associate"
  | "Backing"
  | "Executive"
  | "Featured"
  | "Lead"
  | "Primary"
  | "Principal";

export type RecordingLeveledRoleType =
  | "Actor"
  | "Arranger"
  | "BandLeader"
  | "Choir"
  | "ChoirMaster"
  | "ConcertMaster"
  | "Conductor"
  | "Contractor"
  | "DJ"
  | "Editor"
  | "Engineer"
  | "Ensemble"
  | "MasteringEngineer"
  | "MixingEngineer"
  | "MusicDirector"
  | "MusicSupervisor"
  | "Narrator"
  | "Orchestra"
  | "Orchestrator"
  | "Performer"
  | "Producer"
  | "Programmer"
  | "RecordingEngineer"
  | "RemixingEngineer"
  | "Soloist"
  | "SoundDesigner"
  | "Speaker"
  | "Vocalist";

export type RecordingRole =
  | { type: RecordingLeveledRoleType; level?: RecordingRoleLevel }
  | { type: "Instrumentalist"; instrument: string; level?: RecordingRoleLevel }
  | { type: "Custom"; name: string; level?: RecordingRoleLevel }
  | { type: "ArtistsAndRepertoire" }
  | { type: "Copyist" };

export type ReleaseRole = "Primary" | "Featured";

type RoleThunk = (tx: Transaction) => TransactionObjectArgument;
type LevelCtor = (options: { package?: string }) => RoleThunk;
type LeveledRoleCtor = (options: {
  package?: string;
  arguments: [TransactionArgument];
}) => RoleThunk;

const COMPOSITION_ROLE_CTOR: Record<
  Exclude<CompositionRole["type"], "Custom">,
  LevelCtor
> = {
  Adapter: compositionPartyRole.newAdapterRole,
  Arranger: compositionPartyRole.newArrangerRole,
  Composer: compositionPartyRole.newComposerRole,
  Lyricist: compositionPartyRole.newLyricistRole,
  Songwriter: compositionPartyRole.newSongwriterRole,
  Translator: compositionPartyRole.newTranslatorRole,
};

const RECORDING_LEVEL_CTOR: Record<RecordingRoleLevel, LevelCtor> = {
  Additional: recordingPartyRole.newAdditionalRoleLevel,
  Assistant: recordingPartyRole.newAssistantRoleLevel,
  Associate: recordingPartyRole.newAssociateRoleLevel,
  Backing: recordingPartyRole.newBackingRoleLevel,
  Executive: recordingPartyRole.newExecutiveRoleLevel,
  Featured: recordingPartyRole.newFeaturedRoleLevel,
  Lead: recordingPartyRole.newLeadRoleLevel,
  Primary: recordingPartyRole.newPrimaryRoleLevel,
  Principal: recordingPartyRole.newPrincipalRoleLevel,
};

const RECORDING_LEVELED_ROLE_CTOR: Record<
  RecordingLeveledRoleType,
  LeveledRoleCtor
> = {
  Actor: recordingPartyRole.newActorRole,
  Arranger: recordingPartyRole.newArrangerRole,
  BandLeader: recordingPartyRole.newBandLeaderRole,
  Choir: recordingPartyRole.newChoirRole,
  ChoirMaster: recordingPartyRole.newChoirMasterRole,
  ConcertMaster: recordingPartyRole.newConcertMasterRole,
  Conductor: recordingPartyRole.newConductorRole,
  Contractor: recordingPartyRole.newContractorRole,
  DJ: recordingPartyRole.newDjRole,
  Editor: recordingPartyRole.newEditorRole,
  Engineer: recordingPartyRole.newEngineerRole,
  Ensemble: recordingPartyRole.newEnsembleRole,
  MasteringEngineer: recordingPartyRole.newMasteringEngineerRole,
  MixingEngineer: recordingPartyRole.newMixingEngineerRole,
  MusicDirector: recordingPartyRole.newMusicDirectorRole,
  MusicSupervisor: recordingPartyRole.newMusicSupervisorRole,
  Narrator: recordingPartyRole.newNarratorRole,
  Orchestra: recordingPartyRole.newOrchestraRole,
  Orchestrator: recordingPartyRole.newOrchestratorRole,
  Performer: recordingPartyRole.newPerformerRole,
  Producer: recordingPartyRole.newProducerRole,
  Programmer: recordingPartyRole.newProgrammerRole,
  RecordingEngineer: recordingPartyRole.newRecordingEngineerRole,
  RemixingEngineer: recordingPartyRole.newRemixingEngineerRole,
  Soloist: recordingPartyRole.newSoloistRole,
  SoundDesigner: recordingPartyRole.newSoundDesignerRole,
  Speaker: recordingPartyRole.newSpeakerRole,
  Vocalist: recordingPartyRole.newVocalistRole,
};

function levelOption(
  tx: Transaction,
  pkg: string,
  level: RecordingRoleLevel | undefined,
): TransactionArgument {
  const levelType = `${pkg}::recording_party_role::RecordingPartyRoleLevel`;
  if (!level)
    return tx.moveCall({ target: OPTION_NONE, typeArguments: [levelType] });
  const lvl = tx.add(RECORDING_LEVEL_CTOR[level]({ package: pkg }));
  return tx.moveCall({
    target: OPTION_SOME,
    typeArguments: [levelType],
    arguments: [lvl],
  });
}

function buildCompositionRole(
  tx: Transaction,
  pkg: string,
  role: CompositionRole,
): TransactionObjectArgument {
  if (role.type === "Custom") {
    return tx.add(
      compositionPartyRole.newCustomRole({
        package: pkg,
        arguments: [role.name],
      }),
    );
  }
  return tx.add(COMPOSITION_ROLE_CTOR[role.type]({ package: pkg }));
}

function buildRecordingRole(
  tx: Transaction,
  pkg: string,
  role: RecordingRole,
): TransactionObjectArgument {
  switch (role.type) {
    case "ArtistsAndRepertoire":
      return tx.add(
        recordingPartyRole.newArtistsAndRepertoireRole({ package: pkg }),
      );
    case "Copyist":
      return tx.add(recordingPartyRole.newCopyistRole({ package: pkg }));
    case "Instrumentalist":
      return tx.add(
        recordingPartyRole.newInstrumentalistRole({
          package: pkg,
          arguments: [role.instrument, levelOption(tx, pkg, role.level)],
        }),
      );
    case "Custom":
      return tx.add(
        recordingPartyRole.newCustomRole({
          package: pkg,
          arguments: [role.name, levelOption(tx, pkg, role.level)],
        }),
      );
    default:
      return tx.add(
        RECORDING_LEVELED_ROLE_CTOR[role.type]({
          package: pkg,
          arguments: [levelOption(tx, pkg, role.level)],
        }),
      );
  }
}

function buildReleaseRole(
  tx: Transaction,
  pkg: string,
  role: ReleaseRole,
): TransactionObjectArgument {
  const ctor =
    role === "Primary"
      ? releasePartyRole.newPrimaryRole
      : releasePartyRole.newFeaturedRole;
  return tx.add(ctor({ package: pkg }));
}

const MAX_DISPLAY_NAME_BYTES = 200;
const MAX_COMPOSITION_ROLES = 5;
const MAX_RECORDING_ROLES = 10;

function assertDisplayName(fn: string, displayName: string): void {
  if (displayName.length === 0)
    throw new Error(`${fn}: displayName must not be empty`);
  const byteLength = new TextEncoder().encode(displayName).length;
  if (byteLength > MAX_DISPLAY_NAME_BYTES) {
    throw new Error(
      `${fn}: displayName must be at most ${MAX_DISPLAY_NAME_BYTES} bytes of UTF-8 (got ${byteLength})`,
    );
  }
}

function roleKey(role: CompositionRole | RecordingRole): string {
  return JSON.stringify([
    role.type,
    "instrument" in role ? role.instrument : null,
    "name" in role ? role.name : null,
    "level" in role && role.level !== undefined ? role.level : null,
  ]);
}

function assertRoles(
  fn: string,
  roles: (CompositionRole | RecordingRole)[],
  max: number,
): void {
  if (roles.length < 1) throw new Error(`${fn}: at least one role is required`);
  if (roles.length > max)
    throw new Error(
      `${fn}: at most ${max} roles are allowed (got ${roles.length})`,
    );
  const seen = new Set<string>();
  for (const role of roles) {
    const key = roleKey(role);
    if (seen.has(key)) throw new Error(`${fn}: duplicate role ${key}`);
    seen.add(key);
  }
}

function buildCredit(
  tx: Transaction,
  misoCreditPackageId: string,
  roleType: string,
  displayName: string,
  roleArgs: TransactionObjectArgument[],
): TransactionObjectArgument {
  const roles = tx.makeMoveVec({ type: roleType, elements: roleArgs });
  return tx.moveCall({
    target: `${misoCreditPackageId}::credit::new`,
    typeArguments: [roleType],
    arguments: [tx.pure.string(displayName), roles],
  });
}

interface AttachCompositionCreditParamsBase {
  compositionId: ObjectInput;
  partyId: ObjectInput;
  displayName: string;
  roles: CompositionRole[];
  compositionShareType: string;
  compositionCreditsPackageId: string;
  misoCreditPackageId: string;
}
export type AttachCompositionCreditParams =
  AttachCompositionCreditParamsBase & CompositionAuthorityInput;

export function attachCompositionCredit(
  p: AttachCompositionCreditParams,
): Recipe {
  assertDisplayName("attachCompositionCredit", p.displayName);
  assertRoles("attachCompositionCredit", p.roles, MAX_COMPOSITION_ROLES);
  return (tx) => {
    const roleType = `${p.compositionCreditsPackageId}::composition_party_role::CompositionPartyRole`;
    const roleArgs = p.roles.map((r) =>
      buildCompositionRole(tx, p.compositionCreditsPackageId, r),
    );
    const credit = buildCredit(
      tx,
      p.misoCreditPackageId,
      roleType,
      p.displayName,
      roleArgs,
    );
    invokeWithAdminCap(tx, compositionAuthorityOf(p), {
      target: `${p.compositionCreditsPackageId}::composition_credits::add_credit`,
      typeArguments: [p.compositionShareType],
      arguments: [object(tx, p.compositionId), object(tx, p.partyId), credit],
      adminCapIndex: 1,
    });
  };
}

interface AttachRecordingCreditParamsBase {
  recordingId: ObjectInput;
  partyId: ObjectInput;
  displayName: string;
  roles: RecordingRole[];
  recordingShareType: string;
  compositionShareType: string;
  recordingCreditsPackageId: string;
  misoCreditPackageId: string;
}
export type AttachRecordingCreditParams =
  AttachRecordingCreditParamsBase & RecordingAuthorityInput;

export function attachRecordingCredit(p: AttachRecordingCreditParams): Recipe {
  assertDisplayName("attachRecordingCredit", p.displayName);
  assertRoles("attachRecordingCredit", p.roles, MAX_RECORDING_ROLES);
  return (tx) => {
    const roleType = `${p.recordingCreditsPackageId}::recording_party_role::RecordingPartyRole`;
    const roleArgs = p.roles.map((r) =>
      buildRecordingRole(tx, p.recordingCreditsPackageId, r),
    );
    const credit = buildCredit(
      tx,
      p.misoCreditPackageId,
      roleType,
      p.displayName,
      roleArgs,
    );
    invokeWithAdminCap(tx, recordingAuthorityOf(p), {
      target: `${p.recordingCreditsPackageId}::recording_credits::add_credit`,
      typeArguments: [p.recordingShareType, p.compositionShareType],
      arguments: [object(tx, p.recordingId), object(tx, p.partyId), credit],
      adminCapIndex: 1,
    });
  };
}

interface AddRecordingArtistParamsBase {
  recordingId: ObjectInput;
  partyId: ObjectInput;
  recordingShareType: string;
  compositionShareType: string;
  recordingCreditsPackageId: string;
}
export type AddRecordingArtistParams =
  AddRecordingArtistParamsBase & RecordingAuthorityInput;

export function addRecordingPrimaryArtist(
  p: AddRecordingArtistParams,
): Recipe {
  return (tx) => {
    invokeWithAdminCap(tx, recordingAuthorityOf(p), {
      target: `${p.recordingCreditsPackageId}::recording_credits::add_primary_artist`,
      typeArguments: [p.recordingShareType, p.compositionShareType],
      arguments: [object(tx, p.recordingId), object(tx, p.partyId)],
      adminCapIndex: 1,
    });
  };
}

export function addRecordingFeaturedArtist(
  p: AddRecordingArtistParams,
): Recipe {
  return (tx) => {
    invokeWithAdminCap(tx, recordingAuthorityOf(p), {
      target: `${p.recordingCreditsPackageId}::recording_credits::add_featured_artist`,
      typeArguments: [p.recordingShareType, p.compositionShareType],
      arguments: [object(tx, p.recordingId), object(tx, p.partyId)],
      adminCapIndex: 1,
    });
  };
}

interface AddReleaseCreditParamsBase {
  releaseId: ObjectInput;
  partyId: ObjectInput;
  displayName: string;
  role: ReleaseRole;
  releaseCreditsPackageId: string;
  misoCreditPackageId: string;
}
export type AddReleaseCreditParams = AddReleaseCreditParamsBase & ReleaseAuthorityInput;

export function addReleaseCredit(p: AddReleaseCreditParams): Recipe {
  assertDisplayName("addReleaseCredit", p.displayName);
  return (tx) => {
    const roleType = `${p.releaseCreditsPackageId}::release_party_role::ReleasePartyRole`;
    const roleArg = buildReleaseRole(tx, p.releaseCreditsPackageId, p.role);
    const credit = buildCredit(
      tx,
      p.misoCreditPackageId,
      roleType,
      p.displayName,
      [roleArg],
    );
    invokeWithAdminCap(tx, releaseAuthorityOf(p), {
      target: `${p.releaseCreditsPackageId}::release_credits::add_credit`,
      arguments: [object(tx, p.releaseId), object(tx, p.partyId), credit],
      adminCapIndex: 1,
    });
  };
}

export interface CreditView {
  partyId: string;
  displayName: string;
  roles: string[];
}

export interface RecordingCreditsView {
  credits: CreditView[];
  primaryArtistIds: string[];
  featuredArtistIds: string[];
}

type ParsedEnum = { $kind: string } & Record<string, unknown>;
type ParsedLevel = ParsedEnum | null;

const CompositionCreditsField = bcs.struct("Field", {
  id: bcs.Address,
  name: compositionCredits.ExtensionKey,
  value: compositionCredits.CompositionCredits,
});
const RecordingCreditsField = bcs.struct("Field", {
  id: bcs.Address,
  name: recordingCredits.ExtensionKey,
  value: recordingCredits.RecordingCredits,
});
const ReleaseCreditsField = bcs.struct("Field", {
  id: bcs.Address,
  name: releaseCredits.ExtensionKey,
  value: releaseCredits.ReleaseCredits,
});

const COMPOSITION_CREDITS_KEY_BYTES = compositionCredits.ExtensionKey.serialize(
  [false],
).toBytes();
const RECORDING_CREDITS_KEY_BYTES = recordingCredits.ExtensionKey.serialize([
  false,
]).toBytes();
const RELEASE_CREDITS_KEY_BYTES = releaseCredits.ExtensionKey.serialize([
  false,
]).toBytes();

type CreditFieldKind =
  | "composition"
  | "recording"
  | "release";

interface CreditFieldTarget {
  workId: string;
  kind: CreditFieldKind;
  fieldId: string;
}

const fetchCreditFields = Effect.fn("fetchCreditFields")(function* (
  targets: readonly CreditFieldTarget[],
): Effect.fn.Return<Map<string, Uint8Array>, TransportError, Sui> {
  if (targets.length === 0) return new Map();
  const sui = yield* Sui;
  const results = yield* sui.getObjects(targets.map((target) => ObjectId.make(target.fieldId)));
  const contents = new Map<string, Uint8Array>();
  results.forEach((result, index) => {
    if (Result.isSuccess(result)) contents.set(targets[index]!.fieldId, result.success.content);
  });
  return contents;
});

function compositionCreditTargets(
  compositionIds: readonly string[],
  packageId: string,
): CreditFieldTarget[] {
  return compositionIds.map((workId) => ({
    workId,
    kind: "composition" as const,
    fieldId: deriveDynamicFieldID(
      workId,
      `${packageId}::composition_credits::ExtensionKey`,
      COMPOSITION_CREDITS_KEY_BYTES,
    ),
  }));
}

function recordingCreditTargets(
  recordingIds: readonly string[],
  packageId: string,
): CreditFieldTarget[] {
  return recordingIds.map((workId) => ({
    workId,
    kind: "recording" as const,
    fieldId: deriveDynamicFieldID(
      workId,
      `${packageId}::recording_credits::ExtensionKey`,
      RECORDING_CREDITS_KEY_BYTES,
    ),
  }));
}

function releaseCreditTargets(
  releaseIds: readonly string[],
  packageId: string,
): CreditFieldTarget[] {
  return releaseIds.map((workId) => ({
    workId,
    kind: "release",
    fieldId: releaseCreditsFieldId(workId, packageId),
  }));
}

export function releaseCreditsFieldId(
  releaseId: string,
  releaseCreditsPackageId: string,
): string {
  return deriveDynamicFieldID(
    releaseId,
    `${releaseCreditsPackageId}::release_credits::ExtensionKey`,
    RELEASE_CREDITS_KEY_BYTES,
  );
}

type ParsedCreditsMap<Role> = {
  contents: { key: string; value: { display_name: string; roles: Role[] } }[];
};

function creditViews<Role extends ParsedEnum>(
  credits: ParsedCreditsMap<Role>,
  roleLabel: (role: Role) => string,
): CreditView[] {
  return credits.contents.map((entry) => ({
    partyId: entry.key,
    displayName: entry.value.display_name,
    roles: entry.value.roles.map(roleLabel),
  }));
}

function compositionRoleLabel(role: ParsedEnum): string {
  return role.$kind === "Custom" ? (role.Custom as string) : role.$kind;
}

function releaseRoleLabel(role: ParsedEnum): string {
  return role.$kind;
}

export function parseReleaseCreditsContent(content: Uint8Array): CreditView[] {
  return creditViews(
    ReleaseCreditsField.parse(content).value.credits,
    releaseRoleLabel,
  );
}

function recordingRoleLabel(role: ParsedEnum): string {
  let base: string;
  let level: ParsedLevel = null;
  switch (role.$kind) {
    case "Instrumentalist": {
      const [instrument, lvl] = role.Instrumentalist as [string, ParsedLevel];
      base = `Instrumentalist: ${instrument}`;
      level = lvl;
      break;
    }
    case "Custom": {
      const [name, lvl] = role.Custom as [string, ParsedLevel];
      base = name;
      level = lvl;
      break;
    }
    case "ArtistsAndRepertoire":
    case "Copyist":
      base = role.$kind;
      break;
    default: {
      base = role.$kind;
      const payload = role[role.$kind];
      level =
        payload && typeof payload === "object" && "$kind" in payload
          ? (payload as ParsedEnum)
          : null;
      break;
    }
  }
  return level ? `${base} (${level.$kind})` : base;
}

export const getCompositionCredits = Effect.fn("getCompositionCredits")(function* (
  compositionId: string,
  compositionCreditsPackageId: string,
): Effect.fn.Return<Option.Option<CreditView[]>, TransportError, Sui> {
  const byId = yield* getCompositionCreditsByIds([compositionId], compositionCreditsPackageId);
  return Option.fromNullishOr(byId[compositionId]);
});

export const getCompositionCreditsByIds = Effect.fn("getCompositionCreditsByIds")(function* (
  compositionIdsInput: readonly string[],
  compositionCreditsPackageId: string,
): Effect.fn.Return<Partial<Record<string, CreditView[]>>, TransportError, Sui> {
  const compositionIds = [...new Set(compositionIdsInput)];
  const targets = compositionCreditTargets(compositionIds, compositionCreditsPackageId);
  const contents = yield* fetchCreditFields(targets);
  const out: Partial<Record<string, CreditView[]>> = {};
  for (const target of targets) {
    const content = contents.get(target.fieldId);
    if (content) {
      out[target.workId] = creditViews(
        CompositionCreditsField.parse(content).value.credits,
        compositionRoleLabel,
      );
    }
  }
  return out;
});

export const getRecordingCredits = Effect.fn("getRecordingCredits")(function* (
  recordingId: string,
  recordingCreditsPackageId: string,
): Effect.fn.Return<Option.Option<RecordingCreditsView>, TransportError, Sui> {
  const byId = yield* getRecordingCreditsByIds([recordingId], recordingCreditsPackageId);
  return Option.fromNullishOr(byId[recordingId]);
});

export const getRecordingCreditsByIds = Effect.fn("getRecordingCreditsByIds")(function* (
  recordingIdsInput: readonly string[],
  recordingCreditsPackageId: string,
): Effect.fn.Return<Partial<Record<string, RecordingCreditsView>>, TransportError, Sui> {
  const recordingIds = [...new Set(recordingIdsInput)];
  const targets = recordingCreditTargets(recordingIds, recordingCreditsPackageId);
  const contents = yield* fetchCreditFields(targets);
  const out: Partial<Record<string, RecordingCreditsView>> = {};
  for (const target of targets) {
    const content = contents.get(target.fieldId);
    if (!content) continue;
    const value = RecordingCreditsField.parse(content).value;
    out[target.workId] = {
      credits: creditViews(value.credits, recordingRoleLabel),
      primaryArtistIds: value.primary_artist_ids.contents,
      featuredArtistIds: value.featured_artist_ids.contents,
    };
  }
  return out;
});

export const getReleaseCredits = Effect.fn("getReleaseCredits")(function* (
  releaseId: string,
  releaseCreditsPackageId: string,
): Effect.fn.Return<Option.Option<CreditView[]>, TransportError, Sui> {
  const byId = yield* getReleaseCreditsByIds([releaseId], releaseCreditsPackageId);
  return Option.fromNullishOr(byId[releaseId]);
});

export const getReleaseCreditsByIds = Effect.fn("getReleaseCreditsByIds")(function* (
  releaseIdsInput: readonly string[],
  releaseCreditsPackageId: string,
): Effect.fn.Return<Partial<Record<string, CreditView[]>>, TransportError, Sui> {
  const releaseIds = [...new Set(releaseIdsInput)];
  const targets = releaseCreditTargets(releaseIds, releaseCreditsPackageId);
  const contents = yield* fetchCreditFields(targets);
  const out: Partial<Record<string, CreditView[]>> = {};
  for (const target of targets) {
    const content = contents.get(target.fieldId);
    if (content) {
      out[target.workId] = parseReleaseCreditsContent(content);
    }
  }
  return out;
});
