// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { normalizeMisoDeployment, type MisoDeployment } from "./deployments.ts";

import * as composition from "./contracts/musicos/composition.ts";
import * as recording from "./contracts/musicos/recording.ts";
import * as release from "./contracts/musicos/release.ts";
import * as track from "./contracts/musicos/track.ts";

type BoundMoveFunction<F> = F extends (options: infer Options) => infer Result
  ? Options extends { package?: unknown }
    ? (options: Omit<Options, "package">) => Result
    : F
  : F;
type BoundModule<M extends object, Removed extends PropertyKey> = {
  [Key in Exclude<keyof M, Removed>]: BoundMoveFunction<M[Key]>;
};
type CodecModule<M extends object> = {
  [Key in keyof M as M[Key] extends (...args: never[]) => unknown ? never : Key]: M[Key];
};

function codecsOnly<M extends object>(mod: M): CodecModule<M> {
  return Object.fromEntries(
    Object.entries(mod).filter(([, value]) => typeof value !== "function"),
  ) as CodecModule<M>;
}

export function bindModulePackage<
  M extends object,
  K extends readonly (keyof M)[] = readonly [],
>(
  mod: M,
  packageId: string,
  unavailable: K = [] as unknown as K,
): BoundModule<M, K[number]> {
  const bound: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(mod)) {
    if ((unavailable as readonly string[]).includes(key)) continue;
    bound[key] =
      typeof value === "function"
        ? (options: { package?: string }) =>
            (value as (input: unknown) => unknown)({
              ...options,
              package: packageId,
            })
        : value;
  }
  return bound as BoundModule<M, K[number]>;
}

export const REF_RETURNING_CALLS = {
  composition: ["title", "uid", "uidMut"],
  recording: ["uid", "uidMut"],
  release: ["title", "tracks", "uid", "uidMut"],
} as const;

export class MisoPackageBindings {
  readonly deployment: MisoDeployment;

  constructor(deployment: MisoDeployment) {
    this.deployment = normalizeMisoDeployment(deployment);
  }

  get call() {
    const d = this.deployment;
    return {
      core: {
        composition: bindModulePackage(composition, d.musicos, REF_RETURNING_CALLS.composition),
        recording: bindModulePackage(recording, d.musicos, REF_RETURNING_CALLS.recording),
        release: bindModulePackage(release, d.musicos, REF_RETURNING_CALLS.release),
        track: bindModulePackage(track, d.musicos),
      },
    };
  }

  get bcs() {
    return {
      core: {
        composition: codecsOnly(composition),
        recording: codecsOnly(recording),
        release: codecsOnly(release),
        track: codecsOnly(track),
      },
    };
  }
}

export function misoPackages(deployment: MisoDeployment): MisoPackageBindings {
  return new MisoPackageBindings(deployment);
}
