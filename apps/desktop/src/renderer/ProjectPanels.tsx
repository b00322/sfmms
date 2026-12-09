import { useI18n, translate, type MessageKey } from './i18n';
import { DraftField, FieldHelp } from './DraftField';
import { ConditionBuilder } from './ConditionBuilder';
import { CheckpointInspector } from './CheckpointInspector';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { MissionTrack, Project, ZoneDef } from '../shared/contracts';
import { createDefaultProject } from '../shared/project-model';
import { currentProject, useProject } from './project-store';
import { PoiInspector } from './PoiPanels';
import { ConfirmPanel } from './ConfirmPanel';
import { useStudio } from './store';
import { createDefaultV2Project, getV2Extensions } from '../shared/v2-model';
import { v2Catalog } from '../shared/dictionaries';
import { localizeIssue } from './i18n/validation';
import { gameLocaleLabel } from './i18n/dictionaries';
import type { LocalizedText, V2MetaSetting, V2SpatialPoint, V2VariableDef } from '../shared/v2-contracts';
import { V2NodeInspector } from './V2NodeInspector';
import { V2OrderedList, V2Toggle } from './V2ActionListEditor';
import { V2Number } from './V2SpatialPicker';
import { OptionSelect } from './ActionEditor';

import { upgradeV1ProjectToV2 } from '../shared/v1-to-v2-migrator';

type Operation = 'new' | 'newV2' | 'open' | 'save' | 'saveAs' | 'sample' | 'sampleV2';
const fileOperations = [['open', "open"], ['save', "save"], ['saveAs', "saveAs"]] as const;
const createOperations = [
  ['new', "newV1MissionJson", "outputCustommissionsJsonMultiTrackAreaCheckpoints"],
  ['newV2', "newV2MissionCode", "outputCustommissions2CodeMetaJsonTextBranches"],
] as const;
const sampleOperations = [
  ['sample', "loadOfficialV1SampleJsonTwoMap"],
  ['sampleV2', "loadOfficialV2SampleCodeAPromise"],
] as const;

function ProjectMenu({ label, operations, disabled, run }: {
  label: string;
  operations: readonly (readonly [Operation, MessageKey, MessageKey?])[];
  disabled: boolean;
  run(operation: Operation): void;
}) {
  const { t } = useI18n();
  const menu = useRef<HTMLDetailsElement>(null);
  const summary = useRef<HTMLElement>(null);
  useEffect(() => {
    function dismiss(event: PointerEvent) {
      const details = menu.current;
      if (details?.open && event.target instanceof Node && !details.contains(event.target)) details.open = false;
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || !menu.current?.open || event.defaultPrevented) return;
      event.preventDefault();
      menu.current.open = false;
      summary.current?.focus();
    }
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, []);
  return <details className="toolbar-menu" ref={menu} name="project-menu">
    <summary ref={summary}>{label}</summary>
    <div className="toolbar-menu-actions">
      {operations.map(([operation, title, description]) => <button type="button" key={operation} disabled={disabled}
        aria-label={t(title)} onClick={() => {
          if (menu.current) menu.current.open = false;
          summary.current?.focus();
          run(operation);
        }}>
        <strong>{t(title)}</strong>{description && <small>{t(description)}</small>}
      </button>)}
    </div>
  </details>;
}

