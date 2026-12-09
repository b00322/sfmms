import { comparisonLabel, conditionErrorLabel, conditionFamilyLabel, conditionOptionLabel, conditionSummary, displayOptionId, outfitPresetLabel } from './i18n/dictionaries';
import { useI18n, type MessageKey } from './i18n';
import { useState } from 'react';
import { expandOutfitPresetCondition, parseConditionExpression, prefixOptions, serializeConditionExpression, replaceConditionBody, unwrapCondition, type ConditionAst } from '../shared/condition-ast';
import { dictionaries as d } from '../shared/dictionaries';

import { getOutfitPresets } from '../shared/outfit-presets';
import { ScrubNumberInput } from './ScrubNumberInput';
import { useProject } from './project-store';


function ConditionForm({ submit, subconditions, initial, cancel, negations = 0 }: {
  submit(ast: ConditionAst): void; subconditions: { id: string }[]; initial?: ConditionAst; cancel?(): void; negations?: number;
}) {
  const { t, locale } = useI18n();
  const booleanGroups: Record<string, string> = {
    coat: t("editorCoat"), restraint: t("editorRestraints"), posture: t("editorPosture"), body: t("editorBody"), environment: t("editorEnvironment"), npc: 'NPC', camera: t("editorCamera"), toy: t("editorToys"),
  };
  const [category, setCategory] = useState(initial?.kind === 'prefix' ? initial.prefix : initial?.kind ?? 'boolean');
  const [selection, setSelection] = useState(initial?.kind === 'prefix' ? initial.value :
    initial?.kind === 'boolean' || initial?.kind === 'numeric' ? initial.token : '');
  const initialComparison = initial?.kind === 'numeric' || initial?.kind === 'prefix' ? initial.comparison : undefined;
  const [operator, setOperator] = useState(initialComparison?.operator ?? '');
  const [number, setNumber] = useState(initialComparison?.value ?? '0.5');
  const [raw, setRaw] = useState(initial?.kind === 'raw' ? initial.text : '');
  const customPresets = useProject(state => state.outfitPresets);
  const presetPrefix = category === 'cosplayPreset' ? 'Cosplay_' : category === 'ownsCosplayPreset' ? 'OwnsCosplay_' : null;
  const presets = presetPrefix ? getOutfitPresets(customPresets) : [];
  const family = d.conditions.prefixFamilies.find(item => item.prefix === category);
  const options = category === 'boolean' ? d.conditions.booleanTokens :
    category === 'numeric' ? d.conditions.numericTokens : presetPrefix ? presets.map(preset => ({
      id: preset.id, labelZh: t('conditionOutfitOption', outfitPresetLabel(preset, locale), customPresets.includes(preset) ? t('projectOutfitPrefix') : '', preset.parts.length),
    })) : family ? prefixOptions(family.valueSource, subconditions) : [];
  const freeText = family?.valueSource === 'freeTextInt';
  const value = selection || options[0]?.id || '';
  const comparison = category === 'numeric' ? operator || '>=' : operator;
  const group = category === 'and' || category === 'or';
  const preset = presets.find(item => item.id === value);
  const presetAst = preset && presetPrefix ? expandOutfitPresetCondition(preset, presetPrefix) : null;
  const expression = presetPrefix ? presetAst ? serializeConditionExpression(presetAst) : '' : category === 'raw' ? raw : (family?.prefix ?? '') + value + (comparison ? comparison + number : '');
  const parsed = parseConditionExpression(expression);
  const valid = presetPrefix ? !!presetAst : group || (!!expression.trim() && (!freeText || /^\d+$/.test(value)) && parsed.ok && (category === 'raw'
    ? ['raw', 'boolean', 'numeric', 'prefix'].includes(parsed.ast.kind) : parsed.ast.kind !== 'raw'));
  const option = (item: { id: string; labelZh: string }) => <option key={item.id} value={item.id}>{presetPrefix ? item.labelZh : conditionOptionLabel(family?.valueSource ?? category, item.id, locale)}{!presetPrefix && displayOptionId(item.id, locale) && ' · ' + item.id}</option>;
  return <div className="condition-add">
    <select aria-label={t("editorConditionCategory")} value={category} onChange={event => {
      setCategory(event.target.value); setSelection(''); setOperator('');
    }}>
      <option value="boolean">{t("editorBooleanState")}</option><option value="numeric">{t("editorNumericComparison")}</option>
      {d.conditions.prefixFamilies.map(item => <option key={item.prefix} value={item.prefix}>{conditionFamilyLabel(item.prefix, locale)}</option>)}
      {!initial && <>
        <option value="cosplayPreset">{t("editorWearingEntireOutfit")}</option>
        <option value="ownsCosplayPreset">{t("editorOwnsEntireOutfit")}</option>
      </>}
      {initial ? <option value="raw">{t("editorRawCondition")}</option> : <><option value="and">{t("editorANDGroup")}</option><option value="or">{t("editorORGroup")}</option></>}
    </select>
    {category === 'raw' ? <input aria-label={t("editorRawCondition")} value={raw} onChange={event => setRaw(event.target.value)} /> : freeText ? <input aria-label={t("editorMissionID")} value={selection} onChange={event => setSelection(event.target.value)} /> :
      !group && <select aria-label={t("editorConditionToken")} value={value} onChange={event => setSelection(event.target.value)}>
        {value && !options.some(item => item.id === value) && <option value={value}>{value}{t("editorUnlisted")}</option>}
        {!options.length && !value && <option value="">{t("editorNoReusableConditionsInThisTrack")}</option>}
        {category === 'boolean' ? Object.entries(booleanGroups).map(([key, label]) => <optgroup key={key} label={label}>
          {d.conditions.booleanTokens.filter(item => item.group === key).map(option)}
        </optgroup>) : options.map(option)}
      </select>}
    {(category === 'numeric' || family?.supportsComparison) && <div className="inspector-row">
      <select aria-label={t("editorComparisonOperator")} value={comparison} onChange={event => setOperator(event.target.value)}>
        {category !== 'numeric' && <option value="">{t("editorCheckOwnershipOrCompletionOnly")}</option>}
        {d.conditions.syntax.comparisonOperators.map(item => <option key={item} value={item}>{comparisonLabel(item, locale)}</option>)}
      </select>
      {comparison && <ScrubNumberInput label={t("editorComparisonValue")} value={number} immediate commit={setNumber} />}
    </div>}
    <small className="condition-preview">{t("editorExpressionPreview")}{' '}<code>{group ? category === 'and' ? '[]' : '()' : expression ? '!'.repeat(negations) + expression : '—'}</code></small>
    {!initial && <small>{t("editorClickAddConditionToApplyYour")}</small>}
    <div className="inspector-row">
      <button className="condition-primary" disabled={!valid} onClick={() => {
        if (category === 'and' || category === 'or') submit({ kind: category, children: [] });
        else if (presetAst) submit(presetAst);
        else if (parsed.ok) submit(parsed.ast);
      }}>{initial ? t("editorSave") : t("editorAddCondition")}</button>
      {cancel && <button onClick={cancel}>{t("editorCancel")}</button>}
    </div>
  </div>;
}

