import { adjustOptionLabels, actionOptionLabels, coatStateLabel, dropItemLabel, handcuffLabel, optionMatches, outfitPresetLabel, playerActionLabel, v2ActionIntent, v2SoundLabel, vibrationLabel } from './i18n/dictionaries';
import { useI18n, type MessageKey } from './i18n';
import { useState, type ReactNode } from 'react';
import { moveActionIndices, removeSelectedActions, shiftSelectedActions } from '../shared/action-order';
import { getV2Extensions } from '../shared/v2-model';
import { isV2HandcuffDuration, normalizeV2HandcuffType, normalizeV2VibratorMode, v2HandcuffTypes, v2VibratorModes } from '../shared/v2-code-backend';
import { v2Catalog } from '../shared/dictionaries';
import { actionOptions, getOutfitPresets } from '../shared/outfit-presets';
import type { V2ActionItem, V2SpatialPoint } from '../shared/v2-contracts';
import { Choices, OptionSelect } from './ActionEditor';
import { DraftField, FieldHelp } from './DraftField';
import { ScrubNumberInput } from './ScrubNumberInput';
import { useProject } from './project-store';
import { useStudio } from './store';
import { V2Number, V2SpatialPicker } from './V2SpatialPicker';

export function V2OrderedList<T extends { id: string }>({ title, items, change, create, summary, editor }: {
  title: string; items: readonly T[]; change(items: T[]): boolean;
  create(): T; summary(item: T): string; editor(item: T, update: (item: T) => void): ReactNode;
}) {
  const { t } = useI18n();
  const [editing, setEditing] = useState<string>();
  const [selection, setSelection] = useState<string[]>([]);
  const [drag, setDrag] = useState<string>();
  const [status, setStatus] = useState<MessageKey | ''>('');
  const selected = items.flatMap((item, index) => selection.includes(item.id) ? [index] : []);
  const save = (next: T[]) => {
    const saved = change(next);
    setStatus(saved ? "editorSavedToProject" : "editorCheckTheFieldValuesAndTry");
    return saved;
  };
  return <section className="v2-list" aria-label={title}>
    <h4>{title}<FieldHelp text={t("editorClickAnItemToEditIt")} /></h4>
    <div className="v2-controls">
      <button className="flow-primary" onClick={() => {
        const item = create();
        if (save([...items, item])) { setEditing(item.id); setSelection([item.id]); }
      }}>{t('addListItem')}</button>
      <button disabled={!selected.length || selected[0] === 0} onClick={() =>
        save(shiftSelectedActions(items, selected, -1).items)}>{t("editorMoveUp")}</button>
      <button disabled={!selected.length || selected.at(-1) === items.length - 1} onClick={() =>
        save(shiftSelectedActions(items, selected, 1).items)}>{t("editorMoveDown")}</button>
      <button disabled={!selected.length} onClick={() => {
        if (save(removeSelectedActions(items, selected))) setSelection([]);
      }}>{t("editorDeleteSelected")}</button>
    </div>
    <output className="v2-status" role="status">{status ? t(status) : (items.length ? t("editorClickAnItemToEditIt2") : t("editorNoItems"))}</output>
    {items.map((item, index) => <div className="v2-item" key={item.id} data-selected={selection.includes(item.id)}
      onDragOver={event => { if (drag) event.preventDefault(); }}
      onDrop={event => {
        event.preventDefault();
        const origin = items.findIndex(candidate => candidate.id === drag);
        if (origin >= 0 && origin !== index) {
          const indices = selection.includes(drag!) ? selected : [origin];
          save(moveActionIndices(items, indices, index + Number(origin < index)).items);
        }
        setDrag(undefined);
      }}>
      <div className="v2-item-head">
        <button draggable aria-label={t("editorDragItem0", index + 1)} title={t("editorDragToReorder")} onDragStart={event => {
          event.dataTransfer.setData('text/plain', item.id);
          event.dataTransfer.effectAllowed = 'move';
          setDrag(item.id);
        }} onDragEnd={() => setDrag(undefined)}>⠿</button>
        <button aria-expanded={editing === item.id} onClick={event => {
          if (event.ctrlKey || event.metaKey) {
            setSelection(current => current.includes(item.id) ? current.filter(id => id !== item.id) : [...current, item.id]);
          } else {
            setSelection([item.id]);
            setEditing(editing === item.id ? undefined : item.id);
          }
        }}>{index + 1}. {summary(item)}</button>
      </div>
      {editing === item.id && editor(item, next => save(items.map(candidate => candidate.id === item.id ? next : candidate)))}
    </div>)}
  </section>;
}