export function ProjectToolbar() {
  const { t, locale } = useI18n();
  const mode = useProject(state => state.meta.mode);
  const name = useProject(state => state.meta.name);
  const path = useProject(state => state.filePath);
  const dirty = useProject(state => state.dirty);
  const dragging = useProject(state => !!state.dragStart);
  const lock = useRef(false);
  const sources = useRef(new Map<string, string>());
  const reportDialog = useRef<HTMLDialogElement>(null);
  const [migration, setMigration] = useState<ReturnType<typeof upgradeV1ProjectToV2> | null>(null);
  useEffect(() => {
    if (migration) reportDialog.current?.showModal();
  }, [migration]);

  function upgrade() {
    if (busy || dragging || pending || migration || lock.current) return;
    try {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      const state = useProject.getState();
      const result = upgradeV1ProjectToV2(currentProject(state));
      if (state.filePath) sources.current.set(result.project.meta.id, state.filePath);
      setError('');
      setMigration(result);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  }

  async function loadUpgrade(saveAs: boolean) {
    if (!migration || lock.current) return;
    const { project } = migration;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      if (saveAs) {
        const result = await window.desktop.saveProjectAs(project, project.meta.name, sources.current.get(project.meta.id));
        if (!result) return;
        useProject.getState().loadProject(result.project, result.filePath);
      } else {
        const previous = currentProject();
        useProject.getState().loadProject(project, null);
        useProject.setState({ savedProject: previous });
      }
      setMigration(null);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState<Operation | null>(null);
  const run = useCallback(async (operation: Operation, discard = false) => {
    if (lock.current || useProject.getState().dragStart) return;
    const saving = operation === 'save' || operation === 'saveAs';
    if (saving && document.activeElement instanceof HTMLElement &&
      document.activeElement.matches('input, textarea')) document.activeElement.blur();
    const state = useProject.getState();
    if (!saving && state.dirty && !discard) { setPending(operation); return; }
    setPending(null);
    setError('');
    lock.current = true;
    setBusy(true);
    try {
      if (operation === 'new') state.loadProject(createDefaultProject());
      else if (operation === 'newV2') state.loadProject(createDefaultV2Project());
      else if (saving) {
        const project = currentProject(state);
        const result = operation === 'save' && state.filePath ? await window.desktop.saveProject(state.filePath, project)
          : await window.desktop.saveProjectAs(project, project.meta.name, sources.current.get(project.meta.id));
        if (result) state.markSaved(result.filePath, project, result.project.meta.updatedAt);
      } else {
        const result = operation === 'open' ? await window.desktop.openProject() : operation === 'sampleV2' ? await window.desktop.loadV2SampleProject() : await window.desktop.loadSampleProject();
        if (result) state.loadProject(result.project, result.filePath);
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    function save(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.code !== 'KeyS') return;
      event.preventDefault();
      if (!event.repeat && !pending && !migration) void run('save');
    }
    window.addEventListener('keydown', save);
    return () => window.removeEventListener('keydown', save);
  }, [run, pending, migration]);
  const disabled = busy || dragging || !!pending;
  return <div className="project-tools" aria-label={t("projectActions")}>
    <div role="group" aria-label={t("projectFiles")}>
      <ProjectMenu label={t("newMission")} operations={createOperations} disabled={disabled} run={run} />
      {fileOperations.map(([operation, label]) => <button key={operation} disabled={disabled}
        title={operation === 'save' ? 'Ctrl+S' : undefined} onClick={() => void run(operation)}>{t(label)}</button>)}
      <ProjectMenu label={t("officialSamples")} operations={sampleOperations} disabled={disabled} run={run} />
    </div>
    {mode === 'v1' && <form id="upgrade-project-form" onSubmit={event => { event.preventDefault(); upgrade(); }}>
      <button className="upgrade-project" disabled={disabled} type="submit">{t("upgradeToV2")}</button>
    </form>}
    {migration && <dialog ref={reportDialog} className="migration-report" aria-labelledby="migration-title"
      onCancel={event => { event.preventDefault(); if (!busy) setMigration(null); }}>
      <h2 id="migration-title">{t("v1V2ProjectUpgradeReport")}</h2>
      <p>{t("continuingSwitchesTheWorkspaceToTheNew")}</p>
      <div className="migration-stats">
        {([[t("tracks"), 'tracks'], [t("nodes"), 'nodes'], [t("sharedZones"), 'zones'], [t("groups"), 'groups'],
          [t("outfitPresets"), 'outfitPresets'], [t("actions"), 'actions']] as const).map(([label, key]) =>
          <div key={key}><strong>{migration.report.stats[key]}</strong>{label}</div>)}
      </div>
      <p className="migration-health" data-valid={migration.report.validationSummary.errors === 0}>{t("v2ValidationCounts", migration.report.validationSummary.errors, migration.report.validationSummary.warnings)}</p>
      {(['equivalentItems', 'attentionItems', 'enhancementSuggestions'] as const).map((key, index) =>
        <section key={key}>
          <h3>{[t("convertedAsIs"), t("notes"), t("v2Enhancements")][index]}</h3>
          {migration.report[key].length ? <ul>{migration.report[key].map((item, itemIndex) =>
            <li key={itemIndex}>{localizeIssue(item, locale)}</li>)}</ul> : <p>{t("none")}</p>}
        </section>)}
      {error && <p role="alert">{localizeIssue(error, locale)}</p>}
      <footer>
        <button disabled={busy} onClick={() => { setMigration(null); setError(''); }}>{t("cancel")}</button>
        <button disabled={busy} onClick={() => void loadUpgrade(true)}>{t("saveAsNewV2File")}</button>
        <button className="upgrade-project" disabled={busy} onClick={() => void loadUpgrade(false)}>{t("loadNewV2Project")}</button>
      </footer>
    </dialog>}
    <span className="project-mode-badge" data-project-mode={mode}
      title={mode === 'v2' ? t("v2StoryScriptsCompileToCustommissions2") : t("v1AreaCheckpointsExportToCustommissions")}>
      {mode === 'v2' ? 'V2 · .code' : 'V1 · JSON'}
    </span>
    <span className="project-name" title={path ?? name} data-dirty={dirty}>{name}{dirty ? ' *' : ''}</span>
    {error && !migration && <div className="project-message" role="alert"><span>{localizeIssue(error, locale)}</span><button onClick={() => setError('')}>{t("close")}</button></div>}
    {pending && <ConfirmPanel title={t("theCurrentProjectHasUnsavedChanges")} action={t("discardChangesAndContinue")}
      cancel={() => setPending(null)} confirm={() => void run(pending, true)} disabled={dragging} />}
  </div>;
}

export function ProjectOutline() {
  const { t } = useI18n();
  const { tracks, activeTrackId, hiddenTrackIds, selectedTarget, selectTarget, dragStart, outfitPresets,
    addTrack, updateTrack, toggleTrackHidden, deleteTrack, meta } = useProject();
  const v2Extensions = useProject(getV2Extensions);
  const [pending, setPending] = useState<MissionTrack | null>(null);
  return <>
    <section className="project-mode-card" data-project-mode={meta.mode}>
      <h3>{meta.mode === 'v2' ? t("v2MissionModeCodeScripts") : t("v1MissionModeJson")}</h3>
      <p>{meta.mode === 'v2' ? t("exportToCustommissions2NineVisualStoryAnd") :
        t("exportToCustommissionsAreaCheckpointsAndMulti")}</p>
      {meta.mode === 'v1' && <button type="submit" form="upgrade-project-form" className="upgrade-project"
        disabled={!!dragStart}>{t("upgradeToAV2Mission")}</button>}
    </section>
    <section className="project-outline">
      <button className="outfit-manager-entry" disabled={!!dragStart} onClick={() => useStudio.getState().openOutfitManager()}>{t("outfitPresetCount", outfitPresets.length)}
      </button>
      {meta.mode === 'v2' && <button className="outfit-manager-entry" disabled={!!dragStart}
        onClick={() => useStudio.getState().setNpcManagerOpen(true)}>{t("npcTemplateCount", v2Extensions?.npcCatalog.length ?? 0)}
      </button>}
      <button aria-pressed={selectedTarget.kind === 'project'} disabled={!!dragStart}
        onClick={() => selectTarget({ kind: 'project' })}>{t("projectSettings")}</button>
    </section>
    <section className="track-outline">
      <div className="zone-list-heading"><h3>{t("missionTracks")}</h3><button disabled={!!dragStart} onClick={addTrack}>{t("newTrack")}</button></div>
      {tracks.map(track => {
        const hidden = hiddenTrackIds.includes(track.id);
        const active = activeTrackId === track.id;
        return <div key={track.id} className="track-row" data-track-id={track.id} data-active={active} data-hidden={hidden}>
          <button className="track-select" aria-pressed={selectedTarget.kind === 'track' && selectedTarget.id === track.id}
            disabled={!!dragStart} onClick={() => selectTarget({ kind: 'track', id: track.id })}>
            <strong>{track.title || t("untitledTrack")}</strong><small>{track.fileName} · {track.checkpoints.length} {t("nodes")}</small>
          </button>
          <div className="track-actions">
            <label><input type="checkbox" checked={track.enabled} disabled={!!dragStart}
              onChange={event => updateTrack(track.id, { enabled: event.target.checked })} />{t("enabled")}</label>
            <button aria-label={t("trackRouteVisibility", hidden ? t("show") : t("hide"), track.title)} aria-pressed={!hidden}
              disabled={!!dragStart} onClick={() => toggleTrackHidden(track.id)}>
              <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true">
                <path d="M2 10s3-5 8-5 8 5 8 5-3 5-8 5-8-5-8-5Z" /><circle cx="10" cy="10" r="2" />
                {hidden && <path d="m3 17 14-14" />}
              </svg>
            </button>
            <button aria-label={t("deleteTrackLabel", track.title)} disabled={tracks.length <= 1 || !!dragStart}
              onClick={() => track.checkpoints.length ? setPending(track) : deleteTrack(track.id)}>×</button>
          </div>
          {pending === track && <ConfirmPanel title={t("deleteTrackPrompt", track.title)} action={t("deleteTrack")}
            disabled={!!dragStart || tracks.length <= 1} cancel={() => setPending(null)} confirm={() => {
              deleteTrack(track.id); setPending(null);
            }}><p>{t("trackNodeCount", track.checkpoints.length)}</p></ConfirmPanel>}
        </div>;
      })}
      {!tracks.length && <p>{t("noMissionTracks")}</p>}
    </section>
  </>;
}

function ProjectDetails() {
  const { t } = useI18n();
  const meta = useProject(state => state.meta);
  const update = useProject(state => state.updateMeta);
  const config = meta.exportConfig;
  const exportField = (patch: Partial<Project['meta']['exportConfig']>) =>
    update({ exportConfig: { ...useProject.getState().meta.exportConfig, ...patch } });
  return <div className="project-details">
    <h3>{t("projectSettings")}</h3>
    <DraftField label={t("projectName")} value={meta.name} validate={value => value.trim() ? '' : t("projectNameIsRequired")}
      commit={name => update({ name: name.trim() })} />
    <DraftField label={t("author")} value={meta.author} commit={author => update({ author })} />
    <DraftField label={t("description")} value={meta.description} multiline commit={description => update({ description })} />
    {meta.mode === 'v2' ? <V2ProjectSettings /> : <>
    <DraftField label={t("exportSubfolder")} value={config.targetSubdir} validate={value =>
      /^[A-Za-z0-9_\-\u4e00-\u9fa5 ]+$/.test(value.trim()) ? '' : t("enterAFolderNameUsingHanCharacters")}
      commit={targetSubdir => exportField({ targetSubdir: targetSubdir.trim() })} />
    <label className="project-check"><input type="checkbox" checked={config.bundleAsMultiFile}
      onChange={event => exportField({ bundleAsMultiFile: event.target.checked })} />{t("bundleMultipleFiles")}</label>
    </>}
  </div>;
}

const locales = ['Sc', 'Tc', 'Ja', 'En', 'Ko'] as const;
type Locale = typeof locales[number];
const identifierError = (value: string) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(value) ? '' : translate("enterAValidIdentifierUsingLatinLetters");

function LocalizedField({ label, value, change }: { label: string; value: LocalizedText; change(value: LocalizedText): void }) {
  const { t, locale: uiLocale } = useI18n();
  const [locale, setLocale] = useState<Locale>('Sc');
  const localized = typeof value !== 'string';
  return <div className="v2-localized">
    <V2Toggle label={label + t("multilingual")} value={localized} hint={t("enterTextSeparatelyForEachSupportedGame")}
      change={enabled => {
        if (enabled && typeof value === 'string') { setLocale('Sc'); change({ Sc: value }); }
        else if (!enabled && typeof value !== 'string') change(value[locale] ?? Object.values(value)[0] ?? '');
      }} />
    {localized && <OptionSelect label={t("editingLanguage")} options={v2Catalog.metaLocales.map(option => ({ ...option, labelZh: gameLocaleLabel(option.id, uiLocale) }))} value={locale} required
      change={text => { const key = locales.find(item => item === text); if (key) setLocale(key); }} />}
    <DraftField key={localized ? locale : 'plain'} label={label} value={localized ? value[locale] ?? '' : value}
      hint={t("textShownInTheInGameMission")} multiline commit={text => change(localized ? { ...value, [locale]: text } : text)} />
  </div>;
}

const settingTypes = [{ id: 'Boolean', labelZh: "toggle" }, { id: 'Float', labelZh: "decimal" },
  { id: 'Int', labelZh: "integer" }, { id: 'Label', labelZh: "instructionText" }] as const;
const variableTypes = [{ id: 'boolean', labelZh: "toggle" }, { id: 'number', labelZh: "number" }, { id: 'string', labelZh: "text" }] as const;

function V2ProjectSettings() {
  const { t } = useI18n();
  const extensions = useProject(getV2Extensions);
  const [status, setStatus] = useState<MessageKey>();
  if (!extensions) return null;
  const { meta, variables, compilerOptions } = extensions;
  const project = useProject.getState;
  const report = (saved: boolean) => {
    setStatus(saved ? "savedToTheProject" : "couldNotSaveCheckTheConfiguration");
    return saved;
  };
  return <section className="v2-panel">
    <h4>{t("v2ProjectConfigurationMetaJson")}</h4>
    <DraftField label={t("missionPrefixPrefix")} value={extensions.prefix} hint={t("keepsVariablesAndLabelsSeparateAcrossV2")}
      validate={value => /^[a-z][a-z0-9_]{1,15}$/.test(value) ? '' : t("216LowercaseLettersDigitsOrUnderscores")}
      commit={prefix => report(project().updateV2Extensions({ prefix }))} />
    <LocalizedField label={t("missionTitleTitle")} value={meta.title} change={title => report(project().updateV2Meta({ title }))} />
    <LocalizedField label={t("missionDescriptionDescription")} value={meta.description} change={description => report(project().updateV2Meta({ description }))} />
    <V2Toggle label={t("enabledByDefaultDefaultactive")} value={meta.defaultActive} change={defaultActive => report(project().updateV2Meta({ defaultActive }))} />
    <V2OrderedList<V2MetaSetting> title={t("playerSettingsSettings")} items={meta.settings} change={settings => project().updateV2Meta({ settings })}
      create={() => ({ id: crypto.randomUUID(), type: 'Label', title: t("newSetting") })}
      summary={item => typeof item.title === 'string' ? item.title : item.title.Sc ?? Object.values(item.title)[0] ?? item.id}
      editor={(item, update) => <>
        <LocalizedField label={t("settingTitleTitle")} value={item.title} change={title => update({ ...item, title })} />
        <DraftField label={t("settingVariableNameName")} value={item.name ?? ''} validate={value => value ? identifierError(value) : ''}
          commit={name => { const next = { ...item }; if (name) next.name = name; else delete next.name; update(next); }} />
        <OptionSelect label={t("settingTypeType")} options={settingTypes.map(option => ({ ...option, labelZh: t(option.labelZh) }))} value={item.type} required change={value => {
          const type = settingTypes.find(option => option.id === value)?.id;
          if (type) update({ id: item.id, name: item.name, title: item.title, type,
            defaultValue: type === 'Boolean' ? false : type === 'Label' ? null : 0 });
        }} />
        {item.type === 'Boolean' && <V2Toggle label={t("onByDefaultDefaultvalue")} value={item.defaultValue === true}
          change={defaultValue => update({ ...item, defaultValue })} />}
        {(item.type === 'Int' || item.type === 'Float') && <>
          <V2Number label={t("defaultNumberDefaultvalue")} value={Number(item.defaultValue ?? 0)} step={item.type === 'Int' ? 1 : 0.1}
            min={item.minValue ?? undefined} max={item.maxValue ?? undefined} change={defaultValue => update({ ...item, defaultValue })} />
          <V2Number label={t("minimumMinvalue")} value={item.minValue ?? 0} max={item.maxValue ?? undefined}
            change={minValue => update({ ...item, minValue })} />
          <V2Number label={t("maximumMaxvalue")} value={item.maxValue ?? 100} min={item.minValue ?? undefined}
            change={maxValue => update({ ...item, maxValue })} />
        </>}
      </>} />
    <V2OrderedList<V2VariableDef> title={t("globalVariablesVariables")} items={variables} change={next => project().updateV2Extensions({ variables: next })}
      create={() => { const id = crypto.randomUUID(); return { id, name: 'var_' + id.slice(0, 8), scope: 'session', valueType: 'boolean', defaultValue: false }; }}
      summary={item => (item.label || item.name) + ' · ' + (item.scope === 'session' ? t("session") : t("saveData"))}
      editor={(item, update) => <>
        <DraftField label={t("displayNameLabel")} value={item.label ?? ''} commit={label => update({ ...item, label })} />
        <DraftField label={t("variableNameName")} value={item.name} validate={value => identifierError(value) ||
          (variables.some(other => other.id !== item.id && other.scope === item.scope && other.name === value) ? t("thisVariableNameAlreadyExists") : '')}
          commit={name => update({ ...item, name })} />
        <OptionSelect label={t("storageScopeScope")} value={item.scope} options={[
          { id: 'session', labelZh: t("sessionVariable") }, { id: 'save', labelZh: t("persistentVariable") },
        ]} required change={value => {
          const scope = value === 'save' ? 'save' : 'session';
          if (variables.some(other => other.id !== item.id && other.scope === scope && other.name === item.name)) {
            setStatus("aVariableWithThisNameAlreadyExists");
          } else update({ ...item, scope });
        }} />
        <OptionSelect label={t("valueTypeValuetype")} options={variableTypes.map(option => ({ ...option, labelZh: t(option.labelZh) }))} value={item.valueType} required change={value => {
          const valueType = variableTypes.find(option => option.id === value)?.id;
          if (valueType) update({ ...item, valueType, defaultValue: valueType === 'boolean' ? false : valueType === 'number' ? 0 : '' });
        }} />
        {item.valueType === 'boolean' ? <V2Toggle label={t("onByDefaultDefaultvalue")} value={item.defaultValue === true}
          change={defaultValue => update({ ...item, defaultValue })} /> : item.valueType === 'number' ?
          <V2Number label={t("defaultNumberDefaultvalue")} value={Number(item.defaultValue)} change={defaultValue => update({ ...item, defaultValue })} /> :
          <DraftField label={t("defaultTextDefaultvalue")} value={String(item.defaultValue)} commit={defaultValue => update({ ...item, defaultValue })} />}
        <DraftField label={t("notesNotes")} value={item.notes ?? ''} multiline commit={notes => update({ ...item, notes })} />
      </>} />
    <h4>{t("compilerOptionsCompileroptions")}</h4>
    {([['splitFiles', t("splitFilesByTrack")], ['enableDebugLog', t("buildWithDebugLogging")],
      ['autoRestoreGameOver', t("restoreCaptureOnMissionEndCangameover")]] as const).map(([key, label]) =>
      <V2Toggle key={key} label={label} hint={key} value={compilerOptions[key]}
        change={value => report(project().updateV2CompilerOptions({ [key]: value }))} />)}
    {status && <output className="v2-status" role="status">{t(status)}</output>}
  </section>;
}

const trackOptions = { listMission: "showInMissionList", addTitleInList: "showTrackTitleInList", addTitleInPanel: "showTrackTitleInPanel" } as const;

function TrackDetails({ track }: { track: MissionTrack }) {
  const { t } = useI18n();
  const { tracks, zones, updateTrack, addSubcondition, updateSubcondition, deleteSubcondition } = useProject();
  const update = (patch: Parameters<typeof updateTrack>[1]) => updateTrack(track.id, patch);
  const filter = track.zoneIdsFilter;
  return <div className="project-details">
    <h3>{t("trackProperties")}</h3><p>{track.id} · {track.checkpoints.length} {t("nodes")}</p>
    <DraftField label={t("trackTitle")} value={track.title} commit={title => update({ title })} />
    <DraftField label={t("fileName")} value={track.fileName} validate={value => !value.trim() ? t("fileNameIsRequired") :
      tracks.some(item => item !== track && item.fileName.toLowerCase() === value.trim().toLowerCase()) ? t("thisFileNameAlreadyExists") : ''}
      commit={fileName => update({ fileName })} />
    <label className="project-check"><input type="checkbox" checked={track.enabled}
      onChange={event => update({ enabled: event.target.checked })} />{t("enableTrack")}</label>
    {(Object.keys(trackOptions) as (keyof typeof trackOptions)[]).map(key => <label key={key}>{t(trackOptions[key])}
      <select value={String(track[key])} onChange={event => update({ [key]: event.target.value === 'null' ? null : event.target.value === 'true' })}>
        <option value="null">{t("default")}</option><option value="true">{t("yes")}</option><option value="false">{t("no")}</option>
      </select></label>)}
    <label className="project-check"><input type="checkbox" checked={Array.isArray(filter)}
      onChange={event => update({ zoneIdsFilter: event.target.checked ? zones.map(zone => zone.id) : null })} />{t("filterSharedZonesExplicitlyZoneidsfilter")}<FieldHelp text={t("includeOnlyCheckedZonesInThisTrack")} /></label>
    {filter && <div className="project-subconditions">{zones.map(zone => <label key={zone.id} className="project-check">
      <input type="checkbox" checked={filter.includes(zone.id)} onChange={event => update({ zoneIdsFilter: event.target.checked
        ? [...filter, zone.id] : filter.filter(id => id !== zone.id) })} />{zone.id}</label>)}</div>}
    <div className="zone-list-heading"><h3>{t("reusableSubconditionsSubconditions")}<FieldHelp text={t("defineASubconditionOnceAndReferenceIt")} /></h3><button onClick={() => addSubcondition(track.id)}>{t("add")}</button></div>
    {track.subconditions.map(item => <div className="project-subconditions" key={item.id}>
      <DraftField label={t("subconditionId")} value={item.id} validate={value => !value.trim() ? t("subconditionIdIsRequired") :
        track.subconditions.some(other => other !== item && other.id === value.trim()) ? t("thisSubconditionIdAlreadyExists") : ''}
        commit={id => { updateSubcondition(track.id, item.id, { id }); }} />
      <ConditionBuilder value={item.condition} subconditions={track.subconditions.filter(other => other !== item)}
        onChange={condition => { updateSubcondition(track.id, item.id, { condition }); }} />
      <button onClick={() => deleteSubcondition(track.id, item.id)}>{t("deleteSubcondition")}</button>
    </div>)}
  </div>;
}

export function ProjectInspector({ locate, locatePoint }: { locate(zone: ZoneDef): void; locatePoint(point: V2SpatialPoint): void }) {
  const target = useProject(state => state.selectedTarget);
  const track = useProject(state => target.kind === 'track' ? state.tracks.find(item => item.id === target.id) : undefined);
  const checkpointTrack = useProject(state => target.kind === 'checkpoint' ? state.tracks.find(item => item.id === target.trackId) : undefined);
  const mode = useProject(state => state.meta.mode);
  const poi = useStudio(state => state.selectedPoi);
  if (checkpointTrack && target.kind === 'checkpoint') {
    const node = checkpointTrack.checkpoints.find(item => item.uid === target.uid);
    if (mode === 'v2' && node) return <V2NodeInspector key={target.uid} track={checkpointTrack} node={node} locate={locatePoint} />;
    return <CheckpointInspector locate={locate} key={JSON.stringify([checkpointTrack.id, target.uid])} track={checkpointTrack} uid={target.uid} />;
  }
  if (track) return <TrackDetails key={track.id} track={track} />;
  if (target.kind === 'zone' || (target.kind === 'poi' && poi)) return <PoiInspector />;
  return <ProjectDetails key="project" />;
}
