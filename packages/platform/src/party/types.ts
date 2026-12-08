// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { Schema } from "effect";

export class Profile extends Schema.Class<Profile>("@misofm/platform/Profile")({
  partyId: Schema.String,
  bioShort: Schema.String,
  bioLong: Schema.optionalKey(Schema.String),
  country: Schema.optionalKey(Schema.String),
  languages: Schema.Array(Schema.String),
}) {}

export class Media extends Schema.Class<Media>("@misofm/platform/Media")({
  partyId: Schema.String,
  quiltId: Schema.String,
}) {}

export class Cta extends Schema.Class<Cta>("@misofm/platform/Cta")({
  label: Schema.String,
  url: Schema.String,
}) {}

export const PlatformKey = Schema.Literals([
  "x",
  "instagram",
  "threads",
  "tiktok",
  "youtube",
  "discord",
  "telegram",
  "reddit",
  "twitch",
  "facebook",
  "spotify",
  "bandcamp",
  "soundcloud",
  "appleMusic",
  "deezer",
  "tidal",
  "amazonMusic",
  "audiomack",
  "website",
  "bookingPage",
  "managementPage",
  "publisherPage",
  "labelPage",
  "epk",
  "patreon",
  "substack",
  "kofi",
]);
export type PlatformKey = typeof PlatformKey.Type;

export class PlatformLink extends Schema.Class<PlatformLink>("@misofm/platform/PlatformLink")({
  platform: PlatformKey,
  value: Schema.String,
  url: Schema.String,
}) {}
