import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Project } from './contracts';
import { getV2Extensions } from './v2-model';
import { exportV2Project, v2CodeBackend } from './v2-code-backend';

const fixture = (): Project => JSON.parse(readFileSync(new URL('../../../../tests/fixtures/sample_v2_project.sfmproj.json', import.meta.url), 'utf8'));

describe('V2 compiler', () => {
  it('emits the golden mission with documented metadata and safe state transitions', () => {
    const files = v2CodeBackend.exportProject(fixture());
    expect(files.map(file => file.fileName)).toEqual(['meta.json', 'main.code', 'coords.code', 'track_main_story.code']);
    expect(files.every(file => file.content.charCodeAt(0) !== 0xfeff)).toBe(true);
    const meta = JSON.parse(files[0].content);
    expect(meta).toMatchObject({ title: { Sc: expect.any(String) }, defaultactive: true,
      settings: [{ type: 'Label' }, { name: 'fast_mode', type: 'Boolean', default: false }] });
    expect(files[1].content).toMatch(/if _save\.\w+ == null\n\t_save\.\w+ = false/);
    expect(files[1].content).toMatch(/CreateThread\("gv2_boot", thread=null, missionPanel=gv2_panel_1\)\n\ngv2_boot:\n\tthread = _this/);
    expect(files[2].content).toContain('# Shared area definitions');
    const code = files[3].content;
    expect(code).toContain('region = CreateZone(areas)');
    expect(code).not.toContain('CallFunction(');
    expect(code).toMatch(/CreateNPC\("NewFemale", position=Vector\([^)]*\), rotation=Quaternion\(/);
    expect(code).toContain('.AddWaypoint(Vector(');
    expect(code).toContain('interaction.Check()');
    expect(code).toContain('.Clicked()');
    expect(code).toContain('_state.Orgasm && !wasOrgasm');
    expect(code).toMatch(/SetStage\("Park"[^)]*\)[\s\S]*if _state\.Position\.stage == "Park"[\s\S]*SetPlayerPosition\(position=Vector\(/);
    expect(code).not.toContain('MoveNPC(');
    expect(code).not.toContain('[gv2-DEBUG]');
  });

  it('combines everything in single-file mode and maps Integer settings', () => {
    const project = fixture();
    const settings = getV2Extensions(project)!.meta.settings;
    settings.push({ id: 'trials', type: 'Int', title: 'Trials', defaultValue: 2, minValue: 1, maxValue: 3 });
    const files = exportV2Project(project, { splitFiles: false, enableDebugLog: true, autoRestoreGameOver: false });
    expect(files.map(file => file.fileName)).toEqual(['meta.json', 'main.code']);
    expect(JSON.parse(files[0].content).settings.at(-1)).toEqual({
      name: 'setting_trials', type: 'Integer', title: 'Trials', default: 2, minvalue: 1, maxvalue: 3,
    });
    for (const event of ['boot', 'stage confirmed', 'npc spawned', 'npc arrived', 'chat choice', 'orgasm edge']) {
      expect(files[1].content).toContain('[gv2-DEBUG] ' + event);
    }
    expect(files[1].content).not.toContain('CanGameOver(true)');
  });

  it('starts each enabled track and gives a non-blocking chat a retained queue thread', () => {
    const project = fixture();
    const chat = project.tracks[0].checkpoints[0];
    chat.v2!.blocking = false;
    project.tracks.push({ ...project.tracks[0], id: 'parallel', fileName: 'parallel.code', checkpoints: [{
      uid: 'parallel-first', id: 'parallel-first', zoneId: '', position2d: { x: 0, y: 0 },
      v2: { nodeType: 'actionStep', actions: [] },
    }] });
    const code = exportV2Project(project, { splitFiles: false })[1].content;
    expect(code).toContain('gv2_thread_2 = CreateThread("gv2_boot_track_2"');
    expect(code).toContain('thread.Goto("gv2_t2_n1_parallel_first_arm"');
    expect(code).toContain('_chat_queue = CreateThread("gv2_t1_n1_v2_chat_intro_chat_boot"');
    expect(code).toContain('queueThread.Goto("gv2_t1_n1_v2_chat_intro_message_0_arm"');
  });

  it('normalizes confusing track filenames and separates collisions', () => {
    const project = fixture();
    project.tracks[0].fileName = '../Main.CODE';
    project.tracks.push({ ...project.tracks[0], id: 'second', fileName: 'MAIN.code', checkpoints: [] });
    project.tracks.push({ ...project.tracks[0], id: 'disabled', fileName: 'unpublished.code', enabled: false, checkpoints: [] });
    expect(exportV2Project(project).map(file => file.fileName)).toEqual([
      'meta.json', 'main.code', 'coords.code', 'track_main.code', 'track_main_2.code',
    ]);
  });

  it('fixes runtime mismatches for vibrator modes, subtitle layering/FIFO duration, same-stage daytime warp, and string escapes', () => {
    const project = fixture();
    const track = project.tracks[0];
    track.checkpoints = [
      {
        uid: 'cp_act', id: 'cp_act', zoneId: '', position2d: { x: 0, y: 0 },
        nextCheckpoint: { selectorType: 'NextIndex' },
        v2: {
          nodeType: 'actionStep',
          actions: [
            { id: 'v0', type: 'setVibrator', params: { power: 0 } },
            { id: 'v_legacy_low', type: 'setVibrator', params: { power: 0.5 } },
            { id: 'v_int_high', type: 'setVibrator', params: { power: 2 } },
            { id: 'v_str_rand', type: 'setVibrator', params: { power: 'Random' } },
          ],
        },
      },
      {
        uid: 'cp_sub_bs', id: 'cp_sub_bs', zoneId: '', position2d: { x: 100, y: 0 },
        nextCheckpoint: { selectorType: 'NextIndex' },
        v2: {
          nodeType: 'subtitle', waitForCompletion: true,
          blackscreen: { enabled: true, fadeInSec: 0.2, durationSec: 1.0, fadeOutSec: 0.2, color: '#000000' },
          lines: [
            { id: 'l1', text: '带制表符\t和"引号"\n与\\斜杠', delaySec: 0, durationSec: 2.0 },
            { id: 'l2', text: '第二句顺序播放', delaySec: 0.5, durationSec: 2.5 },
          ],
        },
      },
      {
        uid: 'cp_sub_plain', id: 'cp_sub_plain', zoneId: '', position2d: { x: 200, y: 0 },
        nextCheckpoint: { selectorType: 'NextIndex' },
        v2: {
          nodeType: 'subtitle', waitForCompletion: false,
          lines: [{ id: 'l3', text: '普通字幕', delaySec: 0, durationSec: 1.5 }],
        },
      },
      {
        uid: 'cp_warp', id: 'cp_warp', zoneId: '', position2d: { x: 300, y: 0 },
        nextCheckpoint: null,
        v2: {
          nodeType: 'stageWarp',
          destination: { stage: 'Park', x: 68, y: 50, z: 37, yaw: 0 },
          daytime: false, useBlackscreen: false, lockDurationSec: 0.5,
        },
      },
    ];
    const code = exportV2Project(project, { splitFiles: false })[1].content;
    // BUG-1: SetVibrator emits verified enum strings without float truncation
    expect(code).toContain('SetVibrator("Off")');
    expect(code).toContain('SetVibrator("Low")');
    expect(code).toContain('SetVibrator("High")');
    expect(code).toContain('SetVibrator("Random")');
    // BUG-2 & BUG-3: FIFO total duration (2.0 + 0.5 + 2.5 = 5) & SetFrontLayer toggle
    expect(code).toContain('gv2_text.SetFrontLayer(true)');
    expect(code).toContain('gv2_text.SetFrontLayer(false)');
    expect(code).toContain('if elapsed >= 5');
    // BUG-4: same-stage daytime warp checks _state.DayTime
    expect(code).toContain('if _state.Position.stage != "Park" || _state.DayTime != false');
    expect(code).toContain('if _state.Position.stage == "Park" && _state.DayTime == false');
    // BUG-5: no illegal \t escape emitted
    expect(code).not.toContain('\\t');
    expect(code).toContain('带制表符    和\\"引号\\"\\n与\\\\斜杠');
  });

  it('adds downward floor-tolerance buffer for cylinder and cuboid areas without sinking visible rings', () => {
    const project = fixture();
    project.spatialCatalog.zones.push(
      {
        id: 'z_cyl_vis',
        label: 'Visible Cylinder',
        areas: [{ type: 'cylinder', stage: 'Park', x: 68.07, y: 50.05, z: 37.49, r: 2.8, h: 3, outlineHidden: false, compassHidden: false }],
      },
      {
        id: 'z_cyl_hid',
        label: 'Hidden Cylinder',
        areas: [{ type: 'cylinder', stage: 'Park', x: 10, y: 20, z: 30, r: 2, h: 2, outlineHidden: true, compassHidden: true }],
      },
      {
        id: 'z_cub_vis',
        label: 'Visible Cuboid',
        areas: [{ type: 'cuboid', stage: 'Park', x1: 0, y1: 10, z1: 0, x2: 4, y2: 10, z2: 0, w: 2, h: 2.5, outlineHidden: false, compassHidden: false }],
      },
    );
    project.tracks[0].checkpoints = [
      {
        uid: 'c1', id: 'c1', zoneId: 'z_cyl_vis', position2d: { x: 0, y: 0 },
        nextCheckpoint: { selectorType: 'NextIndex' },
        v2: { nodeType: 'orgasmEdge', targetCount: 1, requireInsideZone: true, showGauge: true, panelPrompt: 'test' },
      },
      {
        uid: 'c2', id: 'c2', zoneId: 'z_cyl_hid', position2d: { x: 100, y: 0 },
        nextCheckpoint: { selectorType: 'NextIndex' },
        v2: { nodeType: 'objective', travelPrompt: 'go', arrivalPrompt: 'stay', durationSec: 1 },
      },
      {
        uid: 'c3', id: 'c3', zoneId: 'z_cub_vis', position2d: { x: 200, y: 0 },
        nextCheckpoint: null,
        v2: { nodeType: 'objective', travelPrompt: 'go', arrivalPrompt: 'stay', durationSec: 1 },
      },
    ];
    const code = exportV2Project(project, { splitFiles: false, enableDebugLog: true })[1].content;
    // Visible cylinder keeps original ring at y=50.05 and adds invisible downward buffer at y=49.55, h=3.5
    expect(code).toContain('CreateArea(type="cylinder", stage="Park", x=68.07, y=50.05, z=37.49, r=2.8, h=3, outline=true, compass=true)');
    expect(code).toContain('CreateArea(type="cylinder", stage="Park", x=68.07, y=49.55, z=37.49, r=2.8, h=3.5, outline=false, compass=false)');
    expect(code).toContain('[gv2-DEBUG] orgasm outside zone');
    // Hidden cylinder emits a single shifted area
    expect(code).toContain('CreateArea(type="cylinder", stage="Park", x=10, y=19.5, z=30, r=2, h=2.5, outline=false, compass=false)');
    expect(code).not.toContain('CreateArea(type="cylinder", stage="Park", x=10, y=20, z=30');
    // Visible cuboid keeps original box and adds invisible downward buffer
    expect(code).toContain('CreateArea(type="cuboid", stage="Park", x1=0, y1=10, z1=0, x2=4, y2=10, z2=0, w=2, h=2.5, outline=true, compass=true)');
    expect(code).toContain('CreateArea(type="cuboid", stage="Park", x1=0, y1=9.5, z1=0, x2=4, y2=9.5, z2=0, w=2, h=3, outline=false, compass=false)');
  });

  it('normalizes V1 condition aliases to V2 enums and advances null/omitted nextCheckpoint sequentially', () => {
    const project = fixture();
    project.spatialCatalog.zones.push({
      id: 'z_seq',
      label: 'Seq',
      areas: [{ type: 'sphere', stage: 'StationFront', x: -214.71, y: 0.28, z: -38.11, r: 1, outlineHidden: false, compassHidden: false }],
    });
    project.tracks[0].checkpoints = [
      {
        uid: 's1', id: 's1', zoneId: 'z_seq', position2d: { x: 0, y: 0 },
        nextCheckpoint: null,
        v2: {
          nodeType: 'objective',
          condition: '[(FrontOpen1,FrontOpen2,BackOpen), !FrontClosed, !BackClosed]',
          travelCondition: '[Naked, isDayTime, Ecstasy >= 0.5]',
          durationSec: 2,
        },
      },
      {
        uid: 's2', id: 's2', zoneId: 'z_seq', position2d: { x: 100, y: 0 },
        v2: { nodeType: 'objective', condition: 'Naked', durationSec: 1 },
      },
    ];
    const code = exportV2Project(project, { splitFiles: false })[1].content;
    // BUG-9: V1 coat aliases and case typos are normalized to V2 ConditionType enums
    expect(code).toContain('CreateCondition("[(CoatFrontOpen1,CoatFrontOpen2,CoatBackOpen), !CoatFrontClosed, !CoatBackClosed]")');
    expect(code).toContain('CreateCondition("[CoatDropped, IsDayTime, Ecstasy >= 0.5]")');
    expect(code).toContain('CreateCondition("CoatDropped")');
    // BUG-10: omitted/null nextCheckpoint advances sequentially to s2, and only the last node finishes
    expect(code).toMatch(/gv2_t1_n1_s1_tick:[\s\S]*if elapsed >= 2\n\t\t\tthread\.Goto\("gv2_t1_n2_s2_arm"/);
    expect(code).toMatch(/gv2_t1_n2_s2_tick:[\s\S]*if elapsed >= 1\n\t\t\tthread\.Goto\("gv2_finish_arm"/);
  });
});

it.each([
  [{ locked: true }, 'LockHandcuffs(handcuffstype="Handcuff")'],
  [{ locked: true, handcuffstype: 'KeyHandcuff', attachtoobject: true, duration: 3 },
    'LockHandcuffs(handcuffstype="KeyHandcuff", attachtoobject=true)'],
  [{ locked: true, handcuffType: 'HundcuffTimer', attachToObject: false, durationSec: 2.5 },
    'LockHandcuffs(handcuffstype="TimerHandcuff", duration=2.5)'],
  [{ locked: true, type: 'TimerHandcuff', duration: -1 },
    'LockHandcuffs(handcuffstype="TimerHandcuff")'],
  [{ locked: false, handcuffstype: 'TimerHandcuff' }, 'UnlockHandcuffs()'],
])('compiles handcuff params %j', (params, expected) => {
  const project = fixture();
  project.tracks[0].checkpoints[0].v2 = { nodeType: 'actionStep',
    actions: [{ id: 'cuffs', type: 'setHandcuffs', params }] };
  const code = exportV2Project(project).map(file => file.content).join('\n');
  expect(code.split('\n').map(line => line.trim())).toContain(expected);
});
