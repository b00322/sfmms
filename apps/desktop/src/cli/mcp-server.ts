import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { version } from '../../../../package.json';
import { dispatch } from './commands';
import { kbDocument, listKbDocs } from './kb';
import { callTool, record, tools } from './mcp-tools';

const versions = ['2025-06-18', '2025-03-26', '2024-11-05'];
const instructions = 'SFM knowledge map: npc-perception (NPC detection and occlusion), player-exposure (clothes and player states), '
  + 'actions-toys (actions and restraints), world-patrol (stages and facilities), missions-systems (scoring and systems), '
  + 'game-mechanics (overview), stages-and-design (planning and routes), v2-cookbook (V2 patterns). '
  + 'Start with sfm_kb_search, then use sfm_kb_read for related sections. Validate before building and review sync_preview before confirming sync_apply.';

const promptSpecs = [
  { name: 'design_new_mission', description: 'Plan and author a playable mission.', required: [], optional: ['theme', 'stage', 'mode'],
    text: 'Work in six steps: agree on theme and mode; research mechanics using sfm_kb_search; plan each beat and confirm gameplay and locations with the user; verify spots with sfm_preview; create and patch the project; validate and preview the build. Review any sync preview with the user before confirming.' },
  { name: 'review_and_fix_mission', description: 'Review a project and resolve validation and gameplay issues.', required: ['projectPath'], optional: [],
    text: 'Read the project summary and affected nodes using sfm_project_read. Run sfm_project_validate, check mechanics against sfm_kb_search, then dry-run and apply targeted patches. Validate again and review a build preview.' },
  { name: 'translate_mission', description: 'Localize mission text using stable keys.', required: ['projectPath'], optional: ['locales'],
    text: 'Export keyed entries with sfm_project_i18n. Preserve keys, variables and formatting while translating the requested locales. Dry-run inline entries, review the diff, apply and validate.' },
  { name: 'upgrade_v1_to_v2', description: 'Migrate a V1 project to V2.', required: ['sourcePath'], optional: ['outPath'],
    text: 'Inspect the source. Import V1 JSON into a V1 project if needed, then use sfm_project_create migrate to a separate V2 path. Review the migration report, consult v2-cookbook, validate and preview the compiled result.' },
];
const prompts = promptSpecs.map(({ name, description, required, optional }) =>
  ({ name, description, arguments: [...required.map(name => ({ name, required: true })),
    ...optional.map(name => ({ name, required: false }))] }));

const resources = () => [
  ...listKbDocs().map(({ docId, docTitle }) => ({ uri: 'sfm://kb/' + docId, name: docTitle, mimeType: 'text/markdown' })),
  ...['project', 'v2'].map(name => ({ uri: 'sfm://schema/' + name, name: name + ' Schema', mimeType: 'application/json' })),
];
const schema = (name: string) => dispatch('schema', [name], {
  get: () => undefined, has: () => false, require: () => { throw new Error('Missing option'); },
});

class RpcError extends Error {
  constructor(readonly code: number, message: string) { super(message); }
}
const invalidParams = () => new RpcError(-32602, 'Invalid params');
type Id = string | number | null;
type Request = { id?: Id; method: string; params?: unknown };
const success = (id: Id, result: unknown) => ({ jsonrpc: '2.0', id, result });
const failure = (id: Id, code: number, message: string) => ({ jsonrpc: '2.0', id, error: { code, message } });

function decode(line: string): Request | ReturnType<typeof failure> {
  let data: unknown;
  try { data = JSON.parse(line); } catch { return failure(null, -32700, 'Parse error'); }
  if (!record(data) || data.jsonrpc !== '2.0' || typeof data.method !== 'string' || !data.method ||
    Object.hasOwn(data, 'result') || Object.hasOwn(data, 'error') ||
    (Object.hasOwn(data, 'id') && typeof data.id !== 'string' &&
      !(typeof data.id === 'number' && Number.isFinite(data.id)))) return failure(null, -32600, 'Invalid Request');
  return { id: data.id as Id | undefined, method: data.method, params: data.params };
}

