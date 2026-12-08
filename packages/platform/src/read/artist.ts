// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { Effect, Option, Result } from "effect";
import { ObjectId, Sui, type TransportError } from "@unconfirmed/sui-effect";
import { Partyos, type PartyosDeploymentError, type PartyReadError } from "@misofm/partyos";
import { getCtas, getGenres, getLinks, getProfile, getRoleValues, getTags } from "../party/queries.ts";
import { roleDisplayName } from "../party/internal.ts";
import type { Role } from "../party/extensions/roles.ts";
import { resolveGenreNames } from "./genres.ts";
import type { MisoConfig } from "./config.ts";
import type {
  ArtistProfile,
  PartyMember,
  PartySummary,
} from "./types.ts";

export type ArtistInclude = "roles" | "tags";

export interface GetArtistOptions {
  include?: readonly ArtistInclude[];
}

export function partyAvatarUrl(apiBaseUrl: string, partyId: string): string {
  return `${apiBaseUrl.replace(/\/+$/, "")}/parties/${encodeURIComponent(partyId)}/avatar`;
}

function withPartyos<A, E>(
  config: MisoConfig,
  effect: (partyos: Partyos["Service"]) => Effect.Effect<A, E, Sui>,
): Effect.Effect<A, E | PartyosDeploymentError, Sui> {
  return Effect.gen(function* () {
    const partyos = yield* Partyos;
    return yield* effect(partyos);
  }).pipe(Effect.provide(Partyos.layer({ deployment: config.partyos })));
}

export const getArtistProfile = Effect.fn("getArtistProfile")(function* (
  partyId: string,
  config: MisoConfig,
  options: GetArtistOptions = {},
): Effect.fn.Return<ArtistProfile, PartyReadError | PartyosDeploymentError, Sui> {
  const include = new Set(options.include ?? []);
  const party = config.party;

  const [profileOpt, ctas, genreIds, links, roleValues, tags, entity] = yield* Effect.all([
    getProfile(partyId, party.partyProfile).pipe(Effect.catch(() => Effect.succeed(Option.none()))),
    getCtas(partyId, party.partyCta).pipe(Effect.catch(() => Effect.succeed([] as { label: string; url: string }[]))),
    getGenres(partyId, party.partyGenre).pipe(Effect.catch(() => Effect.succeed([] as string[]))),
    getLinks(partyId).pipe(Effect.catch(() => Effect.succeed([] as { platform: string; value: string; url: string }[]))),
    include.has("roles")
      ? getRoleValues(partyId, party.partyRoles).pipe(Effect.catch(() => Effect.succeed([] as Role[])))
      : Effect.succeed(undefined),
    include.has("tags")
      ? getTags(partyId, party.partyTags).pipe(Effect.catch(() => Effect.succeed([] as string[])))
      : Effect.succeed(undefined),
    withPartyos(config, (partyos) => partyos.getPartyById(ObjectId.make(partyId))),
  ]);
  const profile = Option.getOrNull(profileOpt);

  const [genres, members] = yield* Effect.all([
    resolveGenreNames(genreIds),
    resolveMembers(entity.kind === "group" ? [...(entity.members ?? [])] : [], config),
  ]);

  return {
    id: entity.id,
    kind: entity.kind,
    name: entity.name,
    createdAtMs: entity.createdAtMs,
    bioShort: profile?.bioShort ?? null,
    bioLong: profile?.bioLong ?? null,
    country: profile?.country ?? null,
    languages: profile?.languages ? [...profile.languages] : [],
    genres,
    links: links.map((l) => ({
      platform: l.platform,
      value: l.value,
      url: l.url,
    })) as ArtistProfile["links"],
    ctas: ctas.map((c) => ({ label: c.label, url: c.url })),
    members,
    ...(roleValues !== undefined ? { roles: roleValues.map(roleDisplayName), roleValues } : {}),
    ...(tags !== undefined ? { tags } : {}),
    avatarUrl: partyAvatarUrl(config.apiBaseUrl, entity.id),
  };
});

const resolveMembers = Effect.fn("resolveMembers")(function* (
  memberIds: readonly string[],
  config: MisoConfig,
): Effect.fn.Return<PartyMember[], never, Sui> {
  if (memberIds.length === 0) return [];
  const results = yield* withPartyos(config, (partyos) => partyos.getPartiesByIds(memberIds.map((id) => ObjectId.make(id)))).pipe(
    Effect.catch(() => Effect.succeed([] as ReadonlyArray<never>)),
  );
  const byId = new Map(
    results.flatMap((result, index) => (Result.isSuccess(result) ? [[memberIds[index]!, result.success] as const] : [])),
  );
  return memberIds.flatMap((id) => {
    const p = byId.get(id);
    return p ? [{ id, name: p.name }] : [];
  });
});

export const getPartySummaries = Effect.fn("getPartySummaries")(function* (
  ids: readonly string[],
  config: MisoConfig,
): Effect.fn.Return<PartySummary[], TransportError | PartyosDeploymentError, Sui> {
  if (ids.length === 0) return [];
  const results = yield* withPartyos(config, (partyos) => partyos.getPartiesByIds(ids.map((id) => ObjectId.make(id))));
  const byId = new Map(
    results.flatMap((result, index) => (Result.isSuccess(result) ? [[ids[index]!, result.success] as const] : [])),
  );
  return ids.flatMap((id) => {
    const p = byId.get(id);
    return p ? [{ id, name: p.name, kind: p.kind }] : [];
  });
});
