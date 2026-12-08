// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import type { ClientWithCoreApi, SuiClientRegistration } from "@mysten/sui/client";
import { SuiExtension, type ExtensionFace, type PromiseFace } from "@unconfirmed/sui-effect/extension";
import { Musicos, type MusicosOptions, type MusicosService } from "./Musicos.ts";

export const musicos = (
  options?: MusicosOptions,
): SuiClientRegistration<ClientWithCoreApi, "musicos", PromiseFace<MusicosService> & ExtensionFace> =>
  SuiExtension.fromService(Musicos, { name: "musicos", layer: Musicos.layer(options) });
