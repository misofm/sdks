import type { SuiCodegenConfig } from "@mysten/codegen";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export type GeneratedTree = "musicos" | "partyos" | "platform";

export interface MisoPackageConfig {
  readonly package: `@local-pkg/${string}`;
  readonly path: string;
  readonly tree: GeneratedTree;
}

export interface MisoCodegenConfig extends Omit<SuiCodegenConfig, "packages" | "output"> {
  readonly outputs: Readonly<Record<GeneratedTree, string>>;
  readonly packages: readonly MisoPackageConfig[];
}

export function generatedDirectoryName(packageConfig: MisoPackageConfig): string {
  return packageConfig.package.slice("@local-pkg/".length);
}

const sourceRoot = process.env.MISO_SDK_CODEGEN_SOURCE_ROOT
  ? resolve(process.env.MISO_SDK_CODEGEN_SOURCE_ROOT)
  : fileURLToPath(new URL("../..", import.meta.url));
const source = (path: string) => resolve(sourceRoot, path);

const musicos = (name: string, path: string): MisoPackageConfig => ({
  package: `@local-pkg/${name}`,
  path: source(path),
  tree: "musicos",
});
const partyos = (name: string, path: string): MisoPackageConfig => ({
  package: `@local-pkg/${name}`,
  path: source(path),
  tree: "partyos",
});
const platform = (name: string, path: string): MisoPackageConfig => ({
  package: `@local-pkg/${name}`,
  path: source(path),
  tree: "platform",
});

const config: MisoCodegenConfig = {
  outputs: {
    musicos: "./packages/musicos/src/contracts",
    partyos: "./packages/partyos/src/contracts",
    platform: "./packages/platform/src/contracts",
  },
  importExtension: ".ts",
  generateSummaries: false,
  packages: [
    musicos("musicos", "misofm/musicos"),
    partyos("partyos", "misofm/partyos"),

    platform("party_cta", "misofm/partyos-extensions/party_cta"),
    platform("party_genre", "misofm/partyos-extensions/party_genre"),
    platform("party_media", "misofm/partyos-extensions/party_media"),
    platform("party_music", "misofm/partyos-extensions/party_music"),
    platform("party_platform_link", "misofm/partyos-extensions/party_platform_link"),
    platform("party_pro_link", "misofm/partyos-extensions/party_pro_link"),
    platform("party_profile", "misofm/partyos-extensions/party_profile"),
    platform("party_roles", "misofm/partyos-extensions/party_roles"),
    platform("party_social", "misofm/partyos-extensions/party_social"),
    platform("party_tags", "misofm/partyos-extensions/party_tags"),
    platform("platform_link", "misofm/partyos-extensions/lib/platform_link"),
    platform("party_wallet", "misofm/partyos-actions/party_wallet"),

    platform("composition_lyrics", "misofm/musicos-extensions/composition_lyrics"),
    platform("composition_credits", "misofm/musicos-extensions/composition_credits"),
    platform("recording_advisory", "misofm/musicos-extensions/recording_advisory"),
    platform("recording_credits", "misofm/musicos-extensions/recording_credits"),
    platform("recording_engine_session", "misofm/musicos-extensions/recording_engine_session"),
    platform("recording_genre", "misofm/musicos-extensions/recording_genre"),
    platform("recording_language", "misofm/musicos-extensions/recording_language"),
    platform("recording_master", "misofm/musicos-extensions/recording_master"),
    platform("recording_streaming_transcode", "misofm/musicos-extensions/recording_streaming_transcode"),
    platform("release_cover_art", "misofm/musicos-extensions/release_cover_art"),
    platform("release_credits", "misofm/musicos-extensions/release_credits"),
    platform("release_description", "misofm/musicos-extensions/release_description"),
    platform("release_dsp_link", "misofm/musicos-extensions/release_dsp_link"),
    platform("release_genre", "misofm/musicos-extensions/release_genre"),
    platform("release_kind", "misofm/musicos-extensions/release_kind"),

    platform("audio", "misofm/audio"),
    platform("royalty_pool", "misofm/royalty-pool"),
    platform("routed_stake", "misofm/routed-stake"),
    platform("vault", "misofm/vault"),
    platform("genre", "misofm/genre"),
    platform("cover_art", "misofm/cover-art"),
    platform("share", "misofm/share"),
    platform("miso_pay", "misofm/pay/move"),

    platform("composition_royalty_pool", "misofm/musicos-actions/composition_royalty_pool"),
    platform("recording_royalty_pool", "misofm/musicos-actions/recording_royalty_pool"),
    platform("composition_routed_stake", "misofm/musicos-actions/composition_routed_stake"),
    platform("release_revenue_distributor", "misofm/musicos-actions/release_revenue_distributor"),

    platform("composition_royalty_pool_plugin", "misofm/vault-plugins/composition_royalty_pool_plugin"),
    platform("recording_royalty_pool_plugin", "misofm/vault-plugins/recording_royalty_pool_plugin"),
    platform("release_revenue_distributor_plugin", "misofm/vault-plugins/release_revenue_distributor_plugin"),

    platform("record", "misofm/record"),
    platform("record_shop", "misofm/record-shop"),
  ],
};

export default config;
