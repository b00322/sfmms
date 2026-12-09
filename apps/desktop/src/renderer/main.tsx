import { isUiLocale } from '../shared/desktop-api';
import { stageLabel } from './i18n/dictionaries';
import { localizeIssue } from './i18n/validation';
import { localeNames, messages, stringsByLocale, useI18n, syncUiLocale } from './i18n';
import { compassDirection, formatFacingLabel } from '../shared/compass';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createRoot } from 'react-dom/client';
import { dictionaryStats } from '../shared/dictionaries';
import type { CacheStats, LandmarkMap, Settings } from '../shared/desktop-api';
import { useStudio, useZones, type Layout } from './store';
import { currentProject, selectedCheckpoint } from './project-store';
import type { V2SpatialPoint } from '../shared/v2-contracts';
import { NpcTemplateManager } from './NpcTemplateManager';
import { OutfitPresetManager } from './OutfitPresetManager';
import { PoiOutline } from './PoiPanels';
import { ProjectInspector, ProjectOutline, ProjectToolbar } from './ProjectPanels';
import { FlowCanvas } from './FlowCanvas';
import { Viewport3D } from './Viewport3D';
import { ZoneHud, ZoneOutline, ZoneShortcuts, ZoneToolbar } from './ZonePanels';
import type { ZoneDef } from './zones';
import { useDockTitle, WorkspaceSplitter } from './WorkspaceSplitters';
import { MissionTransferMenu } from './MissionTransferMenu';
import { ProblemsPanel } from './ProblemsPanel';
import { summarizeValidation, validateMissionProject, type ValidationTarget } from '../shared/mission-validator';
import './studio.css';

const layouts = Object.keys(stringsByLocale['zh-CN'].layouts) as Layout[];
const metrics = Object.entries(dictionaryStats) as [keyof typeof dictionaryStats, number][];
const sourceNames = { official: "official", customBundle: "custom" } as const;

function SidecarStatus() {
  const { strings, locale } = useI18n();
  const result = useStudio(state => state.health);
  const health = result && 'health' in result ? result.health : null;
  const status = health?.status ?? (result ? 'error' : 'pending');
  const label = { ok: strings.online, degraded: strings.degraded, error: strings.offline, pending: strings.checking }[status];
  return <div role="status" className="sidecar" data-sidecar-status={status}
    title={health ? `.NET ${health.dotnetRuntime}` : result && 'error' in result ? localizeIssue(result.error, locale) : undefined}>
    <span className="signal" /><span>Sidecar {label}</span>
    {health && <code>v{health.extractorVersion}</code>}
  </div>;
}

async function scanMaps(gameDir: string) {
  const state = useStudio.getState();
  state.begin('scan');
  try {
    const scan = await window.desktop.scanMaps(gameDir);
    state.scanned(scan, await window.desktop.getSettings());
  } catch (error) {
    state.failed(error);
  }
}

async function loadMap(selector: string) {
  const state = useStudio.getState();
  if (!state.scan || state.stage) return;
  state.begin('extract');
  try {
    const map = await window.desktop.extractMap(state.scan.gameDir, selector);
    if (useStudio.getState().layout === 'flow') state.setLayout('scene');
    state.extracted(map);
    return map;
  } catch (error) {
    state.failed(error);
  }
}

