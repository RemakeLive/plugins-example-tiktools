// The provider lifecycle and plugin packager share this inventory.
export type ProviderConsumer = {
  plugin: string;
  provider: string;
  module: string;
  binary: string;
  crateDir?: string;
};

export const providerConsumers: readonly ProviderConsumer[] = [
  { plugin: "textintel", provider: "textintel-engine", module: "textintel", binary: "tiktools-textintel" },
  { plugin: "moderation", provider: "moderation-d1", module: "moderation", binary: "tiktools-moderation" },
  { plugin: "audio-process", provider: "audio-rodio", module: "audio", binary: "tiktools-audio-process-plugin" },
  { plugin: "vad", provider: "vad-capture", module: "vad", binary: "tiktools-vad-plugin" },
  { plugin: "tts", provider: "tts-engine", module: "tts", binary: "tiktools-tts-plugin" },
  { plugin: "sonicboom", provider: "sonicboom-engine", module: "sonicboom", binary: "sonicboom-backend", crateDir: "backend" },
  { plugin: "event-gateway", provider: "event-gateway-engine", module: "event_gateway", binary: "event-gateway" },
  { plugin: "sonora", provider: "sonora-engine", module: "sonora", binary: "tiktools-sonora-plugin" },
  { plugin: "remote-control", provider: "remote-control-planner", module: "remote_control", binary: "tiktools-remote-control-plugin" },
];
