const numericId = value => typeof value === 'string' && /^\d+$/.test(value);

export async function listThreads(message, sender, readBearer, request = fetch) {
  const route = /^https:\/\/discord\.com\/channels\/(\d+)(?:[/?#]|$)/.exec(sender.tab?.url ?? '');
  // After pushState, sender.url identifies the original document, not the active server.
  if (!sender.url?.startsWith('https://discord.com/') || sender.frameId !== 0 || !route || message?.type !== 'list' || message.guild !== route[1]) {
    return { error: 'route' };
  }
  let response;
  try {
    const token = await readBearer();
    if (!token) return { error: 'pair' };
    response = await request(`http://127.0.0.1:8766/v1/guilds/${route[1]}/threads`, {
      method: 'GET', headers: { Authorization: `Bearer ${token}` }, credentials: 'omit',
      redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(10000),
    });
  } catch { return { error: 'unavailable' }; }
  if ([401, 403].includes(response.status)) return { error: 'auth' };
  if (!response.ok) return { error: 'unavailable' };
  try {
    const { threads } = await response.json();
    if (!Array.isArray(threads)) return { error: 'invalid' };
    const rows = [];
    for (const { id, name, parent_id, parent_name } of threads) {
      if (!numericId(id) || !numericId(parent_id) || typeof name !== 'string' || typeof parent_name !== 'string') {
        return { error: 'invalid' };
      }
      rows.push({ id, name, parent_id, parent_name });
    }
    return { threads: rows };
  } catch { return { error: 'invalid' }; }
}