export function createMcpSession(gameDir?: string) {
  let initialized = false;
  let ready = false;
  async function execute(method: string, input: unknown) {
    if (input !== undefined && !record(input)) throw invalidParams();
    const params = input ?? {};
    if (method === 'initialize') {
      if (initialized || typeof params.protocolVersion !== 'string' || !record(params.capabilities) ||
        !record(params.clientInfo) || typeof params.clientInfo.name !== 'string' || typeof params.clientInfo.version !== 'string') {
        throw invalidParams();
      }
      initialized = true;
      return { protocolVersion: versions.includes(params.protocolVersion) ? params.protocolVersion : versions[0],
        capabilities: { tools: {}, resources: {}, prompts: {}, logging: {} },
        serverInfo: { name: 'sfmms', version }, instructions };
    }
    if (method === 'ping') return {};
    if (!ready) throw new RpcError(-32002, 'Server not initialized');
    switch (method) {
      case 'tools/list': return { tools };
      case 'resources/list': return { resources: resources() };
      case 'prompts/list': return { prompts };
      case 'logging/setLevel':
        if (typeof params.level !== 'string' || !['debug', 'info', 'notice', 'warning', 'error', 'critical', 'alert', 'emergency'].includes(params.level)) throw invalidParams();
        return {};
      case 'tools/call':
        if (typeof params.name !== 'string') throw invalidParams();
        try { return await callTool(params.name, params.arguments === undefined ? {} : params.arguments, gameDir); }
        catch (error) { throw new RpcError(-32602, (error as Error).message); }
      case 'resources/read': {
        const resource = resources().find(item => item.uri === params.uri);
        if (!resource) throw invalidParams();
        const name = resource.uri.slice(resource.uri.lastIndexOf('/') + 1);
        const text = resource.mimeType === 'text/markdown' ? kbDocument(name).body : JSON.stringify(await schema(name), null, 2);
        return { contents: [{ uri: resource.uri, mimeType: resource.mimeType, text }] };
      }
      case 'prompts/get': {
        const spec = promptSpecs.find(item => item.name === params.name);
        const args = params.arguments === undefined ? {} : params.arguments;
        if (!spec || !record(args) || spec.required.some(key => typeof args[key] !== 'string' || !args[key]) ||
          Object.entries(args).some(([name, value]) => typeof value !== 'string' || ![...spec.required, ...spec.optional].includes(name))) throw invalidParams();
        const text = [spec.text, ...Object.entries(args).map(([key, value]) => key + ' = ' + value)].join('\n');
        return { description: spec.description, messages: [{ role: 'user', content: { type: 'text', text } }] };
      }
      default: throw new RpcError(-32601, 'Method not found');
    }
  }
  async function handle(request: Request) {
    if (request.id === undefined) {
      if (request.method === 'notifications/initialized' && initialized && (request.params === undefined || record(request.params))) ready = true;
      return undefined;
    }
    try {
      return success(request.id, await execute(request.method, request.params));
    } catch (error) {
      if (error instanceof RpcError) return failure(request.id, error.code, error.message);
      process.stderr.write((error instanceof Error ? error.message : String(error)) + '\n');
      return failure(request.id, -32603, 'Internal error');
    }
  }
  return { handle, async receive(line: string) {
    const request = decode(line);
    return 'error' in request ? request : handle(request);
  } };
}

export async function runMcp(gameDir?: string) {
  const original = process.stdout.write;
  const wire = original.bind(process.stdout);
  process.stdout.write = process.stderr.write.bind(process.stderr) as typeof original;
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity, terminal: false });
  const session = createMcpSession(gameDir);
  const pending = new Map<Id, { cancelled: boolean }>();
  let queue = Promise.resolve();
  const emit = async (frame: object) => {
    if (!wire(JSON.stringify(frame) + '\n')) await once(process.stdout, 'drain');
  };
  lines.on('line', line => {
    const request = decode(line);
    if ('method' in request && request.method === 'notifications/cancelled' && request.id === undefined) {
      const id = record(request.params) ? request.params.requestId : undefined;
      const work = pending.get(id as Id);
      if (work) work.cancelled = true;
      return;
    }
    const id = 'method' in request ? request.id : undefined;
    const work = { cancelled: false };
    const duplicate = id !== undefined && pending.has(id);
    if (id !== undefined && !duplicate) pending.set(id, work);
    queue = queue.then(async () => {
      if (duplicate) return emit(failure(id!, -32600, 'Duplicate request ID'));
      try {
        if (work.cancelled) return;
        const frame = 'error' in request ? request : await session.handle(request);
        if (frame && !work.cancelled) await emit(frame);
      } finally {
        if (id !== undefined) pending.delete(id);
      }
    });
    // A pipe failure can precede EOF; close input so the transport can stop.
    void queue.catch(() => lines.close());
  });
  try {
    await once(lines, 'close');
    await queue;
  } finally {
    process.stdout.write = original;
    process.stdin.pause();
  }
}

