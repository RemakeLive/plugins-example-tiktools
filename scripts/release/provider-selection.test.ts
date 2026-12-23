import { expect, test } from "bun:test";
import { splitProviderPlugins, type CatalogEntry } from "./provider-selection.ts";
import { providerConsumers } from "../lib/provider-consumers.ts";

const sonora = providerConsumers.find((entry) => entry.provider === "sonora-engine")!;
const remoteControl = providerConsumers.find((entry) => entry.provider === "remote-control-planner")!;

const catalog: CatalogEntry[] = [
  { directory: "plugins/sonora", id: "sonora", provider: sonora },
  { directory: "plugins/hotkeys", id: "hotkeys" },
  { directory: "plugins/remote-control", id: "tiktools.remote-control", provider: remoteControl },
  { directory: "plugins/minecraft", id: "minecraft.server" },
];

test("mixed id and directory selection deduplicates in requested order", () => {
  const split = splitProviderPlugins(
    ["--plugin", "sonora", "--plugin", "plugins/sonora", "--plugin", "tiktools.remote-control", "--plugin", "hotkeys"],
    catalog,
  );
  expect(split.providers).toEqual([sonora, remoteControl]);
  expect(split.legacy).toEqual(["--plugin", "plugins/hotkeys"]);
});

test("--all selects every catalog entry exactly once", () => {
  const split = splitProviderPlugins(["--all"], catalog);
  expect(split.providers).toEqual([sonora, remoteControl]);
  expect(split.legacy).toEqual(["--plugin", "plugins/hotkeys", "--plugin", "plugins/minecraft"]);
});

test("a single migrated plugin yields no legacy work", () => {
  const split = splitProviderPlugins(["--plugin", "plugins/remote-control"], catalog);
  expect(split.providers).toEqual([remoteControl]);
  expect(split.legacy).toEqual([]);
});

test("a single legacy plugin yields no provider work", () => {
  const split = splitProviderPlugins(["--plugin", "minecraft.server"], catalog);
  expect(split.providers).toEqual([]);
  expect(split.legacy).toEqual(["--plugin", "plugins/minecraft"]);
});

test("unknown plugin names are rejected", () => {
  expect(() => splitProviderPlugins(["--plugin", "no-such-plugin"], catalog)).toThrow("Unknown plugin no-such-plugin");
});

test("malformed argv pairs are rejected before resolving", () => {
  expect(() => splitProviderPlugins(["--plugin"], catalog)).toThrow("malformed plugin arguments");
  expect(() => splitProviderPlugins(["sonora", "hotkeys"], catalog)).toThrow("malformed plugin arguments");
  expect(() => splitProviderPlugins(["--plugin", "sonora", "hotkeys"], catalog)).toThrow("malformed plugin arguments");
});
