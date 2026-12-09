import { describe, expect, it } from 'vitest';
import source from '../../../../shared/samples/vanilla_v2_sample.sfmproj.json';
import v1 from '../../../../shared/samples/vanilla_sample.sfmproj.json';
import { getV2NodeConfig } from '../shared/v2-model';
import { parseProjectJson } from '../shared/project-ir';
import { applyTexts, exportTexts } from './i18n';

describe('CLI 文案表', () => {
  it('导出两种工程并无损回填，包括筛选语言后的 V2 元数据', () => {
    for (const sample of [v1, source]) {
      const project = parseProjectJson(JSON.stringify(sample));
      const before = structuredClone(project);
      expect(applyTexts(project, exportTexts(project, ['Ko']))).toEqual([]);
      expect(project).toEqual(before);
    }
  });

  it('识别聊天、交互、字幕和任务提示，保护空间与流程数据', () => {
    const project = parseProjectJson(JSON.stringify(source));
    const interact = project.tracks.flatMap(track => track.checkpoints).map(getV2NodeConfig)
      .find(node => node?.nodeType === 'interact');
    if (interact?.nodeType !== 'interact') throw new Error('缺少交互节点。');
    interact.options = [{ id: 'test-option', label: '测试按钮', nextCheckpointId: null }];
    const entries = exportTexts(project).entries;
    for (const part of ['.chat.msg.', '.chat.choice.', '.option.', '.subtitle.', '.travelPrompt']) {
      expect(entries.some(row => row.key.includes(part)), part).toBe(true);
    }
    const before = structuredClone(project);
    const row = entries.find(row => row.key.includes('.chat.msg.'))!;
    expect(applyTexts(project, { entries: [{ ...row, context: '任意上下文', value: '译文' }] })).toEqual([
      { key: row.key, before: row.value, after: '译文' },
    ]);
    applyTexts(project, { entries: [row] });
    expect(project).toEqual(before);
  });

  it('拒绝无效键、重复键、非文案类型与语言', () => {
    const project = parseProjectJson(JSON.stringify(source));
    const row = { key: 'meta.name', value: project.meta.name };
    for (const entries of [[{ key: '__proto__', value: 'x' }], [row, row],
      [{ ...row, value: 4 }], [{ key: 'meta.title', value: { Fr: 'x' } }]]) {
      expect(() => applyTexts(project, { entries })).toThrow();
    }
    expect(() => exportTexts(project, ['Fr'])).toThrow();
  });
});
