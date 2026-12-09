import { useI18n } from './i18n';
import { useDockTitle } from './WorkspaceSplitters';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import {
  Background, BaseEdge, Controls, EdgeLabelRenderer, Handle, MiniMap, Position, ReactFlow, ReactFlowProvider,
  getBezierPath, useKeyPress, useReactFlow, useReactFlowStoreApi, useUpdateNodeInternals, type Edge, type EdgeProps, type Node, type OnNodesChange, type NodeProps, type XYPosition,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import type { MissionTrack, ZoneDef } from '../shared/contracts';
import { computeGroupBounds, flowGroupColors, readTrackFlowGroups, type FlowGroupDef } from '../shared/flow-groups';
import { buildTrackFlowGraph, searchCheckpoints, type FlowEdge } from '../shared/flow-graph';
import { summarizeValidation, type ValidationIssue } from '../shared/mission-validator';
import { findZoneReferences } from '../shared/project-model';
import { useProject } from './project-store';
import { useStudio } from './store';
import { v2Catalog } from '../shared/dictionaries';
import { extractV2NodeSpatialPoints, getV2Extensions, getV2NodeConfig } from '../shared/v2-model';
import type { V2SpatialPoint } from '../shared/v2-contracts';
import { FieldHelp } from './DraftField';
import { areaTypeLabel, stageLabel, v1ScriptLabel, v2NodeIntent } from './i18n/dictionaries';
import { v2NodeSummary } from './V2NodeInspector';
import { localizeIssue } from './i18n/validation';
import type { V2NodeType } from '../shared/v2-contracts';

type CardData = ReturnType<typeof buildTrackFlowGraph>['nodes'][number] & { search: 'none' | 'match' | 'dim'; linked: boolean; issues?: ValidationIssue[]; v2Mode: boolean };
type Card = Node<CardData, 'checkpoint'>;
type Jump = Edge<{ kind: FlowEdge['kind']; offset: number; hovered: boolean; sourceHandle?: string }, 'checkpointJump'>;

function V2FlowCard({ id, data, selected }: NodeProps<Card>) {
  const { t, locale } = useI18n();
  const { checkpoint, search, linked } = data;
  const config = getV2NodeConfig(checkpoint)!;
  const definition = v2NodeIntent(config.nodeType, locale);
  const templateName = useProject(state => config.nodeType === 'npc' ?
    getV2Extensions(state)?.npcCatalog.find(item => item.id === config.templateId)?.name : undefined);
  const branches = config.nodeType === 'chat' && config.blocking ?
    config.choices.map(item => ({ id: 'choice:' + item.id, label: item.buttonText })) :
    config.nodeType === 'interact' ? (config.options ?? []).map(item => ({ id: 'interact:' + item.id, label: item.label })) : [];
  const handleSignature = JSON.stringify(branches);
  const updateInternals = useUpdateNodeInternals();
  useEffect(() => { updateInternals(id); }, [handleSignature, id, updateInternals]);
  return <article className="checkpoint-card v2-flow-card nopan nokey" data-v2-node-type={config.nodeType}
    data-search={search} data-selected={selected} data-zone-linked={linked}
    style={{ '--v2-node-color': definition.color } as CSSProperties}>
    <Handle type="target" position={Position.Left} />
    <header><b title={definition.help}>{definition.label}</b><span title={definition.help}>?</span></header>
    <h3 title={checkpoint.label}>{checkpoint.label || checkpoint.id}</h3>
    <p title={definition.timingBadge}>{v2NodeSummary(config, locale, templateName)}</p>
    {data.danglingIds.length > 0 && <small className="flow-warning" title={data.danglingIds.join(', ')}>{t("danglingConnections")}</small>}
    <div className="v2-card-port"><span>{t("mainFlow")}</span><Handle type="source" position={Position.Right} /></div>
    {branches.map(branch => <div key={branch.id} className="v2-card-port" title={branch.label}>
      <span>{branch.label}</span><Handle type="source" position={Position.Right} id={branch.id} aria-label={branch.label} />
    </div>)}
  </article>;
}

const CheckpointFlowNode = memo(function CheckpointFlowNode(props: NodeProps<Card>) {
  return props.data.v2Mode && getV2NodeConfig(props.data.checkpoint) ? <V2FlowCard {...props} /> : <V1FlowCard {...props} />;
});

function V1FlowCard({ data, selected }: NodeProps<Card>) {
  const { t, locale } = useI18n();
  const { checkpoint, index, zone, danglingIds, search, linked, issues } = data;
  const { condition, travelCondition } = checkpoint;
  const stages = [...new Set(zone?.areas.map(area => stageLabel(area.stage, locale)))].join(' / ');
  const actions = [condition, travelCondition].flatMap(block =>
    [...(block?.onMetCondition ?? []), ...(block?.onViolateCondition ?? []), ...(block?.onComplete ?? [])]);
  const summary = condition?.description || condition?.condition || travelCondition?.description || travelCondition?.condition;
  const outfits = actions.filter(action => action.presetId || action.type === 'equipCosplay').length;
  const { errors, warnings } = summarizeValidation(issues ?? []);
  return <article className="checkpoint-card nopan nokey" data-search={search} data-selected={selected} data-zone-linked={linked}>
    <Handle type="target" position={Position.Left} />
    <header><b>#{index + 1}</b>{checkpoint.id && <code title={checkpoint.id}>{checkpoint.id}</code>}
      {danglingIds.length > 0 && <span className="flow-warning" title={danglingIds.join(', ')}>{t("dangling")}{danglingIds.length}</span>}
      {issues?.length ? <span className="checkpoint-validation" title={localizeIssue(issues[0], locale)}>
        {errors > 0 && <b className="validation-badge" data-severity="error">{t("error")}{errors}</b>}
        {warnings > 0 && <b className="validation-badge" data-severity="warning">{t("warning")}{warnings}</b>}
      </span> : null}
    </header>
    <h3 title={checkpoint.label}>{checkpoint.label || checkpoint.id || t("untitledNode")}</h3>
    <div className={zone ? 'flow-zone' : 'flow-zone flow-warning'} title={zone && [zone.label, ...zone.areas.map(area => area.type === 'stage' ? stageLabel(area.stage, locale) :
      [stageLabel(area.stage, locale), areaTypeLabel(area.type, locale), area.type === 'cuboid' ? [area.x1, area.y1, area.z1, area.x2, area.y2, area.z2, area.w, area.h].join(', ')
        : [area.x, area.y, area.z, area.r, area.type === 'cylinder' ? area.h : undefined].filter(value => value !== undefined).join(', '),
        area.outlineHidden && 'outlineHidden', area.compassHidden && 'compassHidden'].filter(Boolean).join(' · '))].filter(Boolean).join('\n')}>
      <i style={{ backgroundColor: zone?.color }} />
      {linked && <b className="flow-zone-linked" title={t("linkedTo3dSelection")}>3D</b>}
      <span>{zone ? zone.id : checkpoint.zoneId ? t("missing") + checkpoint.zoneId : t("noZoneLinked")}
        {stages && ' · ' + stages}</span>
    </div>
    <p title={summary}>{summary || t("noConditionSet")}</p>
    <div className="checkpoint-tags">
      {condition?.duration !== undefined && <span>{t("flowDuration", condition.duration)}</span>}
      {condition?.rp !== undefined && <span>RP {condition.rp}</span>}
      {actions.length > 0 && <span title={actions.map(action => v1ScriptLabel(action.type, locale)).join(', ')}>{t("actions")}{actions.length}</span>}
      {outfits > 0 && <span>{t("outfit")}{outfits}</span>}
      {(condition?.hidePanel || travelCondition?.hidePanel) && <span>{t("hidePanel")}</span>}
      {(condition?.hideProgress || travelCondition?.hideProgress) && <span>{t("hideProgress")}</span>}
    </div>
    {(checkpoint.activate || checkpoint.deactivate) && <div className="checkpoint-tags flow-cross-track">
      {checkpoint.activate && <span title={checkpoint.activate}>{t("enabled")}{checkpoint.activate}</span>}
      {checkpoint.deactivate && <span title={checkpoint.deactivate}>{t("disabled")}{checkpoint.deactivate}</span>}
    </div>}
    <Handle type="source" position={Position.Right} />
  </article>;
}

const edgeColors: Record<FlowEdge['kind'], string> = {
  nextIndex: '#8eabc4', specific: '#74dfd1', random: '#ba9af6', violate: '#fb8e88', travel: '#efc175', choice: '#78adf5', interactOption: '#6fd69b',
};

const CheckpointJump = memo(function CheckpointJump(props: EdgeProps<Jump>) {
  const { t } = useI18n();
  const { id, data, label, selected, source, target } = props;
  const kind = data?.kind ?? 'nextIndex';
  const dragStart = useProject(state => state.dragStart);
  const branch = data?.sourceHandle;
  const choice = (kind === 'interactOption' || kind === 'choice') && typeof label === 'string' ? /^\p{Script=Han}+(\d+)(.*)$/u.exec(label) : null;
  const edgeLabel = kind === 'specific' ? t('flowJump') : kind === 'random' ? t('flowRandom', String(label).split(' ').at(-1) ?? '')
    : kind === 'nextIndex' ? t('flowSequential') : kind === 'travel' ? t('flowTravelJump')
    : kind === 'violate' ? t('flowViolationJump') : choice ? t('flowChoice', choice[1]) + choice[2] : label;
  const editable = kind === 'specific' || kind === 'random' || !!branch;
  const color = edgeColors[kind];
  const offset = branch ? 0 : data?.offset ?? 0;
  const { sourceX, sourceY, targetX, targetY } = props;
  const backwards = sourceX > targetX && (kind === 'violate' || editable);
  const top = Math.min(sourceY, targetY) - (kind === 'violate' ? 108 : 87) - Math.abs(offset);
  const [path, x, y] = backwards ? [
    'M ' + sourceX + ',' + sourceY +
    ' C ' + (sourceX + 38) + ',' + sourceY + ' ' + (sourceX + 38) + ',' + top + ' ' + sourceX + ',' + top +
    ' H ' + targetX +
    ' C ' + (targetX - 38) + ',' + top + ' ' + (targetX - 38) + ',' + targetY + ' ' + targetX + ',' + targetY,
    (sourceX + targetX) / 2, top,
  ] : getBezierPath({ ...props, sourceY: sourceY + offset, targetY: targetY + offset });
  const remove = () => {
    const state = useProject.getState();
    if (!state.activeTrackId) return;
    if (branch) state.disconnectBranchCheckpoint(state.activeTrackId, source, branch);
    else state.disconnectTrackCheckpoints(state.activeTrackId, source, target);
  };
  return <>
    <BaseEdge id={id} path={path} style={{ stroke: color, strokeWidth: selected ? 3 : 2,
      strokeDasharray: editable ? undefined : '6 5' }} />
    <EdgeLabelRenderer><div className="checkpoint-edge-label nodrag nopan" data-kind={kind} data-selected={selected} data-hovered={data?.hovered}
      style={{ transform: 'translate(-50%, -50%) translate(' + x + 'px, ' + y + 'px)', color }}>
      {edgeLabel}{(kind === 'nextIndex' || kind === 'specific' || !!branch) && <button className="checkpoint-edge-insert"
        disabled={!!dragStart} aria-label={t("insertNodeHere")} title={t("insertANewNodeOnThisConnection")} onClick={event => {
          event.stopPropagation();
          const state = useProject.getState();
          if (!state.activeTrackId) return;
          if (branch) state.insertCheckpointOnBranch(state.activeTrackId, source, branch, target);
          else if ((kind === 'nextIndex' || kind === 'specific') && state.insertCheckpointBetween(state.activeTrackId, source, target, kind)) {
            useStudio.getState().setCheckpointInspectorTab('basic');
          }
        }}><span aria-hidden="true" /></button>}{selected && editable && <button aria-label={t("disconnect")} onClick={remove}>×</button>}
    </div></EdgeLabelRenderer>
  </>;
});

type GroupGesture = { id: string; dx: number; dy: number; resize: boolean };
type GroupNode = Node<{
  group: FlowGroupDef;
  trackId: string;
  active: boolean;
  locked: boolean;
  select(): void;
  setPreview(value: GroupGesture | null): void;
}, 'flowGroup'>;
type FlowNode = Card | GroupNode;

const FlowGroupNode = memo(function FlowGroupNode({ data }: NodeProps<GroupNode>) {
  const { t } = useI18n();
  const { group, trackId, active, locked, select, setPreview } = data;
  const [title, setTitle] = useState<string | null>(null);
  const gesture = useRef<{ x: number; y: number; zoom: number; resize: boolean } | null>(null);
  const draggedTitle = useRef(false);
  const { getZoom } = useReactFlow();
  const update = (patch: Partial<Omit<FlowGroupDef, 'id'>>) =>
    useProject.getState().updateFlowGroup(trackId, group.id, patch);
  const start = (event: PointerEvent<HTMLElement>, resize: boolean, fromTitle = false) => {
    if (event.button !== 0 || event.shiftKey || locked ||
      (!fromTitle && !resize && (event.target as HTMLElement).closest('button, input'))) return;
    event.stopPropagation();
    draggedTitle.current = false;
    select();
    gesture.current = { x: event.clientX, y: event.clientY, zoom: getZoom(), resize };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const delta = (event: PointerEvent<HTMLElement>, start: NonNullable<typeof gesture.current>) => ({
    id: group.id, dx: (event.clientX - start.x) / start.zoom, dy: (event.clientY - start.y) / start.zoom, resize: start.resize,
  });
  const finish = (event: PointerEvent<HTMLElement>, commit: boolean) => {
    const start = gesture.current;
    if (!start) return;
    gesture.current = null;
    setPreview(null);
    if (!commit) return;
    const { dx, dy } = delta(event, start);
    if (Math.hypot(dx, dy) * start.zoom < 3) return;
    draggedTitle.current = true;
    if (start.resize) update({ width: Math.max(240, group.width + dx), height: Math.max(110, group.height + dy) });
    else useProject.getState().moveFlowGroup(trackId, group.id, { x: group.x + dx, y: group.y + dy });
  };
  return <div className="flow-group flow-group-node nopan nodrag" data-active={active} data-group-id={group.id}
    style={{ '--group-color': group.color } as CSSProperties}
    onPointerDown={event => start(event, false)}
    onPointerMove={event => {
      const start = gesture.current;
      if (!start) return;
      const next = delta(event, start);
      setPreview(Math.hypot(next.dx, next.dy) * start.zoom >= 3 ? next : null);
    }}
    onPointerUp={event => finish(event, true)}
    onPointerCancel={event => finish(event, false)}
    onLostPointerCapture={event => finish(event, false)}>
    <header>
      {title === null ? <button className="flow-group-title" title={group.title} disabled={locked}
        onPointerDown={event => start(event, false, true)}
        onClick={event => {
          if (event.detail && draggedTitle.current) return;
          select();
          setTitle(group.title);
        }}>
        {group.title}
      </button> : <input aria-label={t("groupTitle")} autoFocus value={title} onFocus={event => event.currentTarget.select()}
        onChange={event => setTitle(event.target.value)}
        onBlur={() => { if (title.trim()) update({ title: title.trim() }); setTitle(null); }}
        onKeyDown={event => {
          if (event.key === 'Enter') event.currentTarget.blur();
          if (event.key === 'Escape') setTitle(null);
        }} />}
      <span>{group.memberUids.length}{t("nodes")}</span>
      <button className="flow-group-color" aria-label={t("changeGroupColor")} title={t("changeGroupColor")} disabled={locked}
        onClick={() => {
          const index = flowGroupColors.findIndex(color => color === group.color);
          update({ color: flowGroupColors[(index + 1) % flowGroupColors.length] });
        }} />
      <button disabled={locked} onClick={() => useProject.getState().deleteFlowGroup(trackId, group.id)}>{t("ungroup")}</button>
    </header>
    <button className="flow-group-resize nodrag nopan" title={t("dragToResizeGroup")} aria-label={t("resizeGroup")} disabled={locked}
      onPointerDown={event => start(event, true)} />
  </div>;
});

const nodeTypes = { checkpoint: CheckpointFlowNode, flowGroup: FlowGroupNode };
const edgeTypes = { checkpointJump: CheckpointJump };
const fitViewOptions = {
  padding: { top: '64px', bottom: '18px', left: '48px', right: '36px' },
  maxZoom: 1,
} as const;

function NodeTypeSelect({ change }: { change(type: V2NodeType): void }) {
  const { t, locale } = useI18n();
  const intents = v2Catalog.nodeTypes.map(item => v2NodeIntent(item.id as V2NodeType, locale));
  const categories = [...new Set(intents.map(intent => intent.category))];
  const label = t('addV2Node');
  return <label><span>{label}<FieldHelp text={t('flowChooseIntent')} /></span>
    <select aria-label={label} value="" onChange={event => {
      const intent = intents.find(item => item.id === event.target.value);
      if (intent) change(intent.id);
    }}>
      <option value="" disabled>{t('flowChooseIntent')}</option>
      {categories.map(category => <optgroup key={category} label={category}>
        {intents.filter(intent => intent.category === category).map(intent => <option key={intent.id} value={intent.id} title={intent.help}>{intent.label}</option>)}
      </optgroup>)}
    </select>
  </label>;
}

function TrackCanvas({ track, locate3D, locatePoint, issues }: {
  track: MissionTrack; locate3D(zone: ZoneDef): void; locatePoint(point: V2SpatialPoint): void; issues: readonly ValidationIssue[];
}) {
  const { t } = useI18n();
  const v2 = useProject(state => state.meta.mode === 'v2');
  const link3D = useStudio(state => state.link3D);
  const flowFocus = useStudio(state => state.flowFocus);
  const selectedZoneId = useProject(state => state.selectedZoneId);
  const zones = useProject(state => state.zones);
  const selectedTarget = useProject(state => state.selectedTarget);
  const dragStart = useProject(state => state.dragStart);
  const [query, setQuery] = useState('');
  const [searchIndex, setSearchIndex] = useState(0);
  const [selectedEdge, setSelectedEdge] = useState<string>();
  const [hoveredEdge, setHoveredEdge] = useState<string>();
  const [positions, setPositions] = useState<Record<string, XYPosition>>({});
  const [selection, setSelection] = useState<{ primary?: string; uids: string[] }>();
  const [activeGroupId, setActiveGroupId] = useState<string | null>(null);
  const [groupPreview, setGroupPreview] = useState<GroupGesture | null>(null);
  const dragOriginsRef = useRef<Record<string, XYPosition> | null>(null);
  const selectionStart = useRef<XYPosition | null>(null);
  const { selectionStore } = useReactFlowStoreApi();
  const [fitRequest, setFitRequest] = useState(0);
  const [fitOnMount] = useState(() => useStudio.getState().flowFocus?.trackId !== track.id);
  const { fitView, getNodesBounds, setCenter, getZoom, screenToFlowPosition, viewportInitialized } = useReactFlow<FlowNode, Jump>();
  const linkedUids = useMemo(() => new Set(selectedZoneId ? findZoneReferences([track], selectedZoneId)
    .flatMap(reference => 'checkpointUid' in reference ? [reference.checkpointUid] : []) : []), [track, selectedZoneId]);
  const graph = useMemo(() => buildTrackFlowGraph(track, zones), [track, zones]);
  const matches = useMemo(() => searchCheckpoints(track, query), [track, query]);
  const selectedUid = selectedTarget.kind === 'checkpoint' && selectedTarget.trackId === track.id ? selectedTarget.uid : undefined;
  const issuesByUid = useMemo(() => {
    const byUid = new Map<string, ValidationIssue[]>();
    for (const issue of issues) {
      if (issue.target.kind !== 'checkpoint' || issue.target.trackId !== track.id) continue;
      const list = byUid.get(issue.target.uid) ?? [];
      list.push(issue);
      byUid.set(issue.target.uid, list);
    }
    return byUid;
  }, [issues, track.id]);
  const selectedUids = useMemo(() =>
    (selection && selection.primary === selectedUid ? selection.uids : selectedUid ? [selectedUid] : [])
      .filter(uid => track.checkpoints.some(node => node.uid === uid)),
    [selection, selectedUid, track.checkpoints]);
  const groups = useMemo(() => readTrackFlowGroups(track), [track]);
  const activeGroup = groups.find(group => group.id === activeGroupId);
  const [measurements, setMeasurements] = useState<ReadonlyMap<string, NonNullable<FlowNode['measured']>>>(() => new Map());
  const onNodesChange = useCallback<OnNodesChange<FlowNode>>(changes => {
    setMeasurements(previous => {
      let next: Map<string, NonNullable<FlowNode['measured']>> | undefined;
      for (const change of changes) {
        if (change.type !== 'dimensions' || !change.dimensions) continue;
        const size = (next ?? previous).get(change.id);
        if (size?.width === change.dimensions.width && size.height === change.dimensions.height) continue;
        next ??= new Map(previous);
        next.set(change.id, change.dimensions);
      }
      return next ?? previous;
    });
  }, []);

  const groupNodes = useMemo(() => {
    // Reserve a namespace disjoint from every checkpoint UID in this track.
    let groupPrefix = 'flow-group:';
    while (track.checkpoints.some(node => node.uid.startsWith(groupPrefix))) groupPrefix += ':';
    return groups.map((group): GroupNode => {
      const id = groupPrefix + group.id;
      return { id, type: 'flowGroup', zIndex: -1, draggable: false, selectable: false, deletable: false, connectable: false,
        position: { x: group.x, y: group.y }, width: group.width, height: group.height, measured: measurements.get(id),
        data: { group, trackId: track.id, active: group === activeGroup, locked: !!dragStart,
          select: () => {
            setActiveGroupId(group.id);
            setSelectedEdge(undefined);
          }, setPreview: setGroupPreview } };
    });
  }, [groups, track.checkpoints, track.id, measurements, activeGroup, dragStart]);
  const nodes = useMemo(() => {
    const matchingUids = new Set(matches.map(node => node.uid));
    return graph.nodes.map((data): Card => {
      const id = data.checkpoint.uid;
      return { id, type: 'checkpoint', position: data.checkpoint.position2d,
        initialWidth: 256, initialHeight: 158, measured: measurements.get(id),
        selected: selectedUids.includes(id), deletable: false, draggable: !dragStart,
        data: { ...data, v2Mode: v2, issues: issuesByUid.get(id), linked: linkedUids.has(id),
          search: !query.trim() ? 'none' : matchingUids.has(id) ? 'match' : 'dim' } };
    });
  }, [graph.nodes, matches, measurements, selectedUids, dragStart, v2, issuesByUid, linkedUids, query]);
  const flowNodes = useMemo(() => {
    const movingGroup = groupPreview && !groupPreview.resize && groups.find(group => group.id === groupPreview.id);
    const previewGroups = groupNodes.map(node => {
      if (!groupPreview || node.data.group.id !== groupPreview.id) return node;
      const { dx, dy, resize } = groupPreview;
      const { group } = node.data;
      return resize ? { ...node, width: Math.max(240, group.width + dx), height: Math.max(110, group.height + dy) } :
        { ...node, position: { x: group.x + dx, y: group.y + dy } };
    });
    return [...previewGroups, ...nodes.map(node => {
      const position = movingGroup && groupPreview && movingGroup.memberUids.includes(node.id)
        ? { x: node.position.x + groupPreview.dx, y: node.position.y + groupPreview.dy }
        : positions[node.id];
      return position ? { ...node, position } : node;
    })];
  }, [groupNodes, nodes, groups, groupPreview, positions]);
  const baseEdges = useMemo(() => {
    const parallelEdges = new Map<string, number>();
    return graph.edges.filter(edge => v2 || !edge.sourceHandle).map((edge): Jump => {
      const pair = JSON.stringify([edge.source, edge.target]);
      const index = parallelEdges.get(pair) ?? 0;
      parallelEdges.set(pair, index + 1);
      const editable = edge.kind === 'specific' || edge.kind === 'random' || !!edge.sourceHandle;
      return { ...edge, type: 'checkpointJump', data: { kind: edge.kind, sourceHandle: edge.sourceHandle,
        offset: index === 0 ? 0 : index * 24 - 60, hovered: false },
        selected: false, deletable: editable, selectable: editable };
    });
  }, [graph.edges, v2]);
  const edges = useMemo(() => baseEdges.map(edge => hoveredEdge === edge.id || selectedEdge === edge.id ?
    { ...edge, selected: selectedEdge === edge.id, data: { ...edge.data!, hovered: hoveredEdge === edge.id } } : edge),
  [baseEdges, hoveredEdge, selectedEdge]);
  const selectNode = (uid: string) => {
    setSelectedEdge(undefined);
    useProject.getState().selectTarget({ kind: 'checkpoint', trackId: track.id, uid });
  };
  const draggedPositions = (node: FlowNode) => {
    const origins = dragOriginsRef.current;
    if (!origins) return { [node.id]: node.position };
    const origin = origins[node.id];
    const dx = node.position.x - origin.x;
    const dy = node.position.y - origin.y;
    return Object.fromEntries(Object.entries(origins).map(([uid, position]) =>
      [uid, { x: position.x + dx, y: position.y + dy }]));
  };
  const insertRelative = (where: 'before' | 'after') => {
    if (selectedUid && useProject.getState().insertCheckpointRelative(track.id, selectedUid, where)) {
      setSelection(undefined);
      useStudio.getState().setCheckpointInspectorTab('basic');
    }
  };
  const createGroup = (memberUids: string[]) => {
    let bounds;
    if (!memberUids.length) {
      const box = surface.current?.getBoundingClientRect();
      const size = computeGroupBounds(track.checkpoints, []);
      const center = box ? screenToFlowPosition({ x: box.x + box.width / 2, y: box.y + box.height / 2 }) : { x: 0, y: 0 };
      bounds = { ...size, x: center.x - size.width / 2, y: center.y - size.height / 2 };
    }
    setActiveGroupId(useProject.getState().createFlowGroup(track.id, { memberUids, bounds }));
  };
  const surface = useRef<HTMLDivElement>(null);
  const shiftHeld = useKeyPress('Shift');
  function locate() {
    const match = matches[searchIndex % matches.length];
    if (!match) return;
    const { x, y, width, height } = getNodesBounds([match.uid]);
    setSelection(undefined);
    setActiveGroupId(null);
    selectNode(match.uid);
    void setCenter(x + width / 2, y + height / 2, { zoom: Math.max(0.85, getZoom()), duration: 300 });
    setSearchIndex(searchIndex + 1);
  }
  useEffect(() => {
    if (fitRequest) void fitView({ ...fitViewOptions, duration: 250 });
  }, [fitRequest, fitView]);
  useEffect(() => {
    if (!viewportInitialized || flowFocus?.trackId !== track.id || flowFocus.uid !== selectedUid) return;
    void fitView({ nodes: [{ id: flowFocus.uid }], padding: 0.2, maxZoom: 1, duration: 300 });
    useStudio.setState({ flowFocus: null });
  }, [viewportInitialized, flowFocus, track.id, selectedUid, fitView]);
  return <>
    <div className="flow-tools">
      <button aria-pressed={link3D} onClick={() => useStudio.setState({ link3D: !link3D })}>{t("link3d")}</button>
      {v2 ? <NodeTypeSelect change={type => {
        if (useProject.getState().addV2Checkpoint(track.id, type)) setFitRequest(request => request + 1);
      }} /> : <button className="flow-primary" disabled={!!dragStart} onClick={() => {
        useProject.getState().addCheckpoint(track.id);
        useStudio.getState().setCheckpointInspectorTab('basic');
        setFitRequest(request => request + 1);
      }}>{t("newNode")}</button>}
      <button disabled={selectedUids.length !== 1 || !!dragStart} onClick={() => insertRelative('before')}>{t("insertBefore")}</button>
      <button disabled={selectedUids.length !== 1 || !!dragStart} onClick={() => insertRelative('after')}>{t("insertAfter")}</button>
      {selectedUids.length > 1 && <output className="flow-selection-count">{t("flowSelectionCount", selectedUids.length)}</output>}
      <button disabled={!selectedUid || !!dragStart} onClick={() => {
        if (selectedUid) useProject.getState().duplicateCheckpoint(track.id, selectedUid);
        setFitRequest(request => request + 1);
      }}>{t("copy")}</button>
      <button disabled={!selectedUid || !!dragStart} onClick={() => {
        useProject.getState().deleteCheckpoints(track.id, selectedUids);
        setSelection(undefined);
      }}>{t("delete")}</button>
      <button disabled={!nodes.length || !!dragStart} onClick={() => {
        useProject.getState().autoLayoutTrack(track.id);
        setFitRequest(request => request + 1);
      }}>{t("autoLayout")}</button>
      <button disabled={!nodes.length} onClick={() => void fitView({ ...fitViewOptions, duration: 250 })}>{t("fitView")}</button>
      <button className="flow-primary" disabled={!!dragStart} onClick={() => createGroup(selectedUids)}>
        {selectedUids.length ? t("groups") : t("emptyGroup")}
      </button>
      {activeGroup && <>
        <button disabled={!!dragStart || selectedUids.every(uid => activeGroup.memberUids.includes(uid))} onClick={() => {
          const memberUids = [...new Set([...activeGroup.memberUids, ...selectedUids])];
          const bounds = computeGroupBounds(track.checkpoints, memberUids);
          const x = Math.min(activeGroup.x, bounds.x);
          const y = Math.min(activeGroup.y, bounds.y);
          useProject.getState().updateFlowGroup(track.id, activeGroup.id, { memberUids, x, y,
            width: Math.max(activeGroup.x + activeGroup.width, bounds.x + bounds.width) - x,
            height: Math.max(activeGroup.y + activeGroup.height, bounds.y + bounds.height) - y });
        }}>{t("addToGroup")}</button>
        <button disabled={!!dragStart} onClick={() => {
          useProject.getState().deleteFlowGroup(track.id, activeGroup.id);
        }}>{t("ungroupSelection")}</button>
      </>}
      <form className="flow-search" onSubmit={event => { event.preventDefault(); locate(); }}>
        <input aria-label={t("searchNodes")} placeholder={t("searchNodesPlaceholder")} value={query} onChange={event => {
          setQuery(event.target.value);
          setSearchIndex(0);
        }} />
        {query.trim() && <output aria-live="polite">{t("flowSearchCount", matches.length)}</output>}
        <button disabled={!query.trim() || !matches.length}>{t("locate")}</button>
      </form>
    </div>
    <div className="flow-surface" ref={surface} data-box-select={shiftHeld}>
      <ReactFlow<FlowNode, Jump>
        ariaLabelConfig={{
          'node.a11yDescription.default': t("flowNodeKeyboard"),
          'node.a11yDescription.keyboardDisabled': t("flowNodeKeyboard"),
          'node.a11yDescription.ariaLiveMessage': ({ x, y }) => t("flowNodeMoved", x, y),
          'edge.a11yDescription.default': t("flowEdgeKeyboard"),
          'controls.ariaLabel': t("flowViewControls"),
          'controls.zoomIn.ariaLabel': t("zoomIn"),
          'controls.zoomOut.ariaLabel': t("zoomOut"),
          'controls.fitView.ariaLabel': t("fitView"),
          'minimap.ariaLabel': t("flowMinimap"),
          'handle.ariaLabel': t("flowHandle"),
        }}
        nodes={flowNodes} onNodesChange={onNodesChange} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} forceColorMode="dark"
        fitView={fitOnMount} fitViewOptions={fitViewOptions} minZoom={0.05} maxZoom={2} nodesConnectable={!dragStart}
        selectionKeyCode="Shift" multiSelectionKeyCode={['Control', 'Meta', 'Shift']} deleteKeyCode={['Backspace', 'Delete']}
        onSelectionStart={() => {
          const rectangle = selectionStore.getState().userSelectionRect;
          selectionStart.current = rectangle ? { x: rectangle.startX, y: rectangle.startY } : null;
        }}
        onSelectionEnd={event => {
          const start = selectionStart.current;
          selectionStart.current = null;
          if (!start) return;
          const end = screenToFlowPosition({ x: event.clientX, y: event.clientY }, { snapToGrid: false });
          const uids = nodes.filter(node => {
            const { x, y, width, height } = getNodesBounds([node.id]);
            return x >= Math.min(start.x, end.x) && y >= Math.min(start.y, end.y) &&
              x + width <= Math.max(start.x, end.x) && y + height <= Math.max(start.y, end.y);
          }).map(node => node.id);
          const primary = uids.at(-1);
          setSelection({ primary, uids });
          if (primary) selectNode(primary);
          else useProject.getState().selectTarget({ kind: 'track', id: track.id });
        }}
        onNodeDrag={(_, node) => setPositions(draggedPositions(node))}
        onNodeClick={(event, node) => {
          if (node.type !== 'checkpoint') return;
          if (event.ctrlKey || event.metaKey || event.shiftKey) {
            const uids = selectedUids.includes(node.id) ? selectedUids.filter(uid => uid !== node.id) : [...selectedUids, node.id];
            const primary = uids.at(-1);
            setSelection({ primary, uids });
            if (primary) selectNode(primary);
            else useProject.getState().selectTarget({ kind: 'track', id: track.id });
            return;
          }
          setSelection(undefined);
          selectNode(node.id);
        }}
        onNodeDoubleClick={(event, node) => {
          if (node.type !== 'checkpoint') return;
          event.stopPropagation();
          selectNode(node.id);
          const state = useProject.getState();
          const zone = state.zones.find(item => item.id === node.data.checkpoint.zoneId);
          const layout = useStudio.getState().layout;
          if (link3D && !state.dragStart) {
            const points = v2 ? extractV2NodeSpatialPoints(node.data.checkpoint, state.zones) : [];
            const point = points.find(item => item.stage === useStudio.getState().map?.meta.stageType) ?? points[0];
            if (point) locatePoint(point);
            else if (zone) locate3D(zone);
          }
          const center = () => {
            const { x, y, width, height } = getNodesBounds([node.id]);
            void setCenter(x + width / 2, y + height / 2, { zoom: Math.max(getZoom(), 0.92), duration: 260 });
          };
          // Let React Flow measure the new pane before centering in split view.
          if (layout !== useStudio.getState().layout) requestAnimationFrame(() => requestAnimationFrame(center));
          else center();
        }}
        onNodeDragStart={(_, node) => {
          if (selectedUids.includes(node.id) && selectedUids.length > 1) {
            dragOriginsRef.current = Object.fromEntries(track.checkpoints.filter(item => selectedUids.includes(item.uid))
              .map(item => [item.uid, item.position2d]));
            setSelection({ primary: node.id, uids: selectedUids });
          } else {
            dragOriginsRef.current = null;
            setSelection(undefined);
          }
          selectNode(node.id);
        }}
        onNodeDragStop={(_, node) => {
          const nextPositions = draggedPositions(node);
          dragOriginsRef.current = null;
          useProject.getState().moveCheckpoints(track.id, Object.entries(nextPositions)
            .map(([uid, position2d]) => ({ uid, position2d })));
          setPositions({});
        }}
        onPaneClick={() => {
          setSelection(undefined);
          setActiveGroupId(null);
          setSelectedEdge(undefined);
          useProject.getState().selectTarget({ kind: 'track', id: track.id });
        }}
        onEdgeMouseEnter={(_, edge) => setHoveredEdge(edge.id)}
        onEdgeMouseLeave={() => setHoveredEdge(undefined)}
        onEdgeClick={(_, edge) => setSelectedEdge(edge.selectable ? edge.id : undefined)}
        onEdgesDelete={deleted => {
          for (const edge of deleted) {
            if (!edge.deletable) continue;
            const state = useProject.getState();
            if (edge.sourceHandle) state.disconnectBranchCheckpoint(track.id, edge.source, edge.sourceHandle);
            else state.disconnectTrackCheckpoints(track.id, edge.source, edge.target);
          }
          setSelectedEdge(undefined);
        }}
        onConnect={({ source, target, sourceHandle }) => {
          const state = useProject.getState();
          if (sourceHandle) state.connectBranchCheckpoint(track.id, source, sourceHandle, target);
          else state.connectTrackCheckpoints(track.id, source, target);
        }}
        isValidConnection={connection => connection.source !== connection.target &&
          !graph.edges.some(edge => edge.source === connection.source && edge.target === connection.target &&
            (connection.sourceHandle ? edge.sourceHandle === connection.sourceHandle :
              edge.kind === 'specific' || edge.kind === 'random'))}>
        <Background color="#34455e" gap={20} size={1} />
        <Controls showInteractive={false} aria-label={t("flowViewControls")} />
        {nodes.length > 0 && <MiniMap pannable zoomable ariaLabel={t("flowMinimap")}
          nodeColor={node => node.selected ? '#74dfd1' : '#526581'} />}
      </ReactFlow>
      {!nodes.length && <p className="flow-empty">{t("thisTrackIsEmptySelectNewNode")}</p>}
    </div>
  </>;
}

export function FlowCanvas({ locate, locatePoint, issues }: { locate(zone: ZoneDef): void; locatePoint(point: V2SpatialPoint): void; issues: readonly ValidationIssue[] }) {
  const { t } = useI18n();
  const projectId = useProject(state => state.meta.id);
  const tracks = useProject(state => state.tracks);
  const activeTrackId = useProject(state => state.activeTrackId);
  const track = tracks.find(item => item.id === activeTrackId);
  const split = useStudio(state => state.layout === 'split');
  const dockTitle = useDockTitle('flow', split);
  const mode = useProject(state => state.meta.mode);
  return <section className="panel viewport flow-panel" data-dock-pane="flow">
    <div className="flow-heading">
      <h2 {...dockTitle}>{t("missionFlow")}</h2>
      <span className="project-mode-badge" data-project-mode={mode}>{mode === 'v2' ? t("v2StoryScripts") : t("v1Checkpoints")}</span>
    </div>
    <nav className="flow-tracks" aria-label={t("flowTrack")}>
      {tracks.map(item => <button key={item.id} aria-pressed={item.id === activeTrackId}
        title={item.title + ' · ' + (item.enabled ? t("trackEnabled") : t("trackDisabled"))}
        onClick={() => useProject.getState().selectTarget({ kind: 'track', id: item.id })}>
        <i data-enabled={item.enabled} aria-label={item.enabled ? t("trackEnabled") : t("trackDisabled")} />
        <span>{item.fileName}</span><small>{item.checkpoints.length}</small>
      </button>)}
    </nav>
    {track && <ReactFlowProvider key={JSON.stringify([projectId, track.id])}><TrackCanvas track={track} locate3D={locate} locatePoint={locatePoint} issues={issues} /></ReactFlowProvider>}
  </section>;
}
