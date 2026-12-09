import type { UiLocale } from '../../shared/desktop-api';
import type { V2NodeConfig } from '../../shared/v2-contracts';
import { computeSubtitleTotalDurationSec } from '../../shared/v2-model';
import { formatMessage } from './index';
import { stageLabel } from './dictionaries';

export function v2FlowSummary(config: V2NodeConfig, templateName: string | undefined, locale: UiLocale) {
  const t = formatMessage.bind(null, locale);
  switch (config.nodeType) {
    case 'objective':
      return [config.durationSec === undefined ? '' : t('flowDuration', config.durationSec), config.arrivalPrompt || config.travelPrompt]
        .filter(Boolean).join(' · ');
    case 'chat':
      return t('flowMessages', config.messages.length, t(config.blocking ? 'flowWaitForReply' : 'flowContinue'));
    case 'npc':
      return t('flowWaypoints', templateName || config.npcVar, config.waypoints?.length ?? 0);
    case 'interact':
      return t('flowRadius', config.promptText, config.radius);
    case 'subtitle':
      return t('flowSubtitle', config.lines.length, computeSubtitleTotalDurationSec(config).toFixed(1));
    case 'orgasmEdge':
      return t('flowTargetCount', config.targetCount);
    case 'stageWarp':
      return stageLabel(config.destination.stage, locale);
    case 'actionStep':
      return config.summary || t('flowActionCount', config.actions.length);
    case 'rawCode':
      return t('flowCodeLines', config.code ? config.code.split(/\r?\n/).length : 0);
  }
}

