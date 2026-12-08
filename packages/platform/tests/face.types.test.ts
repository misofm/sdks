// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { test } from "bun:test";
import type { PromiseFace } from "@unconfirmed/sui-effect/extension";
import type { MisoService } from "../src/Miso.ts";
import type { MisoPlatformDeployment } from "../src/deployments.ts";
import * as pressingContract from "../src/contracts/record/pressing.ts";

test("PromiseFace<MisoService> recurses into protocol/party/vault/read, and leaves bcs/deployment alone (A1)", () => {});

type Face = PromiseFace<MisoService>;

type Assert<T extends true> = T;

type ReturnsPromise<F> = F extends (...args: never[]) => Promise<unknown> ? true : false;

type _ProtocolGetReleaseByIdIsPromise = Assert<ReturnsPromise<Face["protocol"]["getReleaseById"]>>;

type _PartyGetPartyByIdIsPromise = Assert<ReturnsPromise<Face["party"]["getPartyById"]>>;

type _VaultGetVaultAdminCapIsPromise = Assert<ReturnsPromise<Face["vault"]["getVaultAdminCap"]>>;

type _ReadGetReleaseDetailIsPromise = Assert<ReturnsPromise<Face["read"]["getReleaseDetail"]>>;

type _BcsPressingIsUntouched = Assert<Face["bcs"]["Pressing"] extends typeof pressingContract.Pressing ? true : false>;
type _BcsPressingIsNotPromiseReturning = Assert<Face["bcs"]["Pressing"] extends (...args: never[]) => Promise<unknown> ? false : true>;

type _DeploymentIsValueType = Assert<Face["deployment"] extends MisoPlatformDeployment ? true : false>;
type _DeploymentIsNotPromiseReturning = Assert<Face["deployment"] extends (...args: never[]) => Promise<unknown> ? false : true>;
