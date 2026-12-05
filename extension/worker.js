import { listThreads } from './threads.js';

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !sender.tab || message?.type !== 'list') return false;
  listThreads(message, sender, async () => (await chrome.storage.session.get('bearer')).bearer).then(reply);
  return true;
});
