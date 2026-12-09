import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Project } from './contracts';
import { summarizeValidation, validateMissionProject } from './mission-validator';
import { validateV2Artifacts } from './v2-validator';

const fixture = (): Project => JSON.parse(readFileSync(new URL('../../../../tests/fixtures/sample_v2_project.sfmproj.json', import.meta.url), 'utf8'));

describe('V2 diagnostics', () => {
  it('routes the locked golden project to V2 rules without errors', () => {
    expect(summarizeValidation(validateMissionProject(fixture())).errors).toBe(0);
  });

  it('locates branch and escape-hatch errors on the corresponding node', () => {
    const project = fixture();
    const [chat] = project.tracks[0].checkpoints;
    (chat.v2!.choices as { nextCheckpointId: string }[])[0].nextCheckpointId = 'missing';
    const raw = project.tracks[0].checkpoints.at(-1)!;
    raw.v2!.code = 'DropItem(itemtype="Water")\nif actor != null && actor.Ready()\n\tLog("bad")';
    const errors = validateMissionProject(project).filter(issue => issue.severity === 'error');
    expect(errors).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'DEAD_CHECKPOINT_LINK', target: { kind: 'checkpoint', uid: chat.uid, trackId: 'track_main' } }),
      expect.objectContaining({ message: expect.stringContaining('Water'),
        target: { kind: 'checkpoint', uid: raw.uid, trackId: 'track_main' } }),
      expect.objectContaining({ message: expect.stringContaining('空值判断') }),
    ]));
  });

  it('checks direct entries and references across all compiled files', () => {
    const errors = validateV2Artifacts([
      { fileName: 'meta.json', content: '{"settings":[{"title":{"zh-CN":"非法键"}}]}' },
      { fileName: 'main.code', content: 'CreateThread("boot")\nboot:\n\tthread = _this\n\tCreateListenerLocal("callback")' },
      { fileName: 'track_test.code', content: [
        'callback:', '\tCreateListenerLocal("unknown")', '\treturn 1', '\tSetPlayerPosition(1, 2, 3)',
        '\tCreateNPC("NewMale", rotation=Vector(0, 0, 0))', '\tSetCoatState("OpenB2")',
      ].join('\n') },
    ]);
    expect(errors).toHaveLength(7);
    expect(errors.every(issue => issue.severity === 'error')).toBe(true);
  });

  it('rejects illegal V2 string escapes and invalid/fractional SetVibrator arguments', () => {
    const errors = validateV2Artifacts([
      {
        fileName: 'track_escape.code',
        content: [
          'step:',
          '\tLog("bad\\tescape")',
          '\tSetVibrator(0.5)',
          '\tSetVibrator("Turbo")',
          '\t_result = CreateZone(areas)',
        ].join('\n'),
      },
    ]);
    expect(errors).toEqual(expect.arrayContaining([
      expect.objectContaining({ severity: 'error', message: expect.stringContaining('不支持的转义符') }),
      expect.objectContaining({ severity: 'error', message: expect.stringContaining('小数会被截断') }),
      expect.objectContaining({ severity: 'error', message: expect.stringContaining('Off/Low/High/Random') }),
      expect.objectContaining({ severity: 'error', message: expect.stringContaining('禁止通过脚本函数 _result 返回') }),
    ]));
  });

  it('warns when rawCode manually instantiates cylinder or cuboid areas without floor buffer', () => {
    const project = fixture();
    const raw = project.tracks[0].checkpoints.at(-1)!;
    raw.v2!.code = 'a = CreateArea(type="cylinder", stage="Park", x=68.07, y=50.05, z=37.49, r=2, h=3)';
    const warnings = validateMissionProject(project).filter(issue => issue.severity === 'warning');
    expect(warnings).toEqual(expect.arrayContaining([
      expect.objectContaining({ message: expect.stringContaining('底面无向下容差') }),
    ]));
  });

  it('rejects V1 legacy condition names and invalid tokens in CreateCondition while accepting valid V2 enums', () => {
    const errors = validateV2Artifacts([
      {
        fileName: 'main.code',
        content: [
          'c_bad_v1 = CreateCondition("[(FrontOpen1,Naked)]")',
          'c_bad_tok = CreateCondition("[BaseDetection >= 0.5, Exposed_Invalid, MissionCompleted_abc]")',
          'c_good = CreateCondition("[(CoatFrontOpen1,CoatDropped), Bukkake, Stamina >= 0.5, Exposed_Front, Action_Sex, SexMode, GameOver]")',
        ].join('\n'),
      },
    ]);
    expect(errors).toEqual(expect.arrayContaining([
      expect.objectContaining({ severity: 'error', message: expect.stringContaining('FrontOpen1') }),
      expect.objectContaining({ severity: 'error', message: expect.stringContaining('CoatDropped') }),
      expect.objectContaining({ severity: 'error', message: expect.stringContaining('BaseDetection') }),
      expect.objectContaining({ severity: 'error', message: expect.stringContaining('Exposed_Invalid'.slice(8)) }),
      expect.objectContaining({ severity: 'error', message: expect.stringContaining('MissionCompleted_abc') }),
    ]));
    expect(errors.some(issue => issue.location.includes('第 3 行'))).toBe(false);
  });

  it('warns when an npc spawn targets a non-official or Mod map stage', () => {
    const project = fixture();
    const npcNode = project.tracks[0].checkpoints.find(node => node.v2?.nodeType === 'npc' && node.v2.operation === 'spawn')!;
    npcNode.v2 = {
      ...npcNode.v2!,
      nodeType: 'npc',
      operation: 'spawn',
      spawnPoint: { stage: 'BarberShop', x: 10, y: 0, z: 10, yaw: 0 },
    };
    const warnings = validateMissionProject(project).filter(issue => issue.severity === 'warning');
    expect(warnings).toEqual(expect.arrayContaining([
      expect.objectContaining({ message: expect.stringContaining('Mod 地图') }),
    ]));
  });
});

it.each([
  ['KeyHandcuff', 3, []],
  ['TimerHandcuff', 1.5, []],
  ['HundcuffTimer', 2, ['warning']],
  ['Unknown', undefined, ['error']],
  ['TimerHandcuff', '3', ['error']],
  ['TimerHandcuff', 0, ['error']],
])('validates handcuff type %s and duration %s', (handcuffstype, duration, expected) => {
  const project = fixture();
  const node = project.tracks[0].checkpoints[0];
  node.v2 = { nodeType: 'actionStep', actions: [
    { id: 'cuffs', type: 'setHandcuffs', params: { locked: true, handcuffstype, duration } },
  ] };
  const issues = validateMissionProject(project).filter(issue =>
    /handcuffstype|TimerHandcuff|duration/.test(issue.message));
  expect(issues.map(issue => issue.severity)).toEqual(expected);
});

it('rejects legacy or invalid handcuff types in raw script and accepts canonical types', () => {
  const issues = validateV2Artifacts([{ fileName: 'test.code', content: [
    'step:',
    '\tLockHandcuffs(handcuffstype="Handcuff")',
    '\tLockHandcuffs(attachtoobject=true, handcuffstype="KeyHandcuff")',
    '\tLockHandcuffs(handcuffstype="TimerHandcuff", duration=3)',
    '\tLockHandcuffs(handcuffstype="HundcuffTimer")',
    '\tLockHandcuffs(handcuffstype="wrong")',
  ].join('\n') }]);
  expect(issues).toHaveLength(2);
  expect(issues.every(issue => issue.severity === 'error' && issue.message.includes('handcuffstype'))).toBe(true);
});
