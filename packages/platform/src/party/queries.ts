// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { Effect, Option, Stream } from "effect";
import { bcs } from "@mysten/sui/bcs";
import { normalizeStructTag } from "@mysten/sui/utils";
import { ObjectId, Sui, SuiSchema, type DecodeError, type TransportError } from "@unconfirmed/sui-effect";
import { Profile as ProfileBcs, ProfileKey as ProfileKeyBcs } from "../contracts/party_profile/party_profile.ts";
import { Media as MediaBcs, MediaKey as MediaKeyBcs } from "../contracts/party_media/party_media.ts";
import { ArtistRole as ArtistRoleBcs, RolesKey as RolesKeyBcs } from "../contracts/party_roles/party_roles.ts";
import { TagsKey as TagsKeyBcs } from "../contracts/party_tags/party_tags.ts";
import { GenresKey as GenresKeyBcs } from "../contracts/party_genre/party_genre.ts";
import { Cta as CtaBcs, CtasKey as CtasKeyBcs } from "../contracts/party_cta/party_cta.ts";
import { mapCtas, mapGenres, mapMedia, mapProfile, mapRoleValues, roleDisplayName, mapTags } from "./internal.ts";
import { buildLink, platformForDataType } from "./extensions/links.ts";
import type { Role } from "./extensions/roles.ts";
import { Cta, Media, PlatformLink, Profile } from "./types.ts";

const PROFILE_KEY_BYTES = ProfileKeyBcs.serialize([false]).toBytes();

export const getProfile = Effect.fn("getProfile")(function* (
  partyId: string,
  partyProfilePackageId: string,
): Effect.fn.Return<Option.Option<Profile>, DecodeError | TransportError, Sui> {
  const sui = yield* Sui;
  const keyTag = normalizeStructTag(`${partyProfilePackageId}::party_profile::ProfileKey`);
  const field = yield* sui.getDynamicFieldOption(ObjectId.make(partyId), { type: keyTag, bcs: PROFILE_KEY_BYTES });
  if (Option.isNone(field)) return Option.none();
  const valueTag = normalizeStructTag(`${partyProfilePackageId}::party_profile::Profile`);
  const raw = yield* SuiSchema.decode(SuiSchema.bcs(ProfileBcs, valueTag), field.value.value.bcs, {
    objectId: field.value.fieldId,
    actualType: field.value.value.type,
  });
  return Option.some(mapProfile(partyId, raw));
});

const MEDIA_KEY_BYTES = MediaKeyBcs.serialize([false]).toBytes();

export const getMedia = Effect.fn("getMedia")(function* (
  partyId: string,
  partyMediaPackageId: string,
): Effect.fn.Return<Option.Option<Media>, DecodeError | TransportError, Sui> {
  const sui = yield* Sui;
  const keyTag = normalizeStructTag(`${partyMediaPackageId}::party_media::MediaKey`);
  const field = yield* sui.getDynamicFieldOption(ObjectId.make(partyId), { type: keyTag, bcs: MEDIA_KEY_BYTES });
  if (Option.isNone(field)) return Option.none();
  const valueTag = normalizeStructTag(`${partyMediaPackageId}::party_media::Media`);
  const raw = yield* SuiSchema.decode(SuiSchema.bcs(MediaBcs, valueTag), field.value.value.bcs, {
    objectId: field.value.fieldId,
    actualType: field.value.value.type,
  });
  return Option.some(mapMedia(partyId, raw));
});

const ROLES_KEY_BYTES = RolesKeyBcs.serialize([false]).toBytes();
const RolesValue = bcs.vector(ArtistRoleBcs);

export const getRoleValues = Effect.fn("getRoleValues")(function* (
  partyId: string,
  partyRolesPackageId: string,
): Effect.fn.Return<Role[], DecodeError | TransportError, Sui> {
  const sui = yield* Sui;
  const keyTag = normalizeStructTag(`${partyRolesPackageId}::party_roles::RolesKey`);
  const field = yield* sui.getDynamicFieldOption(ObjectId.make(partyId), {
    type: keyTag,
    bcs: ROLES_KEY_BYTES,
  });
  if (Option.isNone(field)) return [];
  const roles = yield* SuiSchema.decode(SuiSchema.bcs(RolesValue), field.value.value.bcs, { objectId: field.value.fieldId });
  return mapRoleValues(roles);
});

