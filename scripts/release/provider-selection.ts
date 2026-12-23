// Splits a flat `--plugin <name>` argv (or the `--all` shorthand) into the
// migrated Prebind providers that this repository packages itself and the
// legacy plugins still packaged by the generic path. Selection is by plugin
// directory or manifest id; duplicates collapse by directory in the
// requested order.

import type { ProviderConsumer } from "../lib/provider-consumers.ts";

export type CatalogEntry = {
  directory: string;
  id: string;
  provider?: ProviderConsumer;
};

export function splitProviderPlugins(
  args: readonly string[],
  catalog: readonly CatalogEntry[],
): { providers: ProviderConsumer[]; legacy: string[] } {
  const byName = new Map<string, CatalogEntry>();
  for (const entry of catalog) {
    byName.set(entry.directory, entry);
    byName.set(entry.id, entry);
  }

  let selected: CatalogEntry[];
  if (args.length === 1 && args[0] === "--all") {
    selected = [...catalog];
  } else {
    if (args.length % 2 !== 0) {
      throw new Error("malformed plugin arguments: expected flat --plugin <name> pairs");
    }
    const names: string[] = [];
    for (let position = 0; position < args.length; position += 2) {
      if (args[position] !== "--plugin") {
        throw new Error(
          `malformed plugin arguments: expected --plugin at position ${position}, got ${args[position]}`,
        );
      }
      names.push(args[position + 1]);
    }
    selected = [];
    for (const name of names) {
      const entry = byName.get(name);
      if (!entry) throw new Error(`Unknown plugin ${name}`);
      selected.push(entry);
    }
  }

  const seen = new Set<string>();
  const providers: ProviderConsumer[] = [];
  const legacy: string[] = [];
  for (const entry of selected) {
    if (seen.has(entry.directory)) continue;
    seen.add(entry.directory);
    if (entry.provider) {
      providers.push(entry.provider);
    } else {
      legacy.push("--plugin", entry.directory);
    }
  }
  return { providers, legacy };
}
