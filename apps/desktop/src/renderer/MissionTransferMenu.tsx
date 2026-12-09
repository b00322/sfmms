import { useI18n, type MessageKey } from './i18n';
import { localizeIssue } from './i18n/validation';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Project } from '../shared/contracts';
import type { SyncPreview, V1Import } from '../shared/desktop-api';
import type { summarizeValidation } from '../shared/mission-validator';
import { exportV2Project } from '../shared/v2-code-backend';
import { getV2Extensions } from '../shared/v2-model';
import { ConfirmPanel } from './ConfirmPanel';
import { currentProject, useProject } from './project-store';

function CodePreview({ close }: { close(): void }) {
  const { t, locale } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState('main.code');
  const [feedback, setFeedback] = useState<MessageKey>();
  const meta = useProject(state => state.meta);
  const tracks = useProject(state => state.tracks);
  const zones = useProject(state => state.zones);
  const presets = useProject(state => state.outfitPresets);
  const extensions = useProject(state => state.v2Extensions);
  const result = useMemo(() => {
    try {
      return { files: exportV2Project(currentProject()), error: '' };
    } catch (error) {
      return { files: [], error: error instanceof Error ? error.message : String(error) };
    }
  }, [meta, tracks, zones, presets, extensions]);
  const file = result.files.find(item => item.fileName === selected) ?? result.files[0];
  const logging = getV2Extensions(currentProject())?.compilerOptions.enableDebugLog;
  useEffect(() => { dialog.current?.showModal(); }, []);
  async function copy() {
    if (!file) return;
    try {
      await navigator.clipboard.writeText(file.content);
      setFeedback("copied");
    } catch {
      setFeedback("copyFailedSelectTheTextToCopy");
    }
  }
  return <dialog ref={dialog} className="sync-dialog v2-code-preview" aria-labelledby="v2-preview-title"
    onCancel={event => { event.preventDefault(); close(); }}>
    <header><h2 id="v2-preview-title">{t("v2BuildPreview")}</h2>
      <p>{t("debugLogStatus", t(logging ? "on" : "disabledLogging"))}</p>
    </header>
    {result.error && <p className="sync-body" role="alert">{localizeIssue(result.error, locale)}</p>}
    {file && <div className="v2-preview-content">
      <label>{t("generatedFiles")}<select value={file.fileName} onChange={event => {
        setSelected(event.target.value);
        setFeedback(undefined);
      }}>
        {result.files.map(item => <option key={item.fileName}>{item.fileName}</option>)}
      </select></label>
      <pre aria-label={file.fileName}><code>{file.content}</code></pre>
    </div>}
    <footer>
      {file && <><span>{t('codeLineCount', file.content.trimEnd().split('\n').length)}</span>
        <button type="button" onClick={() => void copy()}>{t("copyCurrentFile")}</button></>}
      {feedback && <span role="status">{t(feedback)}</span>}
      <button type="button" autoFocus onClick={close}>{t("close")}</button>
    </footer>
  </dialog>;
}

const actions = [
  ['importV1Files', "importV1JsonFiles"],
  ['importV1Directory', "importV1BundleFolder"],
  ['exportV1Directory', "exportV1JsonFolder"],
  ['exportV1Zip', "packageWorkshopZip"],
  ['previewSyncToGame', "syncToGame"],
] as const;
const v2Actions = [
  ['codePreview', "previewGeneratedCodeMetaJson"],
  ['exportV1Directory', "exportV2Folder"],
  ['exportV1Zip', "packageV2WorkshopZip"],
  ['previewSyncToGame', "syncToGameCustommissions2"],
] as const;
type Action = typeof actions[number][0] | 'codePreview';
type SyncRequest = { project: Project; preview: SyncPreview; validation: ReturnType<typeof summarizeValidation> };