export const getRoles = Effect.fn("getRoles")(function* (
  partyId: string,
  partyRolesPackageId: string,
): Effect.fn.Return<string[], DecodeError | TransportError, Sui> {
  return (yield* getRoleValues(partyId, partyRolesPackageId)).map(roleDisplayName);
});

const TAGS_KEY_BYTES = TagsKeyBcs.serialize([false]).toBytes();
const TagsValue = bcs.vector(bcs.string());

export const getTags = Effect.fn("getTags")(function* (
  partyId: string,
  partyTagsPackageId: string,
): Effect.fn.Return<string[], DecodeError | TransportError, Sui> {
  const sui = yield* Sui;
  const keyTag = normalizeStructTag(`${partyTagsPackageId}::party_tags::TagsKey`);
  const field = yield* sui.getDynamicFieldOption(ObjectId.make(partyId), { type: keyTag, bcs: TAGS_KEY_BYTES });
  if (Option.isNone(field)) return [];
  const tags = yield* SuiSchema.decode(SuiSchema.bcs(TagsValue), field.value.value.bcs, { objectId: field.value.fieldId });
  return mapTags(tags);
});

const GENRES_KEY_BYTES = GenresKeyBcs.serialize([false]).toBytes();
const GenresValue = bcs.vector(bcs.Address);

export const getGenres = Effect.fn("getGenres")(function* (
  partyId: string,
  partyGenrePackageId: string,
): Effect.fn.Return<string[], DecodeError | TransportError, Sui> {
  const sui = yield* Sui;
  const keyTag = normalizeStructTag(`${partyGenrePackageId}::party_genre::GenresKey`);
  const field = yield* sui.getDynamicFieldOption(ObjectId.make(partyId), { type: keyTag, bcs: GENRES_KEY_BYTES });
  if (Option.isNone(field)) return [];
  const genres = yield* SuiSchema.decode(SuiSchema.bcs(GenresValue), field.value.value.bcs, { objectId: field.value.fieldId });
  return mapGenres(genres);
});

const CTAS_KEY_BYTES = CtasKeyBcs.serialize([false]).toBytes();
const CtasValue = bcs.vector(CtaBcs);

export const getCtas = Effect.fn("getCtas")(function* (
  partyId: string,
  partyCtaPackageId: string,
): Effect.fn.Return<Cta[], DecodeError | TransportError, Sui> {
  const sui = yield* Sui;
  const keyTag = normalizeStructTag(`${partyCtaPackageId}::party_cta::CtasKey`);
  const field = yield* sui.getDynamicFieldOption(ObjectId.make(partyId), { type: keyTag, bcs: CTAS_KEY_BYTES });
  if (Option.isNone(field)) return [];
  const ctas = yield* SuiSchema.decode(SuiSchema.bcs(CtasValue), field.value.value.bcs, { objectId: field.value.fieldId });
  return mapCtas(ctas).map((c) => new Cta(c));
});

const PlatformLinkValue = bcs.string();
const PLATFORM_LINK_KEY_RE = /::platform_link::PlatformLinkKey<(.+)>$/;

export const getLinks = Effect.fn("getLinks")(function* (
  partyId: string,
): Effect.fn.Return<PlatformLink[], DecodeError | TransportError, Sui> {
  const sui = yield* Sui;
  const id = ObjectId.make(partyId);
  const entries = yield* Stream.runCollect(sui.streamDynamicFields(id));
  const links: PlatformLink[] = [];
  for (const entry of entries) {
    const match = entry.name.type.match(PLATFORM_LINK_KEY_RE);
    const dataType = match?.[1];
    if (!dataType) continue;
    const platform = platformForDataType(dataType);
    if (!platform) continue;
    const field = yield* sui.getDynamicFieldOption(id, entry.name);
    if (Option.isNone(field)) continue;
    const value = yield* SuiSchema.decode(SuiSchema.bcs(PlatformLinkValue), field.value.value.bcs, {
      objectId: field.value.fieldId,
    });
    links.push(buildLink(platform, value));
  }
  return links;
});
