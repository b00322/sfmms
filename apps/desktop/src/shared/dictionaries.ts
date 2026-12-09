import stages from '../../../../shared/dictionaries/stages.json';
import actions from '../../../../shared/dictionaries/actions.json';
import cosplay from '../../../../shared/dictionaries/cosplay.json';
import conditions from '../../../../shared/dictionaries/conditions.json';
import items from '../../../../shared/dictionaries/items_and_toys.json';

import v2Catalog from '../../../../shared/dictionaries/v2_catalog.json';

export { v2Catalog };
export const dictionaries = { stages, actions, cosplay, conditions, items, v2Catalog };

export const dictionaryStats = {
  stages: dictionaries.stages.stages.length,
  actions: dictionaries.actions.playerActions.length,
  scripts: dictionaries.actions.v1Scripts.length,
  cosplay: dictionaries.cosplay.parts.length,
  series: dictionaries.cosplay.series.length,
};
