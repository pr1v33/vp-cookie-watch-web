/** Isolated-world relay: forwards page-world observations to the service worker. */
import { PAGE_CHANNEL, type ContentMessage } from '../background/messages';

const ALLOWED = new Set(['probe', 'datalayer', 'tcf']);

window.addEventListener('message', (event) => {
  if (event.source !== window) return;
  const msg = event.data as ({ [PAGE_CHANNEL]?: true } & ContentMessage) | null;
  if (!msg || msg[PAGE_CHANNEL] !== true || !ALLOWED.has(msg.type)) return;
  const { [PAGE_CHANNEL]: _, ...message } = msg;
  chrome.runtime.sendMessage(message as ContentMessage).catch(() => {
    /* extension reloaded */
  });
});
