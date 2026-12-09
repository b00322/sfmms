import { useI18n, type MessageKey } from './i18n';
import { poiTypeLabel } from './i18n/dictionaries';
import { useEffect, useState } from 'react';
import type { NativePoi } from '../shared/desktop-api';
import { filterPois, poiColor, poiCoordinates } from '../shared/pois';
import { useStudio, useZones } from './store';
import { ZoneInspector } from './ZonePanels';

export function selectPoi(poi: NativePoi, locate = false) {
  const zones = useZones.getState();
  if (zones.dragStart) return;
  zones.selectTarget({ kind: 'poi', poi });
  if (locate) {
    if (useStudio.getState().layout === 'flow') useStudio.getState().setLayout('scene');
    useStudio.setState({ selectedPoi: poi, showPois: true, locatePoi: { poi } });
  } else {
    useStudio.setState({ selectedPoi: poi });
  }
}

export function createPoiZone(stage: string, poi: NativePoi) {
  // A sphere stores the Unity anchor directly, regardless of the picking tool's default shape.
  useZones.getState().addZone(stage, poi, 'sphere');
}

export function PoiOutline() {
  const { t } = useI18n();
  const map = useStudio(state => state.map);
  const ready = useStudio(state => !!state.hud && !state.stage);
  const selected = useStudio(state => state.selectedPoi);
  const [open, setOpen] = useState(true);
  return <section className="poi-outline">
    <button className="poi-heading" aria-expanded={open} onClick={() => setOpen(!open)}>
      {open ? '▾' : '▸'}{t("poiCount", map?.pois.length ?? 0)}
    </button>
    {open && map && <PoiList key={map.sceneUrl} pois={map.pois} ready={ready} selected={selected} />}
  </section>;
}

function PoiList({ pois, ready, selected }: { pois: NativePoi[]; ready: boolean; selected: NativePoi | null }) {
  const { t, locale } = useI18n();
  const [type, setType] = useState('');
  const categories = new Map<string, string>();
  const indices = new Map(pois.map((poi, index) => [poi, index]));
  for (const poi of pois) if (!categories.has(poi.type)) categories.set(poi.type, poiTypeLabel(poi.type, locale));
  return <>
    <select aria-label={t("interactionPointCategory")} value={type} onChange={event => setType(event.target.value)}>
      <option value="">{t("allCategories")}</option>
      {[...categories].map(([id, label]) => <option key={id} value={id}>{label}</option>)}
    </select>
    <div className="poi-list">
      {filterPois(pois, type).map(poi => <button key={indices.get(poi)} disabled={!ready}
        title={poi.path} aria-pressed={selected === poi} onClick={() => selectPoi(poi, true)}>
        <i style={{ background: poiColor(poi.type) }} /><span>{poi.name}</span>
      </button>)}
      {!pois.length && <p>{t("noNativeInteractionPoints")}</p>}
    </div>
  </>;
}

export function PoiInspector() {
  const poi = useStudio(state => state.selectedPoi);
  const stage = useStudio(state => state.map?.meta.stageType);
  const ready = useStudio(state => !!state.hud && !state.stage);
  const zone = useZones(state => state.selectedZoneId);
  const dragStart = useZones(state => state.dragStart);
  return poi && !zone && stage
    ? <PoiDetails key={poi.path + poiCoordinates(poi)} poi={poi} stage={stage} disabled={!ready || !!dragStart} />
    : <ZoneInspector />;
}

function PoiDetails({ poi, stage, disabled }: { poi: NativePoi; stage: string; disabled: boolean }) {
  const { t, locale } = useI18n();
  const [status, setStatus] = useState<MessageKey>();
  useEffect(() => {
    if (!status) return;
    const timer = setTimeout(() => setStatus(undefined), 2200);
    return () => clearTimeout(timer);
  }, [status]);

  return <div className="poi-details" data-testid="poi-details">
    <h3 style={{ color: poiColor(poi.type) }}>{poiTypeLabel(poi.type, locale)}</h3>
    <dl>
      <dt>{t("objectName")}</dt><dd>{poi.name}</dd>
      <dt>{t("unityHierarchyPath")}</dt><dd>{poi.path}</dd>
      <dt>{t("unityCoordinates")}</dt><dd><code data-testid="poi-coordinates">{poiCoordinates(poi)}</code></dd>
    </dl>
    <button disabled={disabled} onClick={() => {
      createPoiZone(stage, poi);
      useStudio.setState({ selectedPoi: null });
    }}>{t("createZoneAtThisPoint")}</button>
    <button onClick={() => void navigator.clipboard.writeText(poiCoordinates(poi)).then(
      () => setStatus("coordinatesCopied"), () => setStatus("couldNotCopyCoordinates"))}>{t("copyCoordinates")}</button>
    {status && <p role="status">{t(status)}</p>}
  </div>;
}
