// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { bindModulePackage } from "@misofm/musicos/packages";
import { party as partyCoreContracts } from "@misofm/partyos/contracts";
import {
  normalizeMisoPlatformDeployment,
  type MisoPlatformDeployment,
} from "./deployments.ts";

import * as compositionCredits from "./contracts/composition_credits/composition_credits.ts";
import * as compositionPartyRole from "./contracts/composition_credits/composition_party_role.ts";
import * as recordingAdvisory from "./contracts/recording_advisory/recording_advisory.ts";
import * as recordingCredits from "./contracts/recording_credits/recording_credits.ts";
import * as recordingPartyRole from "./contracts/recording_credits/recording_party_role.ts";
import * as recordingLanguage from "./contracts/recording_language/recording_language.ts";
import * as releaseCoverArt from "./contracts/release_cover_art/release_cover_art.ts";
import * as releaseCredits from "./contracts/release_credits/release_credits.ts";
import * as releasePartyRole from "./contracts/release_credits/release_party_role.ts";
import * as releaseDescription from "./contracts/release_description/release_description.ts";
import * as releaseDspLink from "./contracts/release_dsp_link/release_dsp_link.ts";
import * as releaseGenre from "./contracts/release_genre/release_genre.ts";
import * as releaseKind from "./contracts/release_kind/release_kind.ts";

import * as royaltyPool from "./contracts/royalty_pool/pool.ts";
import * as audio from "./contracts/audio/audio.ts";
import * as royaltyStake from "./contracts/royalty_pool/stake.ts";
import * as routedStake from "./contracts/routed_stake/routed_stake.ts";

import * as partyCta from "./contracts/party_cta/party_cta.ts";
import * as partyGenre from "./contracts/party_genre/party_genre.ts";
import * as partyMedia from "./contracts/party_media/party_media.ts";
import * as partyMusic from "./contracts/party_music/party_music.ts";
import * as partyPlatformLink from "./contracts/party_platform_link/party_platform_link.ts";
import * as partyProLink from "./contracts/party_pro_link/party_pro_link.ts";
import * as partyProfile from "./contracts/party_profile/party_profile.ts";
import * as partyRoles from "./contracts/party_roles/party_roles.ts";
import * as partySocial from "./contracts/party_social/party_social.ts";
import * as partyTags from "./contracts/party_tags/party_tags.ts";

type CodecModule<M extends object> = {
  [Key in keyof M as M[Key] extends (...args: never[]) => unknown ? never : Key]: M[Key];
};

function codecsOnly<M extends object>(mod: M): CodecModule<M> {
  return Object.fromEntries(
    Object.entries(mod).filter(([, value]) => typeof value !== "function"),
  ) as CodecModule<M>;
}

export const REF_RETURNING_CALLS = {
  audio: ["format", "pcmDigest"],
  compositionCredits: ["credits"],
  recordingCredits: ["credits", "primaryArtistIds", "featuredArtistIds"],
  releaseCoverArt: ["cover"],
  releaseCredits: ["credits"],
  releaseDescription: ["description"],
  royaltyPool: ["balance", "_new"],
  royaltyStake: ["balance", "getRegistration"],
  routedStake: ["stake", "_new", "register", "unregister", "unstake", "restake"],
  partyProfile: ["profile"],
} as const;

export class MisoPlatformPackageBindings {
  readonly deployment: MisoPlatformDeployment;

  constructor(deployment: MisoPlatformDeployment) {
    this.deployment = normalizeMisoPlatformDeployment(deployment);
  }

