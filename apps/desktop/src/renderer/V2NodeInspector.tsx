import { translate, useI18n, type MessageKey } from './i18n';
import type { UiLocale } from '../shared/desktop-api';
import { v2FlowSummary } from './i18n/flow-summary';
import { adjustOptionLabels, npcActionLabel, v2NodeIntent } from './i18n/dictionaries';
import { useState } from 'react';
import type { CheckpointNode, MissionTrack, ZoneDef } from '../shared/contracts';
import { v2Catalog } from '../shared/dictionaries';
import { computeSubtitleTotalDurationSec, getV2Extensions, getV2NodeConfig } from '../shared/v2-model';
import type { V2ActionItem, V2ChatMessage, V2NodeConfig, V2NodeType, V2SpatialPoint } from '../shared/v2-contracts';
import { OptionSelect } from './ActionEditor';
import { DraftField, FieldHelp } from './DraftField';
import { useProject } from './project-store';
import { useStudio } from './store';
import { V2ActionListEditor, V2IntentSelect, V2OrderedList, V2Toggle } from './V2ActionListEditor';
import { V2Number, V2SpatialPicker } from './V2SpatialPicker';

export function getV2NodeIntents(locale: UiLocale = 'zh-CN') {
  return v2Catalog.nodeTypes.map(item => {
    const intent = v2NodeIntent(item.id as V2NodeType, locale);
    return locale === 'zh-CN' ? { ...intent, label: intent.label + '（' + item.labelEn + '）' } : intent;
  });
}

export const v2NodeIntents = getV2NodeIntents();

export function v2NodeSummary(config: V2NodeConfig, locale: UiLocale = 'zh-CN', templateName?: string) {
  return config.nodeType === 'stageWarp' && locale === 'zh-CN'
    ? config.destination.stage : v2FlowSummary(config, templateName, locale);
}

const id = () => crypto.randomUUID();
const symbolError = (value: string) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(value) ? '' : translate("editorUseLettersDigitsAndUnderscoresStart");

function Text({ label, value, change, multiline }: {
  label: string; value?: string | null; change(value: string): void; multiline?: boolean;
}) {
  return <DraftField label={label} hint={label} value={value ?? ''} commit={change} multiline={multiline} />;
}

