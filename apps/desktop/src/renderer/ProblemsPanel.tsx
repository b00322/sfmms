import { useI18n } from './i18n';
import { localizeIssue, localizeIssueLocation } from './i18n/validation';
import { useState } from 'react';
import type { ValidationIssue, ValidationTarget } from '../shared/mission-validator';

const filters = [['all', "all"], ['error', "error"], ['warning', "warning"]] as const;

export function ProblemsPanel({ issues, locate, importWarnings = [] }: {
  importWarnings?: readonly string[];
  issues: readonly ValidationIssue[];
  locate(target: ValidationTarget): void;
}) {
  const { t, locale } = useI18n();
  const [filter, setFilter] = useState<typeof filters[number][0]>('all');
  const visible = filter === 'all' ? issues : issues.filter(issue => issue.severity === filter);
  return <section className="panel problems-panel" id="validator-problems" aria-label={t("validationIssues")}>
    <header><h2>{t("validationIssues")}</h2>
      <div role="group" aria-label={t("severity")}>
        {filters.map(([id, label]) => <button key={id} aria-pressed={filter === id}
          onClick={() => setFilter(id)}>{t(label)}</button>)}
      </div>
    </header>
    <ul>
      {filter !== 'error' && importWarnings.map((message, index) => <li key={index} className="problem-row">
        <b className="validation-badge" data-severity="warning">{t("importWarning")}</b><span>{localizeIssue(message, locale)}</span>
      </li>)}
      {visible.map(issue => <li key={issue.id}>
        <button type="button" className="problem-row" data-code={issue.code} onClick={() => locate(issue.target)}>
          <b className="validation-badge" data-severity={issue.severity}>{issue.severity === 'error' ? t("error") : t("warning")}</b>
          <code>{issue.code === 'V2_CODE' ? '.code / meta.json' : issue.code === 'V2_PROJECT' ? t("v2Project") : issue.code}</code>
          <span>{localizeIssue(issue, locale)}<small>{localizeIssueLocation(issue.location, locale)}</small></span>
        </button>
      </li>)}
      {!visible.length && (filter === 'error' || !importWarnings.length) && <li className="problems-empty">{issues.length ? t("noIssuesMatchTheFilter") : t("noIssuesFound")}</li>}
    </ul>
  </section>;
}
