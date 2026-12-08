// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { Schema } from "effect";
import { DecodeError, ObjectId, ObjectUnavailable, TransportError, type Outcome } from "@unconfirmed/sui-effect";

export class PartyNotFound extends Schema.TaggedError<PartyNotFound>()("partyos/PartyNotFound", {
  partyId: ObjectId,
}) {
  readonly outcome: Outcome = "not_applied";
  override get message(): string {
    return `No Party object with id ${this.partyId} exists for this deployment.`;
  }
}

export class PartyosDeploymentError extends Schema.TaggedError<PartyosDeploymentError>()(
  "partyos/DeploymentError",
  { message: Schema.String },
) {
  readonly outcome: Outcome = "not_applied";
}

export type PartyReadError = PartyNotFound | DecodeError | TransportError;

export type PartyBatchItemError = PartyNotFound | ObjectUnavailable | DecodeError;

/**
 * @deprecated Renamed to {@link PartyNotFound}, whose tag is
 * `"partyos/PartyNotFound"` (this alias's runtime `_tag` is the new one, not
 * the string `"PartyNotFoundError"` a predecessor caller may have matched
 * on). Kept only so `@misofm/platform` — converted separately, see
 * misofm/sdks#35 — keeps typechecking against `@misofm/partyos/errors` until
 * its own conversion lands.
 */
export { PartyNotFound as PartyNotFoundError };
