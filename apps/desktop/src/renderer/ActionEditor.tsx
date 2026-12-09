import { actionOptionLabels, adjustOptionLabels, cosplaySeriesLabel, displayOptionId, optionMatches, outfitPresetLabel, spatialOptionLabel, v1ScriptFieldLabel, v1ScriptLabel } from './i18n/dictionaries';
import { useI18n } from './i18n';
import { moveActionIndices, removeSelectedActions, shiftSelectedActions } from '../shared/action-order';
import type { PointerEvent } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ConditionBlock, MissionAction, MissionTrack, ZoneDef } from '../shared/contracts';
import { dictionaries as d } from '../shared/dictionaries';
import { actionOptions, createCoatShortcutAction, createDefaultAction, expandOutfitPresetToActions, getOutfitPresets, matchesCosplaySearch, partitionSelectedOptions } from '../shared/outfit-presets';
import { DraftField, FieldHelp } from './DraftField';
import { useProject } from './project-store';

import { applyZoneAreaToActionParams, buildZoneAreaSpatialOptions, extractYawFromUnityQuaternion, isPureYawQuaternion, yawToUnityQuaternion } from '../shared/action-spatial';
import { formatFacingLabel, normalizeYaw } from '../shared/compass';
import { ScrubNumberInput } from './ScrubNumberInput';
import { useStudio, type ActionHook } from './store';

export type { ActionHook } from './store';
const emptyActions: MissionAction[] = [];

type Option = { id: string; labelZh: string; hideId?: boolean };
export function OptionSelect({ label, options, value, change, empty, required, accessibleName, hint }: {
  label: string; options: readonly Option[]; value: string; change(value: string): void; empty?: string; required?: boolean; accessibleName?: string; hint?: string;
}) {
  const { t, locale } = useI18n();
  return <label><span>{label}{hint && <FieldHelp text={hint} />}</span><select aria-label={accessibleName ?? label} value={value} onChange={event => change(event.target.value)}>
    {(!required || !value) && <option value="" disabled={required}>{empty ?? t('chooseOption')}</option>}
    {value && !options.some(item => item.id === value) && <option value={value}>{value}{t("editorUnlisted")}</option>}
    {options.map(item => <option key={item.id} value={item.id}>{item.labelZh}{!item.hideId && displayOptionId(item.id, locale) && ` · ${item.id}`}</option>)}
  </select></label>;
}

export function Choices({ label, options, values, change, secondaryId, allOptions }: {
  label: string; options: readonly Option[]; values: string[]; change(values: string[]): void;
  secondaryId?: boolean; allOptions?: readonly Option[];
}) {
  const { t, locale } = useI18n();
  const { selectedOptions, unselectedOptions } = allOptions
    ? partitionSelectedOptions(allOptions, options, values, id => ({ id, labelZh: t("editorUnlisted2") }))
    : { selectedOptions: [], unselectedOptions: options };
  const renderOption = ({ id, labelZh }: Option) => {
    const displayedId = displayOptionId(id, locale);
    return <label className="project-check" key={id} title={secondaryId && displayedId ? displayedId : undefined}>
      <input type="checkbox" checked={values.includes(id)} onChange={event => {
        if (allOptions && event.target.checked) event.currentTarget.closest('.inspector-choices')?.scrollTo(0, 0);
        change(event.target.checked ? [...values, id] : values.filter(value => value !== id));
      }} />{secondaryId ? <span>{labelZh}{displayedId && <small className="cosplay-part-id">{displayedId}</small>}</span> : [labelZh, displayedId].filter(Boolean).join(' · ')}
    </label>;
  };
  return <div className="inspector-choices" role="group" aria-label={label}>
    {selectedOptions.length > 0 && <div className="inspector-choices-pinned">
      <strong>{t('selectedOptionCount', selectedOptions.length)}</strong>
      {selectedOptions.map(renderOption)}
    </div>}
    {unselectedOptions.map(renderOption)}
  </div>;
}

