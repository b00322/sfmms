import { adjustOptionLabels, cosplaySeriesLabel, costumeOptionLabel, optionMatches, outfitPresetLabel } from './i18n/dictionaries';
import { useI18n, type MessageKey } from './i18n';
import { useLayoutEffect, useRef, useState } from 'react';
import type { OutfitPresetDef } from '../shared/contracts';
import { dictionaries as d } from '../shared/dictionaries';
import { actionOptions, builtinOutfitPresets, matchesCosplaySearch } from '../shared/outfit-presets';
import { Choices, OptionSelect } from './ActionEditor';
import { useProject } from './project-store';
import { useStudio } from './store';

export function OutfitPresetManager() {
  const open = useStudio(state => state.outfitManagerOpen);
  return open ? <OutfitDialog /> : null;
}

function OutfitDialog() {
  const { t, locale } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const { outfitPresets, addOutfitPreset, updateOutfitPreset, deleteOutfitPreset } = useProject();
  const close = useStudio(state => state.closeOutfitManager);
  const [id, setId] = useState<string>();
  const [name, setName] = useState('');
  const [parts, setParts] = useState<string[]>([]);
  const [unequipAllFirst, setUnequipAllFirst] = useState(false);
  const [series, setSeries] = useState('');
  const [search, setSearch] = useState('');
  const [feedback, setFeedback] = useState<MessageKey | ''>('');

  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  function select(preset?: OutfitPresetDef) {
    setId(preset?.id);
    setName(preset?.name ?? '');
    setParts(preset?.parts ?? []);
    setUnequipAllFirst(preset?.unequipAllFirst ?? false);
    setFeedback('');
  }

  const allParts = adjustOptionLabels(actionOptions.cosplayPartList, locale, costumeOptionLabel);
  const options = allParts.filter((part, index) => (!series || part.seriesId === series) &&
    (optionMatches(search, part.labelZh, part.id) || matchesCosplaySearch(actionOptions.cosplayPartList[index], search)));
  const valid = !!name.trim() && parts.length > 0 &&
    parts.every(part => actionOptions.cosplayPartList.some(option => option.id === part));

  function save() {
    const draft = { name, parts, unequipAllFirst };
    const savedId = id ? (updateOutfitPreset(id, draft) ? id : null) : addOutfitPreset(draft);
    if (!savedId) {
      setFeedback("editorCheckTheOutfitNameAndParts");
      return;
    }
    setId(savedId);
    setName(name.trim());
    setFeedback("editorOutfitSaved");
    useStudio.getState().outfitManagerCallback?.(savedId);
  }

  return <dialog ref={dialog} className="sync-dialog outfit-dialog" aria-label={t("editorCustomOutfitManager")}
    onCancel={event => { event.preventDefault(); close(); }}>
    <header><h2>{t("editorCustomOutfitManager")}</h2><button onClick={close}>{t("editorClose")}</button></header>
    <div className="outfit-dialog-body">
      <aside aria-label={t("editorProjectOutfits")}>
        <button onClick={() => select()}>{t("editorNewOutfit")}</button>
        {outfitPresets.map(preset => <div className="outfit-list-item" key={preset.id}>
          <button aria-pressed={id === preset.id} onClick={() => select(preset)}>
            <strong>{preset.name}</strong>
            <small>{t('outfitPartCount', preset.parts.length)}{preset.unequipAllFirst && ' ' + t("editorRemoveAllCostumePartsFirst")}</small>
          </button>
          <button aria-label={t("editorDeleteOutfit0", preset.name)} onClick={() => {
            deleteOutfitPreset(preset.id);
            if (id === preset.id) select();
          }}>{t("editorDelete")}</button>
        </div>)}
        <details>
          <summary>{t('builtInOutfits')}</summary>
          <ul>{builtinOutfitPresets.map(preset => <li key={preset.id}>{outfitPresetLabel(preset, locale)}</li>)}</ul>
        </details>
      </aside>
      <form onSubmit={event => { event.preventDefault(); if (valid) save(); }}>
        <label>{t("editorOutfitName")}<input value={name} onChange={event => setName(event.target.value)} /></label>
        <label className="project-check"><input type="checkbox" checked={unequipAllFirst}
          onChange={event => setUnequipAllFirst(event.target.checked)} />{t("editorRemoveAllCostumePartsFirstByunequipAllFirst")}</label>
        <div className="outfit-filters">
          <OptionSelect label={t("editorCostumeSeries")} empty={t("editorAllSeries")} options={adjustOptionLabels(d.cosplay.series, locale, cosplaySeriesLabel)} value={series} change={setSeries} />
          <label>{t("editorSearchParts")}<input placeholder={t("editorSearchByNameSeriesOrInternal")} value={search}
            onChange={event => setSearch(event.target.value)} /></label>
        </div>
        <Choices label={t("editorCostumeParts")} options={options} allOptions={allParts} values={parts} change={setParts} secondaryId />
        {!options.length && <small>{t("editorNoMatchingCostumeParts")}</small>}
        <div className="inspector-row outfit-selection">
          <span>{t('selectedPartCount', parts.length)}</span>
          <button type="button" disabled={!parts.length} onClick={() => setParts([])}>{t("editorClearSelectedParts")}</button>
        </div>
        <div className="inspector-row">
          <button type="submit" className="condition-primary" disabled={!valid}>{t("editorSaveOutfit")}</button>
          {feedback && <small role="status" className="condition-feedback">{t(feedback)}</small>}
        </div>
      </form>
    </div>
  </dialog>;
}
