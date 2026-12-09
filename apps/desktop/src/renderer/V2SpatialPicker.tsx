import { spatialOptionLabel, stageLabel } from './i18n/dictionaries';
import { useI18n } from './i18n';
import type { V2SpatialPoint } from '../shared/v2-contracts';
import { buildZoneAreaSpatialOptions, yawToUnityQuaternion } from '../shared/action-spatial';
import { formatFacingLabel, normalizeYaw } from '../shared/compass';
import { dictionaries } from '../shared/dictionaries';
import { FieldHelp } from './DraftField';
import { ScrubNumberInput } from './ScrubNumberInput';
import { useProject } from './project-store';
import { useStudio } from './store';

export function V2Number({ label, value, change, min, max, step = 0.1 }: {
  label: string; value: number; change(value: number): void; min?: number; max?: number; step?: number;
}) {
  const { t } = useI18n();
  return <ScrubNumberInput label={label} hint={label} value={String(value)} min={min} max={max} step={step}
    validate={draft => {
      const number = Number(draft);
      return !draft.trim() || !Number.isFinite(number) || number < (min ?? -Infinity) ||
        number > (max ?? Infinity) || (step === 1 && !Number.isInteger(number))
        ? t("editorEnterAValidNumberWithinRange") : '';
    }} commit={draft => change(Number(draft))} />;
}

export function V2SpatialPicker({ title, point, change, locate }: {
  title: string; point: V2SpatialPoint; change(point: V2SpatialPoint): void; locate(point: V2SpatialPoint): void;
}) {
  const { t, locale } = useI18n();
  const zones = useProject(state => state.zones);
  const orientations = useProject(state => state.orientations);
  const scan = useStudio(state => state.scan);
  const hasCamera = useStudio(state => !!state.hud);
  const quaternionOpen = useStudio(state => state.v2QuaternionOpen);
  const options = buildZoneAreaSpatialOptions(zones, orientations);
  const stages = new Map(dictionaries.stages.stages.map(stage => [stage.id, stageLabel(stage.id, locale)]));
  for (const map of scan?.maps ?? []) if (!stages.has(map.stageType)) stages.set(map.stageType, map.stageType);
  if (!stages.has(point.stage)) stages.set(point.stage, point.stage);
  const setCoordinates = (patch: Partial<V2SpatialPoint>) =>
    change({ ...point, ...patch, sourceZoneId: null, sourceAreaIndex: null });
  return <fieldset className="v2-spatial">
    <legend>{title}<FieldHelp text={t("editorUseAnExistingAreaOrCapture")} /></legend>
    <label>{t("editorFillFromAZoneOrArea")}<select aria-label={t("editorFillFromAZoneOrArea")} value="" onChange={event => {
      const option = options.find(item => item.id === event.target.value);
      if (!option) return;
      const { stage, x, y, z, yaw, zoneId, areaIndex } = option;
      change({ stage, x, y, z, yaw: normalizeYaw(yaw), sourceZoneId: zoneId, sourceAreaIndex: areaIndex });
    }}>
      <option value="">{t("editorSelectATargetArea")}</option>
      {options.map(option => <option key={option.id} value={option.id}>{spatialOptionLabel(option, zones, locale)}</option>)}
    </select></label>
    <label>{t("editorMapstage")}<select aria-label={t("editorMapstage")} value={point.stage}
      onChange={event => setCoordinates({ stage: event.target.value })}>
      {[...stages].map(([id, label]) => <option key={id} value={id}>{label} ({id})</option>)}
    </select></label>
    <div className="v2-coordinates">{(['x', 'y', 'z'] as const).map(axis =>
      <V2Number key={axis} label={axis.toUpperCase()} value={point[axis]} step={0.01}
        change={value => setCoordinates({ [axis]: value })} />)}</div>
    <V2Number label={t("editorHeadingHorizontalAngle") + " " + formatFacingLabel(point.yaw, 0, locale)} value={point.yaw} min={0} max={360}
      change={yaw => change({ ...point, yaw })} />
    <div className="v2-controls">
      <button disabled={!hasCamera} onClick={() => {
        const hud = useStudio.getState().hud;
        if (hud) change({ ...point, yaw: normalizeYaw(hud.yaw) });
      }}>{t("editorUseCurrent3DCameraHeading")}</button>
      <button disabled={!hasCamera} onClick={() => {
        const { hud, map } = useStudio.getState();
        if (hud && map) setCoordinates({ ...hud.position, stage: map.meta.stageType });
      }}>{t("editorUseCurrent3DCameraPosition")}</button>
      <button onClick={() => locate(point)}>{t("editorLocateIn3D")}</button>
    </div>
    <details open={quaternionOpen} onToggle={event => {
      useStudio.setState({ v2QuaternionOpen: event.currentTarget.open });
    }}><summary>{t("editorAdvancedQuaternionPreviewQuaternion")}</summary>
      <output>{Object.entries(yawToUnityQuaternion(point.yaw)).map(([key, value]) => key + ' ' + value).join(' · ')}</output>
    </details>
  </fieldset>;
}
