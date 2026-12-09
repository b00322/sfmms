import { useI18n, type MessageKey } from './i18n';
import { areaTypeLabel, stageLabel } from './i18n/dictionaries';
import { useEffect, useState } from 'react';
import { formatFacingLabel } from '../shared/compass';
import type { Vec3 } from '../shared/contracts';
import { findZoneReferences, type ZoneReference } from '../shared/project-model';
import { FieldHelp } from './DraftField';
import { acceptsProjectUndo, ScrubNumberInput } from './ScrubNumberInput';
import type { ZoneState } from './zone-state';
import { ConfirmPanel } from './ConfirmPanel';
import { useStudio, useZones } from './store';
import { isHidden, orientation, selection } from './zone-store';
import { areaAnchor, boxMetricsToCuboid, cuboidToBoxMetrics, changeShape, colors, formatV1Zone, makeArea, round, shapes, type Shape, type ZoneDef } from './zones';

const shapeIds = Object.keys(shapes);
const parameterFields = {
  sphere: ['x', 'y', 'z', 'r'],
  cylinder: ['x', 'y', 'z', 'r', 'h'],
  cuboid: ['x1', 'y1', 'z1', 'x2', 'y2', 'z2'],
} as const;
const fallback = { x: 0, y: 0, z: 0 };

function initialPoint(): Vec3 {
  const { map } = useStudio.getState();
  const point = useZones.getState().hit ?? map?.descriptor?.entryPos ?? map?.meta.defaultCamera.lookAt ?? fallback;
  return { x: round(point.x), y: round(point.y), z: round(point.z) };
}

export function ZoneToolbar({ ready, focus }: { ready: boolean; focus(): void }) {
  const { t, locale } = useI18n();
  const { interactionMode, defaultShape, pickAction, past, future, dragStart, undo, redo } = useZones();
  return <div className="scene-actions zone-tools" role="group" aria-label={t("pointPicking")}>
    <button aria-pressed={interactionMode === 'roam'} disabled={!ready || !!dragStart}
      onClick={() => { useZones.setState({ interactionMode: 'roam' }); focus(); }}>{t("navigateP")}</button>
    <button aria-pressed={interactionMode === 'pick'} disabled={!ready || !!dragStart}
      onClick={() => { useZones.setState({ interactionMode: 'pick' }); focus(); }}>{t("clickToPickAPointP")}</button>
    <select aria-label={t("defaultShape")} value={defaultShape} disabled={!ready || !!dragStart}
      onChange={event => useZones.setState({ defaultShape: event.target.value as Shape })}>
      {shapeIds.map(id => <option key={id} value={id}>{areaTypeLabel(id, locale)}</option>)}
    </select>
    <select aria-label={t("pointPickingAction")} value={pickAction} disabled={!ready || !!dragStart}
      onChange={event => useZones.setState({ pickAction: event.target.value as ZoneState['pickAction'] })}>
      <option value="create">{t("createTargetZone")}</option><option value="move">{t("moveCurrentArea")}</option>
      <option value="addArea">{t("addAnAreaToTheCurrentZone")}</option>
    </select>
    <button disabled={!past.length || !!dragStart} onClick={() => { undo(); focus(); }} title="Ctrl+Z">{t("undo")}</button>
    <button disabled={!future.length || !!dragStart} onClick={() => { redo(); focus(); }} title="Ctrl+Y / Ctrl+Shift+Z">{t("redo")}</button>
  </div>;
}

export function ZoneShortcuts() {
  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      const editing = event.target instanceof HTMLElement &&
        event.target.closest('input,select,textarea,[contenteditable]') || null;
      if (event.repeat || event.defaultPrevented) return;
      const state = useZones.getState();
      if ((event.ctrlKey || event.metaKey) && (event.code === 'KeyZ' || event.code === 'KeyY')) {
        if (!acceptsProjectUndo(editing)) return;
        event.preventDefault();
        if (event.code === 'KeyY' || event.shiftKey) state.redo();
        else state.undo();
      } else if (!editing && event.code === 'KeyP' && !event.ctrlKey && !event.metaKey && !event.altKey &&
          !state.dragStart && useStudio.getState().layout !== 'flow' && useStudio.getState().hud) {
        useZones.setState({ interactionMode: state.interactionMode === 'pick' ? 'roam' : 'pick' });
      }
    }
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, []);
  return null;
}

