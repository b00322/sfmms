import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { dispatch, gameDirectory } from './commands';
import { context } from './context';
import { applyTexts, exportTexts } from './i18n';
import { listKbDocs, readKb, searchKb } from './kb';
import { CliError } from './output';
import { preview } from './preview';
import { checked, importV1, loadProject, newProject, projectCommand, save, type Options } from './project';
import { readProjectView, writeProjectControlled, type ProjectPatch, type ProjectView } from './project-write';

type Schema = {
  type?: 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean';
  properties?: Record<string, Schema>; required?: string[]; additionalProperties?: boolean;
  items?: Schema; enum?: string[]; minimum?: number; maximum?: number;
  minLength?: number; minItems?: number; maxItems?: number; anyOf?: Schema[];
};
type Args = Record<string, unknown>;

export const record = (value: unknown): value is Args =>
  !!value && typeof value === 'object' && !Array.isArray(value);

function validate(schema: Schema, value: unknown, path = 'arguments'): void {
  const invalid = () => { throw new Error('Invalid tool parameter: ' + path); };
  if (schema.anyOf) {
    if (!schema.anyOf.some(choice => {
      try { validate(choice, value, path); return true; } catch { return false; }
    })) invalid();
    return;
  }
  if (schema.type === 'object') {
    if (!record(value)) return invalid();
    for (const name of schema.required ?? []) if (!Object.hasOwn(value, name)) invalid();
    for (const [name, entry] of Object.entries(value)) {
      const rule = schema.properties && Object.hasOwn(schema.properties, name) ? schema.properties[name] : undefined;
      if (rule) validate(rule, entry, path + '.' + name);
      else if (schema.additionalProperties === false) invalid();
    }
  } else if (schema.type === 'array') {
    if (!Array.isArray(value) || value.length < (schema.minItems ?? 0) || value.length > (schema.maxItems ?? Infinity)) return invalid();
    if (schema.items) value.forEach((item, index) => validate(schema.items!, item, path + '[' + index + ']'));
  } else if (schema.type === 'number' || schema.type === 'integer') {
    if (typeof value !== 'number' || !Number.isFinite(value) || (schema.type === 'integer' && !Number.isSafeInteger(value)) ||
      value < (schema.minimum ?? -Infinity) || value > (schema.maximum ?? Infinity)) invalid();
  } else if (schema.type === 'string') {
    if (typeof value !== 'string' || value.trim().length < (schema.minLength ?? 0) ||
      (schema.enum && !schema.enum.includes(value))) invalid();
  } else if (schema.type && typeof value !== schema.type) invalid();
}

const object = (properties: Record<string, Schema>, required: string[] = []): Schema =>
  ({ type: 'object', properties, required, additionalProperties: false });
const recordSchema: Schema = { type: 'object' };
const string: Schema = { type: 'string', minLength: 1 };
const bool: Schema = { type: 'boolean' };
const num: Schema = { type: 'number' };
const choice = (...values: string[]): Schema => ({ type: 'string', enum: values });
const array = (items: Schema): Schema => ({ type: 'array', items, minItems: 1, maxItems: 1000 });
const integer = (maximum: number): Schema => ({ type: 'integer', minimum: 0, maximum });
const vector = object({ x: num, y: num, z: num }, ['x', 'y', 'z']);
const position: Schema = { anyOf: [vector, string] };
const gameDir = { gameDir: string };
const projectPath = { projectPath: string };
const byId = (id: string): Schema => ({ type: 'object', properties: { [id]: string }, required: [id] });
const patch = object({ meta: recordSchema, upsertZones: array(byId('id')), removeZoneIds: array(string),
  upsertTracks: array(byId('id')), removeTrackIds: array(string),
  upsertNodes: array(object({ trackId: string, node: byId('uid') }, ['trackId', 'node'])),
  removeNodes: array(object({ trackId: string, nodeId: string }, ['trackId', 'nodeId'])),
  v2Extensions: recordSchema });