function NodeFields({ config, save, locate, track, node, actionsOnly }: {
  config: V2NodeConfig; save(config: V2NodeConfig): boolean; locate(point: V2SpatialPoint): void;
  track: MissionTrack; node: CheckpointNode; actionsOnly: boolean;
}) {
  const { t, locale } = useI18n();
  const messageSenders = [{ id: 'npc', labelZh: t("editorContact") }, { id: 'player', labelZh: t("editorPlayer") }, { id: 'system', labelZh: t("editorSystem") }] as const;
  const npcOperations = [{ id: 'spawn', labelZh: t("editorSpawn") }, { id: 'move', labelZh: t("editorLeadTheWay") }, { id: 'action', labelZh: t("editorPlayAction") }, { id: 'despawn', labelZh: t("editorDespawn") }] as const;
  const violationOptions = [{ id: 'pause', labelZh: t("editorPauseTimer") }, { id: 'reset', labelZh: t("editorRestartTimer") }, { id: 'returnStart', labelZh: t("editorReturnToStart") }] as const;
  const zones = useProject(state => state.zones);
  const templates = useProject(state => getV2Extensions(state)?.npcCatalog);
  const patch = (fields: Partial<Omit<typeof config, 'nodeType'>>) => save({ ...config, ...fields });
  const actionList = (title: string, items: V2ActionItem[] | undefined, change: (items: V2ActionItem[]) => boolean) =>
    <V2ActionListEditor title={title} items={items ?? []} change={change} locate={locate} />;
  const panelPrompt = (value?: string) => <Text label={t("editorMissionPanelPromptpanelPrompt")} value={value}
    change={panelPrompt => patch({ panelPrompt })} multiline />;
  const branchWarning = (target?: string | null) => (!target || !track.checkpoints.some(item => item.id === target)) &&
    <small className="flow-warning">{t("editorConnectThisOptionSCanvasPort")}</small>;
  const defaultPoint: V2SpatialPoint = { stage: useStudio.getState().map?.meta.stageType ?? 'Apart', x: 0, y: 0, z: 0, yaw: 0 };
  const zoneOptions = zones.map(zone => ({ id: zone.id, labelZh: zone.label || zone.id }));

  if (actionsOnly) {
    switch (config.nodeType) {
      case 'objective': return <>
        {actionList(t("editorActionsWhenMetonMetActions"), config.onMetActions, onMetActions => patch({ onMetActions }))}
        {actionList(t("editorActionsOnViolationonViolateActions"), config.onViolateActions, onViolateActions => patch({ onViolateActions }))}
        {actionList(t("editorActionsOnCompletiononCompleteActions"), config.onCompleteActions, onCompleteActions => patch({ onCompleteActions }))}
      </>;
      case 'interact': return actionList(t("editorInteractionActionsonInteractActions"), config.onInteractActions, onInteractActions => patch({ onInteractActions }));
      case 'orgasmEdge': return <>
        {actionList(t("editorActionsOnEachEventonEachOrgasmActions"), config.onEachOrgasmActions, onEachOrgasmActions => patch({ onEachOrgasmActions }))}
        {actionList(t("editorActionsOnCompletiononCompleteActions"), config.onCompleteActions, onCompleteActions => patch({ onCompleteActions }))}
      </>;
      case 'actionStep': return actionList(t("editorActionSequenceactions"), config.actions, actions => patch({ actions }));
      default: return <p>{t("editorEditThisNodeUnderNodeContent")}</p>;
    }
  }

  switch (config.nodeType) {
    case 'objective': return <>
      <p className="v2-mechanism">{t("editorOutsideTheAreaThePlayerSees")}</p>
      {(config.durationSec ?? 0) > 0 && (!config.travelPrompt?.trim() || !config.arrivalPrompt?.trim()) &&
        <small className="flow-warning">{t("editorTheTimedChallengeIsMissingAn")}</small>}
      <OptionSelect label={t("editorTargetZonezoneId")} hint={t("editorThisZoneDeterminesWhenTheInside")} options={zoneOptions}
        value={node.zoneId} change={zoneId => useProject.getState().updateCheckpoint(track.id, node.uid, { zoneId })} />
      <Text label={t("editorTravelPromptOutsideTheAreatravelPrompt")} value={config.travelPrompt} change={travelPrompt => patch({ travelPrompt })} multiline />
      <Text label={t("editorTravelConditiontravelCondition")} value={config.travelCondition} change={travelCondition => patch({ travelCondition })} />
      <Text label={t("editorProgressPromptInsideTheAreaarrivalPrompt")} value={config.arrivalPrompt} change={arrivalPrompt => patch({ arrivalPrompt })} multiline />
      <Text label={t("editorCompletionConditionInsideTheAreacondition")} value={config.condition} change={condition => patch({ condition })} />
      <V2Number label={t("editorDurationSeconds")} value={config.durationSec ?? 0} min={0} change={durationSec => patch({ durationSec })} />
      <OptionSelect label={t("editorViolationBehaviorviolateBehavior")} value={config.violateBehavior ?? ''} options={violationOptions}
        change={value => patch({ violateBehavior: violationOptions.find(option => option.id === value)?.id })} />
      <Text label={t("editorViolationPromptfailPrompt")} value={config.failPrompt} change={failPrompt => patch({ failPrompt })} multiline />
      {config.violateBehavior === 'returnStart' && <OptionSelect label={t("editorReturnZonereturnZoneId")} value={config.returnZoneId ?? ''}
        options={zoneOptions} change={value => patch({ returnZoneId: value || null })} />}
      <V2Number label={t("editorCompletionRewardrp")} value={config.rp ?? 0} change={rp => patch({ rp })} />
      <V2Toggle label={t("editorShowProgressBarshowGauge")} value={config.showGauge} change={showGauge => patch({ showGauge })} />
      <V2Toggle label={t("editorHideMissionPanelhidePanel")} value={config.hidePanel} change={hidePanel => patch({ hidePanel })} />
    </>;
    case 'chat': return <>
      <p className="v2-mechanism">{config.blocking ? t("editorWaitForAReplyTheFlow") : t("editorSendMessagesInTheBackgroundAnd")}</p>
      <Text label={t("editorContactNamecontactName")} value={config.contactName} change={contactName => patch({ contactName })} />
      <V2Toggle label={t("editorWaitForPlayerReplyblocking")} value={config.blocking} change={blocking => patch({ blocking })} />
      {panelPrompt(config.panelPrompt)}
      <V2OrderedList<V2ChatMessage> title={t("editorMessageBubblesmessages")} items={config.messages} change={messages => patch({ messages })}
        create={() => ({ id: id(), sender: 'npc', text: t("editorNewMessage"), delaySec: 0 })} summary={item => item.text}
        editor={(item, update) => <>
          <OptionSelect label={t("editorSendersender")} options={messageSenders} value={item.sender} required change={value => {
            const sender = messageSenders.find(entry => entry.id === value)?.id;
            if (sender) update({ ...item, sender });
          }} />
          <Text label={t("editorMessageTexttext")} value={item.text} multiline change={text => update({ ...item, text })} />
          <V2Number label={t("editorDelaySeconds")} value={item.delaySec} min={0} change={delaySec => update({ ...item, delaySec })} />
        </>} />
      {config.blocking && <>
        {config.choices.some(item => !item.nextCheckpointId || !track.checkpoints.some(target => target.id === item.nextCheckpointId)) &&
          <small className="flow-warning">{t("editorSomeRepliesAreMissingValidConnections")}</small>}
        <V2OrderedList title={t("editorReplyChoiceschoices")} items={config.choices}
        change={choices => patch({ choices })} create={() => ({ id: id(), buttonText: t("editorNewReply") })}
        summary={item => item.buttonText} editor={(item, update) => <>
          <Text label={t("editorButtonTextbuttonText")} value={item.buttonText} change={buttonText => update({ ...item, buttonText })} />
          <Text label={t("editorReplyTextreplyText")} value={item.replyText} multiline change={replyText => update({ ...item, replyText })} />
          {branchWarning(item.nextCheckpointId)}
        </>} />
      </>}
    </>;
    case 'npc': return <>
      <OptionSelect label={t("editorNPCOperationoperation")} options={npcOperations} value={config.operation} required change={value => {
        const operation = npcOperations.find(item => item.id === value)?.id;
        if (operation) patch({ operation });
      }} />
      <DraftField label={t("editorNPCVariablenpcVar")} value={config.npcVar} hint={t("editorReuseTheSameVariableAcrossNodes")}
        validate={symbolError} commit={npcVar => patch({ npcVar })} />
      <OptionSelect label={t("editorNPCTemplatetemplateId")} hint={t("editorSelectAnNPCAppearanceSavedIn")} options={(templates ?? []).map(item => ({
        id: item.id, labelZh: item.name,
      }))} value={config.templateId ?? ''} change={value => patch({ templateId: value || null })} />
      <button onClick={() => useStudio.getState().setNpcManagerOpen(true)}>{t("editorOpenNPCTemplateLibrary")}</button>
      {panelPrompt(config.panelPrompt)}
      {(config.operation === 'spawn' || config.spawnPoint) && <>
        <V2SpatialPicker title={t("editorSpawnPointspawnPoint")} point={config.spawnPoint ?? defaultPoint} locate={locate} change={spawnPoint => patch({ spawnPoint })} />
        <V2Number label={t("editorSpawnDelaySeconds")} value={config.spawnDelaySec ?? 0} min={0} change={spawnDelaySec => patch({ spawnDelaySec })} />
      </>}
      {new Set([config.spawnPoint?.stage, ...(config.waypoints ?? []).map(item => item.stage)].filter(Boolean)).size > 1 &&
        <small className="flow-warning">{t("editorWaypointsSpanMultipleMapsMakeSure")}</small>}
      <V2OrderedList title={t("editorRouteWaypointswaypoints")} items={config.waypoints ?? []} change={waypoints => patch({ waypoints })}
        create={() => ({ ...(config.waypoints?.at(-1) ?? config.spawnPoint ?? defaultPoint), id: id(), label: t("editorNewWaypoint") })}
        summary={item => item.label + ' · ' + item.stage} editor={(item, update) => <>
          <Text label={t("editorWaypointNamelabel")} value={item.label} change={label => update({ ...item, label })} />
          <V2SpatialPicker title={t("editorWaypointPositionwaypoint")} point={{ ...item, yaw: item.yaw ?? 0 }} locate={locate}
            change={point => update({ ...item, ...point })} />
          <V2Number label={t("editorCorrectionOffsetM")} value={item.compensationOffsetM ?? 0} min={0} max={5}
            change={compensationOffsetM => update({ ...item, compensationOffsetM })} />
          <V2Number label={t("editorWaitTimeSeconds")} value={item.waitSec ?? 0} min={0} change={waitSec => update({ ...item, waitSec })} />
          <OptionSelect label={t("editorActionOnArrivalactionOnArrive")} options={adjustOptionLabels(v2Catalog.npcActions, locale, npcActionLabel)} value={item.actionOnArrive ?? ''}
            change={value => update({ ...item, actionOnArrive: value || null })} />
        </>} />
      <V2Toggle label={t("editorWaitForThePlayerToCatchwaitForPlayer")} value={config.waitForPlayer} change={waitForPlayer => patch({ waitForPlayer })} />
      <V2Number label={t("editorFollowDistanceM")} value={config.followDistanceM ?? 3} min={0.5} max={20}
        change={followDistanceM => patch({ followDistanceM })} />
      <V2Number label={t("editorArrivalRadiusM")} value={config.arrivalRadiusM ?? 1} min={0.2} max={10}
        change={arrivalRadiusM => patch({ arrivalRadiusM })} />
      <V2Toggle label={t("editorStopAtTheFinalWaypointstopAtEnd")} value={config.stopAtEnd} change={stopAtEnd => patch({ stopAtEnd })} />
      <OptionSelect label={t("editorActionToPlayactionName")} options={adjustOptionLabels(v2Catalog.npcActions, locale, npcActionLabel)} value={config.actionName ?? ''}
        change={value => patch({ actionName: value || null })} />
    </>;
    case 'interact': return <>
      <p className="v2-mechanism">{t("editorThePlayerCanPressFWithin")}</p>
      <V2SpatialPicker title={t("editorInteractionPositionpoint")} point={config.point} locate={locate} change={point => patch({ point })} />
      <V2Number label={t("editorInteractionRadiusM")} value={config.radius} min={0.01} change={radius => patch({ radius })} />
      <Text label={t("editorPressFPromptpromptText")} value={config.promptText} change={promptText => patch({ promptText })} />
      <Text label={t("editorTravelPrompttravelPrompt")} value={config.travelPrompt} change={travelPrompt => patch({ travelPrompt })} />
      <Text label={t("editorInteractionPrerequisiterequireCondition")} value={config.requireCondition} change={requireCondition => patch({ requireCondition })} />
      <V2Toggle label={t("editorHideInteractionOutlinehideOutline")} value={config.hideOutline} change={hideOutline => patch({ hideOutline })} />
      <V2Toggle label={t("editorHideCompassDirectionshideCompass")} value={config.hideCompass} change={hideCompass => patch({ hideCompass })} />
      {config.options?.some(item => !item.nextCheckpointId || !track.checkpoints.some(target => target.id === item.nextCheckpointId)) &&
        <small className="flow-warning">{t("editorSomeInteractionOptionsAreMissingValid")}</small>}
      <V2OrderedList title={t("editorInteractionOptionsoptions")} items={config.options ?? []} change={options => patch({ options })}
        create={() => ({ id: id(), label: t("editorNewOption") })} summary={item => item.label} editor={(item, update) => <>
          <Text label={t("editorOptionTextlabel")} value={item.label} change={label => update({ ...item, label })} />
          {branchWarning(item.nextCheckpointId)}
        </>} />
    </>;
    case 'subtitle': {
      const blackscreen = config.blackscreen ?? { enabled: false, fadeInSec: 0, durationSec: 1, fadeOutSec: 0 };
      return <>
        <p className="v2-mechanism">{t('subtitleQueueTiming', computeSubtitleTotalDurationSec(config).toFixed(2))}{' '}
          {config.waitForCompletion ? t("editorAdvanceWhenPlaybackFinishes") : t("editorContinueWhileSubtitlesPlay")}</p>
        <V2Toggle label={t("editorWaitForSubtitlesToFinishwaitForCompletion")} value={config.waitForCompletion}
          change={waitForCompletion => patch({ waitForCompletion })} />
        <V2OrderedList title={t("editorSubtitleLineslines")} items={config.lines} change={lines => patch({ lines })}
          create={() => ({ id: id(), text: t("editorNewSubtitle"), delaySec: 0, durationSec: 2 })}
          summary={item => `${item.text} · +${item.delaySec}s / ${item.durationSec}s`} editor={(item, update) => <>
            <Text label={t("editorSpeakerspeaker")} value={item.speaker} change={speaker => update({ ...item, speaker })} />
            <Text label={t("editorSubtitleTexttext")} value={item.text} multiline change={text => update({ ...item, text })} />
            <V2Number label={t("editorGapBeforeLineSeconds")} value={item.delaySec} min={0} change={delaySec => update({ ...item, delaySec })} />
            <V2Number label={t("editorDisplayTimeSeconds")} value={item.durationSec} min={0.01} change={durationSec => update({ ...item, durationSec })} />
            <Text label={t("editorTextColorcolor")} value={item.color} change={color => update({ ...item, color })} />
          </>} />
        <V2Toggle label={t("editorEnableFadeToBlackblackscreen")} value={blackscreen.enabled}
          change={enabled => patch({ blackscreen: { ...blackscreen, enabled } })} />
        {blackscreen.enabled && <>
          {([['fadeInSec', t("editorFadeInTimeSeconds")], ['durationSec', t("editorHoldTimeSeconds")], ['fadeOutSec', t("editorFadeOutTimeSeconds")]] as const).map(([key, label]) =>
            <V2Number key={key} label={`${label}（${key}）`} min={0} value={blackscreen[key]}
              change={value => patch({ blackscreen: { ...blackscreen, [key]: value } })} />)}
          <Text label={t("editorTransitionColorcolor")} value={blackscreen.color} change={color => patch({ blackscreen: { ...blackscreen, color } })} />
        </>}
      </>;
    }
    case 'orgasmEdge': return <>
      <p className="v2-mechanism">{t("editorListeningStartsWhenTheNodeIs")}</p>
      {!node.nextCheckpoint && track.checkpoints.at(-1)?.uid === node.uid &&
        <small className="flow-warning">{t("editorThisListenerHasNoOutgoingConnection")}</small>}
      <V2Number label={t("editorTargetCounttargetCount")} value={config.targetCount} min={1} max={50} step={1} change={targetCount => patch({ targetCount })} />
      {panelPrompt(config.panelPrompt)}
      <V2Toggle label={t("editorCountOnlyInsideTheZonerequireInsideZone")} value={config.requireInsideZone} change={requireInsideZone => patch({ requireInsideZone })} />
      {config.requireInsideZone && <OptionSelect label={t("editorCountingZonezoneId")} value={node.zoneId} options={zoneOptions}
        change={zoneId => useProject.getState().updateCheckpoint(track.id, node.uid, { zoneId })} />}
      <V2Toggle label={t("editorShowProgressBarshowGauge")} value={config.showGauge} change={showGauge => patch({ showGauge })} />
      <V2Number label={t("editorRewardPerEventrpPerOrgasm")} value={config.rpPerOrgasm ?? 0} change={rpPerOrgasm => patch({ rpPerOrgasm })} />
    </>;
    case 'stageWarp': return <>
      <p className="v2-mechanism">{t("editorAfterTheNewMapLoadsThe")}</p>
      <V2SpatialPicker title={t("editorSafeDestinationdestination")} point={config.destination} locate={locate} change={destination => patch({ destination })} />
      <OptionSelect label={t("editorTimeOfDaydaytime")} value={config.daytime == null ? '' : String(config.daytime)}
        options={[{ id: 'true', labelZh: t("editorDay") }, { id: 'false', labelZh: t("editorNight") }]} empty={t("editorUseMapDefault")}
        change={value => patch({ daytime: value ? value === 'true' : null })} />
      <V2Toggle label={t("editorFadeToBlackDuringTransitionuseBlackscreen")} value={config.useBlackscreen} change={useBlackscreen => patch({ useBlackscreen })} />
      <V2Number label={t("editorPositionLockTimeSeconds")} min={0.2} max={5} value={config.lockDurationSec}
        change={lockDurationSec => patch({ lockDurationSec })} />
      {panelPrompt(config.panelPrompt)}
    </>;
    case 'actionStep': return <>
      <Text label={t("editorActionSummarysummary")} value={config.summary} change={summary => patch({ summary })} />
      <V2Number label={t("editorDelayAfterActionsSeconds")} value={config.delayAfterSec ?? 0} min={0}
        change={delayAfterSec => patch({ delayAfterSec })} />
      {actionList(t("editorActionSequenceactions"), config.actions, actions => patch({ actions }))}
    </>;
    case 'rawCode': return <>
      <DraftField className="v2-code" label={t("editorCustomScriptcode")} hint={t("editorAdvancedScriptSnippetSavedToThis")} value={config.code}
        multiline rows={10} commit={code => patch({ code })} />
      <V2Toggle label={t("editorContinueAfterExecutionautoContinue")} value={config.autoContinue} change={autoContinue => patch({ autoContinue })} />
      <Text label={t("editorNotesnotes")} value={config.notes} multiline change={notes => patch({ notes })} />
    </>;
  }
}

