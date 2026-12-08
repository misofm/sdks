import { Musicos, musicos, type MusicosOptions, type MusicosService } from "@misofm/musicos";
import { MusicosDeploymentInvalid, DecodeError as MusicosDecodeError } from "@misofm/musicos/errors";
import { createComposition, type CreateCompositionParams } from "@misofm/musicos/transactions";
import { MISO_DEPLOYMENTS, type MisoDeployment } from "@misofm/musicos/deployments";
import type { Composition as MusicosCompositionType } from "@misofm/musicos/types";
import { parseCompositionPublishedEvent } from "@misofm/musicos/parsers";
import { eventParsers as musicosEventParsers } from "@misofm/musicos/events";
import { bindModulePackage } from "@misofm/musicos/packages";
import { composition as musicosComposition } from "@misofm/musicos/contracts";

import { Composition as CompositionStruct } from "@misofm/musicos/contracts/musicos/composition";

import { Partyos, partyos, type Party as PartyosParty } from "@misofm/partyos";
import { getPartyDeployment, type PartyDeployment } from "@misofm/partyos/deployments";
import { Party as PartyStruct } from "@misofm/partyos/contracts/partyos/party";
import { PartyNotFoundError } from "@misofm/partyos/errors";

import {
  Miso as PlatformRootService,
  platformEventParsers as rootPlatformEventParsers,
  parseReleaseRevenueDistributedEvent,
  parseReleaseTrackRevenueDistributedEvent,
  type MisoOptions as PlatformRootOptions,
} from "@misofm/platform";
import { platformEventParsers } from "@misofm/platform/events";
import { miso, type MisoClient, type MisoOptions as PlatformClientOptions } from "@misofm/platform/client";
import { derivePressingId, type OpenPressingParams } from "@misofm/platform/pressing";
import { directAdminCap, type AdminCapAuthority } from "@misofm/platform/vault";
import { misoConfig, type MisoConfig } from "@misofm/platform/read";
import { attachCompositionCredit, type CompositionRole } from "@misofm/platform/credits";
import { makeMisoParty, type MisoPartyService, type Profile } from "@misofm/platform/party";
import {
  record as platformRecord,
  listing as platformListing,
  share as platformShare,
  pay as platformPay,
  platformLink as platformLinkContract,
} from "@misofm/platform/contracts";
import { RecordSalesUnavailableError } from "@misofm/platform/errors";

import { Record as RecordStruct } from "@misofm/platform/contracts/record/record";
import { LanguageCode as LanguageCodeTuple } from "@misofm/platform/contracts/party_profile/deps/language_code/language_code";

import { HLS_CONTRACT, type Rendition } from "@misofm/streaming";
import { WarmError } from "@misofm/streaming/errors";
import { chooseSegmentTargetMs, type TranscodeRequest } from "@misofm/transcoding";
import { ProcessExitError } from "@misofm/transcoding/errors";

type _MusicosOptions = MusicosOptions;
type _MusicosService = MusicosService;
type _MusicosDeploymentInvalid = MusicosDeploymentInvalid;
type _MusicosDecodeError = MusicosDecodeError;
type _MusicosCreateCompositionParams = CreateCompositionParams;
type _MusicosDeployment = MisoDeployment;
type _MusicosCompositionType = MusicosCompositionType;
type _MusicosContractsCompositionNewOptions = Parameters<typeof musicosComposition._new>[0];
type _Composition = ReturnType<typeof CompositionStruct.parse>;
type _MusicosExtensionRegistration = ReturnType<typeof musicos>;

type _PartyosParty = PartyosParty;
type _PartyosDeployment = PartyDeployment;
type _PartyStruct = ReturnType<typeof PartyStruct.parse>;
type _PartyNotFoundError = PartyNotFoundError;
type _PartyosExtensionRegistration = ReturnType<typeof partyos>;

type _PlatformRootService = typeof PlatformRootService;
type _PlatformRootOptions = PlatformRootOptions;
type _PlatformClientOptions = PlatformClientOptions;
type _PlatformClient = MisoClient;
type _PlatformPressingParams = OpenPressingParams;
type _PlatformVaultAuthority = AdminCapAuthority;
type _PlatformReadConfig = MisoConfig;
type _PlatformCreditRole = CompositionRole;
type _PlatformParty = Profile;
type _PlatformPartyService = MisoPartyService;
type _MisoExtensionRegistration = ReturnType<typeof miso>;