export function ZoneHud() {
  const { t } = useI18n();
  const hit = useZones(state => state.hit);
  const drag = useZones(state => state.dragReadout);
  if (!drag && !hit) return null;
  return <span className="zone-hud" data-testid="picking-hud"
    data-x={hit?.x} data-y={hit?.y} data-z={hit?.z}>{drag ??
      (hit && t("unityHit") + [hit.x, hit.y, hit.z].map(value => value.toFixed(2)).join(', ') + ')')}</span>;
}

export function ZoneOutline({ locate }: { locate(zone: ZoneDef): void }) {
  const { t, strings, locale } = useI18n();
  const state = useZones();
  const [pending, setPending] = useState<ZoneDef | null>(null);
  const stage = useStudio(state => state.map?.meta.stageType);
  return <section className="zone-outline">
    <div className="zone-list-heading"><h3>{strings.zones}<FieldHelp text={strings.zoneHelp} /></h3>
      <button disabled={!stage || !!state.dragStart}
        onClick={() => { if (stage) state.addZone(stage, initialPoint()); }}>{t("newZone")}</button>
    </div>
    {!state.zones.length && <p>{t("noZones")}</p>}
    {state.zones.map(zone => {
      const hidden = isHidden(state, zone.id);
      const references = findZoneReferences(state.tracks, zone.id);
      return <div className="zone-row" key={zone.id} data-zone-id={zone.id}
        data-selected={state.selectedZoneId === zone.id} data-hidden={hidden}>
        <button className="zone-row-select" aria-pressed={state.selectedZoneId === zone.id}
          onClick={() => state.select(zone.id)} onDoubleClick={() => locate(zone)}>
          <i style={{ background: zone.color || colors[0] }} /><strong>{zone.id}</strong>
          <small>{[...new Set(zone.areas.map(area => stageLabel(area.stage, locale)))].join(' / ') || '—'} · {t("areaCount", zone.areas.length)}</small>
          {!!references.length && <small className="zone-reference-badge">{t("zoneReferenceCount", references.length)}</small>}
        </button>
        <div className="zone-row-actions">
          <button aria-label={hidden ? t("showZonePrefix") + zone.id : t("hideZonePrefix") + zone.id} title={t("toggleVisibility")}
            disabled={!!state.dragStart} onClick={() => state.toggleHidden(zone.id)}>
            <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true">
              <path d="M2 10s3-5 8-5 8 5 8 5-3 5-8 5-8-5-8-5Z" /><circle cx="10" cy="10" r="2" />
              {hidden && <path d="m3 17 14-14" />}
            </svg>
          </button>
          <button aria-label={t("locateZonePrefix") + zone.id} title={t("locate")} disabled={!!state.dragStart || !zone.areas.some(area => area.type !== 'stage')}
            onClick={() => locate(zone)}>⌖</button>
          <button aria-label={t("deleteZonePrefix") + zone.id} title={t("delete")} disabled={!!state.dragStart}
            onClick={() => references.length ? setPending(zone) : state.deleteZone(zone.id)}>×</button>
        </div>
        {pending === zone && <ConfirmPanel title={t("deleteSharedZonePrompt", zone.id)} action={t("unlinkAndDelete")} disabled={!!state.dragStart}
          cancel={() => setPending(null)} confirm={() => { state.deleteZone(zone.id, true); setPending(null); }}>
          <ZoneReferenceList references={references} />
        </ConfirmPanel>}
      </div>;
    })}
  </section>;
}

const referenceLabels = { checkpoint: "triggerArea", condition: "conditionItem", travelCondition: "travelConditionItem", zoneIdsFilter: "trackFilter" } as const;

function ZoneReferenceList({ references, navigate }: {
  references: ZoneReference[];
  navigate?(reference: ZoneReference): void;
}) {
  const { t } = useI18n();
  return references.length ? <ul className="zone-references">{references.map((reference, index) => <li key={index}>
    {navigate ? <button disabled={!!useZones.getState().dragStart} onClick={() => navigate(reference)}>
      {reference.trackTitle}{'checkpointLabel' in reference ? ` / ${reference.checkpointLabel}` : ''} · {t(referenceLabels[reference.kind])}
    </button> : <>{reference.trackTitle}{'checkpointLabel' in reference ? ` / ${reference.checkpointLabel}` : ''} · {t(referenceLabels[reference.kind])}</>}
  </li>)}</ul> : <p>{t("noReferences")}</p>;
}

