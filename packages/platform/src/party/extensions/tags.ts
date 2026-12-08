// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import * as tagsMod from "../../contracts/party_tags/party_tags.ts";
import type { Recipe } from "@unconfirmed/sui-effect";

export interface AddTagParams {
  partyId: string;
  capId: string;
  tag: string;
  partyTagsPackageId: string;
}

export function addTag(params: AddTagParams): Recipe {
  return (tx) => {
    tx.add(
      tagsMod.addTag({ package: params.partyTagsPackageId, arguments: [params.partyId, params.capId, params.tag] }),
    );
  };
}

export interface RemoveTagParams {
  partyId: string;
  capId: string;
  tag: string;
  partyTagsPackageId: string;
}

export function removeTag(params: RemoveTagParams): Recipe {
  return (tx) => {
    tx.add(
      tagsMod.removeTag({ package: params.partyTagsPackageId, arguments: [params.partyId, params.capId, params.tag] }),
    );
  };
}

export interface ClearTagsParams {
  partyId: string;
  capId: string;
  partyTagsPackageId: string;
}

export function clearTags(params: ClearTagsParams): Recipe {
  return (tx) => {
    tx.add(tagsMod.clearTags({ package: params.partyTagsPackageId, arguments: [params.partyId, params.capId] }));
  };
}
