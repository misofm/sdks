// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import * as ctaMod from "../../contracts/party_cta/party_cta.ts";
import type { Recipe } from "@unconfirmed/sui-effect";
import type { Cta } from "../types.ts";

export interface SetCtasParams {
  partyId: string;
  capId: string;
  ctas: Cta[];
  partyCtaPackageId: string;
}

export function setCtas(params: SetCtasParams): Recipe {
  return (tx) => {
    const ctaType = `${params.partyCtaPackageId}::party_cta::Cta`;
    const ctas = tx.makeMoveVec({
      type: ctaType,
      elements: params.ctas.map((c) =>
        tx.add(ctaMod.newCta({ package: params.partyCtaPackageId, arguments: [c.label, c.url] })),
      ),
    });
    tx.add(ctaMod.setCtas({ package: params.partyCtaPackageId, arguments: [params.partyId, params.capId, ctas] }));
  };
}

export interface ClearCtasParams {
  partyId: string;
  capId: string;
  partyCtaPackageId: string;
}

export function clearCtas(params: ClearCtasParams): Recipe {
  return (tx) => {
    tx.add(ctaMod.clearCtas({ package: params.partyCtaPackageId, arguments: [params.partyId, params.capId] }));
  };
}
