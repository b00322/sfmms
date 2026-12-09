import type { MissionAction, OutfitPresetDef } from './contracts';
import { dictionaries as d } from './dictionaries';

export const builtinOutfitPresets: OutfitPresetDef[] = d.cosplay.defaultPresets.map(
  ({ seriesId, ...preset }) => ({ ...preset, category: seriesId }),
);

export function getOutfitPresets(custom: OutfitPresetDef[]) {
  return [...builtinOutfitPresets, ...custom];
}

export function expandOutfitPresetToActions(preset: OutfitPresetDef, unequipAllFirst = preset.unequipAllFirst ?? false): MissionAction[] {
  const equip = { type: 'equipCosplay', params: { parts: [...preset.parts] }, presetId: preset.id };
  return unequipAllFirst ? [{ type: 'unequipAllCosplay', presetId: preset.id }, equip] : [equip];
}

type CosplaySearchFields = Pick<(typeof d.cosplay.parts)[number], 'id' | 'labelZh' | 'labelJa' | 'seriesId' | 'seriesLabelZh'>;

export function formatCosplayPartLabel(part: Pick<CosplaySearchFields, 'seriesLabelZh' | 'labelZh'>) {
  return `${part.seriesLabelZh} · ${part.labelZh}`;
}

export function matchesCosplaySearch(part: CosplaySearchFields, query: string) {
  const words = query.toLowerCase().trim().split(/\s+/);
  const text = [part.labelZh, part.labelJa, part.seriesLabelZh, part.seriesId, part.id].join(' ').toLowerCase();
  return words.every(word => text.includes(word));
}

export const actionOptions = {
  stage: d.stages.stages,
  selectorType: d.conditions.selectorTypes,
  dropItemType: d.items.dropItemTypes.filter(item => item.supportsDrop),
  cosplayPartList: d.cosplay.parts.map(({ id, labelZh, labelJa, seriesId, seriesLabelZh }) => ({
    id, labelJa, seriesId, seriesLabelZh, partLabelZh: labelZh, labelZh: formatCosplayPartLabel({ seriesLabelZh, labelZh }),
  })),
  adultToyList: d.items.adultToys,
  handcuffType: d.items.handcuffTypes,
  vibrationLevel: d.items.vibrationLevels,
  playerAction: d.actions.playerActions,
};

export function createDefaultAction(scriptType: string): MissionAction {
  const script = d.actions.v1Scripts.find(item => item.type === scriptType);
  if (!script) throw new Error('未知 V1 动作 ' + scriptType);
  const params: Record<string, unknown> = {};
  for (const { name, kind, required } of script.fields) {
    if (!required) continue;
    if (kind === 'number') params[name] = 0;
    else if (kind === 'boolean') params[name] = false;
    else if (kind === 'cosplayPartList' || kind === 'adultToyList') params[name] = [actionOptions[kind][0].id];
    else if (kind in actionOptions) params[name] = actionOptions[kind as keyof typeof actionOptions][0].id;
  }
  return Object.keys(params).length ? { type: scriptType, params } : { type: scriptType };
}


export function createCoatShortcutAction(kind: 'drop' | 'collect'): MissionAction {
  const action = createDefaultAction(kind === 'drop' ? 'dropItem' : 'collectItem');
  return { ...action, params: { ...action.params, itemtype: 'Coat' } };
}

export function partitionSelectedOptions<T extends { id: string }>(
  allOptions: readonly T[], filteredOptions: readonly T[], selectedIds: readonly string[], fallbackLabel?: (id: string) => T,
) {
  const ids = new Set(selectedIds);
  const byId = new Map(allOptions.map(option => [option.id, option]));
  const selectedOptions = [...ids].flatMap(id => {
    const option = byId.get(id) ?? fallbackLabel?.(id);
    return option ? [option] : [];
  });
  return { selectedOptions, unselectedOptions: filteredOptions.filter(option => !ids.has(option.id)) };
}