const topics = ['stages', 'actions', 'v1-scripts', 'conditions', 'cosplay', 'presets', 'items', 'v2-nodes', 'v2-npcs', 'v2-sfx'];
const overlays = { colliders: bool, boundaries: bool, pois: bool, landmarks: bool };
const definitions = [
  ['sfm_kb_search', 'Search bilingual game mechanics and authoring docs. The first result includes its section text.', object(
    { query: string, doc: string, limit: integer(30), includeTop: integer(10), maxTopChars: integer(16000) }, ['query'])],
  ['sfm_kb_read', 'Read the catalog, a document outline or text, or multiple stable section IDs.', object(
    { listDocs: bool, docId: string, sectionIds: array(string), outlineOnly: bool, maxChars: integer(100000) })],
  ['sfm_dict_query', 'Search one or all dictionaries or retrieve a project schema.', object(
    { topic: choice('list', 'all', ...topics), search: string, id: string, limit: integer(1000), schema: choice('project', 'v2') })],
  ['sfm_doctor', 'Check Studio, game, extractor, dictionaries and knowledge base.', object(gameDir)],
  ['sfm_map_query', 'Scan maps, read landmarks, or extract geometry to a writable directory.', object(
    { ...gameDir, action: choice('scan', 'landmarks', 'extract'), map: string, outDir: string }, ['action'])],
  ['sfm_preview', 'Render camera shots or project zones as PNG image content and metadata.', object({
    ...gameDir, ...projectPath, zones: array(string), allZones: bool, views: choice('both', 'eye4', 'overview'),
    map: string, pos: position, yaw: num, pitch: num, lookAt: position, shots: array(object({
      name: string, pos: vector, yaw: num, pitch: num, lookAt: vector, fov: num, eyeHeight: bool, ...overlays,
      zones: bool, hud: bool,
    }, ['pos'])), eyeHeight: bool, size: string, fov: num, ...overlays, noHud: bool,
    backend: choice('auto', 'gpu', 'swiftshader'), outDir: string, returnImages: bool, maxImages: integer(20),
  })],
  ['sfm_project_read', 'Read a project summary, selected zones, track, nodes, or full project.', object(
    { ...projectPath, view: choice('summary', 'zones', 'track', 'nodes', 'full'),
      zoneIds: array(string), trackId: string, nodeIds: array(string) }, ['projectPath'])],
  ['sfm_project_create', 'Create a project or import/migrate a V1 source.', object({
    ...gameDir, action: choice('new', 'migrate', 'import_v1'), outPath: string, mode: choice('v1', 'v2'),
    name: string, template: choice('blank', 'vanilla'), subdir: string, sourcePath: string,
    sourcePaths: array(string), overwrite: bool,
  }, ['action', 'outPath'])],
  ['sfm_project_write', 'Validate and atomically replace or patch a project. Use dryRun to inspect the changes.', object({
    ...gameDir, ...projectPath, mode: choice('replace', 'patch'), project: recordSchema, patch, overwrite: bool, dryRun: bool,
  }, ['projectPath', 'mode'])],
  ['sfm_project_validate', 'Check schema and V1/V2 mission semantics.', object({ ...projectPath, strict: bool }, ['projectPath'])],
  ['sfm_project_i18n', 'Export or apply keyed localization entries, optionally previewing changes.', object({
    ...gameDir, ...projectPath, action: choice('export', 'apply'), locales: array(choice('Ja', 'En', 'Sc', 'Tc', 'Ko')),
    entries: { type: 'array', items: object({ key: string, context: { type: 'string' }, value: {} }, ['key', 'value']) },
    inPath: string, outPath: string, dryRun: bool,
  }, ['action', 'projectPath'])],
  ['sfm_build_and_sync', 'Compile, export or sync a mission. Sync writes require confirm: true after reviewing a preview.', object({
    ...gameDir, ...projectPath, action: choice('build_preview', 'build_dir', 'build_zip', 'sync_preview', 'sync_apply'),
    outPath: string, includeDisabled: bool, debugLog: bool, singleFile: bool, confirm: bool,
  }, ['action', 'projectPath'])],
] as const;
export const tools = definitions.map(([name, description, inputSchema]) => ({ name, description, inputSchema }));

const asOptions = (args: Args): Options => ({
  get: key => typeof args[key] === 'string' || typeof args[key] === 'number' ? String(args[key]) : undefined,
  require(key) {
    const value = this.get(key);
    if (value === undefined || !value.trim()) throw new CliError('Missing parameter: ' + key);
    return value;
  },
  has: key => args[key] !== undefined && args[key] !== false,
});
const coordinates = (value: unknown) => record(value) ? [value.x, value.y, value.z].join(',') : value;
type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: 'image/png' };
const result = (data: unknown, images: Content[] = [], isError = false) =>
  ({ content: [{ type: 'text', text: JSON.stringify(data) } as Content, ...images], ...(isError && { isError }) });