export function V2IntentSelect<T extends string>({ label, value, options, change }: {
  label: string; value: string; options: readonly { id: T; category: string; label: string; help: string }[];
  change(value: NoInfer<T>): void;
}) {
  const { t } = useI18n();
  return <label><span>{label}<FieldHelp text={options.find(option => option.id === value)?.help ?? t("editorChooseWhatThisShouldDoIn")} /></span>
    <select aria-label={label} value={value} onChange={event => {
      const option = options.find(item => item.id === event.target.value);
      if (option) change(option.id);
    }}>
      <option value="" disabled>{t("editorChooseAnOption")}</option>
      {[...new Set(options.map(option => option.category))].map(category => <optgroup key={category} label={category}>
        {options.filter(option => option.category === category).map(option =>
          <option key={option.id} value={option.id} title={option.help}>{option.label}</option>)}
      </optgroup>)}
    </select>
  </label>;
}


export function V2Toggle({ label, value, change, hint = label }: {
  label: string; value?: boolean; change(value: boolean): void; hint?: string;
}) {
  return <label className="project-check"><input type="checkbox" checked={!!value}
    onChange={event => change(event.target.checked)} />{label}<FieldHelp text={hint} /></label>;
}

function DictionaryMultiSelect({ kind, label, value, change }: {
  kind: 'cosplayPartList' | 'adultToyList'; label: string; value: unknown; change(value: string[]): void;
}) {
  const { t, locale } = useI18n();
  const [query, setQuery] = useState('');
  const options = adjustOptionLabels(actionOptions[kind], locale, actionOptionLabels[kind]);
  return <><label>{t("editorSearchByNameOrID")}<input value={query} onChange={event => setQuery(event.target.value)} /></label>
    <Choices label={label} secondaryId allOptions={options}
      options={options.filter(option => optionMatches(query, option.id, option.labelZh))}
      values={Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []} change={change} /></>;
}

