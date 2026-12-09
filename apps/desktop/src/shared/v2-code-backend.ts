import { yawToUnityQuaternion } from './action-spatial';
import type { AreaDef, CheckpointNode, MissionTrack, Project, Vec3 } from './contracts';
import type { ExportArtifact, ExportOptions, IMissionBackend } from './mission-backend';
import { getOutfitPresets } from './outfit-presets';
import type { V2ActionItem, V2CompilerOptions } from './v2-contracts';
import { computeSubtitleTotalDurationSec, getV2Extensions, getV2NodeConfig } from './v2-model';

// V2 ProgramExpression.Parse only accepts \", \\, \n, \r; any other escape throws at startup.
const quote = (value: string) => '"' + value
  .replace(/\\/g, '\\\\')
  .replace(/"/g, '\\"')
  .replace(/\r/g, '\\r')
  .replace(/\n/g, '\\n')
  .replace(/\t/g, '    ')
  .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '') + '"';
const number = (value: unknown, fallback = 0) => typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const literal = (value: unknown) => typeof value === 'string' ? quote(value) : typeof value === 'boolean' ? String(value) : number(value).toString();
const name = (value: string) => value.toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
const xyz = ({ x, y, z }: Vec3) => 'x=' + x + ', y=' + y + ', z=' + z;
const vector = ({ x, y, z }: Vec3) => 'Vector(' + [x, y, z].join(', ') + ')';
const rotation = (yaw: number) => {
  const { rx, ry, rz, rw } = yawToUnityQuaternion(yaw);
  return 'Quaternion(' + [rx, ry, rz, rw].join(', ') + ')';
};
const color = (value?: string) => {
  const hex = /^#([a-f0-9]{6})$/i.exec(value ?? '')?.[1] ?? '000000';
  return 'Color(' + [0, 2, 4].map(index => parseInt(hex.slice(index, index + 2), 16) / 255).join(', ') + ')';
};
const indent = (lines: string[]) => lines.map(line => line ? '\t' + line : '');
const branch = (test: string, yes: string[], no: string[] = []): string[] =>
  ['if ' + test, ...indent(yes), ...(no.length ? ['else', ...indent(no)] : [])];
const label = (id: string, lines: string[]) => ['', id + ':', ...indent(lines)];
const list = (id: string, values: string[]) => [id + ' = CreateList()', ...values.map(value => id + '.Insert(' + value + ')')];
const call = (fn: string, ...args: string[]) => fn + '(' + args.join(', ') + ')';
const goto = (id: string) => call('thread.Goto', quote(id), 'thread=thread', 'missionPanel=missionPanel');
const listen = (id: string, ...args: string[]) => 'listener = ' + call('CreateListenerLocal', quote(id), ...args);

export const v2Locales = ['Ja', 'En', 'Sc', 'Tc', 'Ko'] as const;
export const v2CoatStates = ['CloseA', 'OpenA1', 'OpenA2', 'CloseB', 'OpenB1'];
export const v2VibratorModes = ['Off', 'Low', 'High', 'Random'] as const;
export const v1ToV2ConditionTokenMap: Readonly<Record<string, string>> = {
  Naked: 'CoatDropped',
  FrontClosed: 'CoatFrontClosed',
  FrontOpen1: 'CoatFrontOpen1',
  FrontOpen2: 'CoatFrontOpen2',
  BackClosed: 'CoatBackClosed',
  BackOpen: 'CoatBackOpen',
};
export const v2ConditionSimpleTokens = [
  'None', 'CoatDropped', 'CoatFrontClosed', 'CoatFrontOpen1', 'CoatFrontOpen2', 'CoatBackClosed', 'CoatBackOpen',
  'Blindfolded', 'NoHandcuffs', 'HandcuffsBack', 'HandcuffsObject', 'NormalHandcuffs', 'KeyedHandcuffs', 'TimedHandcuffs',
  'Moving', 'Crouching', 'Peeing', 'InLight', 'Sitting', 'Dashing', 'Orgasm', 'Futanari', 'Invisible', 'InOpenToilet',
  'Bukkake', 'NearNPC', 'Watched', 'ShowingOff', 'VibrationOff', 'VibrationLow', 'VibrationHigh', 'VibrationRandom',
  'PistonOff', 'PistonLow', 'PistonMedium', 'PistonHigh', 'PistonRandom', 'IsDayTime', 'NPCArea', 'Bodypaint',
  'FPCamera', 'Ecstasy', 'Detection', 'Rank', 'HeartRate', 'Stamina', 'StaminaMax', 'Moisture',
  'Action_Sex', 'SexMode', 'GameOver',
] as const;
export const v2ConditionPrefixes = [
  'Action_', 'Cosplay_', 'OwnsCosplay_', 'AdultToy_', 'OwnsAdultToy_', 'Item_',
  'MissionCompleted_', 'DroneMissionCompleted_', 'MissionCurrCompleted_', 'SubCondition_', 'Skill_', 'Exposed_',
] as const;
export const v2ExposedParts = ['None', 'Front', 'Upper', 'HipCrouch', 'Hip', 'All'] as const;

