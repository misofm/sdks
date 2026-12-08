// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import type HlsType from "hls.js";
import type { HlsConfig, LoadPolicy, LoaderConfig, RetryConfig } from "hls.js";
import { Effect, type Scope } from "effect";
import { MASTER_PLAYLIST, quiltItemUrl, startLevelIndex } from "./index.ts";
import { warmTrack, type WarmOptions } from "./warm.ts";
import { PlayerError } from "./errors.ts";

type HlsConstructor = typeof HlsType;
type HlsModule = { default: HlsConstructor };

export type PartialLoadPolicy = {
  default?: Partial<Omit<LoaderConfig, "timeoutRetry" | "errorRetry">> & {
    timeoutRetry?: Partial<RetryConfig> | null;
    errorRetry?: Partial<RetryConfig> | null;
  };
};

export type DefaultedLoadPolicyKey = "fragLoadPolicy" | "playlistLoadPolicy";

export type HlsConfigOverrides = Partial<Omit<HlsConfig, DefaultedLoadPolicyKey>> &
  Partial<Record<DefaultedLoadPolicyKey, PartialLoadPolicy>>;

export const HLS_COLD_ORIGIN_DEFAULTS: Partial<HlsConfig> = {
  startLevel: startLevelIndex(),
  maxBufferLength: 60,
  fragLoadPolicy: {
    default: {
      maxTimeToFirstByteMs: 20_000,
      maxLoadTimeMs: 120_000,
      timeoutRetry: { maxNumRetry: 4, retryDelayMs: 0, maxRetryDelayMs: 0 },
      errorRetry: { maxNumRetry: 6, retryDelayMs: 1_000, maxRetryDelayMs: 8_000 },
    },
  },
  playlistLoadPolicy: {
    default: {
      maxTimeToFirstByteMs: 20_000,
      maxLoadTimeMs: 20_000,
      timeoutRetry: { maxNumRetry: 2, retryDelayMs: 0, maxRetryDelayMs: 0 },
      errorRetry: { maxNumRetry: 2, retryDelayMs: 1_000, maxRetryDelayMs: 8_000 },
    },
  },
};

type PartialRetryConfig = Partial<RetryConfig> | null;
type PartialLoaderConfig = NonNullable<PartialLoadPolicy["default"]>;

function mergeRetryConfig(base: RetryConfig | null | undefined, override: PartialRetryConfig | undefined) {
  if (override === undefined) return base;
  if (override === null || base == null) return override;
  return { ...base, ...override };
}

function mergeLoaderConfig(base: LoaderConfig | undefined, override: PartialLoaderConfig | undefined) {
  if (override === undefined) return base;
  if (base === undefined) return override;
  return {
    ...base,
    ...override,
    timeoutRetry: mergeRetryConfig(base.timeoutRetry, override.timeoutRetry),
    errorRetry: mergeRetryConfig(base.errorRetry, override.errorRetry),
  };
}

function mergeLoadPolicy(base: LoadPolicy | undefined, override: PartialLoadPolicy | undefined) {
  if (override === undefined) return base;
  if (base === undefined) return override;
  return { ...base, ...override, default: mergeLoaderConfig(base.default, override.default) };
}

export function mergeHlsConfig(defaults: Partial<HlsConfig>, overrides: HlsConfigOverrides): Partial<HlsConfig> {
  const merged: Record<string, unknown> = { ...defaults };
  const defaultsRecord = defaults as Record<string, unknown>;
  for (const [key, value] of Object.entries(overrides)) {
    merged[key] = key.endsWith("LoadPolicy")
      ? mergeLoadPolicy(defaultsRecord[key] as LoadPolicy | undefined, value as PartialLoadPolicy)
      : value;
  }
  return merged as Partial<HlsConfig>;
}

export interface AudioStream {
  play(): void;
  destroy(): void;
}

export interface HlsPlayerOptions {
  readonly baseUrl: string;
  readonly loadHls?: () => Promise<HlsModule>;
  readonly mseUsable?: () => boolean;
  readonly hlsConfig?: HlsConfigOverrides;
}