function list(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function SearchOptions({ kind, label, value, change }: {
  kind: 'cosplayPartList' | 'adultToyList' | 'playerAction';
  label: string; value: unknown; change(value: unknown): void;
}) {
  const { t, locale } = useI18n();
  const [search, setSearch] = useState('');
  const [series, setSeries] = useState('');
  const allOptions = adjustOptionLabels(actionOptions[kind], locale, actionOptionLabels[kind]);
  const options = allOptions.filter((item, index) => (!series || ('seriesId' in item && item.seriesId === series)) &&
    (optionMatches(search, item.id, item.labelZh) || (kind === 'cosplayPartList' &&
      matchesCosplaySearch(actionOptions.cosplayPartList[index], search))));
  const values = list(value);
  return <div className="action-options">
    {kind === 'cosplayPartList' && <OptionSelect label={t("editorCostumeSeries")} empty={t("editorAllSeries")} options={adjustOptionLabels(d.cosplay.series, locale, cosplaySeriesLabel)} value={series} change={setSeries} />}
    {kind !== 'adultToyList' && <label>{t(kind === 'playerAction' ? 'searchPlayerActions' : 'searchOutfitParts')}
      <input placeholder={kind === 'cosplayPartList' ? t("editorSearchByNameSeriesOrInternal") : undefined} value={search} onChange={event => setSearch(event.target.value)} />
    </label>}
    {kind === 'playerAction' ? <OptionSelect label={label} options={options} value={String(value ?? '')} change={change} required /> :
      <Choices label={label} secondaryId={kind === 'cosplayPartList'} options={options} allOptions={allOptions} values={values} change={change} />}
  </div>;
}

const quaternionKeys = ['rx', 'ry', 'rz', 'rw'] as const;
const isQuaternionField = (key: string) => quaternionKeys.some(component => component === key);
const numberParam = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : undefined;

function ActionFields({ action, change, track, zone, areaIndex, previewOpen, savePreset }: {
  action: MissionAction; change(action: MissionAction): void; track: MissionTrack; zone?: ZoneDef; areaIndex: number;
  previewOpen: boolean;
  savePreset(name: string, parts: string[]): void;
}) {
  const { t, locale } = useI18n();
  const [name, setName] = useState('');
  const script = d.actions.v1Scripts.find(item => item.type === action.type);
  const params = action.params ?? {};
  const selector = params.selectorType ?? params.selectortype;
  const checkpointOptions = track.checkpoints.flatMap(node => node.id ? [{ id: node.id, labelZh: node.label || node.id }] : []);
  const zones = useProject(state => state.zones);
  const orientations = useProject(state => state.orientations);
  const spatialOptions = useMemo(() => buildZoneAreaSpatialOptions(zones, orientations), [zones, orientations]);
  const currentOption = spatialOptions.find(option => option.zoneId === zone?.id &&
    option.areaIndex === (zone?.areas[areaIndex] ? areaIndex : 0));
  const [filled, setFilled] = useState('');
  const filledOption = spatialOptions.find(option => option.id === filled);
  const spatial = ['setPlayerPosition', 'dropItem', 'collectItem'].includes(action.type);
  const facing = action.type === 'setPlayerPosition' || action.type === 'dropItem';
  const quat = {
    rx: numberParam(params.rx), ry: numberParam(params.ry),
    rz: numberParam(params.rz), rw: numberParam(params.rw),
  };
  const [scrubYaw, setScrubYaw] = useState<number | null>(null);
  const latestYaw = useRef<number | null>(null);
  const yaw = scrubYaw ?? extractYawFromUnityQuaternion(quat);
  const cameraReady = useStudio(state => !!state.hud && !state.stage && state.layout !== 'flow');
  const { stage: targetStage } = params;
  const stage = typeof targetStage === 'string' && targetStage ? targetStage : undefined;
  const x = numberParam(params.x), y = numberParam(params.y), z = numberParam(params.z);
  const label = action.type === 'setPlayerPosition' ? t("editorTeleportDestination") : t("editorDropDestination");
  useEffect(() => {
    if (!previewOpen || !facing || x === undefined || y === undefined || z === undefined) return;
    const preview = { stage, x, y, z, yaw, label };
    useStudio.getState().setActionPreview(preview);
    return () => {
      const state = useStudio.getState();
      if (state.actionPreview === preview) state.setActionPreview(null);
    };
  }, [previewOpen, facing, stage, x, y, z, yaw, label]);

  function updateYaw(next: number) {
    change({ ...action, params: { ...params, ...yawToUnityQuaternion(normalizeYaw(next)) } });
  }

  function fill(option: (typeof spatialOptions)[number]) {
    change({ ...action, params: applyZoneAreaToActionParams(action.type, params, option) });
    setFilled(option.id);
  }
  function updateParam(key: string, value: unknown) {
    const next = { ...params };
    if (value === undefined || value === '') delete next[key];
    else next[key] = value;
    if (key === 'selectortype') {
      delete next.selectorType;
      if (value !== 'SpecificId') delete next.id;
      else next.id ??= checkpointOptions[0]?.id;
      if (value !== 'RandomId') delete next.ids;
      else next.ids ??= checkpointOptions.slice(0, 1).map(item => item.id);
    }
    change({ ...action, params: next });
  }

  if (!script) return <code className="action-raw">{JSON.stringify(params)}</code>;
  return <>
    {action.type === 'dropItem' && <p className="inspector-hint">{t("editorSelectCoatToTakeItOff")}</p>}
    {action.type === 'collectItem' && <p className="inspector-hint">{t("editorUseTheOriginalDropCoordinatesLeave")}</p>}
    {spatial && <div className="action-options">
      <label>{t("editorFillFromAZoneOrArea")}<select aria-label={t("editorFillFromAZoneOrArea")}
        disabled={!spatialOptions.length} value={filledOption?.id ?? ''} title={filledOption && spatialOptionLabel(filledOption, zones, locale)}
        onChange={event => {
          const option = spatialOptions.find(item => item.id === event.target.value);
          if (option) fill(option);
        }}>
        <option value="" disabled>{spatialOptions.length ? t("editorChooseATargetZoneOrArea") : t("editorThisProjectHasNoZonesWith")}</option>
        {spatialOptions.map(option => <option key={option.id} value={option.id}>{spatialOptionLabel(option, zones, locale)}</option>)}
      </select></label>
      <button disabled={!currentOption} onClick={() => { if (currentOption) fill(currentOption); }}>{t("editorUseCoordinatesFromTheSelectedZone")}</button>
      {filledOption && <small className="condition-feedback" role="status">{t("editorTargetParametersFilled")}</small>}
    </div>}
    <div className={spatial ? 'action-spatial-fields' : 'action-options'}>{script.fields.filter(field => !facing || !isQuaternionField(field.name)).map(({ name: key, kind, required }) => {
      const labelZh = v1ScriptFieldLabel(script.type, key, locale);
      const value = kind === 'selectorType' ? selector : params[key];
      const set = (next: unknown) => updateParam(key, next);
      if (kind === 'number') return <DraftField numeric key={key} label={labelZh} value={typeof value === 'number' ? String(value) : ''}
        validate={text => (!text.trim() && required) || (text.trim() && !Number.isFinite(Number(text))) ? t("editorEnterAValidNumber") : ''}
        commit={text => set(text.trim() ? Number(text) : undefined)} />;
      if (kind === 'boolean') return required ? <label className="project-check" key={key}>
        <input type="checkbox" checked={value === true} onChange={event => set(event.target.checked)} />{labelZh}
      </label> : <label key={key}>{labelZh}<select value={String(value ?? '')}
        onChange={event => set(event.target.value === '' ? undefined : event.target.value === 'true')}>
        <option value="">{t("editorDefault")}</option><option value="true">{t("editorYes")}</option><option value="false">{t("editorNo")}</option>
      </select></label>;
      if (kind === 'checkpointId') return selector === 'SpecificId' && <OptionSelect key={key} label={labelZh}
        options={checkpointOptions} value={String(value ?? '')} change={set} required />;
      if (kind === 'checkpointIdList') {
        const values = list(value);
        return selector === 'RandomId' && <Choices key={key} label={labelZh} values={values} change={set}
          options={[...checkpointOptions, ...values.filter(id => !checkpointOptions.some(item => item.id === id)).map(id => ({ id, labelZh: t("editorMissing") }))]} />;
      }
      if (kind === 'cosplayPartList' || kind === 'adultToyList' || kind === 'playerAction') return <SearchOptions
        key={key} kind={kind} label={labelZh} value={value} change={set} />;
      const optionKind = kind as keyof typeof actionOptions;
      const rawOptions: readonly Option[] | undefined = actionOptions[optionKind];
      const options = rawOptions && adjustOptionLabels(rawOptions, locale, actionOptionLabels[optionKind]);
      return options && <OptionSelect key={key} label={labelZh} options={options} value={String(value ?? '')} change={set} required={required} />;
    })}</div>
    {facing && <div className="action-facing">
      <ScrubNumberInput label={t("editorHeadingHorizontalAngle2")} value={String(yaw)} step={1} min={0} max={360}
        validate={value => !value.trim() || !Number.isFinite(Number(value)) || Number(value) < 0 || Number(value) > 360
          ? t("editorEnterAnAngleFrom0To") : ''}
        commit={value => updateYaw(Number(value))}
        onPreview={value => { latestYaw.current = value; setScrubYaw(value); }}
        onDragEnd={commit => {
          if (commit && latestYaw.current !== null && latestYaw.current !== yaw) updateYaw(latestYaw.current);
          latestYaw.current = null;
          setScrubYaw(null);
        }} />
      <small className="facing-label">{formatFacingLabel(yaw, 0, locale)}</small>
      <button className="condition-primary" disabled={!cameraReady} title={cameraReady ? undefined : t("editorLoadA3DMapFirst")}
        onClick={() => {
          const { hud } = useStudio.getState();
          if (hud) updateYaw(hud.yaw);
        }}>{t("editorUseCurrent3DCameraHeading")}</button>
      {!isPureYawQuaternion(quat) && <small>{t("editorTheCurrentRotationIncludesPitchOr")}</small>}
      <details className="action-editor">
        <summary>{t("editorAdvancedRawQuaternionQuaternion")}</summary>
        <div className="action-spatial-fields">
          {script.fields.filter(field => isQuaternionField(field.name)).map(({ name, required }) =>
            <DraftField numeric key={name} label={v1ScriptFieldLabel(script.type, name, locale)} value={String(numberParam(params[name]) ?? '')}
              validate={text => (!text.trim() && required) || (text.trim() && !Number.isFinite(Number(text))) ? t("editorEnterAValidNumber") : ''}
              commit={text => updateParam(name, text.trim() ? Number(text) : undefined)} />)}
        </div>
      </details>
    </div>}
    {action.type === 'equipCosplay' && <div className="inspector-row">
      <input aria-label={t("editorCustomOutfitName")} placeholder={t("editorCustomOutfitName")} value={name} onChange={event => setName(event.target.value)} />
      <button disabled={!name.trim() || !list(params.parts).length} onClick={() => {
        savePreset(name, list(params.parts)); setName('');
      }}>{t("editorSaveAsOutfit")}</button>
    </div>}
  </>;
}

export function ActionEditor({ hook, block, change, track, zone }: {
  hook: ActionHook; block: ConditionBlock; change(actions: MissionAction[]): void; track: MissionTrack; zone?: ZoneDef;
}) {
  const { t, locale } = useI18n();
  undefined
  const actions = block[hook] ?? emptyActions;
  const [scriptType, setScriptType] = useState('');
  const [presetId, setPresetId] = useState('');
  const [unequipFirst, setUnequipFirst] = useState(false);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [drop, setDrop] = useState<{ index: number; position: 'before' | 'after' } | null>(null);
  const drag = useRef<{ index: number; y: number; actions: MissionAction[] } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const expectedActions = useRef(actions);
  useEffect(() => {
    if (expectedActions.current === actions) return;
    const previous = expectedActions.current;
    expectedActions.current = actions;
    setSelected(indices => indices.map(index => actions.indexOf(previous[index])).filter(index => index >= 0));
    setExpanded(index => {
      if (index === null) return null;
      const next = actions.indexOf(previous[index]);
      return next < 0 ? null : next;
    });
  }, [actions]);
  const { outfitPresets, addOutfitPreset, deleteOutfitPreset, selectedZoneId, selectedAreaIndex, zones } = useProject();
  const open = useStudio(state => state.openActionHooks[hook]);
  const openManager = useStudio(state => state.openOutfitManager);
  const presets = getOutfitPresets(outfitPresets);
  const preset = presets.find(item => item.id === presetId);
  const scripts = d.actions.v1Scripts.filter(script => script.allowedHooks.includes(hook.toLowerCase()));
  const canDropCoat = scripts.some(script => script.type === 'dropItem');
  const canCollectCoat = scripts.some(script => script.type === 'collectItem');
  const scriptOptions = [
    ...(canDropCoat ? [{ id: '__coat_drop', labelZh: t("editorTakeOffAndPlaceCoatDropItem"), hideId: true }] : []),
    ...(canCollectCoat ? [{ id: '__coat_collect', labelZh: t("editorCollectAndPutOnCoatCollectItem"), hideId: true }] : []),
    ...scripts.map(item => ({ id: item.type, labelZh: v1ScriptLabel(item.type, locale) })),
  ];
  const indices = actions.map((_, index) => index);

  function commit(next: MissionAction[]) {
    expectedActions.current = next;
    change(next);
  }

  function append(action: MissionAction) {
    commit([...actions, action]);
    setExpanded(actions.length);
  }

  function applyOrder(order: number[]) {
    if (order.length === actions.length && order.every((index, i) => index === i)) return;
    setSelected(order.flatMap((index, i) => selected.includes(index) ? [i] : []));
    const nextExpanded = expanded === null ? -1 : order.indexOf(expanded);
    setExpanded(nextExpanded < 0 ? null : nextExpanded);
    commit(order.map(index => actions[index]));
  }

  function dropTarget(event: PointerEvent<HTMLButtonElement>) {
    if (!drag.current || Math.abs(event.clientY - drag.current.y) < 4) return null;
    const list = listRef.current;
    if (!list) return null;
    const bounds = list.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right) return null;
    const cards = Array.from(list.children);
    const index = cards.findIndex(card => event.clientY < card.getBoundingClientRect().bottom);
    if (index < 0) return { index: cards.length - 1, position: 'after' as const };
    const rect = cards[index].getBoundingClientRect();
    const position = event.clientY < rect.top + rect.height / 2 ? 'before' as const : 'after' as const;
    return { index, position };
  }

  function cancelDrag() {
    drag.current = null;
    setDrop(null);
  }

  const hookLabels = { onMetCondition: t('editorWhenFirstMet'), onViolateCondition: t('editorOnViolation'), onComplete: t('editorOnCompletion') };
  return <details className="action-editor" data-hook={hook} open={open}
    onToggle={event => useStudio.getState().setActionHookOpen(hook, event.currentTarget.open)}>
    <summary>{hookLabels[hook]} · {hook}（{actions.length}）</summary>
    {hook === 'onComplete' && <small className="action-hook-hint">{t("editorRunsWhenTheTimerEndsUse")}</small>}
    <OptionSelect label={t("editorOutfitPresets")} options={presets.map(item => ({
      id: item.id, labelZh: outfitPresetLabel(item, locale) + (outfitPresets.includes(item) ? t("editorProject") : ''),
    }))} value={preset?.id ?? ''} change={id => {
      setPresetId(id); setUnequipFirst(presets.find(item => item.id === id)?.unequipAllFirst ?? false);
    }} />
    <label className="project-check"><input type="checkbox" checked={unequipFirst}
      onChange={event => setUnequipFirst(event.target.checked)} />{t("editorRemoveAllCostumePartsFirstunequipAllFirst")}</label>
    <div className="inspector-row">
      <button className="outfit-manager-entry" onClick={() => openManager(id => {
        setPresetId(id);
        setUnequipFirst(useProject.getState().outfitPresets.find(item => item.id === id)?.unequipAllFirst ?? false);
      })}>{t("editorCreateOrManageCustomOutfits")}</button>
      <button disabled={!preset} onClick={() => {
        if (preset) commit([...actions, ...expandOutfitPresetToActions(preset, unequipFirst)]);
      }}>{t("editorInsertOutfitChange")}</button>
      {preset && outfitPresets.includes(preset) && <button onClick={() => deleteOutfitPreset(preset.id)}>{t("editorDeleteProjectOutfit")}</button>}
    </div>
    {!!selected.length && <div className="inspector-row action-batch-bar">
      <strong>{t('selectedActionCount', selected.length)}</strong>
      <button disabled={selected.includes(0)} onClick={() => applyOrder(shiftSelectedActions(indices, selected, -1).items)}>{t("editorMoveSelectionUp")}</button>
      <button disabled={selected.includes(actions.length - 1)} onClick={() => applyOrder(shiftSelectedActions(indices, selected, 1).items)}>{t("editorMoveSelectionDown")}</button>
      <button onClick={() => applyOrder(removeSelectedActions(indices, selected))}>{t("editorDeleteSelection")}</button>
      <button onClick={() => setSelected([])}>{t("editorClearSelection")}</button>
    </div>}
    <div ref={listRef} className="action-list">{actions.map((action, index) => {
      const script = d.actions.v1Scripts.find(item => item.type === action.type);
      return <div className="action-card" key={index} data-selected={selected.includes(index)}
        data-drop-position={drop?.index === index ? drop.position : undefined}>
        <div className="action-card-header">
          <button className="action-drag-handle" aria-label={t('dragActionIndex', index + 1)} title={t("editorDragUpOrDownToReorder")}
            onPointerDown={event => {
              if (event.button !== 0 || !event.isPrimary) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              drag.current = { index, y: event.clientY, actions };
            }}
            onPointerMove={event => { if (drag.current) setDrop(dropTarget(event)); }}
            onPointerUp={event => {
              const target = dropTarget(event);
              const start = drag.current;
              cancelDrag();
              if (!target || start?.actions !== actions) return;
              const moving = selected.includes(start.index) ? selected : [start.index];
              applyOrder(moveActionIndices(indices, moving, target.index + Number(target.position === 'after')).items);
            }}
            onPointerCancel={cancelDrag} onLostPointerCapture={cancelDrag}>⋮⋮</button>
          <button className="action-title" aria-expanded={expanded === index} onClick={event => {
            if (event.ctrlKey || event.metaKey) {
              setSelected(current => current.includes(index) ? current.filter(item => item !== index) : [...current, index]);
            } else setExpanded(expanded === index ? null : index);
          }}>
            {index + 1}. {v1ScriptLabel(action.type, locale)} · {action.type}{script?.compatibility === 'extended' && <small>{t("editorCommunityExtension")}</small>}
          </button>
        </div>
        {expanded === index && <>
          <div className="inspector-row">
            <button disabled={!index} onClick={() => applyOrder(shiftSelectedActions(indices, [index], -1).items)}>{t("editorMoveUp")}</button>
            <button disabled={index === actions.length - 1} onClick={() => applyOrder(shiftSelectedActions(indices, [index], 1).items)}>{t("editorMoveDown")}</button>
            <button onClick={() => {
              commit([...actions.slice(0, index + 1), structuredClone(action), ...actions.slice(index + 1)]);
              setSelected(current => current.map(item => item > index ? item + 1 : item));
            }}>{t("editorDuplicate")}</button>
            <button onClick={() => applyOrder(removeSelectedActions(indices, [index]))}>{t("editorDelete")}</button>
          </div>
          <ActionFields key={action.type} action={action} track={track} zone={zones.find(item => item.id === selectedZoneId) ?? zone}
            previewOpen={open} areaIndex={selectedZoneId ? selectedAreaIndex : 0} change={next => commit(actions.map((item, i) => i === index ? next : item))}
            savePreset={(name, parts) => {
              const id = addOutfitPreset({ name, parts });
              if (id) { setPresetId(id); setUnequipFirst(false); }
            }} />
        </>}
      </div>;
    })}</div>
    {(canDropCoat || canCollectCoat) && <div className="inspector-row">
      <span>{t("editorCoatShortcuts")}</span>
      {canDropCoat && <button onClick={() => append(createCoatShortcutAction('drop'))}>{t("editorTakeOffCoat")}</button>}
      {canCollectCoat && <button onClick={() => append(createCoatShortcutAction('collect'))}>{t("editorPutCoatBackOn")}</button>}
    </div>}
    <OptionSelect label={t("editorV1Actions")} options={scriptOptions} value={scriptType} change={setScriptType} />
    <button disabled={!scriptType} onClick={() => {
      append(scriptType === '__coat_drop' ? createCoatShortcutAction('drop') :
        scriptType === '__coat_collect' ? createCoatShortcutAction('collect') : createDefaultAction(scriptType));
      setScriptType('');
    }}>{t("editorAddAction")}</button>
  </details>;
}