  get call() {
    const p = this.deployment.packages;
    const party_ = this.deployment.party;
    const partyosPkg = this.deployment.partyos.partyos;
    return {
      extensions: {
        compositionCredits: {
          compositionCredits: bindModulePackage(
            compositionCredits,
            p.compositionCredits,
            REF_RETURNING_CALLS.compositionCredits,
          ),
          compositionPartyRole: bindModulePackage(
            compositionPartyRole,
            p.compositionCredits,
          ),
        },
        recordingAdvisory: bindModulePackage(recordingAdvisory, p.recordingAdvisory),
        recordingCredits: {
          recordingCredits: bindModulePackage(
            recordingCredits,
            p.recordingCredits,
            REF_RETURNING_CALLS.recordingCredits,
          ),
          recordingPartyRole: bindModulePackage(
            recordingPartyRole,
            p.recordingCredits,
          ),
        },
        recordingLanguage: bindModulePackage(recordingLanguage, p.recordingLanguage),
        releaseCoverArt: bindModulePackage(
          releaseCoverArt,
          p.releaseCoverArt,
          REF_RETURNING_CALLS.releaseCoverArt,
        ),
        releaseCredits: {
          releaseCredits: bindModulePackage(
            releaseCredits,
            p.releaseCredits,
            REF_RETURNING_CALLS.releaseCredits,
          ),
          releasePartyRole: bindModulePackage(releasePartyRole, p.releaseCredits),
        },
        releaseDescription: bindModulePackage(
          releaseDescription,
          p.releaseDescription,
          REF_RETURNING_CALLS.releaseDescription,
        ),
        releaseDspLink: bindModulePackage(releaseDspLink, p.releaseDspLink),
        releaseGenre: bindModulePackage(releaseGenre, p.releaseGenre),
        releaseKind: bindModulePackage(releaseKind, p.releaseKind),
      },
      primitives: {
        audio: p.audio ? bindModulePackage(audio, p.audio, REF_RETURNING_CALLS.audio) : undefined,
        royaltyPool: {
          pool: bindModulePackage(royaltyPool, p.royaltyPool, REF_RETURNING_CALLS.royaltyPool),
          stake: bindModulePackage(royaltyStake, p.royaltyPool, REF_RETURNING_CALLS.royaltyStake),
        },
        routedStake: bindModulePackage(routedStake, p.routedStake, REF_RETURNING_CALLS.routedStake),
      },
      party: {
        core: bindModulePackage(partyCoreContracts, partyosPkg),
        cta: bindModulePackage(partyCta, party_.partyCta),
        genre: bindModulePackage(partyGenre, party_.partyGenre),
        media: bindModulePackage(partyMedia, party_.partyMedia),
        music: bindModulePackage(partyMusic, party_.partyMusic),
        platformLink: bindModulePackage(partyPlatformLink, party_.partyPlatformLink),
        proLink: bindModulePackage(partyProLink, party_.partyProLink),
        profile: bindModulePackage(partyProfile, party_.partyProfile, REF_RETURNING_CALLS.partyProfile),
        roles: bindModulePackage(partyRoles, party_.partyRoles),
        social: bindModulePackage(partySocial, party_.partySocial),
        tags: bindModulePackage(partyTags, party_.partyTags),
      },
    };
  }

  get bcs() {
    return {
      extensions: {
        compositionCredits: {
          compositionCredits: codecsOnly(compositionCredits),
          compositionPartyRole: codecsOnly(compositionPartyRole),
        },
        recordingAdvisory: codecsOnly(recordingAdvisory),
        recordingCredits: {
          recordingCredits: codecsOnly(recordingCredits),
          recordingPartyRole: codecsOnly(recordingPartyRole),
        },
        recordingLanguage: codecsOnly(recordingLanguage),
        releaseCoverArt: codecsOnly(releaseCoverArt),
        releaseCredits: {
          releaseCredits: codecsOnly(releaseCredits),
          releasePartyRole: codecsOnly(releasePartyRole),
        },
        releaseDescription: codecsOnly(releaseDescription),
        releaseDspLink: codecsOnly(releaseDspLink),
        releaseGenre: codecsOnly(releaseGenre),
        releaseKind: codecsOnly(releaseKind),
      },
      primitives: {
        audio: codecsOnly(audio),
        royaltyPool: { pool: codecsOnly(royaltyPool), stake: codecsOnly(royaltyStake) },
        routedStake: codecsOnly(routedStake),
      },
      party: {
        core: codecsOnly(partyCoreContracts),
        cta: codecsOnly(partyCta),
        genre: codecsOnly(partyGenre),
        media: codecsOnly(partyMedia),
        music: codecsOnly(partyMusic),
        platformLink: codecsOnly(partyPlatformLink),
        proLink: codecsOnly(partyProLink),
        profile: codecsOnly(partyProfile),
        roles: codecsOnly(partyRoles),
        social: codecsOnly(partySocial),
        tags: codecsOnly(partyTags),
      },
    };
  }
}

export function misoPlatformPackages(
  deployment: MisoPlatformDeployment,
): MisoPlatformPackageBindings {
  return new MisoPlatformPackageBindings(deployment);
}