function MapControls() {
  const { t, locale } = useI18n();
  const settings = useStudio(state => state.settings);
  const scan = useStudio(state => state.scan);
  const map = useStudio(state => state.map);
  const stage = useStudio(state => state.stage);
  const [cacheStats, setCacheStats] = useState<CacheStats>();
  const [cacheOpen, setCacheOpen] = useState(false);
  const chooseGame = async () => {
    try {
      const gameDir = await window.desktop.selectGameDir();
      if (gameDir) await scanMaps(gameDir);
    } catch (error) {
      useStudio.getState().failed(error);
    }
  };
  const chooser = async (selector: string) => {
    try {
      if (selector === '__bundle__') {
        const bundle = await window.desktop.selectBundleFile();
        if (bundle) await loadMap(bundle);
      } else if (selector) await loadMap(selector);
    } catch (error) {
      useStudio.getState().failed(error);
    }
  };
  async function cache(clear: boolean) {
    try {
      const result = clear ? await window.desktop.clearCache() : await window.desktop.getCacheStats();
      if (clear) useStudio.setState({ map: null, hud: null, walking: false, selectedPoi: null, locatePoi: null });
      setCacheStats(result);
      setCacheOpen(true);
    } catch (error) {
      useStudio.getState().failed(error);
    }
  }
  const selected = map?.descriptor?.id ?? (map ? '__loaded__' : '');
  const thumbnail = map?.descriptor && scan?.thumbnails[map.descriptor.id];
  return <>
    <div className="map-toolbar">
      <button onClick={() => void chooseGame()} disabled={!!stage} title={settings?.gameDir ?? undefined}>{t("gameFolder")}</button>
      {thumbnail && <img className="map-thumbnail" src={thumbnail} alt="" />}
      <select aria-label={t("selectMap")} value={selected} disabled={!scan || !!stage}
        onChange={event => { void chooser(event.target.value); event.currentTarget.value = selected; }}>
        <option value="">{t("selectMap")}</option>
        {map && !map.descriptor && <option value="__loaded__" disabled>{t("custom2")}{map.meta.mapId}</option>}
        {scan?.maps.map(item => <option key={item.id} value={item.id}>
          {item.sourceType === 'mod' ? 'Mod' : t(sourceNames[item.sourceType])} · {item.sourceType === 'official' ? stageLabel(item.stageType, locale) : item.displayName}
        </option>)}
        <option value="__bundle__">{t("openCustomBundle")}</option>
      </select>
      <span className="map-directory" title={settings?.gameDir ?? undefined}>
        {settings?.gameDir?.split(/[\\/]/).at(-1)}
      </span>
      <div className="cache">
        <button disabled={!!stage} aria-expanded={cacheOpen}
          onClick={() => cacheOpen ? setCacheOpen(false) : void cache(false)}>{t("mapCache")}</button>
        {cacheOpen && <div className="cache-popup">
          {cacheStats && <p>{t("mapCacheStats", cacheStats.maps, cacheStats.files, (cacheStats.bytes / 1048576).toFixed(1))}</p>}
          <button disabled={!!stage} onClick={() => void cache(true)}>{t("clearCache")}</button>
        </div>}
      </div>
      <button disabled={!scan || !!stage} onClick={() => void chooser('__bundle__')}>{t("importCustomBundle")}</button>
    </div>
    {settings && !settings.gameDir && !stage && <div className="onboarding">
      <p>{t("selectTheGameFolderToScanFor")}</p>
      <button onClick={() => void chooseGame()}>{t("selectGameFolder")}</button>
    </div>}
  </>;
}

const compassTicks = Array.from({ length: 8 }, (_, index) => index * 45);

function SceneCompass() {
  const { locale } = useI18n();
  const yaw = useStudio(state => state.hud?.yaw);
  if (yaw === undefined) return null;
  return <div className="scene-compass" data-testid="scene-compass">
    <div className="compass-track" aria-hidden="true">
      {compassTicks.map(angle => {
        const delta = ((angle - yaw + 540) % 360) - 180;
        return <span key={angle} className={angle === 0 ? 'compass-north' : undefined}
          style={{ left: `${50 + delta / 2}%` }}>{compassDirection(angle, locale)}</span>;
      })}
    </div>
    <div className="compass-heading">{formatFacingLabel(yaw, 0, locale).replace(/ \(Yaw\)$/, '')}</div>
  </div>;
}

