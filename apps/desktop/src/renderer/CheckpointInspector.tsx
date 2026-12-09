import { adjustOptionLabels, dropItemLabel, selectorTypeLabel, stageLabel } from './i18n/dictionaries';
import { translate, useI18n } from './i18n';
import type { UiLocale } from '../shared/desktop-api';
import type { ReactNode } from 'react';
import { updateTravelDescription } from '../shared/project-model';
import { useStudio } from './store';
import type { ConditionBlock, MissionTrack, NextCheckpointSelector, ZoneDef } from '../shared/contracts';
import { dictionaries as d } from '../shared/dictionaries';
import { ActionEditor, Choices, OptionSelect, type ActionHook } from './ActionEditor';
import { ConditionBuilder } from './ConditionBuilder';
import { DraftField, FieldHelp } from './DraftField';
import { useProject } from './project-store';

const hooks: ActionHook[] = ['onMetCondition', 'onViolateCondition', 'onComplete'];
const itemTypes = d.items.dropItemTypes.filter(item => item.supportsItemCondition);
const numberError = (value: string) => value.trim() && !Number.isFinite(Number(value)) ? translate("editorEnterAValidNumber") : '';
const numberValue = (value: string) => value.trim() ? Number(value) : undefined;
const zoneOptions = (zones: ZoneDef[], locale: UiLocale) => zones.map(zone => ({
  id: zone.id,
  labelZh: [zone.label, [...new Set(zone.areas.map(area => stageLabel(area.stage, locale)))].join(' / '), zone.color].filter(Boolean).join(' · ') || zone.id,
}));

function JumpEditor({ travel = false, selector, track, change }: {
  travel?: boolean; selector?: NextCheckpointSelector | null; track: MissionTrack;
  change(selector: NextCheckpointSelector | null): void;
}) {
  const { t, locale } = useI18n();
  const mode = selector?.selectorType ?? '';
  const ids = mode === 'RandomId' ? selector?.ids ?? [] : selector?.id ? [selector.id] : [];
  const options = track.checkpoints.flatMap(node => node.id ? [{ id: node.id, labelZh: node.label || node.id }] : []);
  const missing = ids.filter(id => !options.some(item => item.id === id));
  return <>
    <OptionSelect label={travel ? t("editorJumpDuringTravelnextCheckpoint") : t("editorJumpAfterCompletionnextCheckpoint")}
      hint={travel ? t("editorJumpToTheSelectedNodeWhen") : t("editorFollowThisRuleToAdvanceThe")}
      value={mode} empty={travel ? t("editorNoJumpDuringTravel") : t("editorNextNodeInOrderNextIndex")}
      options={adjustOptionLabels(d.conditions.selectorTypes, locale, selectorTypeLabel)} change={value => {
      const selectorType = value as NextCheckpointSelector['selectorType'] | '';
      const first = ids[0] ?? options[0]?.id;
      const extensions = selector?.extensions ? { extensions: selector.extensions } : {};
      if (!selectorType) change(null);
      else if (selectorType === 'SpecificId') change({ ...extensions, selectorType, ...(first && { id: first }) });
      else if (selectorType === 'RandomId') change({ ...extensions, selectorType, ids: ids.length ? ids : first ? [first] : [] });
      else change({ ...extensions, selectorType });
    }} />
    {mode === 'SpecificId' && <OptionSelect label={t("editorJumpTarget")} options={options} value={selector?.id ?? ''}
      change={id => change({ ...selector, selectorType: 'SpecificId', id: id || undefined })} />}
    {mode === 'RandomId' && <Choices label={t("editorRandomTargets")} options={[...options, ...missing.map(id => ({ id, labelZh: t("editorMissing") }))]}
      values={ids} change={ids => change({ ...selector, selectorType: 'RandomId', ids })} />}
  </>;
}

