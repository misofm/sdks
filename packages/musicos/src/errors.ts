// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { Schema } from "effect";
import { type Outcome, SuiAddress } from "@unconfirmed/sui-effect";

export {
  BuildError,
  DecodeError,
  GraphQLUnavailable,
  ObjectDeleted,
  ObjectNotFound,
  ObjectUnavailable,
  SimulationFailed,
  TransportError,
  type BatchItemError,
} from "@unconfirmed/sui-effect";

export class MusicosTreasuryCapNotFound extends Schema.TaggedError<MusicosTreasuryCapNotFound>()(
  "musicos/TreasuryCapNotFound",
  { shareType: Schema.String, owner: SuiAddress },
) {
  readonly outcome: Outcome = "not_applied";
  override get message(): string {
    return `No TreasuryCap<${this.shareType}> owned by ${this.owner} was found.`;
  }
}

export class MusicosWorkNotFound extends Schema.TaggedError<MusicosWorkNotFound>()(
  "musicos/WorkNotFound",
  { kind: Schema.Literals(["composition", "recording"]), shareType: Schema.String },
) {
  readonly outcome: Outcome = "not_applied";
  override get message(): string {
    return `No ${this.kind} carries share type ${this.shareType}.`;
  }
}

export class MusicosDeploymentInvalid extends Schema.TaggedError<MusicosDeploymentInvalid>()(
  "musicos/DeploymentInvalid",
  { message: Schema.String },
) {
  readonly outcome: Outcome = "not_applied";
}