function Hud() {
  const { t, locale } = useI18n();
  const hud = useStudio(state => state.hud);
  const map = useStudio(state => state.map);
  const walking = useStudio(state => state.walking);
  const wireframe = useStudio(state => state.wireframe);
  if (!map || !hud) return null;
  const { x, y, z } = hud.position;
  return <div className="hud" data-testid="camera-hud" data-map={map.meta.mapId}
    data-x={x} data-y={y} data-z={z} data-yaw={hud.yaw} data-ground-y={hud.groundY ?? undefined}
    data-v2-markers={hud.v2Markers ?? 0} data-frames={hud.frames} data-triangles={hud.triangles} data-calls={hud.calls}
    data-frame-ms={hud.frameMs} data-visible-landmarks={hud.visibleLandmarks}>
    <strong>{walking ? t("eyeHeight") : t("freeFlight")}</strong>
    <span>Unity ({x.toFixed(2)}, {y.toFixed(2)}, {z.toFixed(2)}) · {formatFacingLabel(hud.yaw, 1, locale)}</span>
    {hud.groundY !== null && <span>{t("footY")}{hud.groundY.toFixed(2)}{t("eyeY")}{y.toFixed(2)}（+1.60m）</span>}
    <span>{hud.multiplier.toFixed(1)}x / {hud.speed.toFixed(1)} m/s · {t("triangleCount", map.meta.stats.triangleCount.toLocaleString(locale))}</span>
    <span>{t("colliderCount", map.meta.stats.colliderCount.toLocaleString(locale))} · {wireframe ? t("wireframeShown") : t("wireframeHidden")}</span>
  </div>;
}

const emptyLandmarks: LandmarkMap[] = [];
const stageLabels = { scan: "scanning", extract: "extractingAssets", mesh: "loading3dMesh" } as const;

function ScenePanel({ hidden }: { hidden: boolean }) {
  const { t, strings, locale } = useI18n();
  const onlyActiveZone = useStudio(state => state.onlyActiveZone);
  const map = useStudio(state => state.map);
  const stage = useStudio(state => state.stage);
  const error = useStudio(state => state.error);
  const ready = useStudio(state => !!state.hud);
  const walking = useStudio(state => state.walking);
  const wireframe = useStudio(state => state.wireframe);
  const showPois = useStudio(state => state.showPois);
  const showBoundaries = useStudio(state => state.showBoundaries);
  const showLandmarks = useStudio(state => state.landmarks);
  const [landmarks, setLandmarks] = useState(emptyLandmarks);
  useEffect(() => {
    let live = true;
    void window.desktop.loadGroundTruthLandmarks().then(result => {
      if (live) setLandmarks(result);
    }).catch(() => undefined);
    return () => { live = false; };
  }, []);
  const split = useStudio(state => state.layout === 'split');
  const dockTitle = useDockTitle('scene', split);
  const focusCanvas = () => document.querySelector<HTMLElement>('.three-host')?.focus();
  return <section className="panel viewport" data-dock-pane="scene" hidden={hidden}>
    <div className="scene-heading" {...dockTitle}>
      <h2>{strings.scene}</h2>
      {map && <span className="map-status" title={map.meta.warnings.map(warning => localizeIssue(warning, locale)).join('\n')}>
        {map.meta.mapId} · {map.meta.cacheHit ? t("cacheHit") : t("extractionComplete")} · {(map.meta.elapsedMs / 1000).toFixed(2)} s
      </span>}
    </div>
    <div className="scene-actions">
      <button disabled={!ready || !!stage} onClick={() => { useStudio.getState().goToEntry(); focusCanvas(); }} title="R">{t("returnToEntrance")}</button>
      <button aria-pressed={onlyActiveZone} title={t("showOnlyTheTriggerOutlinesAndGuides")}
        onClick={() => useStudio.setState(state => ({ onlyActiveZone: !state.onlyActiveZone }))}>{t("activeNodeZoneOnly")}</button>
      <button disabled={!ready || !!stage} aria-pressed={walking}
        onClick={() => { useStudio.setState({ walking: !walking, error: null }); focusCanvas(); }} title="F">{t("eyeHeight")}</button>
      <button disabled={!ready || !!stage} aria-pressed={wireframe}
        onClick={() => { useStudio.setState({ wireframe: !wireframe }); focusCanvas(); }} title="C">{t("invisibleWallWireframe")}</button>
      <button disabled={!ready || !!stage} aria-pressed={showPois}
        onClick={() => { useStudio.setState({ showPois: !showPois }); focusCanvas(); }}>{t("nativeInteractionPointsI")}</button>
      <button disabled={!ready || !!stage} aria-pressed={showBoundaries}
        onClick={() => { useStudio.setState({ showBoundaries: !showBoundaries }); focusCanvas(); }}>{t("mapBoundariesB")}</button>
      <button disabled={!ready || !landmarks.length || !!stage} aria-pressed={showLandmarks}
        onClick={() => { useStudio.setState({ landmarks: !showLandmarks }); focusCanvas(); }}>{t("landmarkCheckpoints")}</button>
    </div>
    <ZoneToolbar ready={ready && !stage} focus={focusCanvas} />
    <div className="canvas scene">
      {map && <Viewport3D key={map.sceneUrl} map={map} landmarks={landmarks} />}
      {!map && !stage && <div className="empty"><p>{strings.emptyScene}</p></div>}
      {stage && <div className="scene-progress" role="status"><p>{t(stageLabels[stage])}</p><progress /></div>}
      {error && <div className="scene-error" role="alert">{localizeIssue(error, locale)}
        <button onClick={() => useStudio.setState({ error: null })}>{t("close")}</button>
      </div>}
      {!stage && <><SceneCompass /><Hud /><ZoneHud /></>}
      {ready && !stage && <div className="camera-help">{t("wasdMoveQEAscendDescendShift")}</div>}
    </div>
  </section>;
}