function ConditionInspector({ block, update, track, zones, zone, travel, descriptions }: {
  block: ConditionBlock; update(patch: Partial<ConditionBlock>): void; track: MissionTrack;
  zones: ZoneDef[]; zone?: ZoneDef; travel: boolean; descriptions: ReactNode;
}) {
  const { t, locale } = useI18n();
  const items = block.itemConditions ?? [];
  return <>
    <ConditionBuilder value={block.condition ?? ''} onChange={condition => update({ condition })} subconditions={track.subconditions} />
    <div className="condition-timing">
      <DraftField numeric min={0} label={t("editorDurationSeconds3")} value={String(block.duration ?? '')}
        validate={value => numberError(value) || (Number(value) < 0 ? t("editorDurationMustBeZeroOrGreater") : '')}
        commit={value => update({ duration: numberValue(value) })} />
      <small>{t("editorMeetTheConditionHoldItFor")}</small>
    </div>
    {descriptions}
    {hooks.map(hook => <ActionEditor key={hook} hook={hook} block={block} track={track} zone={zone}
      change={actions => update({ [hook]: actions })} />)}
    {travel && <JumpEditor travel selector={block.nextCheckpoint} track={track} change={nextCheckpoint => update({ nextCheckpoint })} />}
    <details className="action-editor"><summary>{t("editorPromptsAndProgress")}</summary>
      <DraftField label={t("editorViolationPromptfailDescription")} value={block.failDescription ?? ''} multiline commit={failDescription => update({ failDescription })} />
      {([['rp', 'RP'], ['rpPerSec', t("editorRPPerSecond")]] as const).map(([key, label]) =>
        <DraftField numeric key={key} label={label} value={String(block[key] ?? '')}
          validate={numberError}
          commit={value => update({ [key]: numberValue(value) })} />)}
      {([['reset', t("editorResetProgress")], ['hideProgress', t("editorHideProgress")], ['hidePanel', t("editorHidePanel")]] as const).map(([key, label]) =>
        <label key={key} className="project-check"><input type="checkbox" checked={block[key] ?? false}
          onChange={event => update({ [key]: event.target.checked })} />{label}</label>)}
    </details>
    <details className="action-editor"><summary>{t('itemConditionCount', items.length)}</summary>
      {items.map((item, index) => <div className="action-card" key={index}>
        <OptionSelect label={t("editorItemType")} options={adjustOptionLabels(itemTypes, locale, dropItemLabel)} value={item.type} required
          change={type => update({ itemConditions: items.map((entry, i) => i === index ? { ...entry, type } : entry) })} />
        <OptionSelect label={t("editorItemZone")} options={zoneOptions(zones, locale)} value={item.zone} required
          change={zone => update({ itemConditions: items.map((entry, i) => i === index ? { ...entry, zone } : entry) })} />
        <button onClick={() => update({ itemConditions: items.filter((_, i) => i !== index) })}>{t("editorDeleteItemCondition")}</button>
      </div>)}
      <button disabled={!zones.length} onClick={() => update({
        itemConditions: [...items, { type: itemTypes[0].id, zone: zone?.id ?? zones[0].id }],
      })}>{t("editorAddItemCondition")}</button>
    </details>
  </>;
}

