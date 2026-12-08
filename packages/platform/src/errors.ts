// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { Schema } from "effect";
import type { Outcome } from "@unconfirmed/sui-effect";

export {
  DecodeError,
  ExecutionFailed,
  GraphQLUnavailable,
  ObjectDeleted,
  ObjectNotFound,
  ObjectUnavailable,
  TransportError,
  type BatchItemError,
  type GetObjectError,
} from "@unconfirmed/sui-effect";

export class RecordSalesUnavailableError extends Schema.TaggedError<RecordSalesUnavailableError>()(
  "RecordSalesUnavailableError",
  {
    reason: Schema.String,
  },
) {
  readonly outcome: Outcome = "not_applied";
  override get message(): string {
    return `@misofm/platform: Record sales are unavailable: ${this.reason}`;
  }
}

export class OperationsUnavailableError extends Schema.TaggedError<OperationsUnavailableError>()(
  "OperationsUnavailableError",
  {
    reason: Schema.String,
  },
) {
  readonly outcome: Outcome = "not_applied";
  override get message(): string {
    return `@misofm/platform: Vault operations are unavailable: ${this.reason}`;
  }
}

export class MisoPlatformDeploymentInvalidError extends Schema.TaggedError<MisoPlatformDeploymentInvalidError>()(
  "MisoPlatformDeploymentInvalidError",
  {
    message: Schema.String,
  },
) {
  readonly outcome: Outcome = "not_applied";
}

export class MisoNetworkMismatchError extends Schema.TaggedError<MisoNetworkMismatchError>()(
  "MisoNetworkMismatchError",
  {
    clientNetwork: Schema.String,
    deploymentNetwork: Schema.String,
  },
) {
  readonly outcome: Outcome = "not_applied";
  override get message(): string {
    return `@misofm/platform: client network "${this.clientNetwork}" does not match deployment network "${this.deploymentNetwork}"`;
  }
}

export class MisoChainIdentifierMismatchError extends Schema.TaggedError<MisoChainIdentifierMismatchError>()(
  "MisoChainIdentifierMismatchError",
  {
    actual: Schema.String,
    expected: Schema.String,
  },
) {
  readonly outcome: Outcome = "not_applied";
  override get message(): string {
    return `@misofm/platform: endpoint chain identifier "${this.actual}" does not match deployment chain identifier "${this.expected}"`;
  }
}

export class MalformedRecordSoldEventError extends Schema.TaggedError<MalformedRecordSoldEventError>()(
  "MalformedRecordSoldEventError",
  {
    digest: Schema.optionalKey(Schema.String),
    reason: Schema.optionalKey(Schema.String),
  },
) {
  readonly outcome: Outcome = "not_applied";
  override get message(): string {
    const digest = this.digest ? ` (transaction ${this.digest})` : "";
    const reason = this.reason ? `: ${this.reason}` : "";
    return `@misofm/platform: malformed RecordSoldEvent${digest}${reason}.`;
  }
}

export const MisoAuthErrorCode = Schema.Literals([
  "invalid_target",
  "challenge_rejected",
  "invalid_challenge",
  "signing_failed",
]);
export type MisoAuthErrorCode = typeof MisoAuthErrorCode.Type;

export class MisoAuthError extends Schema.TaggedError<MisoAuthError>()("MisoAuthError", {
  code: MisoAuthErrorCode,
  reason: Schema.String,
  status: Schema.optionalKey(Schema.Number),
  cause: Schema.optionalKey(Schema.Defect()),
}) {
  readonly outcome: Outcome = "not_applied";
  override get message(): string {
    return this.reason;
  }
}

export class ReleaseNotFoundError extends Schema.TaggedError<ReleaseNotFoundError>()("ReleaseNotFoundError", {
  releaseId: Schema.String,
}) {
  readonly outcome: Outcome = "not_applied";
  override get message(): string {
    return `@misofm/platform: no Release exists at id ${this.releaseId}.`;
  }
}

export class ReceiptNotFoundError extends Schema.TaggedError<ReceiptNotFoundError>()("ReceiptNotFoundError", {
  digest: Schema.String,
}) {
  readonly outcome: Outcome = "not_applied";
  override get message(): string {
    return `@misofm/platform: no receipt found for transaction ${this.digest}.`;
  }
}

export class RecordPurchaseNotFoundError extends Schema.TaggedError<RecordPurchaseNotFoundError>()(
  "RecordPurchaseNotFoundError",
  {
    digest: Schema.String,
  },
) {
  readonly outcome: Outcome = "not_applied";
  override get message(): string {
    return `@misofm/platform: transaction ${this.digest} contains no RecordSoldEvent.`;
  }
}

export class ForeignPressingError extends Schema.TaggedError<ForeignPressingError>()("ForeignPressingError", {
  pressingId: Schema.String,
  actualType: Schema.optionalKey(Schema.String),
}) {
  readonly outcome: Outcome = "not_applied";
  override get message(): string {
    return `@misofm/platform: object ${this.pressingId} is not a Pressing from the configured Record package.`;
  }
}

export class MalformedRoyaltyClaimedEventError extends Schema.TaggedError<MalformedRoyaltyClaimedEventError>()(
  "MalformedRoyaltyClaimedEventError",
  {
    digest: Schema.String,
    reason: Schema.String,
  },
) {
  readonly outcome: Outcome = "not_applied";
  override get message(): string {
    return `@misofm/platform: ${this.reason} (transaction ${this.digest}).`;
  }
}