function Studio() {
  const { t, strings, locale, setLocale } = useI18n();
  const layout = useStudio(state => state.layout);
  const config = useStudio(state => state.workspaceLayout);
  const update = useStudio(state => state.updateWorkspaceLayout);
  const reset = useStudio(state => state.resetWorkspaceLayout);
  const [problemsOpen, setProblemsOpen] = useState(false);
  const [importWarnings, setImportWarnings] = useState<{ tracks: ReturnType<typeof currentProject>['tracks']; messages: string[] }>();
  const tracks = useZones(state => state.tracks);
  const zones = useZones(state => state.zones);
  const missionMeta = useZones(state => state.meta);
  const v2Settings = useZones(state => state.v2Extensions);
  const outfitPresets = useZones(state => state.outfitPresets);
  const mapMeta = useStudio(state => state.map?.meta);
  const issues = useMemo(() => validateMissionProject(currentProject(), mapMeta && {
    mapBounds: { [mapMeta.stageType]: mapMeta.bounds },
  }), [tracks, zones, mapMeta, missionMeta, v2Settings, outfitPresets]);
  const { errors, warnings, status } = summarizeValidation(issues);
  const split = layout === 'split';
  const horizontal = config.splitDirection === 'horizontal';
  const dockSidebars = !config.outlineCollapsed && !config.inspectorCollapsed;
  const outlineTitle = useDockTitle('outline', dockSidebars);
  const inspectorTitle = useDockTitle('inspector', dockSidebars);
  const outlineColumns = config.outlineCollapsed ? '0px 0px' : `${config.outlineWidth}px 12px`;
  const inspectorColumns = config.inspectorCollapsed ? '0px 0px' : `${config.inspectorWidth}px 12px`;
  const leftColumns = config.swapSidebars ? inspectorColumns : outlineColumns;
  const rightColumns = config.swapSidebars
    ? (config.outlineCollapsed ? '0px 0px' : `12px ${config.outlineWidth}px`)
    : (config.inspectorCollapsed ? '0px 0px' : `12px ${config.inspectorWidth}px`);
  useEffect(() => {
    const state = useStudio.getState();
    void window.desktop.health().then(health => useStudio.setState({ health }),
      (error: unknown) => useStudio.setState({ health: { error: String(error) } }));
    const settingsRequest = window.desktop.getSettings();
    void syncUiLocale(settingsRequest).catch(() => undefined);
    void settingsRequest.then(async (settings: Settings) => {
      useStudio.setState({ settings });
      if (settings.gameDir) {
        await scanMaps(settings.gameDir);
        if (useStudio.getState().scan?.maps.some(item => item.id === settings.recentMapId)) {
          await loadMap(settings.recentMapId!);
        }
      }
    }).catch(state.failed);
    return useZones.subscribe((zones, previous) => {
      if (zones.selectedTarget !== previous.selectedTarget) {
        const studio = useStudio.getState();
        const target = zones.selectedTarget;
        const poi = target.kind === 'poi' && studio.map?.pois.includes(target.poi) ? target.poi : null;
        if (studio.selectedPoi !== poi) useStudio.setState({ selectedPoi: poi });
      }
    });
  }, []);

  const target = useZones(state => state.selectedTarget);
  const zoneId = useZones(state => selectedCheckpoint(state)?.zoneId);
  const v2Mode = useZones(state => state.meta.mode === 'v2');
  const link3D = useStudio(state => state.link3D);
  const stage = useStudio(state => state.stage);
  const linked = useRef<{ target: typeof target; zoneId: typeof zoneId } | null>(null);
  useEffect(() => {
    if (target.kind !== 'checkpoint') {
      linked.current = null;
      return;
    }
    if (!link3D) {
      if (linked.current) useZones.setState({ selectedZoneId: null, selectedAreaIndex: 0, focusStage: null });
      linked.current = null;
      return;
    }
    if (linked.current?.target === target && linked.current.zoneId === zoneId) return;
    if (stage === 'scan' || stage === 'extract') return;
    linked.current = { target, zoneId };
    const state = useZones.getState();
    const zone = state.zones.find(item => item.id === zoneId);
    if (!zone) {
      if (state.selectedZoneId !== null) useZones.setState({ selectedZoneId: null, selectedAreaIndex: 0, focusStage: null });
      return;
    }
    const studio = useStudio.getState();
    const current = zone.areas.findIndex(area => area.stage === studio.map?.meta.stageType && area.type !== 'stage');
    const spatial = zone.areas.findIndex(area => area.type !== 'stage');
    const index = current >= 0 ? current : Math.max(0, spatial);
    useZones.setState({ selectedZoneId: zone.id, selectedAreaIndex: index });
    if (!v2Mode && studio.layout === 'split' && spatial >= 0) void locateZone(zone, true, true);
  }, [target, zoneId, link3D, stage, v2Mode]);

  async function locatePoint(point: V2SpatialPoint) {
    const state = useStudio.getState();
    if (state.stage === 'scan' || state.stage === 'extract') return;
    if (state.map?.meta.stageType !== point.stage) {
      const descriptor = state.scan?.maps.find(item => item.stageType === point.stage);
      if (!descriptor) {
        useStudio.setState({ error: messages["zh-CN"].targetMapUnavailable + point.stage });
        return;
      }
      if (state.stage) return;
      if (state.layout === 'flow') state.setLayout('split');
      if (!(await loadMap(descriptor.id))) return;
    }
    if (useStudio.getState().layout === 'flow') state.setLayout('split');
    useZones.setState({ focusStage: null });
    useStudio.setState({ v2SpatialFocus: { ...point } });
  }

  async function locateZone(zone: ZoneDef, keepCheckpoint = false, automatic = false, preferredArea?: number) {
    const { map, scan, stage } = useStudio.getState();
    if (stage === 'scan' || stage === 'extract') return;
    const target = useZones.getState().selectedTarget;
    const current = zone.areas.findIndex(area => area.type !== 'stage' && area.stage === map?.meta.stageType);
    const index = preferredArea ?? (current >= 0 ? current : zone.areas.findIndex(area => area.type !== 'stage' &&
      scan?.maps.some(item => item.stageType === area.stage)));
    const area = zone.areas[index];
    if (!area || area.type === 'stage') return;
    if (keepCheckpoint && useZones.getState().dragStart) return;
    if (keepCheckpoint) useZones.setState({ selectedZoneId: zone.id, selectedAreaIndex: index });
    else useZones.getState().select(zone.id, index);
    if (area.stage !== map?.meta.stageType) {
      const descriptor = scan?.maps.find(item => item.stageType === area.stage);
      if (!descriptor) return;
      if (useStudio.getState().layout === 'flow') useStudio.getState().setLayout('split');
      if (!(await loadMap(descriptor.id))) return;
    }
    const currentSelection = useZones.getState();
    if (currentSelection.selectedZoneId !== zone.id || currentSelection.selectedAreaIndex !== index) return;
    if (keepCheckpoint && target !== currentSelection.selectedTarget) return;
    if (automatic && (!useStudio.getState().link3D || useStudio.getState().layout !== 'split')) return;
    if (useStudio.getState().layout === 'flow') useStudio.getState().setLayout('split');
    useZones.setState({ focusStage: area.stage });
  }

  function locateProblem(target: ValidationTarget) {
    const state = useZones.getState();
    if (state.dragStart) return;
    update({ inspectorCollapsed: false });
    if (target.kind === 'zone') {
      const zone = state.zones.find(zone => zone.id === target.id);
      if (!zone) return;
      state.select(zone.id, target.areaIndex);
      if (layout === 'split') void locateZone(zone, false, false, target.areaIndex);
      return;
    }

    state.selectTarget(target);
    if (target.kind !== 'checkpoint') return;
    if (layout === 'scene') useStudio.getState().setLayout('split');
    useStudio.setState({ flowFocus: { trackId: target.trackId, uid: target.uid } });
    const selected = useZones.getState();
    const zoneId = selectedCheckpoint(selected)?.zoneId;
    const zone = selected.zones.find(zone => zone.id === zoneId);
    if (zone && useStudio.getState().layout === 'split') {
      if (link3D) linked.current = { target: selected.selectedTarget, zoneId };
      void locateZone(zone, true);
    }
  }

  return <>
    <ZoneShortcuts />
    <header className="toolbar">
      <div className="brand"><span aria-hidden="true">SFM</span><h1>SFM Mission Studio</h1></div>
      <ProjectToolbar />
      <MissionTransferMenu v2={v2Mode} validation={{ errors, warnings, status }} imported={result => {
        useZones.getState().loadProject(result.project);
        useStudio.getState().setLayout('flow');
        setImportWarnings({ tracks: result.project.tracks, messages: result.warnings });
        if (result.warnings.length) setProblemsOpen(true);
      }} showProblems={() => setProblemsOpen(true)} />
      <div className="layouts" role="group" aria-label={strings.layoutLabel}>
        {layouts.map(value => <button key={value} aria-pressed={layout === value}
          onClick={() => useStudio.getState().setLayout(value)}>{strings.layouts[value]}</button>)}
      </div>
      <div className="layouts workspace-layout-tools" role="group" aria-label={strings.workspaceLayout.label}>
        <button disabled={!split} aria-pressed={split && !horizontal}
          onClick={() => update({ splitDirection: 'vertical' })} aria-label={strings.workspaceLayout.vertical} title={strings.workspaceLayout.vertical}>
          <span className="layout-tool-icon" aria-hidden="true">↕</span><span className="layout-tool-label">{strings.workspaceLayout.vertical}</span></button>
        <button disabled={!split} aria-pressed={split && horizontal}
          onClick={() => update({ splitDirection: 'horizontal' })} aria-label={strings.workspaceLayout.horizontal} title={strings.workspaceLayout.horizontal}>
          <span className="layout-tool-icon" aria-hidden="true">↔</span><span className="layout-tool-label">{strings.workspaceLayout.horizontal}</span></button>
        <button disabled={!split} aria-pressed={config.swapSplit}
          onClick={() => update({ swapSplit: !config.swapSplit })} aria-label={strings.workspaceLayout.swap} title={strings.workspaceLayout.swap}>
          <span className="layout-tool-icon" aria-hidden="true">⇄</span><span className="layout-tool-label">{strings.workspaceLayout.swap}</span></button>
        <button aria-pressed={!config.outlineCollapsed}
          onClick={() => update({ outlineCollapsed: !config.outlineCollapsed })} aria-label={strings.workspaceLayout.outline} title={strings.workspaceLayout.outline}>
          <span className="layout-tool-icon" aria-hidden="true">◧</span><span className="layout-tool-label">{strings.workspaceLayout.outline}</span></button>
        <button aria-pressed={!config.inspectorCollapsed}
          onClick={() => update({ inspectorCollapsed: !config.inspectorCollapsed })} aria-label={strings.workspaceLayout.inspector} title={strings.workspaceLayout.inspector}>
          <span className="layout-tool-icon" aria-hidden="true">◨</span><span className="layout-tool-label">{strings.workspaceLayout.inspector}</span></button>
        <button onClick={reset} aria-label={strings.workspaceLayout.reset} title={strings.workspaceLayout.reset}>
          <span className="layout-tool-icon" aria-hidden="true">↺</span><span className="layout-tool-label">{strings.workspaceLayout.reset}</span></button>
      </div>
      <button className="validator-status" data-testid="validator-status" data-status={status}
        aria-expanded={problemsOpen} aria-controls={problemsOpen ? 'validator-problems' : undefined}
        onClick={() => setProblemsOpen(open => !open)}>
        <i aria-hidden="true" /><span>{v2Mode || errors ? t("validationCounts", errors, warnings)
          : warnings ? t("validationWarnings", warnings) : t("validationPassed")}</span>
      </button>
      <select className="ui-locale-select" data-testid="ui-locale-select" aria-label={strings.language}
        value={locale} onChange={event => { const value = event.target.value; if (isUiLocale(value)) setLocale(value); }}>
        <option value="zh-CN">{localeNames['zh-CN']}</option>
        <option value="en">{localeNames.en}</option>
        <option value="ja">{localeNames.ja}</option>
      </select>
      <SidecarStatus />
    </header>
    <MapControls />
    <main className={`workbench layout-${layout}`} data-swap-sidebars={config.swapSidebars}
      style={{ gridTemplateColumns: `${leftColumns} minmax(0, 1fr) ${rightColumns}` }}>
      <aside className="panel outline" data-dock-pane="outline" hidden={config.outlineCollapsed}>
        <h2 {...outlineTitle}>{strings.outline}</h2>
        <ProjectOutline />
        <ZoneOutline locate={zone => void locateZone(zone)} />
        <PoiOutline />
      </aside>
      {!config.outlineCollapsed && <WorkspaceSplitter dimension="outlineWidth"
        label={strings.workspaceLayout.outlineSize} reverse={config.swapSidebars} />}
      <div className="workspace" data-problems-open={problemsOpen}>
        <div className={`viewports ${layout}`} data-direction={config.splitDirection} data-swap-split={config.swapSplit}
          style={{ '--split-first': `${config.splitRatio}fr`, '--split-second': `${1 - config.splitRatio}fr` } as CSSProperties}>
          <ScenePanel hidden={layout === 'flow'} />
          {split && <WorkspaceSplitter dimension="splitRatio" label={strings.workspaceLayout.splitSize} axis={horizontal ? 'x' : 'y'} />}
          {layout !== 'scene' && <FlowCanvas issues={issues} locatePoint={point => void locatePoint(point)} locate={zone => void locateZone(zone, true)} />}
        </div>
        {problemsOpen && <ProblemsPanel issues={issues} locate={locateProblem}
          importWarnings={importWarnings?.tracks === tracks ? importWarnings.messages : undefined} />}
        <section className="panel dictionaries">
          <h2>{strings.dictionaries}</h2>
          <dl>{metrics.map(([key, count]) => <div key={key}>
            <dt>{strings[key]}</dt><dd data-dictionary={key}>{count}</dd>
          </div>)}</dl>
        </section>
      </div>
      {!config.inspectorCollapsed && <WorkspaceSplitter dimension="inspectorWidth"
        label={strings.workspaceLayout.inspectorSize} reverse={!config.swapSidebars} />}
      <aside className="panel inspector" data-dock-pane="inspector" hidden={config.inspectorCollapsed}>
        <h2 {...inspectorTitle}>{strings.inspector}</h2>
        <ProjectInspector locatePoint={point => void locatePoint(point)} locate={zone => void locateZone(zone, true)} />
      </aside>
    </main>
    <OutfitPresetManager />
    <NpcTemplateManager />
  </>;
}

if (new URLSearchParams(location.search).get('headlessPreview') === '1') {
  void import('./headless-preview').then(({ HeadlessPreviewApp }) => HeadlessPreviewApp());
} else {
  createRoot(document.getElementById('root')!).render(<Studio />);
}