async function renderPreview(args: Args, override?: string) {
  const ctx = await context(override);
  const temp = args.outDir ? undefined : await mkdtemp(join(await ctx.writable(tmpdir()), 'sfm-mcp-preview-'));
  try {
    const rendered = await preview(args.projectPath as string | undefined, asOptions({
      ...args, zone: (args.zones as string[] | undefined)?.join(','), 'all-zones': args.allZones,
      pos: coordinates(args.pos), 'look-at': coordinates(args.lookAt), 'eye-height': args.eyeHeight, 'no-hud': args.noHud,
      shots: args.shots ? '<inline>' : undefined, out: args.outDir ?? temp,
    }), ctx, () => gameDirectory(ctx), args.shots as unknown[] | undefined);
    const selected = args.returnImages === false ? [] : rendered.shots.slice(0, Number(args.maxImages ?? 4));
    const images = await Promise.all(selected.map(async ({ filePath }): Promise<Content> =>
      ({ type: 'image', mimeType: 'image/png', data: (await readFile(filePath)).toString('base64') })));
    return result({ ...rendered, outDir: temp ? undefined : rendered.outDir, returnedImages: images.length,
      shots: rendered.shots.map(({ filePath, ...shot }) => ({ ...shot, ...(!temp && { filePath }) })) }, images);
  } finally {
    if (temp) await rm(temp, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
  }
}

export async function callTool(name: string, input: unknown, gameDirOverride?: string) {
  const tool = tools.find(tool => tool.name === name);
  if (!tool) throw new Error('Unknown tool: ' + name);
  validate(tool.inputSchema, input);
  const args = input as Args;
  const override = args.gameDir as string | undefined ?? gameDirOverride;
  const file = args.projectPath as string;
  const options = (values: Args = {}) => asOptions({ ...values, 'game-dir': override });
  const invoke = (command: string, paths: string[] = [], values: Args = {}) => dispatch(command, paths, options(values));
  try {
    switch (name) {
      case 'sfm_kb_search': return result(searchKb(args.query as string, args));
      case 'sfm_kb_read': return result(readKb(args));
      case 'sfm_dict_query': return result(args.schema
        ? await invoke('schema', [args.schema as string])
        : await invoke('dict', [(args.topic ?? 'list') as string], { ...args, limit: args.limit ?? 30 }));
      case 'sfm_doctor': return result({ ...await invoke('doctor') as object, knowledgeBase: listKbDocs() });
      case 'sfm_map_query': return result(await invoke('map ' + args.action, [], { map: args.map, out: args.outDir }));
      case 'sfm_preview': return await renderPreview(args, override);
      case 'sfm_project_read': return result(await readProjectView(file, args as ProjectView));
      case 'sfm_project_create': {
        const ctx = await context(override);
        const opts = options({ ...args, out: args.outPath, yes: args.overwrite, mode: args.mode ?? 'v2' });
        if (args.action === 'new') return result(await newProject(ctx, opts));
        if (args.sourcePath && args.sourcePaths) throw new CliError('Provide either sourcePath or sourcePaths.');
        const sources = (args.sourcePaths ?? (args.sourcePath ? [args.sourcePath] : [])) as string[];
        if (!sources.length) throw new CliError('Source path is required.');
        if (args.action === 'import_v1') return result(await importV1(ctx, sources, opts));
        if (sources.length !== 1) throw new CliError('Migration requires exactly one V1 project.');
        return result(await projectCommand('project migrate', sources[0], opts, ctx));
      }
      case 'sfm_project_write': return result(await writeProjectControlled(await context(override), {
        projectPath: file, mode: args.mode as 'replace' | 'patch', project: args.project, patch: args.patch as ProjectPatch | undefined,
        overwrite: args.overwrite === true, dryRun: args.dryRun === true,
      }));
      case 'sfm_project_validate': return result(checked((await loadProject(file)).project, args.strict === true));
      case 'sfm_project_i18n': {
        const { project } = await loadProject(file);
        if (args.action === 'export') {
          const table = exportTexts(project, args.locales as string[] | undefined);
          if (!args.outPath) return result(table);
          const ctx = await context(override);
          return result({ ...table, filePath: await ctx.write(args.outPath as string, JSON.stringify(table, null, 2) + '\n', false) });
        }
        if ((args.entries === undefined) === (args.inPath === undefined)) throw new CliError('Provide either entries or inPath.');
        const table: unknown = args.entries === undefined
          ? JSON.parse((await readFile(args.inPath as string, 'utf8')).replace(/^\uFEFF/, '')) : { entries: args.entries };
        const ctx = await context(override);
        const filePath = await ctx.writable((args.outPath ?? file) as string);
        const diff = applyTexts(project, table);
        const inPlace = resolve(file) === filePath;
        if (!args.dryRun && (diff.length || !inPlace)) await save(ctx, filePath, project, inPlace);
        return result({ filePath, changed: diff.length, diff, dryRun: args.dryRun === true });
      }
      case 'sfm_build_and_sync': {
        const values = { 'include-disabled': args.includeDisabled, 'debug-log': args.debugLog, 'single-file': args.singleFile };
        if (String(args.action).startsWith('sync_')) {
          try {
            return result(await invoke('sync', [file], { ...values, yes: args.action === 'sync_apply' && args.confirm === true }));
          } catch (error) {
            if (error instanceof CliError && error.code === 'CONFIRM_REQUIRED') {
              const data = error.data as { preview: unknown };
              return args.action === 'sync_preview' ? result(data)
                : result({ code: error.code, message: 'Review the sync preview and set confirm: true.', ...data }, [], true);
            }
            throw error;
          }
        }
        if (args.action !== 'build_preview' && !args.outPath) throw new CliError('outPath is required.');
        return result(await invoke('build', [file], { ...values, preview: args.action === 'build_preview',
          out: args.action === 'build_dir' ? args.outPath : undefined, zip: args.action === 'build_zip' ? args.outPath : undefined }));
      }
      default: throw new Error('Unknown tool: ' + name);
    }
  } catch (error) {
    return result(error instanceof CliError ? { code: error.code, message: error.message, data: error.data }
      : { code: 'ERROR', message: error instanceof Error ? error.message : String(error) }, [], true);
  }
}

