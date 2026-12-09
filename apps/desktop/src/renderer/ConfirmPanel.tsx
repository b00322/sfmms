import { useI18n } from './i18n';
import type { ReactNode } from 'react';

export function ConfirmPanel({ title, children, action, cancel, confirm, disabled }: {
  title: string; children?: ReactNode; action: string; cancel(): void; confirm(): void; disabled?: boolean;
}) {
  const { t } = useI18n();
  return <div className="project-confirm" role="alertdialog" aria-label={title} onKeyDown={event => {
    if (event.key === 'Escape') { event.stopPropagation(); cancel(); }
  }}>
    <strong>{title}</strong>{children}
    <div><button autoFocus onClick={cancel}>{t("cancel")}</button><button disabled={disabled} onClick={confirm}>{action}</button></div>
  </div>;
}
