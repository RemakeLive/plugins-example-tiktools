import { projectStageAction, type StageEvent } from '../shared/action.ts';

// A display-only action. Never forward host metadata or an unprojected event.
interface Request {
  type: string;
  action?: { typeId: string; config: Record<string, unknown> };
  event?: StageEvent;
}

export default {
  async call({ type, action, event }: Request) {
    const empty = { logs: [], intents: [], events: [] };
    if (type !== 'action') return empty;
    if (action?.typeId !== 'overlay.show-alert') throw new Error('Unsupported Stage action');
    const data = projectStageAction(action.config, event);
    return {
      ...empty,
      summary: 'Sent to Stage document ' + data.document + ' (open it to view alerts)',
      events: [{ type: 'overlay.alert', data }],
    };
  },
};