function TextField({ name, value, commit, duplicate }: {
  name: string; value: string; commit(value: string): void; duplicate?(value: string): boolean;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const taken = duplicate?.(draft.trim());
  const invalid = !!duplicate && (!draft.trim() || !!taken);
  return <label>{name}<input value={draft} aria-invalid={invalid} onChange={event => setDraft(event.target.value)}
    onBlur={() => { if (!invalid) commit(draft); }}
    onKeyDown={event => {
      if (event.key === 'Enter') event.currentTarget.blur();
      if (event.key === 'Escape') setDraft(value);
    }} />
    {invalid && <small className="zone-invalid" role="alert">{taken ? t("thisZoneIdAlreadyExists") : t("zoneIdIsRequired")}</small>}
  </label>;
}

function NumberField({ name, value, minimum, maximum, step, update, preview }: {
  name: string; value: number; minimum?: number; maximum?: number; step?: number; update(value: number): void; preview?(value: number): void;
}) {
  return <ScrubNumberInput label={name} nativeNumber min={minimum} max={maximum} step={step} value={String(value)}
    commit={next => update(Number(next))} onPreview={preview}
    onDragStart={preview ? useZones.getState().beginDrag : undefined}
    onDragEnd={preview ? useZones.getState().endDrag : undefined} />;
}

export function ZoneInspector() {
  const { t, strings, locale } = useI18n();
  const state = useZones();
  const { zone, area } = selection(state);
  const stage = useStudio(state => state.map?.meta.stageType);
  const ready = useStudio(state => !!state.hud);
  const [toast, setToast] = useState<MessageKey>();
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(undefined), 2200);
    return () => clearTimeout(timer);
  }, [toast]);
  async function copy(value: string, message: MessageKey) {
    try {
      await navigator.clipboard.writeText(value);
      setToast(message);
    } catch {
      setToast("copyFailedCheckClipboardPermissions");
    }
  }
  if (!zone) return <div><h3>{t("nothingSelected")}</h3><p>{t("selectAZoneInTheOutlineOr")}</p></div>;
  const spatial = area?.type !== 'stage' ? area : undefined;
  const coordinates = spatial && areaAnchor(spatial);
  const metrics = spatial?.type === 'cuboid' ? cuboidToBoxMetrics(spatial) : undefined;
  const previewYaw = orientation(state, zone.id);
  const fields = spatial ? parameterFields[spatial.type] : [];
  const coordinateInputs = spatial && fields.map(field => <NumberField key={field} name={field}
    value={(spatial as unknown as Record<typeof field, number>)[field]}
    minimum={field === 'r' || field === 'h' ? 0.01 : undefined}
    update={value => state.editArea({ ...spatial, [field]: value })}
    preview={value => state.editArea({ ...spatial, [field]: value }, true)} />);
  return <div className="zone-inspector" key={zone.id}>
    <div className="zone-section">
      <TextField name="Zone ID" value={zone.id} duplicate={state.duplicateId} commit={state.rename} />
      <TextField name={t("displayName")} value={zone.label ?? ''} commit={label => state.updateZone({ label })} />
      <TextField name={t("notes2")} value={zone.notes ?? ''} commit={notes => state.updateZone({ notes })} />
      <div className="zone-input-grid">
        <label>{t("color")}<input aria-label={t("color")} type="color" value={zone.color || colors[0]}
          onChange={event => state.updateZone({ color: event.target.value })} /></label>
        <div className="facing-fields">
          <NumberField name={t("headingPreview")} value={previewYaw} minimum={0} maximum={360} step={1}
            update={state.setYaw} preview={yaw => state.setYaw(yaw, true)} />
          <small>{formatFacingLabel(previewYaw, 0, locale)}</small>
        </div>
      </div>
    </div>
    <div className="zone-section">
      <div className="zone-list-heading"><h3>{t("triggerShapesAreas")}<FieldHelp text={strings.zoneHelp} /></h3>
        <button disabled={!stage || !!state.dragStart} onClick={() => {
          if (stage) state.addArea(makeArea(state.defaultShape, stage, initialPoint()));
        }}>{t("addArea")}</button></div>
      <div className="area-choices">
        {zone.areas.map((item, index) => <button key={index} title={stageLabel(item.stage, locale)}
          aria-pressed={state.selectedAreaIndex === index}
          onClick={() => state.select(zone.id, index)}>{index + 1} · {areaTypeLabel(item.type, locale)}</button>)}
      </div>
      {area && <div className="zone-parameters" key={state.selectedAreaIndex + '-' + area.type}>
        <div className="zone-list-heading">
          <label>{t("shape")}<select value={area.type} onChange={event =>
            state.editArea(changeShape(area, event.target.value as Shape, initialPoint()))}>
            {area.type === 'stage' && <option value="stage">{t("entireMap")}</option>}
            {shapeIds.map(id => <option key={id} value={id}>{areaTypeLabel(id, locale)}</option>)}
          </select></label>
          <button aria-label={t("deleteArea")} disabled={!!state.dragStart} onClick={state.deleteArea}>{t("deleteArea")}</button>
        </div>
        {metrics && spatial?.type === 'cuboid' ? <>
          <div className="zone-input-grid">
            {Object.entries({ cx: t("centerX"), cy: t("centerY"), cz: t("centerZ"),
              length: t("lengthL"), width: t("widthW"), height: t("heightH"), yaw: t("headingAngle") }).map(([key, label]) => {
              const field = key as Exclude<keyof typeof metrics, 'slopeY'>;
              const angle = field === 'yaw';
              const size = field === 'length' || field === 'width' || field === 'height';
              return <NumberField key={field} name={label} value={metrics[field]}
                minimum={angle ? 0 : size ? 0.01 : undefined} maximum={angle ? 360 : undefined}
                step={angle ? 1 : undefined} update={value => state.editArea(boxMetricsToCuboid(spatial, { [field]: value }))}
                preview={value => {
                  const current = useZones.getState();
                  const original = current.dragStart?.zones.find(item => item.id === zone.id)?.areas[state.selectedAreaIndex];
                  if (original?.type === 'cuboid') current.editArea(boxMetricsToCuboid(original, { [field]: value }), true);
                }} />;
            })}
            <small className="facing-label">{formatFacingLabel(metrics.yaw, 0, locale)}</small>
          </div>
          <details className="action-editor">
            <summary>{t("advancedBaseEndpointCoordinatesX1Z2")}</summary>
            <div className="zone-input-grid">{coordinateInputs}</div>
          </details>
        </> : <div className="zone-input-grid">{coordinateInputs}</div>}
        <label className="zone-check"><input type="checkbox" checked={area.outlineHidden ?? false}
          onChange={event => state.editArea({ ...area, outlineHidden: event.target.checked })} />{t("hideOutlineOutlinehidden")}<FieldHelp text={t("hideTheAreaSGlowingOutlineIn")} /></label>
        <label className="zone-check"><input type="checkbox" checked={area.compassHidden ?? false}
          onChange={event => state.editArea({ ...area, compassHidden: event.target.checked })} />{t("hideCompassMarkerCompasshidden")}<FieldHelp text={t("hideThisAreaSMarkerOnThe")} /></label>
      </div>}
    </div>
    <div className="zone-utilities">
      <button disabled={!ready || !spatial || spatial.stage !== stage || !!state.dragStart}
        onClick={() => useZones.setState(current => ({ snapRequest: current.snapRequest + 1 }))}>{t("snapToGround")}</button>
      <button disabled={!coordinates} onClick={() => {
        if (coordinates) void copy([coordinates.x, coordinates.y, coordinates.z].map(value => value.toFixed(2)).join(', '), "unityCoordinatesCopied");
      }}>{t("copyUnityCoordinates")}</button>
      <button onClick={() => void copy(formatV1Zone(zone), "v1ZoneJsonCopied")}>{t("copyV1ZoneJson")}</button>
    </div>
    <div className="zone-section"><h3>{t("nodesReferencingThisZone")}</h3>
      <button disabled={!state.activeTrackId || !!state.dragStart} onClick={() => {
        if (state.activeTrackId) {
          state.addCheckpoint(state.activeTrackId, { zoneId: zone.id });
          useStudio.getState().setCheckpointInspectorTab('basic');
        }
      }}>{t("createNodeWithThisZone")}</button>
      <ZoneReferenceList references={findZoneReferences(state.tracks, zone.id)} navigate={reference => {
        if (useStudio.getState().layout === 'scene') useStudio.getState().setLayout('split');
        if ('checkpointUid' in reference) {
          const { trackId, checkpointUid: uid } = reference;
          state.selectTarget({ kind: 'checkpoint', trackId, uid });
          useStudio.setState({ flowFocus: { trackId, uid } });
        } else {
          state.selectTarget({ kind: 'track', id: reference.trackId });
        }
      }} />
    </div>
    {toast && <div className="zone-toast" role="status">{t(toast)}</div>}
  </div>;
}