const MSE_TYPE = 'audio/mp4; codecs="mp4a.40.2"';

function defaultMseUsable(): boolean {
  return typeof MediaSource !== "undefined" && MediaSource.isTypeSupported(MSE_TYPE);
}

function canPlayNatively(audio: HTMLAudioElement): boolean {
  return audio.canPlayType("application/vnd.apple.mpegurl") !== "";
}

export class HlsPlayer {
  readonly #baseUrl: string;
  readonly #loadHls: () => Promise<HlsModule>;
  readonly #mseUsable: () => boolean;
  readonly #hlsConfig: HlsConfigOverrides;
  #hlsModule: Promise<HlsModule> | null = null;

  constructor(options: HlsPlayerOptions) {
    this.#baseUrl = options.baseUrl;
    this.#loadHls =
      options.loadHls ?? (() => import("hls.js/light") as unknown as Promise<HlsModule>);
    this.#mseUsable = options.mseUsable ?? defaultMseUsable;
    this.#hlsConfig = options.hlsConfig ?? {};
  }

  masterPlaylistUrl(quiltId: string): string {
    return quiltItemUrl(this.#baseUrl, quiltId, MASTER_PLAYLIST);
  }

  warm(quiltId: string, options?: WarmOptions): Effect.Effect<void> {
    return warmTrack(this.#baseUrl, quiltId, options);
  }

  preload(): void {
    if (typeof document === "undefined") return;
    if (this.#mseUsable()) void this.#engine();
  }

  open(audio: HTMLAudioElement, quiltId: string, onError?: (error: PlayerError) => void): AudioStream {
    const url = this.masterPlaylistUrl(quiltId);
    audio.crossOrigin = "anonymous";
    if (!this.#mseUsable()) {
      if (canPlayNatively(audio)) audio.src = url;
      return {
        play: () =>
          void audio
            .play()
            .catch((cause) => onError?.(new PlayerError({ reason: "media", message: "audio.play() rejected", cause }))),
        destroy: () => {},
      };
    }

    let destroyed = false;
    let wantPlay = false;
    let hls: HlsType | null = null;
    void this.#engine().then(
      ({ default: Hls }) => {
        if (destroyed) return;
        if (!Hls.isSupported()) {
          if (canPlayNatively(audio)) {
            audio.src = url;
            if (wantPlay) void audio.play().catch(() => {});
          }
          return;
        }
        hls = new Hls(mergeHlsConfig(HLS_COLD_ORIGIN_DEFAULTS, this.#hlsConfig) as HlsConfig);
        hls.on(Hls.Events.ERROR, (_event: unknown, data: { fatal: boolean }) => {
          if (data.fatal) {
            hls?.destroy();
            hls = null;
            onError?.(new PlayerError({ reason: "fatal", message: "fatal hls.js error", cause: data }));
          }
        });
        hls.loadSource(url);
        hls.attachMedia(audio);
        if (wantPlay) void audio.play().catch(() => {});
      },
      (cause) => {
        if (destroyed) return;
        onError?.(new PlayerError({ reason: "engine-load", message: "failed to load the hls.js engine", cause }));
      },
    );
    return {
      play: () => {
        wantPlay = true;
        if (hls) void audio.play().catch(() => {});
      },
      destroy: () => {
        destroyed = true;
        hls?.destroy();
        hls = null;
      },
    };
  }

  #engine(): Promise<HlsModule> {
    return (this.#hlsModule ??= this.#loadHls());
  }
}

export interface AcquirePlayerOptions {
  readonly player: HlsPlayer;
  readonly audio: HTMLAudioElement;
  readonly quiltId: string;
  readonly onFatal?: (error: PlayerError) => void;
}

export function acquirePlayer(options: AcquirePlayerOptions): Effect.Effect<AudioStream, PlayerError, Scope.Scope> {
  const { player, audio, quiltId, onFatal } = options;
  return Effect.acquireRelease(
    Effect.sync(() => player.open(audio, quiltId, onFatal)),
    (stream) =>
      Effect.sync(() => {
        stream.destroy();
        audio.removeAttribute("src");
        audio.load();
      }),
  );
}