export function V2NodeInspector({ track, node, locate }: {
  track: MissionTrack; node: CheckpointNode; locate(point: V2SpatialPoint): void;
}) {
  const { t, locale } = useI18n();
  const tab = useStudio(state => state.v2InspectorSectionTab);
  const setTab = useStudio(state => state.setV2InspectorSectionTab);
  const [status, setStatus] = useState<MessageKey | ''>('');
  const config = getV2NodeConfig(node);
  const intents = getV2NodeIntents(locale);
  const saved = (success: boolean) => {
    setStatus(success ? "editorSavedToProject" : "editorCheckTheFieldValuesAndTry");
    return success;
  };
  return <div className="project-details v2-panel" data-v2-inspector data-v2-section={tab}>
    <h3 className="inspector-mode-title" data-project-mode="v2">{t("editorV2NodeProperties")}</h3>
    <DraftField label={t("editorNodeTitlelabel")} value={node.label ?? ''} hint={t("editorTitleShownOnTheCanvasCard")}
      commit={label => saved(useProject.getState().updateCheckpoint(track.id, node.uid, { label }))} />
    <DraftField label={t("editorNodeIDid")} value={node.id ?? ''} hint={t("editorConnectionsAndJumpsReferenceThisID")}
      validate={value => !value.trim() || track.checkpoints.some(item => item.uid !== node.uid && item.id === value.trim()) ? t("editorEnterAUniqueNodeID") : ''}
      commit={value => saved(useProject.getState().updateCheckpoint(track.id, node.uid, { id: value.trim() }))} />
    <V2IntentSelect label={t("editorNodeTypenodeType")} options={intents} value={config?.nodeType ?? ''}
      change={type => saved(useProject.getState().convertCheckpointV2Type(track.id, node.uid, type))} />
    <div role="tablist" aria-label={t("editorV2InspectorTabs")} className="v2-controls">
      {([['basic', t("editorNodeContent")], ['actions', t("editorNodeActions")]] as const).map(([key, label]) =>
        <button key={key} role="tab" type="button" aria-selected={tab === key} onClick={() => setTab(key)}>{label}</button>)}
    </div>
    {status && <output className="v2-status" role="status">{t(status)}</output>}
    {config && <>
      <p className="v2-mechanism">{intents.find(item => item.id === config.nodeType)?.timingBadge}
        <FieldHelp text={intents.find(item => item.id === config.nodeType)?.help ?? ''} /></p>
      <NodeFields key={config.nodeType + ':' + tab} {...{ config, track, node, locate }} actionsOnly={tab === 'actions'}
        save={next => saved(useProject.getState().updateCheckpointV2(track.id, node.uid, next))} />
    </>}
  </div>;
}
