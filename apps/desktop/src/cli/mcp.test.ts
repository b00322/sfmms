import { describe, expect, it } from 'vitest';
import { createMcpSession } from './mcp-server';

function client() {
  const server = createMcpSession();
  let id = 0;
  return {
    raw: server.receive,
    send: (method: string, params?: unknown) => server.receive(JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params })),
    notify: (method: string) => server.receive(JSON.stringify({ jsonrpc: '2.0', method })),
  };
}
const initialization = (protocolVersion: string) => ({ protocolVersion, capabilities: {}, clientInfo: { name: 'test', version: '1' } });

describe('MCP JSON-RPC', () => {
  it.each(['2025-06-18', '2025-03-26', '2024-11-05', 'unknown'])('negotiates %s and awaits initialized', async version => {
    const { send, notify } = client();
    expect(await send('initialize', initialization(version))).toMatchObject({
      jsonrpc: '2.0', id: 1, result: { protocolVersion: version === 'unknown' ? '2025-06-18' : version,
        capabilities: { tools: {}, resources: {}, prompts: {}, logging: {} } },
    });
    expect(await send('tools/list')).toMatchObject({ error: { code: -32002 } });
    expect(await notify('notifications/initialized')).toBeUndefined();
    expect(await send('ping')).toMatchObject({ result: {} });
    expect(await send('tools/list')).toMatchObject({ result: { tools: Array.from({ length: 12 }, () => expect.objectContaining({
      name: expect.stringMatching(/^sfm_/), inputSchema: expect.objectContaining({ type: 'object' }),
    })) } });
  });

  it('lists and reads KB and schema resources and exposes four prompts', async () => {
    const { send, notify } = client();
    await send('initialize', initialization('2025-06-18'));
    await notify('notifications/initialized');
    expect(await send('resources/list')).toMatchObject({ result: { resources: Array.from({ length: 10 },
      () => expect.objectContaining({ uri: expect.stringMatching(/^sfm:\/\//) })) } });
    expect(await send('resources/read', { uri: 'sfm://kb/npc-perception' })).toMatchObject({
      result: { contents: [{ mimeType: 'text/markdown', text: expect.stringMatching(/^# /) }] } });
    expect(await send('resources/read', { uri: 'sfm://schema/project' })).toMatchObject({
      result: { contents: [{ mimeType: 'application/json', text: expect.stringContaining('$schema') }] } });
    expect(await send('prompts/list')).toMatchObject({ result: { prompts: Array.from({ length: 4 }, () => expect.objectContaining({
      name: expect.any(String),
    })) } });
    expect(await send('prompts/get', { name: 'translate_mission', arguments: { projectPath: 'sample.sfmproj.json' } })).toMatchObject({
      result: { messages: [{ role: 'user', content: { type: 'text', text: expect.stringContaining('sample.sfmproj.json') } }] },
    });
  });

  it('returns JSON-RPC error codes and suppresses notification replies', async () => {
    const { send, notify, raw } = client();
    expect(await raw('broken')).toMatchObject({ id: null, error: { code: -32700 } });
    expect(await raw('{"jsonrpc":"2.0","id":true,"method":"ping"}')).toMatchObject({ id: null, error: { code: -32600 } });
    await send('initialize', initialization('2025-06-18'));
    await notify('notifications/initialized');
    expect(await notify('notifications/cancelled')).toBeUndefined();
    expect(await notify('unknown')).toBeUndefined();
    expect(await send('unknown')).toMatchObject({ error: { code: -32601 } });
    expect(await send('tools/call', { name: 'sfm_preview', arguments: { maxImages: 'four' } })).toMatchObject({ error: { code: -32602 } });
    expect(await send('tools/call', { name: 'sfm_project_write', arguments: { projectPath: 'test', mode: 'patch',
      patch: { upsertNodes: [{ trackId: 'missing' }] } } })).toMatchObject({ error: { code: -32602 } });
    expect(await send('prompts/get', { name: 'translate_mission' })).toMatchObject({ error: { code: -32602 } });
    expect(await send('logging/setLevel', { level: 'warning' })).toMatchObject({ result: {} });
  });
});

