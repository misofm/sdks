// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

type PublicModule<M extends object, K extends readonly (keyof M)[]> = Omit<M, K[number]>;
function withoutUnsafeCalls<M extends object, K extends readonly (keyof M)[]>(
  module: M,
  keys: K,
): PublicModule<M, K> {
  return Object.fromEntries(Object.entries(module).filter(([key]) => !keys.includes(key as keyof M))) as PublicModule<M, K>;
}

import * as rawComposition from "./contracts/musicos/composition.ts";
import * as rawRecording from "./contracts/musicos/recording.ts";
import * as rawRelease from "./contracts/musicos/release.ts";

export const composition = withoutUnsafeCalls(rawComposition, ["title", "uid", "uidMut"] as const);
export const recording = withoutUnsafeCalls(rawRecording, ["uid", "uidMut"] as const);
export const release = withoutUnsafeCalls(rawRelease, ["title", "tracks", "uid", "uidMut"] as const);
export * as track from "./contracts/musicos/track.ts";
