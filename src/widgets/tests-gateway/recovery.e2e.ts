import { expect, test } from '@playwright/test';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { samplesForBehavior } from '../runtime/samples.ts';
import { revisions, setupSource } from '../../../scripts/widget-revisions.ts';
import { makeTestFollowEnvelope } from '../shared/test-events.ts';
import { writeWidgetFixtures } from '../tests/widget-fixtures.ts';
import { startGateway } from './gateway-harness.ts';

test('restored assets render over the original gateway URL', async ({ page, request }) => {
  const gateway = await startGateway();
  try {
    const docs = join(gateway.dataDir, 'tiktools.event-gateway', 'documents');
    await writeWidgetFixtures(docs);
    const id = 'fixture-follow';
    await page.goto(gateway.baseUrl + '/widgets');
    await expect(page.getByText('/widgets/cloud-overlay/#doc=<id>')).toBeVisible();
    await expect(page.locator('pre')).toContainText('setup PORT reveal RANKING_ID COMPETITION_ID');
    await expect(page.locator('body')).not.toContainText(id);
    await expect(page.locator('a[href^="/widgets/"]')).toHaveCount(0);
    const url = gateway.baseUrl + '/widgets/cloud-overlay/#doc=' + id;
    const key = await revisions(gateway.dataDir, 'backup', id);
    if (typeof key !== 'string') throw Error('Expected a backup ID');
    const render = async () => {
      await page.goto(url);
      await expect.poll(() => page.evaluate(() => window.__tiktoolsWidgetTest?.connectionStatus())).toBe('connected');
      gateway.sendEvent(makeTestFollowEnvelope());
      await expect(page.locator('.fixture-card').getByText('Viewer Name')).toBeVisible();
      await page.goto('about:blank');
    };
    await render();
    await rm(join(docs, id + '.js'));
    const response = await request.get(gateway.baseUrl + '/widgets/cloud-overlay/documents/' + id + '.json');
    expect(response.ok()).toBe(false);
    await revisions(gateway.dataDir, 'restore', id, key, '--confirm');
    await render();
  } finally {
    await gateway.stop();
  }
});

test('setup URLs render the selected ranking and competition through the gateway', async ({ page }) => {
  const gateway = await startGateway();
  try {
    await writeWidgetFixtures(join(gateway.dataDir, 'tiktools.event-gateway', 'documents'));
    for (const subject of [
      { type: 'ranking', rankingId: 'season' },
      { type: 'reveal', rankingId: 'season', competitionId: 'final' },
    ] as const) {
      const competition = subject.type === 'reveal' ? subject.competitionId : undefined;
      const url = await setupSource(gateway.dataDir, String(gateway.port), subject.type,
        subject.rankingId, competition, '--confirm');
      await page.goto(url);
      await expect.poll(() => page.evaluate(() => window.__tiktoolsWidgetTest?.connectionStatus())).toBe('connected');
      gateway.sendEvent(samplesForBehavior(subject)[0]);
      await expect(page.locator(subject.type === 'ranking' ? '.gateway-scores' : '.gateway-winner'))
        .toContainText(subject.type === 'ranking' ? 'Ana · 125' : 'Ana');
      await page.goto('about:blank');
    }
  } finally {
    await gateway.stop();
  }
});
