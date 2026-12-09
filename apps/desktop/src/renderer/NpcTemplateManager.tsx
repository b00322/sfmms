import { adjustOptionLabels, npcAvatarLabel, optionMatches } from './i18n/dictionaries';
import { useI18n, type MessageKey } from './i18n';
import { useLayoutEffect, useRef, useState } from 'react';
import { v2Catalog } from '../shared/dictionaries';
import { getV2Extensions } from '../shared/v2-model';
import type { V2NpcTemplate } from '../shared/v2-contracts';
import { OptionSelect } from './ActionEditor';
import { FieldHelp } from './DraftField';
import { useProject } from './project-store';
import { useStudio } from './store';
import { V2Toggle } from './V2ActionListEditor';
import { V2Number } from './V2SpatialPicker';

type Draft = Omit<V2NpcTemplate, 'id'>;
const defaultDraft: Draft = { name: '', avatarType: 'NewFemale', body: 0, hair: 0, face: 0, size: 1, skipStrangeness: true };

export function NpcTemplateManager() {
  const open = useStudio(state => state.npcManagerOpen);
  const mode = useProject(state => state.meta.mode);
  return open && mode === 'v2' ? <NpcDialog /> : null;
}

function NpcDialog() {
  const { t, locale } = useI18n();
  const accessories = [
    ['glasses', t("editorGlasses")], ['headset', t("editorHeadset")], ['smartphone', t("editorSmartphone")], ['skipStrangeness', t("editorIgnoreSuspicion")],
  ] as const;
  const dialog = useRef<HTMLDialogElement>(null);
  const templates = useProject(state => getV2Extensions(state)?.npcCatalog);
  const [id, setId] = useState<string>();
  const [draft, setDraft] = useState<Draft>(defaultDraft);
  const [query, setQuery] = useState('');
  const [feedback, setFeedback] = useState<MessageKey | ''>('');
  const close = () => useStudio.getState().setNpcManagerOpen(false);
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  const avatar = v2Catalog.npcAvatarTypes.find(item => item.id === draft.avatarType)!;
  const limits = { body: avatar.bodyCount - 1, hair: avatar.hairCount - 1, face: avatar.faceCount - 1 };
  const select = (template?: V2NpcTemplate) => {
    if (template) {
      const { id, ...fields } = template;
      setId(id);
      setDraft(fields);
    } else {
      setId(undefined);
      setDraft(defaultDraft);
    }
    setQuery('');
    setFeedback('');
  };
  const patch = (fields: Partial<Draft>) => setDraft(current => ({ ...current, ...fields }));
  const save = () => {
    const state = useProject.getState();
    const fields = { ...draft, name: draft.name.trim() };
    const previous = templates?.find(item => item.id === id);
    const unchanged = previous && Object.entries(fields).every(([key, value]) => previous[key as keyof Draft] === value);
    const savedId = id ? (unchanged || state.updateNpcTemplate(id, fields) ? id : null) : state.addNpcTemplate(fields);
    if (savedId) setId(savedId);
    setFeedback(savedId ? "editorNPCTemplateSaved" : "editorCheckTheNPCNameAndAppearance");
  };
  return <dialog ref={dialog} className="sync-dialog outfit-dialog v2-npc-dialog" aria-label={t("editorNPCTemplateLibrary")}
    onCancel={event => { event.preventDefault(); close(); }}>
    <header><h2>{t("editorNPCTemplateLibrarynpcCatalog")}</h2><button onClick={close}>{t("editorClose")}</button></header>
    <div className="outfit-dialog-body">
      <aside aria-label={t("editorProjectNPCs")}>
        <button className="condition-primary" onClick={() => select()}>{t("editorNewNPCTemplate")}</button>
        {templates?.map(template => <div className="outfit-list-item" key={template.id}>
          <button aria-pressed={id === template.id} onClick={() => select(template)}>
            <strong>{template.name}</strong><small>{npcAvatarLabel(template.avatarType, locale)}</small>
          </button>
          <button aria-label={t("editorDeleteNPCTemplate0", template.name)} title={t("editorDeleteTheTemplateAndClearReferences")} onClick={() => {
            if (useProject.getState().deleteNpcTemplate(template.id)) {
              if (id === template.id) select();
              setFeedback("editorNPCTemplateDeleted");
            }
          }}>{t("editorDelete")}</button>
        </div>)}
      </aside>
      <div className="v2-panel v2-npc-fields">
        <label>{t("editorNPCNamename")}<FieldHelp text={t("editorNameShownInTheNodeInspector")} />
          <input value={draft.name} onChange={event => patch({ name: event.target.value })} /></label>
        <label>{t("editorSearchAppearancesByNameOrID")}<input value={query} onChange={event => setQuery(event.target.value)} /></label>
        <OptionSelect label={t("editorAvatarTypeavatarType")} hint={t("editorChangingTheAvatarAdjustsTheBody")}
          value={draft.avatarType} required options={adjustOptionLabels(v2Catalog.npcAvatarTypes, locale, npcAvatarLabel).filter(item =>
            item.id === draft.avatarType || optionMatches(query, item.labelZh, item.id))}
          change={value => {
            const next = v2Catalog.npcAvatarTypes.find(item => item.id === value);
            if (!next) return;
            patch({ avatarType: next.id as Draft['avatarType'], body: Math.min(draft.body, next.bodyCount - 1),
              hair: Math.min(draft.hair, next.hairCount - 1), face: Math.min(draft.face, next.faceCount - 1) });
          }} />
        <div className="v2-coordinates">
          {([['body', t("editorBody")], ['hair', t("editorHair")], ['face', t("editorFace")]] as const).map(([key, label]) =>
            <V2Number key={key} label={`${label} (${key})0–${limits[key]}`} value={draft[key]} min={0} max={limits[key]} step={1}
              change={value => patch({ [key]: value })} />)}
        </div>
        <V2Number label={t("editorBodyScalesize")} value={draft.size} min={0.5} max={1.6} step={0.01}
          change={size => patch({ size })} />
        {accessories.map(([key, label]) =>
          <V2Toggle key={key} label={`${label} (${key})`} value={draft[key]} change={value => patch({ [key]: value })} />)}
        <label>{t("editorNotesnotes")}<textarea value={draft.notes ?? ''} onChange={event => patch({ notes: event.target.value })} /></label>
        <div className="v2-controls"><button className="condition-primary" disabled={!draft.name.trim() ||
          draft.body > limits.body || draft.hair > limits.hair || draft.face > limits.face}
          onClick={save}>{t("editorSaveNPCTemplate")}</button></div>
        {feedback && <output className="v2-status" role="status">{t(feedback)}</output>}
      </div>
    </div>
  </dialog>;
}