function ConditionNode({ ast, change, subconditions, confirm }: {
  ast: ConditionAst; change(ast: ConditionAst | null): void; subconditions: { id: string }[]; confirm(message: MessageKey): void;
}) {
  const { t, locale } = useI18n();
  const [editing, setEditing] = useState(false);
  const { leaf: node, negations } = unwrapCondition(ast);
  const negated = ast.kind === 'not';
  const update = (next: ConditionAst) => change(replaceConditionBody(ast, next));
  const group = node.kind === 'and' || node.kind === 'or';
  return <div className="condition-node">
    <div className="condition-heading">
      <strong>{conditionSummary(ast, locale)}</strong>
      <button aria-label={t("editorNegate")} aria-pressed={negated} onClick={() => change(ast.kind === 'not' ? ast.child : { kind: 'not', child: ast })}>NOT</button>
      {group && <button onClick={() => update({ ...node, kind: node.kind === 'and' ? 'or' : 'and' })}>{t("editorSwitchTo", node.kind === 'and' ? 'OR' : 'AND')}</button>}
      {!group && <button className="condition-edit" aria-expanded={editing} onClick={() => setEditing(!editing)}>{t("editorEdit")}</button>}
      <button aria-label={t("editorDeleteCondition")} onClick={() => change(null)}>×</button>
    </div>
    {group ? <>
      {node.children.map((child, index) => <ConditionNode key={index} ast={child} subconditions={subconditions} confirm={confirm}
        change={next => update({ ...node, children: next ? node.children.map((item, i) => i === index ? next : item)
          : node.children.filter((_, i) => i !== index) })} />)}
      <details><summary>{t("editorAddToThisGroup")}</summary><ConditionForm subconditions={subconditions} submit={child => {
        update({ ...node, children: [...node.children, child] });
        confirm("editorAddedAndSaved");
      }} /></details>
    </> : editing ? <ConditionForm key={serializeConditionExpression(node)} initial={node} negations={negations} subconditions={subconditions}
      cancel={() => setEditing(false)} submit={next => {
        update(next);
        setEditing(false);
        confirm("editorSaved");
      }} /> : <code>{serializeConditionExpression(ast)}</code>}
  </div>;
}

export function ConditionBuilder({ value, onChange, subconditions }: {
  value: string; onChange(value: string): void; subconditions: { id: string }[];
}) {
  const { t, locale } = useI18n();
  const [feedback, setFeedback] = useState<MessageKey | ''>('');
  const result = parseConditionExpression(value);
  const ast = result.ok && value.trim() ? result.ast : null;
  const setAst = (next: ConditionAst | null) => onChange(next ? serializeConditionExpression(next) : '');
  return <section className="condition-builder" aria-label={t("editorVisualConditionBuilder")}>
    <label>{t("editorRawExpression")}<textarea rows={2} value={value} aria-invalid={!result.ok} onChange={event => { onChange(event.target.value); setFeedback(''); }} /></label>
    {!result.ok && <small className="zone-invalid" role="alert">{conditionErrorLabel(result.error, locale)}</small>}
    {feedback && <small className="condition-feedback" role="status">{t(feedback)}</small>}
    {ast && <ConditionNode ast={ast} change={setAst} subconditions={subconditions} confirm={setFeedback} />}
    {result.ok && <details open={!ast}><summary>{t("editorNewCondition")}</summary><ConditionForm subconditions={subconditions} submit={child => {
      setFeedback("editorAddedAndSaved");
      if (!ast) setAst(child);
      else if (ast.kind === 'and') setAst({ ...ast, children: [...ast.children, child] });
      else setAst({ kind: 'and', children: [ast, child] });
    }} /></details>}
  </section>;
}