const v2SimpleByLower = new Map<string, string>(
  v2ConditionSimpleTokens.map(token => [token.toLowerCase(), token]),
);
const v1AliasByLower = new Map<string, string>(
  Object.entries(v1ToV2ConditionTokenMap).map(([legacy, modern]) => [legacy.toLowerCase(), modern]),
);

// Rewrite V1 coat-state tokens (e.g. Naked -> CoatDropped, FrontOpen1 -> CoatFrontOpen1)
// and case-normalize known V2 simple tokens without touching prefixed tokens or operators.
export function normalizeV2ConditionExpression(raw: string): string {
  return raw.replace(/[^[\](),!]+/g, segment => {
    const [, lead, body, trail] = /^(\s*)(.*?)(\s*)$/.exec(segment)!;
    if (!body) return segment;
    const match = /^([^=!<>]+?)(\s*(?:==|!=|>=|<=|>|<).*)?$/.exec(body);
    if (!match) return segment;
    const token = match[1].trim();
    const comparison = match[2] ?? '';
    if (v2ConditionSimpleTokens.some(item => item === token)) return segment;
    const exactAlias = v1ToV2ConditionTokenMap[token];
    if (exactAlias) return lead + exactAlias + comparison + trail;
    if (v2ConditionPrefixes.some(prefix => token.startsWith(prefix))) return segment;
    const lower = token.toLowerCase();
    const mapped = v1AliasByLower.get(lower) ?? v2SimpleByLower.get(lower);
    return mapped ? lead + mapped + comparison + trail : segment;
  });
}
type V2ExportOptions = ExportOptions & Partial<V2CompilerOptions>;

export function normalizeV2VibratorMode(value: unknown): (typeof v2VibratorModes)[number] {
  if (typeof value === 'string' && v2VibratorModes.some(mode => mode === value)) {
    return value as (typeof v2VibratorModes)[number];
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (value <= 0) return 'Off';
    if (value > 0 && value < 1) return value >= 0.75 ? 'High' : 'Low';
    return v2VibratorModes[Math.min(v2VibratorModes.length - 1, Math.round(value))];
  }
  return 'Off';
}

function localized(value: unknown): string | Record<string, string> {
  if (typeof value === 'string') return value;
  const entries = v2Locales.flatMap(key => {
    const text = (value as Record<string, unknown> | undefined)?.[key];
    return typeof text === 'string' ? [[key, text]] : [];
  });
  return entries.length ? Object.fromEntries(entries) : '';
}

// AreaCylinder & AreaCuboid check a strict floor boundary (player.y >= area.y) with zero downward tolerance.
// Even a 1 cm terrain mismatch or slope makes Inside() permanently false while standing inside the visible ring.
// Add a 0.5 m downward floor buffer without sinking the visible 0.35 m RingEffect/SquareEffect into the ground.
export const V2_AREA_FLOOR_TOLERANCE_M = 0.5;
const roundCoord = (value: number) => Math.round(value * 10000) / 10000;

function makeArea(area: Exclude<AreaDef, { type: 'stage' }>) {
  const args = area.type === 'cuboid'
    ? ['x1', 'y1', 'z1', 'x2', 'y2', 'z2', 'w', 'h'].map(key => key + '=' + number(area[key])).join(', ')
    : xyz(area) + ', r=' + area.r + (area.type === 'cylinder' ? ', h=' + area.h : '');
  return 'CreateArea(type=' + quote(area.type) + ', stage=' + quote(area.stage) + ', ' + args +
    ', outline=' + !area.outlineHidden + ', compass=' + !area.compassHidden + ')';
}

function makeZoneAreas(area: Exclude<AreaDef, { type: 'stage' }>): string[] {
  if (area.type === 'sphere') return [makeArea(area)];
  const pad = V2_AREA_FLOOR_TOLERANCE_M;
  const buffered: Exclude<AreaDef, { type: 'stage' }> = area.type === 'cylinder'
    ? { ...area, y: roundCoord(area.y - pad), h: roundCoord(Math.max(0, area.h) + pad), outlineHidden: true, compassHidden: true }
    : {
      ...area,
      y1: roundCoord(area.y1 - pad),
      y2: roundCoord(area.y2 - pad),
      h: roundCoord(Math.max(0, area.h) + pad),
      outlineHidden: true,
      compassHidden: true,
    };
  if (area.outlineHidden && area.compassHidden) return [makeArea(buffered)];
  return [makeArea(area), makeArea(buffered)];
}

export const v2HandcuffTypes = ['Handcuff', 'KeyHandcuff', 'TimerHandcuff'] as const;

export function normalizeV2HandcuffType(value: unknown) {
  if (value === 'HundcuffTimer') return 'TimerHandcuff';
  return v2HandcuffTypes.find(type => type === value) ?? 'Handcuff';
}

