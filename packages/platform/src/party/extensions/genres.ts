// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import * as genreMod from "../../contracts/party_genre/party_genre.ts";
import type { Recipe } from "@unconfirmed/sui-effect";

export interface AddGenreParams {
  partyId: string;
  capId: string;
  genreId: string;
  partyGenrePackageId: string;
}

export function addGenre(params: AddGenreParams): Recipe {
  return (tx) => {
    tx.add(
      genreMod.addGenre({
        package: params.partyGenrePackageId,
        arguments: [params.partyId, params.capId, tx.object(params.genreId)],
      }),
    );
  };
}

export interface RemoveGenreParams {
  partyId: string;
  capId: string;
  genreId: string;
  partyGenrePackageId: string;
}

export function removeGenre(params: RemoveGenreParams): Recipe {
  return (tx) => {
    tx.add(
      genreMod.removeGenre({
        package: params.partyGenrePackageId,
        arguments: [params.partyId, params.capId, params.genreId],
      }),
    );
  };
}

export interface ClearGenresParams {
  partyId: string;
  capId: string;
  partyGenrePackageId: string;
}

export function clearGenres(params: ClearGenresParams): Recipe {
  return (tx) => {
    tx.add(genreMod.clearGenres({ package: params.partyGenrePackageId, arguments: [params.partyId, params.capId] }));
  };
}