function ActionFields({ action, update, locate }: {
  action: V2ActionItem; update(action: V2ActionItem): void; locate(point: V2SpatialPoint): void;
}) {
  const { t, locale } = useI18n();
  const { type, params = {} } = action;
  const projectPresets = useProject(state => state.outfitPresets);
  const variables = useProject(state => getV2Extensions(state)?.variables);
  const set = (key: string, value: unknown) => update({ ...action, params: { ...params, [key]: value } });
  const number = (key: string, label: string, fallback = 0, min?: number, max?: number) =>
    <V2Number label={label} value={typeof params[key] === 'number' ? params[key] : fallback}
      min={min} max={max} change={value => set(key, value)} />;
  const dropdown = (key: string, label: string, options: readonly { id: string; labelZh: string }[]) =>
    <OptionSelect label={label} hint={label} options={options} value={String(params[key] ?? '')} change={value => set(key, value)} required />;
  const toggle = (key: string, label: string) =>
    <V2Toggle label={label} value={params[key] === true} change={value => set(key, value)} />;
  switch (type) {
    case 'setCoatState': return dropdown('state', t("editorCoatStatestate"), adjustOptionLabels(v2Catalog.coatStates, locale, coatStateLabel));
    case 'equipOutfitPreset': return <>
      <OptionSelect label={t("editorOutfitPresetpresetId")} hint={t("editorChooseABuiltInOrProject")} value={action.presetId ?? ''}
        options={getOutfitPresets(projectPresets).map(preset => ({ id: preset.id, labelZh: outfitPresetLabel(preset, locale) }))}
        change={presetId => update({ ...action, presetId })} required />
      <button onClick={() => useStudio.getState().openOutfitManager()}>{t("editorManageCustomOutfits")}</button>
    </>;
    case 'equipCosplay': case 'unequipCosplay': return <DictionaryMultiSelect kind="cosplayPartList"
      label={t("editorCostumePartsparts")} value={params.parts} change={value => set('parts', value)} />;
    case 'equipAdultToy': case 'unequipAdultToy': return <DictionaryMultiSelect kind="adultToyList"
      label={t("editorToystoys")} value={params.toys} change={value => set('toys', value)} />;
    case 'setVibrator': return <OptionSelect label={t("editorVibrationModepower")} hint={t("editorV2UsesOffLowHighAnd")}
      options={adjustOptionLabels(actionOptions.vibrationLevel.filter(option => v2VibratorModes.some(mode => mode === option.id)), locale, vibrationLabel)}
      value={normalizeV2VibratorMode(params.level ?? params.power)} change={value => set('power', value)} required />;
    case 'setHandcuffs': {
      const cuffType = normalizeV2HandcuffType(params.handcuffstype ?? params.handcuffType ?? params.type);
      const duration = params.duration ?? params.durationSec;
      return <>{toggle('locked', t("editorApplyHandcuffslocked"))}{!!params.locked && <>
        <OptionSelect label={t("editorHandcuffTypehandcuffstype")} value={cuffType} required
          options={v2HandcuffTypes.map(id => ({ id, labelZh: handcuffLabel(id, locale) }))}
          change={value => set('handcuffstype', value)} />
        <V2Toggle label={t("editorAttachToAnObjectattachtoobject")} value={(params.attachtoobject ?? params.attachToObject) === true}
          change={value => set('attachtoobject', value)} />
        {cuffType === 'TimerHandcuff' && <ScrubNumberInput label={t("editorDurationSeconds2")}
          hint={t("editorLeaveBlankToUseTheGame")} value={duration == null ? '' : String(duration)} step={0.1}
          validate={draft => !draft.trim() || isV2HandcuffDuration(Number(draft)) ? '' : t("editorEnterAFiniteNumberOfSeconds")}
          commit={draft => {
            const { duration: _duration, durationSec: _durationSec, ...rest } = params;
            update({ ...action, params: draft.trim() ? { ...rest, duration: Number(draft) } : rest });
          }} />}
      </>}</>;
    }
    case 'addRp': return number('amount', t("editorAwardRPamount"));
    case 'playSound': return <>{dropdown('sound', t("editorGameSoundEffectsound"), v2Catalog.soundEffects.map(effect => ({
      ...effect, labelZh: v2SoundLabel(effect.id, locale) + " " + (effect.reliability === 'verified' ? t("editorVerified") : t("editorObservedInSamples")),
    })))}{number('volume', t("editorVolumevolume"), 1, 0, 1)}</>;
    case 'setPlayerAction': return dropdown('action', t("editorPlayerActionaction"), adjustOptionLabels(actionOptions.playerAction, locale, playerActionLabel));
    case 'setCanGameOver': return toggle('enabled', t("editorAllowCaptureenabled"));
    case 'setSkipStrangeness': return toggle('enabled', t("editorIgnoreSuspicionenabled"));
    case 'setStageDaytime': return toggle('daytime', t("editorSwitchToDaytimedaytime"));
    case 'setVariable': {
      const variable = variables?.find(item => item.id === params.variableId);
      return <><OptionSelect label={t("editorProjectVariablevariableId")} options={(variables ?? []).map(item => ({
        id: item.id, labelZh: (item.label || item.name) + ' · ' + item.scope,
      }))} value={String(params.variableId ?? '')} change={id => {
        const target = variables?.find(item => item.id === id);
        if (target) update({ ...action, params: { ...params, variableId: id, value: target.defaultValue } });
      }} required />
      {variable?.valueType === 'boolean' ? toggle('value', t("editorSetToTruevalue")) :
        variable?.valueType === 'number' ? number('value', t("editorTargetNumbervalue")) :
        variable && <DraftField label={t("editorTargetTextvalue")} value={String(params.value ?? '')} commit={value => set('value', value)} />}</>;
    }
    case 'dropItem': case 'collectItem': {
      const { stage, x, y, z, yaw, sourceZoneId, sourceAreaIndex } = params;
      const point: V2SpatialPoint = {
        stage: String(stage ?? useStudio.getState().map?.meta.stageType ?? 'Apart'),
        x: Number(x ?? 0), y: Number(y ?? 0), z: Number(z ?? 0), yaw: Number(yaw ?? 0),
        sourceZoneId: typeof sourceZoneId === 'string' ? sourceZoneId : null,
        sourceAreaIndex: typeof sourceAreaIndex === 'number' ? sourceAreaIndex : null,
      };
      return <>{dropdown('item', t("editorItemitem"), adjustOptionLabels(actionOptions.dropItemType.filter(item => item.id !== 'Water'), locale, dropItemLabel))}
        {type === 'dropItem' && <V2SpatialPicker title={t("editorDropLocationdropItem")} point={point} locate={locate}
          change={next => update({ ...action, params: { ...params, ...next } })} />}
      </>;
    }
    case 'unequipAllCosplay': return null;
  }
}

export function V2ActionListEditor({ title, items, change, locate }: {
  title: string; items: readonly V2ActionItem[]; change(items: V2ActionItem[]): boolean; locate(point: V2SpatialPoint): void;
}) {
  const { t, locale } = useI18n();
  const actionIntents = v2Catalog.v2Actions.map(item => v2ActionIntent(item.type as V2ActionItem['type'], locale));
  const [type, setType] = useState<V2ActionItem['type']>('addRp');
  return <div className="v2-action-list">
    <V2IntentSelect label={t("editorActionIntentaction")} value={type} options={actionIntents} change={setType} />
    <V2OrderedList title={title} items={items} change={change}
      create={() => ({ id: crypto.randomUUID(), type })}
      summary={item => actionIntents.find(action => action.id === item.type)?.label ?? item.type}
      editor={(item, update) => <ActionFields action={item} update={update} locate={locate} />} />
  </div>;
}
