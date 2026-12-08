import type { ClientWithCoreApi, SuiClientRegistration } from "@mysten/sui/client";
import { SuiExtension } from "@unconfirmed/sui-effect/extension";
import type { ExtensionFace, PromiseFace } from "@unconfirmed/sui-effect/extension";
import type { PartyDeployment } from "./deployments.ts";
import { Partyos, type PartyosService } from "./Partyos.ts";

export interface PartyosOptions<Name extends string = "partyos"> {
  readonly name?: Name;
  readonly deployment?: PartyDeployment;
  readonly chainId?: string;
}

export const partyos = <const Name extends string = "partyos">(
  options: PartyosOptions<Name> = {},
): SuiClientRegistration<ClientWithCoreApi, Name, PromiseFace<PartyosService> & ExtensionFace> =>
  SuiExtension.fromService(Partyos, {
    name: (options.name ?? "partyos") as Name,
    layer: Partyos.layer({ deployment: options.deployment }),
    ...(options.chainId === undefined ? {} : { sui: { chainId: options.chainId } }),
    warm: { chainId: options.chainId },
  });