export function MissionTransferMenu({ v2, validation, imported, showProblems }: {
  v2: boolean;
  validation: ReturnType<typeof summarizeValidation>;
  imported(result: V1Import): void;
  showProblems(): void;
}) {
  const { t, locale } = useI18n();
  const menu = useRef<HTMLDetailsElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [codePreview, setCodePreview] = useState(false);
  const dragging = useProject(state => !!state.dragStart);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Action | null>(null);
  const [sync, setSync] = useState<SyncRequest | null>(null);
  const [message, setMessage] = useState<{ label: string; error: true } | { key: MessageKey; args: (string | number)[]; warnings?: number } | null>(null);

  useEffect(() => {
    if (sync && !dialog.current?.open) dialog.current?.showModal();
  }, [sync]);

  useEffect(() => {
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !menu.current?.contains(event.target) && menu.current) menu.current.open = false;
    }
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, []);

  async function run(action: Action, discard = false) {
    if (busy || useProject.getState().dragStart) return;
    if (menu.current) menu.current.open = false;
    if (action === 'codePreview') {
      setCodePreview(true);
      return;
    }
    const importing = action === 'importV1Files' || action === 'importV1Directory';
    if (importing && useProject.getState().dirty && !discard) {
      setPending(action);
      return;
    }
    setPending(null);
    setBusy(true);
    setMessage(null);
    try {
      const api = window.desktop;
      const project = currentProject();
      if (importing) {
        const result = await api[action]();
        if (result) {
          imported(result);
          const { files, mergedSharedZones, disambiguatedZones } = result.stats;
          setMessage({ key: "importResult", args: [result.sourceLabel, files, mergedSharedZones, disambiguatedZones], warnings: result.warnings.length });
        }
      } else if (action === 'exportV1Directory') {
        const result = await (v2 ? api.exportMissionDirectory(project) : api.exportV1Directory(project));
        if (result) setMessage({ key: "exportResult", args: [result.files.length, result.outputDir] });
      } else if (action === 'exportV1Zip') {
        const result = await (v2 ? api.exportMissionZip(project) : api.exportV1Zip(project));
        if (result) setMessage({ key: "zipResult", args: [result.files.length, result.zipPath] });
      } else {
        setSync({ project, preview: await api.previewSyncToGame(project), validation });
      }
    } catch (error) {
      setMessage({ label: error instanceof Error ? error.message : String(error), error: true });
    } finally {
      setBusy(false);
    }
  }

  const errors = Math.max(sync?.validation.errors ?? 0, sync?.preview.validationSummary.errors ?? 0);
  const warnings = Math.max(sync?.validation.warnings ?? 0, sync?.preview.validationSummary.warnings ?? 0);
  const blocked = !sync?.preview.files.length || errors > 0;
  async function confirm() {
    if (!sync || busy || blocked) return;
    setBusy(true);
    try {
      const result = await window.desktop.syncToGame(sync.project, sync.preview.targetDir);
      setMessage({ key: "syncResult", args: [result.files.length, result.targetDir] });
    } catch (error) {
      setMessage({ label: error instanceof Error ? error.message : String(error), error: true });
    } finally {
      setSync(null);
      setBusy(false);
    }
  }

  return <div className="mission-transfer">
    <details ref={menu} name="project-menu" onKeyDown={event => {
      if (event.key === 'Escape' && menu.current?.open) {
        menu.current.open = false;
        menu.current.querySelector('summary')?.focus();
      }
    }}>
      <summary>{v2 ? t("v2BuildSync") : t("v1ExportSync")}</summary>
      <div className="transfer-actions">
        {(v2 ? v2Actions : actions).map(([action, label]) =>
          <button type="button" key={action} disabled={busy || dragging || !!pending}
            onClick={() => void run(action)}>{t(label)}</button>)}
      </div>
    </details>
    {message && <div className="transfer-message" role={'error' in message ? 'alert' : 'status'}>
      <span>{'error' in message ? localizeIssue(message.label, locale) : <>{t(message.key, ...message.args)}
        {!!message.warnings && ' · ' + t('importWarningCount', message.warnings)}</>}</span><button type="button" onClick={() => setMessage(null)}>{t("close")}</button>
    </div>}
    {pending && <ConfirmPanel title={t("theCurrentProjectHasUnsavedChanges")} action={t("discardChangesAndContinue")}
      cancel={() => setPending(null)} confirm={() => void run(pending, true)} disabled={dragging} />}
    {v2 && codePreview && <CodePreview close={() => setCodePreview(false)} />}
    {sync && <dialog ref={dialog} className="sync-dialog" aria-labelledby="sync-title" onCancel={event => {
      event.preventDefault();
      if (!busy) setSync(null);
    }}>
      <header><h2 id="sync-title">{t("syncToGameTitle")}</h2>
        <p>{sync.project.meta.mode === 'v2' ? t("writesToTheProjectSOwnSubfolder") : t("writesToThisProjectSSubfolderIn")}</p>
      </header>
      <div className="sync-body">
        <div><h3>{t("destinationFolder")}</h3><code>{sync.preview.targetDir}</code></div>
        <div className="sync-validation" data-blocked={blocked}>
          <strong>{errors ? t("validationErrors", errors) : warnings ? t("validationWarnings", warnings) : t("validationPassed")}</strong>
          {!sync.preview.files.length && <span>{t("noEnabledMissionTracks")}</span>}
          {blocked && <button type="button" onClick={() => { setSync(null); showProblems(); }}>{t("viewValidationIssues")}</button>}
        </div>
        <div><h3>{t("syncFileCount", sync.preview.files.length)}</h3>
          <ul className="sync-files">
            {sync.preview.files.map((file, index) => <li key={index}>
              <span className="sync-badge" data-overwrite={file.willOverwrite}>{file.willOverwrite ? t("overwrite") : t("new")}</span>
              <span>{file.fileName}</span><small>{file.bytes.toLocaleString()}{t("bytes")}</small>
            </li>)}
          </ul>
        </div>
        {!!sync.preview.untouchedSiblings.length && <p className="sync-siblings">{t("siblingFoldersPreserved")}{sync.preview.untouchedSiblings.join('、')}
        </p>}
      </div>
      <footer>
        <button type="button" autoFocus disabled={busy} onClick={() => setSync(null)}>{t("cancel")}</button>
        <button type="button" className="sync-primary" disabled={busy || blocked}
          onClick={() => void confirm()}>{busy ? t("syncing") : t("confirmSync")}</button>
      </footer>
    </dialog>}
  </div>;
}