export function CheckpointInspector({ track, uid, locate }: { track: MissionTrack; uid: string; locate(zone: ZoneDef): void }) {
  const { t, locale, strings } = useI18n();
  const tab = useStudio(state => state.checkpointInspectorTab);
  const setTab = useStudio(state => state.setCheckpointInspectorTab);
  const { zones, updateCheckpoint, reorderCheckpoint } = useProject();
  const index = track.checkpoints.findIndex(node => node.uid === uid);
  const node = track.checkpoints[index];
  if (!node) return null;
  const update = (patch: Parameters<typeof updateCheckpoint>[2]) => updateCheckpoint(track.id, uid, patch);
  const zone = zones.find(zone => zone.id === node.zoneId);
  const next = track.checkpoints[index + 1];
  const travelHint = t("editorShownInTheUpperRightCorner");
  const arrivalHint = t("editorShownInTheUpperRightCorner2");
  const descriptionHeader = (title: string, badge: string, kind: 'outside' | 'inside', fieldName: string, help: string) =>
    <span className="description-field-head">
      <span className="description-field-title">
        <strong>{title}</strong>
        <span className="description-scope-badge" data-scope={kind}>{badge}</span>
        <FieldHelp text={help} />
      </span>
      <code className="description-field-key">{fieldName}</code>
    </span>;
  const travelDescription = <DraftField className="description-field-card"
    label={t("editorTravelPromptOutsideTheRing")}
    labelContent={descriptionHeader(t("editorTravelPrompt"), t("editorOutsideTheRing"), 'outside', 'travelcondition.description', travelHint)}
    value={node.travelCondition?.description ?? ''} multiline rows={2} placeholder={t("editorExampleFollowTheCorridorToThe")}
    commit={description => update({ travelCondition: updateTravelDescription(node.travelCondition, description) })} />;
  return <div className="project-details checkpoint-details">
    <h3 className="inspector-mode-title" data-project-mode="v1">{t("editorV1CheckpointProperties")}</h3><p>{track.fileName} · #{index + 1} / {track.checkpoints.length}</p>
    <div className="checkpoint-tabs" role="tablist" aria-label={t("editorNodeProperties")}>
      {([['basic', t("editorBasics")], ['condition', t("editorArrivalConditions")], ['travelCondition', t("editorTravelConditions")]] as const).map(([id, label]) =>
        <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>)}
    </div>
    {tab === 'basic' ? <div className="checkpoint-fields" role="tabpanel" aria-label={t("editorBasics")}>
      <DraftField label={t("editorTitle")} value={node.label ?? ''} commit={label => update({ label })} />
      <DraftField label={t("editorNodeID")} value={node.id ?? ''} validate={value =>
        value.trim() && track.checkpoints.some(item => item !== node && item.id === value.trim()) ? t("editorThisNodeIDAlreadyExists") : ''}
        commit={id => update({ id })} />
      <OptionSelect label={t("editorBindTargetZoneZone")} accessibleName={t("editorBindZone")} hint={strings.zoneHelp} options={zoneOptions(zones, locale)} empty={t("editorUnbound")} value={node.zoneId} change={zoneId => update({ zoneId })} />
      <p className="inspector-hint">{t("editorEachTrackActivatesTheCurrentNode")}</p>
      <div className="inspector-row">
        {zone?.color && <span className="checkpoint-zone-color" style={{ backgroundColor: zone.color }} />}
        <button disabled={!zone?.areas.some(area => area.type !== 'stage')} onClick={() => { if (zone) locate(zone); }}>{t("editorLocateIn3D")}</button>
        <button disabled={!zone} onClick={() => { if (zone) useProject.getState().select(zone.id); }}>{t("editorEditZoneAndManageItsAreas")}</button>
        <button disabled={index === 0} onClick={() => reorderCheckpoint(track.id, uid, 'up')}>{t("editorMoveUp")}</button>
        <button disabled={!next} onClick={() => reorderCheckpoint(track.id, uid, 'down')}>{t("editorMoveDown")}</button>
      </div>
      <JumpEditor selector={node.nextCheckpoint} track={track} change={nextCheckpoint => update({ nextCheckpoint })} />
      {(!node.nextCheckpoint || node.nextCheckpoint.selectorType === 'NextIndex') &&
        <p>{next ? t('nextNodeLabel', next.label || next.id || next.uid) : t("editorEndOfTrack")}</p>}
      {([['category', t("editorCategory")], ['activate', t("editorEnableTrackactivate"), t("editorEnableTheSpecifiedTrackAfterCompleting")], ['deactivate', t("editorDisableTrackdeactivate"), t("editorDisableTheSpecifiedTrackAfterCompleting")], ['comment', t("editorNotes")]] as const)
        .map(([key, label, hint]) => <DraftField key={key} label={label} hint={hint} value={node[key] ?? ''} multiline={key === 'comment'}
          commit={value => update({ [key]: value.trim() ? value : null })} />)}
      {([['rpCondition', t("editorRequiredRPrpCondition"), t("editorTheNodeCanAdvanceOnceThe")], ['missionCountCondition', t("editorRequiredMissionCompletionsmissionCountCondition"), t("editorTheNodeCanAdvanceOnceThe2")]] as const).map(([key, label, hint]) =>
        <DraftField numeric key={key} label={label} hint={hint} value={String(node[key] ?? '')} validate={numberError}
          commit={value => update({ [key]: numberValue(value) ?? null })} />)}
    </div> : <div className="checkpoint-fields" key={tab} role="tabpanel" aria-label={tab === 'condition' ? t("editorArrivalConditions") : t("editorTravelConditions")}>
      {tab === 'travelCondition' && <label className="project-check"><input type="checkbox" checked={!!node.travelCondition}
        onChange={event => update({ travelCondition: event.target.checked ? {} : null })} />{t("editorEnableTravelConditionstravelCondition")}<FieldHelp text={t("editorCheckTheseConditionsAndRunThe")} /></label>}
      {tab === 'travelCondition' && !node.travelCondition ? travelDescription :
        <ConditionInspector key={uid} block={node[tab] ?? {}} track={track} zones={zones}
          zone={zone} travel={tab === 'travelCondition'} update={patch => update({ [tab]: { ...node[tab], ...patch } })}
          descriptions={tab === 'travelCondition' ? travelDescription : <div className="checkpoint-descriptions">
            {travelDescription}
            <DraftField className="description-field-card"
              label={t("editorArrivalPromptInsideTheRing")}
              labelContent={descriptionHeader(t("editorArrivalPrompt"), t("editorInsideTheRing"), 'inside', 'condition.description', arrivalHint)}
              ariaLabel={t("editorInGameUpperRightPromptdescription")} value={node.condition?.description ?? ''}
              multiline rows={2} placeholder={t("editorExampleEnterTheRingAndCheck")}
              commit={description => update({ condition: { ...node.condition, description } })} />
          </div>} />}
    </div>}
  </div>;
}

