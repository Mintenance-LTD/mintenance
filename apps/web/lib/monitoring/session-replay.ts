import { addIntegration, getReplay, replayIntegration } from '@sentry/nextjs';

export function enableReplay() {
  addIntegration(replayIntegration({ maskAllText: true, blockAllMedia: true }));
  return getReplay();
}
