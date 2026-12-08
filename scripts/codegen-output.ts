// Copyright (c) Miso Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import {
  generatedDirectoryName,
  type GeneratedTree,
  type MisoPackageConfig,
} from "../sui-codegen.config.ts";

const CODEGEN_UTILS_DIRECTORY = "utils";

const directBcsAnchor = 'import type {} from "@mysten/bcs";';
const suiBcsImportLine = /^(import .* from '@mysten\/sui\/bcs';)$/m;

export function normalizeBcsAnchor(source: string): string {
  const withoutAnchor = source
    .split("\n")
    .filter((line) => line !== directBcsAnchor)
    .join("\n");
  return suiBcsImportLine.test(withoutAnchor)
    ? withoutAnchor.replace(suiBcsImportLine, `$1\n${directBcsAnchor}`)
    : withoutAnchor;
}

export function generatedContractDirectories(
  packages: readonly MisoPackageConfig[],
  tree: GeneratedTree,
): ReadonlySet<string> {
  return new Set([
    ...packages.filter((entry) => entry.tree === tree).map(generatedDirectoryName),
    CODEGEN_UTILS_DIRECTORY,
  ]);
}

export function pruneRemovedPackageDirectories(
  directory: string,
  expected: ReadonlySet<string>,
): string[] {
  const removed: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory() && !expected.has(entry.name)) {
      rmSync(join(directory, entry.name), { recursive: true, force: true });
      removed.push(entry.name);
    }
  }
  return removed;
}

export function unexpectedPackageDirectories(
  directory: string,
  expected: ReadonlySet<string>,
): string[] {
  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !expected.has(entry.name))
    .map((entry) => entry.name)
    .sort();
}
