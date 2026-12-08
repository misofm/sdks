// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import type { RecordingMasterView } from "../recording-extensions.ts";
import type { Role } from "../party/extensions/roles.ts";

export type WorkState =
  { type: "Initialized" } | { type: "Published"; timestampMs: number };

export interface CoverImage {
  kind: "blob";
  blobId: string;
}

export interface Cover {
  still: CoverImage;
  animated: CoverImage | null;
}

export interface Credit {
  partyId: string;
  displayName: string;
  roles: string[];
}

export interface RecordingCredits {
  credits: Credit[];
  primaryArtistIds: string[];
  featuredArtistIds: string[];
}

export interface TrackCredits {
  compositionCredits: Credit[];
  recordingCredits: RecordingCredits;
}

export interface RecordingView {
  shareType?: string;
  id: string;
  state: WorkState;
  compositionId: string;
}

export interface CompositionView {
  id: string;
  state: WorkState;
  title: string;
  royaltyRate: { value: number };
}

export interface TrackView {
  no: string;
  title: string;
  recording: RecordingView;
  composition: CompositionView;
  splitBps: number;
  disc: number;
  master?: RecordingMasterView;
  masterBlobId?: string;
  transcodeQuiltId?: string;
  engineSession?: TrackEngineSession;
}

export interface TrackEngineSession {
  sessionBlobId: string;
  stems: { digest: string; blobId: string }[];
}

export interface ReleaseDetail {
  id: string;
  title: string;
  subtitle: string | null;
  kind: string | null;
  description: string | null;
  state: WorkState;
  publishedAtMs: number | null;
  cover: Cover | null;
  credits: Credit[];
  primaryArtists: string[];
  genres: string[];
  discCount: number;
  tracks: TrackView[];
  trackCredits?: Record<string, TrackCredits>;
}

export interface Price {
  kind: "fixed" | "floor";
  amount: string;
}

export interface Currency {
  type: string | null;
  symbol: string;
  decimals: number;
}

export interface PressingView {
  id: string;
  releaseId: string;
  edition: number;
  supply: number;
  maxSupply: number;
  distributors: string[];
}

export interface ListingView {
  id: string;
  pressingId: string;
  releaseId: string;
  pricing: Price;
  currency: Currency;
  state: "enabled" | "disabled";
  totalProceeds: string | null;
}

export interface SaleView {
  pressing: PressingView;
  listing: ListingView;
}

export interface PressingDetail {
  pressing: PressingView;
  release: ReleaseDetail;
}

export interface SaleDetail {
  sale: SaleView;
  release: ReleaseDetail;
}

export interface DiscoverItem {
  sale: SaleView;
  releaseId: string;
  title: string;
  artist: string;
  coverUrl: string | null;
}

export interface RecordAlbum {
  recordId: string;
  releaseId: string | null;
  release?: ReleaseDetail | null;
}

export interface PressingPreview {
  pressingId: string;
  title: string;
  subtitle: string | null;
  coverUrl: string | null;
  edition: number;
  supply: number;
  maxSupply: number;
  trackCount: number;
}

export interface PartyMember {
  id: string;
  name: string;
}

export type PlatformKey =
  | "x"
  | "instagram"
  | "threads"
  | "tiktok"
  | "youtube"
  | "discord"
  | "telegram"
  | "reddit"
  | "twitch"
  | "facebook"
  | "spotify"
  | "bandcamp"
  | "soundcloud"
  | "appleMusic"
  | "deezer"
  | "tidal"
  | "amazonMusic"
  | "audiomack"
  | "website"
  | "bookingPage"
  | "managementPage"
  | "publisherPage"
  | "labelPage"
  | "epk"
  | "patreon"
  | "substack"
  | "kofi";

export interface PartyLink {
  platform: PlatformKey;
  value: string;
  url: string;
}

export interface PartyCta {
  label: string;
  url: string;
}

export interface ArtistProfile {
  id: string;
  kind: "individual" | "group";
  name: string;
  createdAtMs: number;
  bioShort: string | null;
  bioLong: string | null;
  country: string | null;
  languages: string[];
  genres: string[];
  links: PartyLink[];
  ctas: PartyCta[];
  members: PartyMember[];
  roles?: string[];
  roleValues?: Role[];
  tags?: string[];
  avatarUrl: string;
}

export interface PartySummary {
  id: string;
  name: string;
  kind: "individual" | "group";
}

export interface OwnedRecord {
  id: string;
  type: string;
  releaseId: string;
  pressingId: string;
  edition: number;
  number: number;
  purchaseCurrency: string;
  purchasePrice: string;
  purchasedBy: string;
  purchasedTimestampMs: string;
}

export interface OwnedParty {
  partyId: string;
  capId: string;
  name: string;
  kind: "individual" | "group";
}

export interface PendingMembership {
  memberPartyId: string;
  memberCapId: string;
  groupId: string;
  groupName: string;
}

export type WorkKind = "composition" | "recording" | "release";

export interface OwnedWork {
  capId: string;
  kind: WorkKind;
  workId: string;
  title: string;
  state: string;
}

export interface WorkDetail extends OwnedWork {
  subtitle?: string;
  royaltyRateBps?: number;
  shareType?: string;
  discCount?: number;
  trackCount?: number;
}

export interface Balance {
  address: string;
  coinType: string;
  balance: string;
  coinBalance: string;
  addressBalance: string;
  decimals: number;
}

export interface Ownership {
  address: string;
  objectId: string;
  isOwner: boolean;
  capId?: string;
}

export interface RecordSale {
  listingId: string;
  pressingId: string;
  releaseId: string;
  recordId: string;
  edition: number;
  number: number;
  purchaseCurrency: string;
  purchasePrice: string;
  pricing: Price;
  currencyType: string;
  purchasedBy: string;
  purchasedTimestampMs: string;
}

export interface TrackRoyalty {
  no: string;
  title: string;
  recordingId: string;
  splitBps: number;
  amount: string;
  composition: string | null;
  recording: string | null;
}

export interface PurchaseReceipt {
  sale: RecordSale;
  detail: PressingDetail;
  price: string;
  tracks: TrackRoyalty[];
}

export interface RoyaltyClaimEntry {
  poolId: string;
  stakeId: string;
  shareType: string;
  currency: string;
  amount: string;
}

export interface RoyaltyClaim {
  txDigest: string;
  timestampMs: number;
  entries: RoyaltyClaimEntry[];
}

export interface RoyaltyClaimPage {
  claims: RoyaltyClaim[];
  nextCursor: string | null;
  availableFromMs: number | null;
}
