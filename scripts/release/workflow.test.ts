import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import workflow from '../../.github/workflows/release.yml';

type Step = {
  name?: string;
  run?: string;
  uses?: string;
  shell?: string;
  if?: string;
  with?: Record<string, string>;
  'working-directory'?: string;
  'timeout-minutes'?: number;
};
const buildJob = (workflow as unknown as { jobs: { build: { steps: Step[]; 'timeout-minutes'?: number } } }).jobs.build;
const buildSteps = buildJob.steps;

describe('release workflow', () => {
  test('every release CLI invocation interpolates RELEASE_CLI for the active shell', () => {
    const runs = buildSteps.filter((step) => step.run?.includes('RELEASE_CLI'));
    expect(runs.length).toBeGreaterThan(0);
    for (const step of runs) {
      // Bare `$RELEASE_CLI` only expands in bash: Windows `run` steps use
      // PowerShell, where it is an undefined variable and silently becomes "".
      expect(step.run).not.toContain('$RELEASE_CLI');
      expect(step.run).toContain('${{ env.RELEASE_CLI }}');
    }
  });

  test('plugin archives are verified before they are uploaded', () => {
    const verify = buildSteps.findIndex((step) => step.name === 'Verify plugin artifacts');
    const upload = buildSteps.findIndex((step) => step.uses?.startsWith('actions/upload-artifact@'));
    expect(verify).toBeGreaterThan(-1);
    expect(upload).toBeGreaterThan(verify);
    expect(buildSteps[verify]?.run).toContain('out/*.plugin');
    expect(buildSteps[upload]?.with?.['if-no-files-found']).toBe('error');
  });

  test('the packaging job and build step stay bounded now that tool builds share the job', () => {
    const build = buildSteps.find((step) => step.name === 'Build and package plugins');
    expect(buildJob['timeout-minutes']).toBeLessThanOrEqual(60);
    expect(build?.['timeout-minutes']).toBeLessThanOrEqual(25);
    expect(buildJob['timeout-minutes'] ?? 0).toBeGreaterThan(build?.['timeout-minutes'] ?? 0);
  });

  test('provider toolchain bootstraps before caching, verification and packaging in order', () => {
    const bootstrap = buildSteps.findIndex((step) => step.name === 'Bootstrap the pinned Prebind toolchain');
    const hash = buildSteps.findIndex((step) => step.name === 'Hash selected provider inputs');
    const restore = buildSteps.findIndex((step) => step.name === 'Restore provider build cache');
    const verifyOrBuild = buildSteps.findIndex((step) => step.name === 'Verify or build the selected providers');
    const save = buildSteps.findIndex((step) => step.name === 'Save provider build cache');
    const build = buildSteps.findIndex((step) => step.name === 'Build and package plugins');
    for (const index of [bootstrap, hash, restore, verifyOrBuild, save, build]) expect(index).toBeGreaterThan(-1);
    expect(hash).toBeGreaterThan(bootstrap);
    expect(restore).toBeGreaterThan(hash);
    expect(verifyOrBuild).toBeGreaterThan(restore);
    expect(save).toBeGreaterThan(verifyOrBuild);
    expect(build).toBeGreaterThan(save);

    // Every provider step is conditional on a nonempty prepare selection.
    for (const index of [bootstrap, hash, restore, verifyOrBuild, save]) {
      expect(buildSteps[index]?.if).toContain("needs.prepare.outputs.provider_names != ''");
    }
    expect(buildSteps[bootstrap]?.['working-directory']).toBe('plugins-example-tiktools');
  });

  test('provider cache restores exact-selection outputs and saves only freshly built dist', () => {
    const restore = buildSteps.find((step) => step.name === 'Restore provider build cache');
    const save = buildSteps.find((step) => step.name === 'Save provider build cache');
    expect(restore?.uses).toContain('actions/cache/restore@');
    expect(save?.uses).toContain('actions/cache/save@');
    expect(restore?.with?.path).toContain('plugins-example-tiktools/providers/target');
    expect(restore?.with?.path).toContain('plugins-example-tiktools/providers/dist');
    expect(restore?.with?.path).toContain('ort-runtime-cache');
    expect(restore?.with?.key).toBe(save?.with?.key);
    expect(restore?.with?.key).toContain('provider-inputs.txt');
    expect(restore?.with?.key).toContain('providers/Cargo.lock');
    expect(restore?.with?.key).toContain('scripts/release/setup-prebind.ts');
    expect(restore?.with?.['restore-keys']).toBeUndefined();
    expect(save?.if).toContain('always()');
    expect(save?.if).toContain("steps.provider-build.outputs.fresh == '1'");

    const verifyOrBuild = buildSteps.find((step) => step.name === 'Verify or build the selected providers');
    expect(verifyOrBuild?.shell).toBe('pwsh');
    expect(verifyOrBuild?.run).toContain('bun scripts/providers.ts verify @selected');
    expect(verifyOrBuild?.run).toContain('bun scripts/providers.ts build');
    expect(verifyOrBuild?.run).toContain('cargo fetch --locked --manifest-path providers/Cargo.toml');
  });

  test('the old ONNX Runtime prefetch chain is gone from the workflow', () => {
    expect(buildSteps.some((step) => step.run?.includes('prepare-ort'))).toBe(false);
    expect(buildSteps.some((step) => step.name === 'Prefetch ONNX Runtime binaries')).toBe(false);
    expect(buildSteps.some((step) => step.name === 'Restore ONNX Runtime cache')).toBe(false);
    expect(buildSteps.some((step) => step.with?.path === 'ort-dist-cache')).toBe(false);
  });

  test('cargo caches restore early and save even when compilation fails', () => {
    expect(buildSteps.some((step) => step.uses?.startsWith('actions/cache@'))).toBe(false);
    const build = buildSteps.findIndex((step) => step.name === 'Build and package plugins');
    for (const platform of ['Linux', 'Windows']) {
      const restore = buildSteps.findIndex((step) => step.name === `Restore cargo cache (${platform})`);
      const save = buildSteps.findIndex((step) => step.name === `Save cargo cache (${platform})`);
      expect(restore).toBeGreaterThan(-1);
      expect(build).toBeGreaterThan(restore);
      expect(save).toBeGreaterThan(build);
      expect(buildSteps[restore]?.uses).toContain('actions/cache/restore@');
      expect(buildSteps[save]?.uses).toContain('actions/cache/save@');
      expect(buildSteps[save]?.if).toContain('always()');
      expect(buildSteps[save]?.with?.path).toBe(buildSteps[restore]?.with?.path);
      expect(buildSteps[save]?.with?.key).toBe(buildSteps[restore]?.with?.key);
    }
  });

  test('Linux dependency installation includes the mold linker', () => {
    const cli = readFileSync(new URL('./cli.ts', import.meta.url), 'utf8');
    expect(cli).toMatch(/['"]mold['"]/);
  });

  test('ONNX Runtime extraction uses the checked-in Rust helper, not Python', () => {
    const cli = readFileSync(new URL('./cli.ts', import.meta.url), 'utf8');
    const workspace = readFileSync(new URL('../../Cargo.toml', import.meta.url), 'utf8');
    expect(cli).toContain('tiktools-release-ort-extract');
    expect(cli).not.toContain('extract-ort.py');
    expect(workspace).toContain('scripts/release/ort-extract');
    expect(buildSteps.some((step) => step.name === 'Set up Python')).toBe(false);
    const installRust = buildSteps.findIndex((step) => step.name === 'Install Rust');
    const msvc = buildSteps.findIndex((step) => step.name === 'Set up MSVC developer environment');
    expect(installRust).toBeGreaterThan(-1);
    expect(msvc).toBeGreaterThan(installRust);
  });

  test('prepare exports the provider selection and publish is gated on dry_run', () => {
    const workflowText = readFileSync(new URL('../../.github/workflows/release.yml', import.meta.url), 'utf8');
    expect(workflowText).toContain('provider_names: ${{ steps.resolve.outputs.provider_names }}');
    expect(workflowText).toContain('dry_run:');
    const jobs = (workflow as unknown as { jobs: Record<string, { if?: string }> }).jobs;
    expect(jobs.publish?.if).toBe('${{ !inputs.dry_run }}');
    const inputs = (workflow as unknown as { on: { workflow_dispatch: { inputs: Record<string, { default?: unknown; type?: string }> } } }).on.workflow_dispatch.inputs;
    expect(inputs.dry_run?.default).toBe(false);
    expect(inputs.dry_run?.type).toBe('boolean');
  });
});
