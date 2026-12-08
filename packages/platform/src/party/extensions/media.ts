// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { b64UrlToU256 } from "../internal.ts";
import * as mediaMod from "../../contracts/party_media/party_media.ts";
import type { Recipe } from "@unconfirmed/sui-effect";
import type { Media } from "../types.ts";

export const MEDIA_IDENTIFIERS = { avatar: "avatar", header: "header" } as const;
export type MediaIdentifier = (typeof MEDIA_IDENTIFIERS)[keyof typeof MEDIA_IDENTIFIERS];

export interface SetMediaParams {
  partyId: string;
  capId: string;
  quiltId: string;
  partyMediaPackageId: string;
}

export function setMedia(params: SetMediaParams): Recipe {
  return (tx) => {
    tx.add(
      mediaMod.setMedia({
        package: params.partyMediaPackageId,
        arguments: [params.partyId, params.capId, BigInt(b64UrlToU256(params.quiltId))],
      }),
    );
  };
}

export interface ClearMediaParams {
  partyId: string;
  capId: string;
  partyMediaPackageId: string;
}

export function clearMedia(params: ClearMediaParams): Recipe {
  return (tx) => {
    tx.add(mediaMod.clearMedia({ package: params.partyMediaPackageId, arguments: [params.partyId, params.capId] }));
  };
}

export function mediaImageUrl(aggregatorUrl: string, quiltId: string, identifier: string): string {
  return `${aggregatorUrl.replace(/\/$/, "")}/v1/blobs/by-quilt-id/${quiltId}/${identifier}`;
}

export function mediaUrls(
  aggregatorUrl: string,
  media: Media | null,
): { avatar: string; header: string } | null {
  if (!media) return null;
  return {
    avatar: mediaImageUrl(aggregatorUrl, media.quiltId, MEDIA_IDENTIFIERS.avatar),
    header: mediaImageUrl(aggregatorUrl, media.quiltId, MEDIA_IDENTIFIERS.header),
  };
}