type ReturnsPromise<F> = F extends (...args: never[]) => Promise<unknown> ? true : false;
type Assert<T extends true> = T;
type _PlatformClientProtocolMemberIsPromise = Assert<ReturnsPromise<MisoClient["protocol"]["getReleaseById"]>>;
type _PlatformClientPartyMemberIsPromise = Assert<ReturnsPromise<MisoClient["party"]["getPartyById"]>>;
type _PlatformClientVaultMemberIsPromise = Assert<ReturnsPromise<MisoClient["vault"]["getVaultAdminCap"]>>;
type _PlatformContractsRecordReleaseIdOptions = Parameters<typeof platformRecord.releaseId>[0];
type _PlatformRecordSoldPurchasePrice = ReturnType<typeof platformListing.RecordSoldEvent.parse>["purchase_price"];
type _PlatformShareEvent = ReturnType<typeof platformShare.ShareInitializedEvent.parse>;
type _PlatformLinkEvent = ReturnType<typeof platformLinkContract.PlatformLinkSetEvent.parse>;
type _PlatformPaymentEventFactory = typeof platformPay.PaymentSentEvent;
type _PlatformTrackDistribution = ReturnType<typeof parseReleaseTrackRevenueDistributedEvent>;
type _PlatformRevenueDistribution = ReturnType<typeof parseReleaseRevenueDistributedEvent>;
type _PlatformWideReward = ReturnType<typeof platformEventParsers.primitives.royaltyPool.royaltyClaimed>["cumulative_reward_per_share_after"];
type _Record = ReturnType<typeof RecordStruct.parse>;
type _LanguageCode = ReturnType<typeof LanguageCodeTuple.parse>;
type _PlatformRecordSalesUnavailableError = RecordSalesUnavailableError;

type _StreamingRendition = Rendition;
type _StreamingWarmError = WarmError;
type _TranscodingRequest = TranscodeRequest;
type _TranscodingProcessExitError = ProcessExitError;

void ([
  Musicos,
  musicos,
  MusicosDeploymentInvalid,
  MusicosDecodeError,
  createComposition,
  MISO_DEPLOYMENTS,
  parseCompositionPublishedEvent,
  musicosEventParsers,
  bindModulePackage,
  musicosComposition,
  CompositionStruct,
  Partyos,
  partyos,
  getPartyDeployment,
  PartyStruct,
  PartyNotFoundError,
  PlatformRootService,
  miso,
  derivePressingId,
  directAdminCap,
  misoConfig,
  attachCompositionCredit,
  makeMisoParty,
  platformRecord,
  platformListing,
  platformShare,
  platformPay,
  platformLinkContract,
  rootPlatformEventParsers,
  platformEventParsers,
  parseReleaseRevenueDistributedEvent,
  parseReleaseTrackRevenueDistributedEvent,
  RecordStruct,
  LanguageCodeTuple,
  RecordSalesUnavailableError,
  HLS_CONTRACT,
  WarmError,
  chooseSegmentTargetMs,
  ProcessExitError,
] satisfies unknown[]);

export type IsolatedConsumerTypeProbe = [
  _MusicosOptions,
  _MusicosService,
  _MusicosDeploymentInvalid,
  _MusicosDecodeError,
  _MusicosCreateCompositionParams,
  _MusicosDeployment,
  _MusicosCompositionType,
  _MusicosContractsCompositionNewOptions,
  _Composition,
  _MusicosExtensionRegistration,
  _PartyosParty,
  _PartyosDeployment,
  _PartyStruct,
  _PartyNotFoundError,
  _PartyosExtensionRegistration,
  _PlatformRootService,
  _PlatformRootOptions,
  _PlatformClientOptions,
  _PlatformClient,
  _PlatformPressingParams,
  _PlatformVaultAuthority,
  _PlatformReadConfig,
  _PlatformCreditRole,
  _PlatformParty,
  _PlatformPartyService,
  _MisoExtensionRegistration,
  _PlatformContractsRecordReleaseIdOptions,
  _PlatformRecordSoldPurchasePrice,
  _PlatformShareEvent,
  _PlatformLinkEvent,
  _PlatformPaymentEventFactory,
  _PlatformTrackDistribution,
  _PlatformRevenueDistribution,
  _PlatformWideReward,
  _Record,
  _LanguageCode,
  _PlatformRecordSalesUnavailableError,
  _StreamingRendition,
  _StreamingWarmError,
  _TranscodingRequest,
  _TranscodingProcessExitError,
];