export function isV2HandcuffDuration(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

export function compileV2Project(project: Project, options: V2ExportOptions = {}) {
  const extensions = getV2Extensions(project);
  if (!extensions) throw new Error('V2 工程设置无效，请检查语言键、变量和编译选项。');
  const settings = { ...extensions.compilerOptions, ...options };
  const { prefix, npcCatalog } = extensions;
  const meta = extensions.meta;
  const artifacts: ExportArtifact[] = [{
    fileName: 'meta.json',
    content: JSON.stringify({
      title: localized(meta.title), description: localized(meta.description), defaultactive: meta.defaultActive,
      settings: meta.settings.map(setting => ({
        name: setting.type === 'Label' ? setting.name : setting.name ?? ('setting_' + (name(setting.id) || 'value')),
        title: localized(setting.title), type: setting.type === 'Int' ? 'Integer' : setting.type,
        default: setting.defaultValue ?? undefined, minvalue: setting.minValue ?? undefined, maxvalue: setting.maxValue ?? undefined,
      })),
    }, null, 2) + '\n',
  }];
  const tracks = project.tracks.filter(track => track.enabled || options.includeDisabled);
  const nodeSources = new Map<string, { trackId: string; uid: string }>();
  const labels = new Map<CheckpointNode, string>();
  const byId = new Map<string, string>();
  tracks.forEach((track, ti) => track.checkpoints.forEach((node, ni) => {
    const id = prefix + '_t' + (ti + 1) + '_n' + (ni + 1) + '_' + (name(node.id || node.uid).slice(0, 42) || 'step');
    labels.set(node, id);
    nodeSources.set(id, { trackId: track.id, uid: node.uid });
    if (node.id) byId.set(node.id, id);
  }));
  const declarations = ['# Generated by SFM Mission Studio', ''];
  const coords: string[] = ['# Shared area definitions'];
  const finish = prefix + '_finish';
  const boot = prefix + '_boot';
  const panel = 'missionPanel';
  const subtitles = prefix + '_text';
  const debug = (message: string) => settings.enableDebugLog ? [call('Log', quote('[' + prefix + '-DEBUG] ' + message))] : [];
  const prompt = (message?: string) => message
    ? [call(panel + '.SetText', quote(message)), call(panel + '.SetVisible', 'true')]
    : [call(panel + '.SetVisible', 'false')];
  const hideGauge = call(panel + '.SetGaugeVisible', 'false');
  const gauge = (value: string) => call(panel + '.SetGaugeProgress', value);
  const condition = (id: string, value?: string) => {
    if (!value?.trim()) return 'true';
    declarations.push(id + ' = ' + call('CreateCondition', quote(normalizeV2ConditionExpression(value))));
    return id + '.Check()';
  };
  const variables = new Map(extensions.variables.map(variable => [variable.id, {
    ...variable, ref: variable.scope === 'save' ? '_save.' + prefix + '_' + variable.name : variable.name,
  }]));
  for (const variable of variables.values()) {
    const initial = variable.ref + ' = ' + literal(variable.defaultValue);
    declarations.push(...(variable.scope === 'save' ? branch(variable.ref + ' == null', [initial]) : [initial]));
  }
  const npcVars = new Map<string, string>();
  for (const node of labels.keys()) {
    const config = getV2NodeConfig(node);
    if (config?.nodeType === 'npc') npcVars.set(config.npcVar, prefix + '_npc_' + config.npcVar);
  }
  declarations.push(...[...npcVars.values()].map(npc => npc + ' = null'));
  declarations.push(subtitles + ' = CreateText()');
  const presets = getOutfitPresets(project.outfitPresets ?? []);
  function actions(items: V2ActionItem[] = []): string[] {
    return items.flatMap(item => {
      const p = item.params ?? {};
      const value = (key: string) => quote(typeof p[key] === 'string' ? p[key] : '');
      const parts = (fn: string, values: unknown) => {
        const strings = Array.isArray(values) ? values.filter((entry): entry is string => typeof entry === 'string') : [];
        return strings.length ? [...list('actionItems', strings.map(entry => quote(entry))), call(fn, 'actionItems')] : [];
      };
      switch (item.type) {
        case 'setCoatState': return [call('SetCoatState', value('state'))];
        case 'equipOutfitPreset': {
          const preset = presets.find(candidate => candidate.id === item.presetId);
          return preset ? [...(preset.unequipAllFirst ? ['UnequipAllCosplay()'] : []), ...parts('EquipCosplay', preset.parts)] : [];
        }
        case 'equipCosplay': return parts('EquipCosplay', p.parts);
        case 'unequipCosplay': return parts('UnequipCosplay', p.parts);
        case 'unequipAllCosplay': return ['UnequipAllCosplay()'];
        case 'equipAdultToy': return parts('EquipAdultToy', p.toys);
        case 'unequipAdultToy': return parts('UnequipAdultToy', p.toys);
        case 'setVibrator': return [call('SetVibrator', quote(normalizeV2VibratorMode(p.level ?? p.power)))];
        case 'setHandcuffs': {
          if (!p.locked) return ['UnlockHandcuffs()'];
          const type = normalizeV2HandcuffType(p.handcuffstype ?? p.handcuffType ?? p.type);
          const args = ['handcuffstype=' + quote(type)];
          if ((p.attachtoobject ?? p.attachToObject) === true) args.push('attachtoobject=true');
          const duration = p.duration ?? p.durationSec;
          if (type === 'TimerHandcuff' && isV2HandcuffDuration(duration)) args.push('duration=' + duration);
          return [call('LockHandcuffs', ...args)];
        }
        case 'addRp': return [call('AddCurrentRP', literal(p.amount))];
        case 'playSound': return [call('PlaySoundEffect', value('sound'), 'volume=' + number(p.volume, 1))];
        case 'setPlayerAction': return [call('SetAction', value('action'))];
        case 'setCanGameOver': return [call('CanGameOver', String(p.enabled === true))];
        case 'setSkipStrangeness': return ['npcIndex = 0', 'while npcIndex < _state.NPCs.Count()', ...indent([
          'currentNpc = CreateNPC(_state.NPCs[npcIndex].ID)',
          ...branch('currentNpc != null', branch('currentNpc.IsAlive()',
            [call('currentNpc.SkipStrangeness', String(p.enabled === true))])),
          'npcIndex = npcIndex + 1',
        ])];
        case 'setStageDaytime': return [call('SetStage', 'daytime=' + (p.daytime === true))];
        case 'setVariable': {
          const variable = variables.get(String(p.variableId));
          return variable ? [variable.ref + ' = ' + literal(p.value ?? variable.defaultValue)] : [];
        }
        case 'dropItem': {
          if (p.item === 'Water') return [];
          const { rx, ry, rz, rw } = yawToUnityQuaternion(number(p.yaw));
          return [call('DropItem', 'itemtype=' + value('item'), 'stage=' + value('stage'),
            xyz({ x: number(p.x), y: number(p.y), z: number(p.z) }), 'rx=' + rx, 'ry=' + ry, 'rz=' + rz, 'rw=' + rw)];
        }
        case 'collectItem': return [call('CollectItem', 'itemtype=' + value('item'))];
      }
    });
  }

  function compileNode(node: CheckpointNode, index: number, track: MissionTrack): string[] {
    const id = labels.get(node)!;
    const arm = id + '_arm';
    const tick = id + '_tick';
    const next = node.nextCheckpoint;
    const target = (key?: string | null) => (key && byId.get(key) || finish) + '_arm';
    const stop = [goto(finish + '_arm')];
    const advance = (() => {
      if (!next || next.selectorType === 'NextIndex') return [goto((labels.get(track.checkpoints[index + 1]) ?? finish) + '_arm')];
      if (next.selectorType === 'RandomId' && next.ids?.length) {
        return [...list('destinations', next.ids.map(key => quote(target(key)))), 'thread.Goto(destinations[RandomInt(destinations.Count())], thread=thread, missionPanel=missionPanel)'];
      }
      return [goto(target(next.id))];
    })();
    const choose = (choices: { nextCheckpointId?: string | null }[], before: (i: number) => string[] = () => []) =>
      choices.flatMap((choice, i) => [(i ? 'elseif ' : 'if ') + 'selected == ' + i,
        ...indent([...before(i), ...(choice.nextCheckpointId ? [goto(target(choice.nextCheckpointId))] : advance)])]);
    const output: string[] = [];
    const emit = (tag: string, lines: string[]) => output.push(...label(tag, lines));
    const enter = (lines: string[]) => emit(arm, [...debug(id), hideGauge, ...lines]);
    const timer = (tag: string, seconds: number, then: string[]) => {
      if (seconds <= 0) return then;
      emit(tag, ['elapsed = elapsed + _timediff', ...branch('elapsed >= ' + seconds, then)]);
      return [listen(tag, 'elapsed=0')];
    };
    const zone = project.spatialCatalog.zones.find(candidate => candidate.id === node.zoneId);
    const areaHelper = (zoneId: string, suffix: string, listVar = 'areas', regionVar = 'region') => {
      const areas = project.spatialCatalog.zones.find(candidate => candidate.id === zoneId)?.areas ?? [];
      const tag = id + suffix;
      const spatial = areas.filter((area): area is Exclude<AreaDef, { type: 'stage' }> => area.type !== 'stage');
      const stages = areas.filter(area => area.type === 'stage');
      if (spatial.length) {
        // Record coordinate reference in coords.code; instantiate Area/Zone inline in _arm
        // because CallFunction destroys _result ProgramObjects when the callee scope exits.
        coords.push('', '# ' + tag + ' (' + zoneId + '): ' + spatial.length + ' area(s)');
      }
      return {
        init: spatial.length ? [...list(listVar, spatial.flatMap(makeZoneAreas)), regionVar + ' = CreateZone(' + listVar + ')'] : [],
        param: spatial.length ? [regionVar + '=' + regionVar] : [],
        inside: [...(spatial.length ? [regionVar + '.Inside()'] : []),
          ...stages.map(area => '_state.Position.stage == ' + quote(area.stage))].join(' || ') || 'false',
      };
    };

    const config = getV2NodeConfig(node);
    if (!config) {
      enter(advance);
      return output;
    }
    switch (config.nodeType) {
      case 'actionStep': enter([...actions(config.actions), ...timer(tick, config.delayAfterSec ?? 0, advance)]); break;
      case 'rawCode': {
        const source = config.code.replace(/\r\n?/g, '\n').split('\n');
        const first = source.find(line => line.trim() && !line.trimStart().startsWith('#')) ?? '';
        const base = first.match(/^\t*/)?.[0] ?? '';
        enter([...source.map(line => line.startsWith(base) ? line.slice(base.length) : line),
          ...(config.autoContinue ? advance : [])]);
        break;
      }
      case 'subtitle': {
        const screen = config.blackscreen;
        enter([
          call(subtitles + '.SetFrontLayer', String(Boolean(screen?.enabled))),
          ...(screen?.enabled ? [call('ShowBlackscreen', 'color=' + color(screen.color), 'fadein=' + screen.fadeInSec,
            'duration=' + screen.durationSec, 'fadeout=' + screen.fadeOutSec)] : []),
          ...config.lines.map(line => call(subtitles + '.Add', 'text=' + quote((line.speaker ? line.speaker + '：' : '') + line.text),
            'delay=' + line.delaySec, 'duration=' + line.durationSec, ...(line.color ? ['facecolor=' + color(line.color)] : []))),
          ...timer(tick, config.waitForCompletion ? Math.max(computeSubtitleTotalDurationSec(config),
            screen?.enabled ? screen.fadeInSec + screen.durationSec + screen.fadeOutSec : 0) : 0, advance),
        ]);
        break;
      }
      case 'chat': {
        const chat = id + '_chat';
        const queueHandle = chat + '_queue';
        if (!config.blocking && config.messages.length) declarations.splice(2, 0, queueHandle + ' = null');
        declarations.push(chat + ' = ' + call('CreateMessengerChat', quote(config.contactName)));
        const add = (message: typeof config.messages[number]) => call(chat + '.Add', quote(message.text),
          quote(message.sender === 'player' ? 'Right' : 'Left'), 'silent=' + (message.sender !== 'npc'));
        const ready = id + '_ready_arm';
        const messageArm = (i: number) => id + '_message_' + i + '_arm';
        const blocking = config.blocking;
        enter([...prompt(config.panelPrompt), call(chat + '.Clear'),
          ...(blocking ? [goto(config.messages.length ? messageArm(0) : ready)] : [
            ...(config.messages.length ? [queueHandle + ' = ' + call('CreateThread', quote(id + '_chat_boot'), 'queueThread=null')] : []),
            ...advance,
          ])]);
        if (blocking) {
          config.messages.forEach((message, i) => {
            const send = id + '_send_' + i + '_arm';
            emit(messageArm(i), timer(id + '_message_' + i + '_tick', message.delaySec, [goto(send)]));
            emit(send, [add(message), goto(i + 1 < config.messages.length ? messageArm(i + 1) : ready)]);
          });
        } else if (config.messages.length) {
          const sendBoot = id + '_chat_boot';
          const sendGoto = (tag: string) => call('queueThread.Goto', quote(tag), 'queueThread=queueThread');
          emit(sendBoot, ['queueThread = _this', sendGoto(messageArm(0))]);
          config.messages.forEach((message, i) => {
            const then = [add(message), ...(i + 1 < config.messages.length
              ? [sendGoto(messageArm(i + 1))] : [])];
            emit(messageArm(i), timer(id + '_message_' + i + '_tick', message.delaySec,
              message.delaySec > 0 ? [sendGoto(id + '_send_' + i + '_arm')] : then));
            if (message.delaySec > 0) emit(id + '_send_' + i + '_arm', then);
          });
        }
        if (blocking && config.choices.length) {
          emit(ready, [...list('buttons', config.choices.map(choice => quote(choice.buttonText))),
            call(chat + '.SetButtons', 'buttons'), listen(tick)]);
          emit(tick, [ 'selected = ' + call(chat + '.Clicked'),
            ...branch('selected != null', [call(chat + '.SetButtons'), ...debug('chat choice'),
              ...choose(config.choices, i => config.choices[i].replyText
                ? [call(chat + '.Add', quote(config.choices[i].replyText), '"Right"', 'silent=true')] : [])])]);
        } else if (blocking) emit(ready, advance);
        break;
      }
      case 'interact': {
        const choices = config.options ?? [];
        const required = condition(id + '_condition', config.requireCondition);
        enter([...prompt(config.travelPrompt),
          ...(choices.length ? list('buttons', choices.map(choice => quote(choice.label))) : []),
          'interaction = ' + call('CreateInteractArea', 'stage=' + quote(config.point.stage), xyz(config.point),
            'r=' + config.radius, 'text=' + quote(config.promptText), ...(choices.length ? ['options=buttons'] : [])),
          ...(!config.hideOutline || !config.hideCompass ? [
            'marker = ' + makeArea({ ...config.point, type: 'sphere', r: config.radius,
              outlineHidden: config.hideOutline, compassHidden: config.hideCompass }),
          ] : []),
          ...branch('interaction == null', stop, [listen(tick, 'interaction=interaction')]),
        ]);
        emit(tick, ['selected = interaction.Check()', ...branch(choices.length ? 'selected != null' : 'selected',
          branch(required, [...actions(config.onInteractActions), ...(choices.length ? choose(choices) : advance)]))]);
        break;
      }
      case 'objective': {
        const area = areaHelper(node.zoneId, '_area');
        const required = condition(id + '_condition', config.condition);
        const travel = condition(id + '_travel', config.travelCondition);
        const arrival = '(' + area.inside + ') && ' + required;
        const duration = config.durationSec ?? 0;
        const done = [...actions(config.onCompleteActions), ...(config.rp ? [call('AddCurrentRP', String(config.rp))] : []), ...advance];
        const returning = config.violateBehavior === 'returnStart'
          ? areaHelper(config.returnZoneId || node.zoneId, '_return_area', 'returnAreas', 'returnRegion') : undefined;
        const travelPrompt = config.hidePanel ? [] : prompt(config.travelPrompt);
        const failure = [...(config.hidePanel ? [] : prompt(config.failPrompt ?? config.travelPrompt)),
          ...actions(config.onViolateActions), ...(config.violateBehavior && config.violateBehavior !== 'pause' ? ['elapsed = 0'] : []),
          ...(returning ? ['awaitingReturn = true'] : [])];
        const watch = [
          ...(config.showGauge ? [gauge('0')] : []),
          listen(tick, 'elapsed=0', 'wasMet=false', 'wasViolated=false', 'awaitingReturn=false',
            ...area.param, ...(returning?.param ?? [])),
        ];
        const watchReturn = returning?.init.length ? branch('returnRegion == null', stop, watch) : watch;
        enter([...travelPrompt, ...area.init, ...(returning?.init ?? []),
          ...(area.init.length ? branch('region == null', stop, watchReturn) : watchReturn)]);
        const run = branch(arrival,
          [...(config.hidePanel ? [] : prompt(config.arrivalPrompt)), ...branch('!wasMet', [...actions(config.onMetActions), 'wasMet = true']),
            'wasViolated = false', 'elapsed = elapsed + _timediff',
            ...(config.showGauge && duration > 0 ? [call(panel + '.SetGaugeVisible', 'true'), gauge('elapsed / ' + duration)] : []),
            ...branch('elapsed >= ' + duration, done)],
          ['wasMet = false', ...branch('elapsed > 0 || !(' + travel + ')',
            branch('!wasViolated', [...failure, 'wasViolated = true']),
            ['wasViolated = false', ...travelPrompt, ...(config.showGauge ? [hideGauge] : [])])]);
        emit(tick, returning ? branch('awaitingReturn',
          branch(returning.inside, ['awaitingReturn = false']), run) : run);
        break;
      }
      case 'orgasmEdge': {
        const area = config.requireInsideZone ? areaHelper(node.zoneId, '_area') : undefined;
        enter([...prompt(config.panelPrompt), ...(area?.init ?? []),
          ...(config.showGauge ? [call(panel + '.SetGaugeVisible', 'true'), gauge('0')] : []),
          ...(area?.init.length ? branch('region == null', stop,
            [listen(tick, 'wasOrgasm=_state.Orgasm', 'count=0', ...area.param)]) :
            [listen(tick, 'wasOrgasm=_state.Orgasm', 'count=0')])]);
        const each = ['count = count + 1', ...debug('orgasm edge'),
          ...actions(config.onEachOrgasmActions), ...(config.rpPerOrgasm ? [call('AddCurrentRP', String(config.rpPerOrgasm))] : []),
          ...(config.showGauge ? [gauge('count / ' + config.targetCount)] : []),
          ...branch('count >= ' + config.targetCount, [...actions(config.onCompleteActions), ...advance])];
        emit(tick, ['rising = _state.Orgasm && !wasOrgasm', 'wasOrgasm = _state.Orgasm',
          ...branch('rising', area ? branch(area.inside, each, debug('orgasm outside zone')) : each)]);
        break;
      }
      case 'stageWarp': {
        const point = config.destination;
        const land = id + '_land_arm';
        const lock = id + '_lock_tick';
        const locate = call('SetPlayerPosition', 'position=' + vector(point), 'rotation=' + rotation(point.yaw));
        const stageCheck = '_state.Position.stage == ' + quote(point.stage) +
          (config.daytime == null ? '' : ' && _state.DayTime == ' + config.daytime);
        const needStage = '_state.Position.stage != ' + quote(point.stage) +
          (config.daytime == null ? '' : ' || _state.DayTime != ' + config.daytime);
        enter([...prompt(config.panelPrompt), 'savedGameOver = CanGameOver()', 'CanGameOver(false)',
          ...(config.useBlackscreen ? ['ShowBlackscreen(fadein=0.2, duration=0.5, fadeout=0.3)'] : []),
          ...branch(needStage, [call('SetStage', quote(point.stage),
            ...(config.daytime == null ? [] : ['daytime=' + config.daytime]))]), listen(tick)]);
        emit(tick, branch(stageCheck, [...debug('stage confirmed'), call('thread.Goto', quote(land), 'thread=thread', 'missionPanel=missionPanel', 'savedGameOver=savedGameOver')]));
        emit(land, [locate, listen(lock, 'elapsed=0')]);
        emit(lock, branch(stageCheck, [locate, 'elapsed = elapsed + _timediff',
          ...branch('elapsed >= ' + config.lockDurationSec, ['CanGameOver(savedGameOver)', ...advance])],
          ['CanGameOver(savedGameOver)', goto(arm)]));
        break;
      }
      case 'npc': {
        const npc = npcVars.get(config.npcVar)!;
        const template = npcCatalog.find(candidate => candidate.id === config.templateId);
        const point = config.spawnPoint;
        const start = id + '_spawn_arm';
        const route = (i: number) => id + '_waypoint_' + i + '_arm';
        const waypoints = config.waypoints ?? [];
        const first = waypoints.length ? [goto(route(0))] : advance;
        const abort = [...debug('npc unavailable'), goto(finish + '_arm')];
        const ifAlive = (then: string[], absent: string[]) =>
          absent.length ? branch(npc + ' == null', absent, branch(npc + '.IsAlive()', then, absent)) :
            branch(npc + ' != null', branch(npc + '.IsAlive()', then));
        enter([...prompt(config.panelPrompt), ...(config.operation === 'spawn'
          ? [goto(start)]
          : config.operation === 'move' ? first : ifAlive(config.operation === 'action'
            ? [call(npc + '.PlayAction', quote(config.actionName || 'NoAction')), ...advance]
            : [call(npc + '.ClearWaypoints'), call(npc + '.Stopped', 'false'),
              'npcPosition = ' + call(npc + '.GetPosition'),
              ...branch('npcPosition != null', [call(npc + '.AddWaypoint', 'npcPosition', 'last=true')]), ...advance],
            config.operation === 'action' ? abort : advance))]);
        if (config.operation === 'spawn') {
          if (!point) emit(start, abort);
          else {
            const spawnTick = id + '_spawn_tick';
            const create = id + '_create_arm';
            const delay = id + '_spawn_delay_arm';
            const sameStage = '_state.Position.stage == ' + quote(point.stage);
            emit(start, [listen(spawnTick)]);
            emit(spawnTick, branch(sameStage, [goto(delay)]));
            emit(delay, timer(tick, config.spawnDelaySec ?? 0, [goto(create)]));
            emit(create, branch(sameStage, [npc + ' = ' + call('CreateNPC', quote(template?.avatarType ?? 'NewFemale'),
              'position=' + vector(point), 'rotation=' + rotation(point.yaw), 'body=' + (template?.body ?? 0),
              'hair=' + (template?.hair ?? 0), 'face=' + (template?.face ?? 0), 'size=' + (template?.size ?? 1)),
              ...ifAlive([...debug('npc spawned'), call(npc + '.SkipStrangeness', String(template?.skipStrangeness ?? false)),
                ...(['glasses', 'headset', 'smartphone'] as const).flatMap(key => template?.[key] == null ? [] :
                  [call(npc + '.' + key[0].toUpperCase() + key.slice(1), String(template[key]))]), ...first], abort)], [goto(start)]));
          }
        }
        if (config.operation !== 'spawn' && config.operation !== 'move') break;
        waypoints.forEach((point, i) => {
          const watch = id + '_waypoint_' + i + '_tick';
          const arrival = id + '_arrival_' + i + '_arm';
          const offset = point.compensationOffsetM ?? 0;
          const prior = waypoints[i - 1] ?? config.spawnPoint;
          const heading = prior && prior.stage === point.stage && (prior.x !== point.x || prior.z !== point.z)
            ? Math.atan2(point.x - prior.x, point.z - prior.z) : (point.yaw ?? 0) * Math.PI / 180;
          const goal = vector({ ...point, x: point.x + offset * Math.sin(heading), z: point.z + offset * Math.cos(heading) });
          const onward = i + 1 < waypoints.length ? [goto(route(i + 1))] : advance;
          const distance = config.followDistanceM ?? 3;
          const stage = '_state.Position.stage == ' + quote(point.stage);
          emit(route(i), [listen(watch, 'assigned=false', 'paused=false')]);
          emit(watch, branch(stage, ifAlive(
            branch('!assigned', [call(npc + '.ClearWaypoints'), call(npc + '.AddWaypoint', goal, rotation(point.yaw ?? 0)),
              call(npc + '.Stopped', 'false'), 'assigned = true'],
            ['npcPosition = ' + call(npc + '.GetPosition'), ...branch('npcPosition != null', [
              ...(config.waitForPlayer ? [
                'distance = Vector3Distance(npcPosition, Vector(_state.Position.x, _state.Position.y, _state.Position.z))',
                ...branch('distance > ' + distance + ' && !paused', [call(npc + '.Stopped', 'true'), 'paused = true'],
                  branch('distance < ' + distance * 0.8 + ' && paused', [call(npc + '.Stopped', 'false'), 'paused = false'])),
              ] : []),
              ...branch('Vector3Distance(npcPosition, ' + vector(point) + ') <= ' + (config.arrivalRadiusM ?? 1) +
                (config.waitForPlayer ? ' && !paused' : ''), [
                ...(config.stopAtEnd && i === waypoints.length - 1 ? [call(npc + '.Stopped', 'true')] : []), goto(arrival),
              ]),
            ], abort)]), abort)));
          const arriveActions = [
            ...(config.stopAtEnd && i === waypoints.length - 1 ? [call(npc + '.Stopped', 'true')] : []),
            ...(point.actionOnArrive ? [call(npc + '.PlayAction', quote(point.actionOnArrive))] : []),
          ];
          emit(arrival, [...debug('npc arrived'), ...(arriveActions.length ? ifAlive(arriveActions, []) : []),
            ...timer(id + '_arrival_' + i + '_tick', point.waitSec ?? 0, onward)]);
        });
        break;
      }
    }
    return output;
  }

  const used = new Set(['main.code', 'coords.code']);
  const trackFiles = tracks.map((track, i) => {
    const stem = 'track_' + (name(track.fileName.replace(/\.[^.]*$/, '')).slice(0, 65) || (i + 1));
    let fileName = stem + '.code';
    for (let suffix = 2; used.has(fileName); suffix++) fileName = stem + '_' + suffix + '.code';
    used.add(fileName);
    return { fileName, lines: ['# Mission track', ...track.checkpoints.flatMap((node, index) => compileNode(node, index, track))] };
  });

  const active = tracks.filter(track => track.checkpoints.length);
  const panelName = (index: number) => prefix + '_panel_' + (index + 1);
  const trackBoot = (index: number) => boot + '_track_' + (index + 1);
  const threadHandle = (index: number) => prefix + '_thread_' + (index + 1);
  const begin = (index: number) => {
    const first = active[index]?.checkpoints[0];
    return goto((first ? labels.get(first)! : finish) + '_arm');
  };
  const extraThreads = active.slice(1).flatMap((_, index) =>
    label(trackBoot(index + 1), ['thread = _this', begin(index + 1)]));
  const threadCount = active.length || 1;
  for (let index = 0; index < threadCount; index++) {
    declarations.splice(2, 0, threadHandle(index) + ' = null');
    declarations.push(panelName(index) + ' = CreateMissionPanel()');
  }
  const core = [
    ...declarations,
    threadHandle(0) + ' = ' + call('CreateThread', quote(boot), 'thread=null', 'missionPanel=' + panelName(0)),
    ...label(boot, ['thread = _this', ...debug('boot'), ...active.slice(1).map((_, index) =>
      threadHandle(index + 1) + ' = ' + call('CreateThread', quote(trackBoot(index + 1)), 'thread=null', 'missionPanel=' + panelName(index + 1))), begin(0)]),
    ...extraThreads,
    ...label(finish + '_arm', [...debug('finish'), hideGauge, ...prompt(),
      ...(settings.autoRestoreGameOver ? ['CanGameOver(true)'] : [])]),
  ];
  const content = (lines: string[]) => lines.join('\n') + '\n';
  if (settings.splitFiles !== false) {
    artifacts.push({ fileName: 'main.code', content: content(core) }, { fileName: 'coords.code', content: content(coords) },
      ...trackFiles.map(file => ({ fileName: file.fileName, content: content(file.lines) })));
  } else {
    artifacts.push({ fileName: 'main.code', content: content([...core, ...coords, ...trackFiles.flatMap(file => file.lines)]) });
  }
  return { artifacts, nodeSources };
}

export function exportV2Project(project: Project, options?: V2ExportOptions): ExportArtifact[] {
  return compileV2Project(project, options).artifacts;
}

export const v2CodeBackend: IMissionBackend = { mode: 'v2', exportProject: exportV2Project };
