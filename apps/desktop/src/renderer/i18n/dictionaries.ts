import { builtinOutfitPresets } from '../../shared/outfit-presets';
import type { OutfitPresetDef, ZoneDef } from '../../shared/contracts';
import type { ConditionAst } from '../../shared/condition-ast';
import type { buildZoneAreaSpatialOptions } from '../../shared/action-spatial';
import { formatMessage } from './index';
import { dictionaries, v2Catalog } from '../../shared/dictionaries';
import type { UiLocale } from '../../shared/desktop-api';

type Translation = readonly [en: string, ja: string];
type Entry = { labelZh: string; labelEn?: string; labelJa?: string };

function readable(id: string) {
  const label = id.replace(/[a-z0-9][A-Z]/g, pair => pair[0] + ' ' + pair[1])
    .replace(/[_-]+/g, ' ').trim();
  return label.replace(/\b[a-z]/g, letter => letter.toUpperCase());
}

function lookup<T>(entries: Readonly<Record<string, T>>, id: string): T | undefined {
  return Object.hasOwn(entries, id) ? entries[id] : undefined;
}

function label(entry: Entry | undefined, names: Translation | undefined, id: string, locale: UiLocale) {
  if (locale === 'zh-CN') return entry?.labelZh || id;
  if (!entry && !names) return id;
  return locale === 'en' ? entry?.labelEn || names?.[0] || readable(id)
    : entry?.labelJa || names?.[1] || readable(id);
}

const stages: Record<string, Translation> = {
  Apart: ['Player Apartment', '主人公のアパート'], Convenience: ['Convenience Store', 'コンビニ'],
  FashionShop: ['Clothing Store', '服屋'], Residence: ['Residential Area', '住宅街'],
  ShoppingMall: ['Shopping Mall', 'ショッピングモール'], StationFront: ['Station District', '駅前・繁華街'],
  Park: ['Park', '公園'], Mansion: ['Luxury Apartment', '高級マンション'],
  BarberShop: ['Expansion: Barber Shop (often Library)', '拡張枠：理髪店（通称：図書館）'],
  TokyoStreet: ['Expansion: Tokyo Street (often Izakaya)', '拡張枠：東京の街（通称：居酒屋）'],
  Suburbs: ['Expansion: Suburbs (inactive)', '拡張枠：郊外（未使用）'],
  Street: ['Expansion: Street (inactive)', '拡張枠：通り（未使用）'],
  City: ['Expansion: City (inactive)', '拡張枠：市街地（未使用）'],
  Laundry: ['Expansion: Laundry (inactive)', '拡張枠：コインランドリー（未使用）'],
  Underpass: ['Expansion: Underpass (inactive)', '拡張枠：地下道（未使用）'],
  None: ['None / Any map', '指定なし・全マップ'],
};
export const stageLabel = (id: string, locale: UiLocale) =>
  label(dictionaries.stages.stages.find(entry => entry.id === id), lookup(stages, id), id, locale);

const scripts: Record<string, Translation> = {
  setStage: ['Change map / time of day', 'マップ・昼夜を切り替え'],
  setPlayerPosition: ['Teleport player with heading', 'プレイヤーの位置と向きを設定'],
  setCheckpoint: ['Jump to checkpoint (violation only)', 'チェックポイントに移動（違反時のみ）'],
  dropItem: ['Drop an item in the scene', 'シーンにアイテムを落とす'],
  collectItem: ['Collect an item from the scene', 'シーンからアイテムを回収'],
  equipCosplay: ['Equip costume parts / outfit', '衣装パーツ・セットを着用'],
  unequipCosplay: ['Remove selected costume parts', '指定の衣装パーツを外す'],
  unequipAllCosplay: ['Remove all costume parts', '衣装パーツをすべて外す'],
  equipAdultToy: ['Equip adult toys', 'アダルトグッズを装着'],
  unequipAdultToy: ['Remove adult toys', 'アダルトグッズを外す'],
  lockHandcuffs: ['Apply handcuffs', '手錠をかける'],
  unlockHandcuffs: ['Remove handcuffs', '手錠を外す'],
  setVibrator: ['Set vibrator level', 'バイブの強さを設定'],
  setPiston: ['Set piston level', 'ピストンの強さを設定'],
  setAction: ['Trigger player action', 'プレイヤーアクションを実行'],
  setTitRotor: ['Set nipple vibrator level (community extension)', '乳首ローターの強さを設定（コミュニティ拡張）'],
  addRP: ['Adjust RP (community extension)', 'RP を増減（コミュニティ拡張）'],
  saveMissionProgress: ['Save mission progress (community extension)', 'ミッションの進捗を保存（コミュニティ拡張）'],
};
export const v1ScriptLabel = (type: string, locale: UiLocale) =>
  label(dictionaries.actions.v1Scripts.find(entry => entry.type === type), lookup(scripts, type), type, locale);

const fields: Record<string, Translation> = {
  'setStage.stage': ['Target map (optional for time-only changes)', '対象マップ（昼夜のみ変更する場合は省略可）'],
  'setPlayerPosition.stage': ['Map (optional)', 'マップ（任意）'],
  'collectItem.stage': ['Map (optional)', 'マップ（任意）'],
  'setAction.duration': ['Duration (optional)', '継続時間（任意）'],
  'setVibrator.level': ['Vibration level', '振動レベル'],
  'setPiston.level': ['Piston level', 'ピストンレベル'],
  'equipAdultToy.parts': ['Toy list', 'グッズ一覧'],
  'unequipAdultToy.parts': ['Toy list (can be empty in some versions)', 'グッズ一覧（一部のバージョンで空欄可）'],
  stage: ['Map', 'マップ'], daytime: ['Daytime', '昼間にする'],
  x: ['X coordinate', 'X 座標'], y: ['Y coordinate', 'Y 座標'], z: ['Z coordinate', 'Z 座標'],
  rx: ['Rotation quaternion rx', '回転クォータニオン rx'], ry: ['Rotation quaternion ry', '回転クォータニオン ry'],
  rz: ['Rotation quaternion rz', '回転クォータニオン rz'], rw: ['Rotation quaternion rw', '回転クォータニオン rw'],
  selectortype: ['Selection method', '選択方式'], id: ['Target node ID (SpecificId)', '対象ノード ID (SpecificId)'],
  ids: ['Random target node IDs (RandomId)', 'ランダム対象のノード ID 一覧 (RandomId)'],
  itemtype: ['Item type', 'アイテムの種類'], compasshidden: ['Hide compass marker', 'コンパスマーカーを隠す'],
  outlinehidden: ['Hide outline highlight', '輪郭のハイライトを隠す'], parts: ['Costume part list', '衣装パーツ一覧'],
  handcuffstype: ['Handcuff type', '手錠の種類'], attachtoobject: ['Attach to a scene object', 'シーン内の物体に固定'],
  duration: ['Timer duration in seconds (TimerHandcuff)', 'タイマーの秒数 (TimerHandcuff)'],
  action: ['Action name', 'アクション名'], level: ['Level', 'レベル'], amount: ['RP amount', 'RP の増減量'],
};
export function v1ScriptFieldLabel(scriptType: string, fieldName: string, locale: UiLocale) {
  const field = dictionaries.actions.v1Scripts.find(entry => entry.type === scriptType)?.fields.find(entry => entry.name === fieldName);
  return label(field, lookup(fields, scriptType + '.' + fieldName) ?? lookup(fields, fieldName), fieldName, locale);
}

const areas: Record<string, [string, ...Translation]> = {
  sphere: ['球体', 'Sphere', '球体'], cylinder: ['圆柱体', 'Cylinder', '円柱'],
  cuboid: ['长方体', 'Cuboid', '直方体'], stage: ['全图', 'Entire map', 'マップ全体'],
};
export const areaTypeLabel = (id: string, locale: UiLocale) =>
  lookup(areas, id)?.[locale === 'zh-CN' ? 0 : locale === 'en' ? 1 : 2] ?? id;

const toys: Record<string, Translation> = {
  Vibrator: ['Vibrator / vibrating egg', 'バイブ・ローター'], TitRotor: ['Nipple vibrator', '乳首ローター'],
  KuriRotor: ['Clitoral vibrator', 'クリトリスローター'], AnalPlug: ['Anal plug', 'アナルプラグ'],
  PistonPussy: ['Vaginal piston', 'ピストン（膣）'], PistonAnal: ['Anal piston', 'ピストン（肛門）'],
  PistonFuta: ['Futanari piston', 'ピストン（ふたなり）'], EyeMask: ['Blindfold', '目隠し'],
  Handcuff: ['Standard handcuffs', '通常の手錠'], KeyHandcuff: ['Key-lock handcuffs', '鍵付き手錠'],
  TimerHandcuff: ['Timed handcuffs', 'タイマー式手錠'],
};
export const toyLabel = (id: string, locale: UiLocale) =>
  label(dictionaries.items.adultToys.find(entry => entry.id === id), lookup(toys, id), id, locale);
export const handcuffLabel = (id: string, locale: UiLocale) =>
  label(dictionaries.items.handcuffTypes.find(entry => entry.id === id), lookup(toys, id), id, locale);

const series: Record<string, Translation> = {
  other: ['Other costume parts', 'その他の衣装パーツ'],
  bunny: ['Bunny Suit', 'バニーガール'], cow: ['Cow-Print Bikini', '牛柄ビキニ'],
  sister: ['Nun Outfit', 'シスター'], glossy: ['Glossy Patent Outfit', 'エナメル衣装'],
  jump_suit: ['Work Coveralls', '作業用つなぎ'], latex_pony: ['Latex Pony Outfit', 'ラテックスポニー'],
  jailer: ['Prison Guard Outfit', '看守服'], kemono: ['Animal Ears and Tail', 'けも耳としっぽ'],
  ninja: ['Ninja Outfit', '忍者衣装'], school_gal: ['Gyaru School Uniform', 'ギャル制服'],
  school_hoodie: ['Hoodie School Uniform', 'パーカー制服'], succubus: ['Succubus Outfit', 'サキュバス'],
  suit_chic: ['Office Skirt Suit', 'オフィススカートスーツ'], suit_luxe: ['Luxury Suit', '高級スーツ'],
  sweater: ['Open-Back Sweater', '背中開きセーター'], maid: ['Tactical Maid Outfit', 'タクティカルメイド'],
  wild_beast: ['Wild Hide Outfit', 'ワイルドな毛皮衣装'], general_head: ['Head Accessories', '頭部アクセサリー'],
  general_upper: ['Tops and Underwear', 'トップス・下着'], general_leg: ['Legwear and Shoes', 'レッグウェア・靴'],
  general_genital: ['Lower-Body Accessories', '下半身用アクセサリー'],
};
export const cosplaySeriesLabel = (id: string, locale: UiLocale) =>
  label(dictionaries.cosplay.series.find(entry => entry.id === id), lookup(series, id), id, locale);

type CosplayPart = Entry & { id: string; assetName?: string; seriesId?: string };
export function cosplayPartLabel(part: CosplayPart | string, locale: UiLocale) {
  const entry = typeof part === 'string' ? dictionaries.cosplay.parts.find(item => item.id === part) : part;
  if (!entry) return typeof part === 'string' ? part : part.id;
  const prefix = 'm_cosplay_' + entry.seriesId + '_';
  const source = entry.id.startsWith(prefix) ? entry.id.slice(prefix.length)
    : (entry.assetName || entry.id).replace(/^RCosplayParts|^m_cosplay_/g, '');
  const english = readable(source.replace(/nippless/g, 'pasties').replace(/sockes/g, 'socks').replace(/rubbit/g, 'rabbit'));
  return label(entry, [english, english], entry.id, locale);
}

const coat: Record<string, Translation> = {
  CloseA: ['Front closed', '前を閉じる'], OpenA1: ['Front partly open', '前を少し開ける'],
  OpenA2: ['Front fully open', '前を全開にする'], CloseB: ['Back closed', '後ろ裾を閉じる'],
  OpenB1: ['Back hem lifted', '後ろ裾をめくる'],
};
export const coatStateLabel = (id: string, locale: UiLocale) =>
  label(v2Catalog.coatStates.find(entry => entry.id === id), lookup(coat, id), id, locale);

const poi: Record<string, [string, ...Translation]> = {
  portal: ['传送点', 'Portal', '移動ポイント'], vending: ['自动售货机', 'Vending machine', '自動販売機'],
  chair: ['座椅', 'Seat', '座席'], toilet: ['厕所', 'Toilet', 'トイレ'], door: ['门', 'Door', 'ドア'],
  elevator: ['电梯', 'Elevator', 'エレベーター'], register: ['收银台', 'Cash register', 'レジ'],
  interact: ['互动点', 'Interaction point', 'インタラクション地点'],
  washer: ['洗衣机', 'Washing machine', '洗濯機'], handcuff: ['手铐点', 'Handcuff anchor', '手錠の固定場所'],
};
export const poiTypeLabel = (type: string, locale: UiLocale) =>
  lookup(poi, type)?.[locale === 'zh-CN' ? 0 : locale === 'en' ? 1 : 2] ?? type;

const nodeText: Record<string, { ja: string; category: Translation; timing: Translation; help: Translation }> = {
  objective: {
    ja: 'エリア目標・時間チャレンジ', category: ['Gameplay objectives', 'プレイ目標'],
    timing: ['Guide outside → Hold timer inside', 'エリア外で案内 → エリア内で継続計測'],
    help: ['Guide the player to the target area and require a condition. Optional settings include a hold timer and violation handling.', 'プレイヤーを目標エリアに案内し、条件を達成させます。継続タイマーや違反時の処理を設定できます。'],
  },
  chat: {
    ja: 'SMS と選択肢分岐', category: ['Story dialogue', 'ストーリー会話'],
    timing: ['Can wait for a reply or continue', '返信を待つか、進行を続ける'],
    help: ['Send messages to the player’s phone. Add reply buttons to branch the story.', 'プレイヤーの携帯にメッセージを送ります。返信ボタンでストーリーを分岐できます。'],
  },
  npc: {
    ja: 'NPC の生成・案内・演出', category: ['Characters and staging', 'キャラクター・演出'],
    timing: ['Automatic quaternion conversion and waypoint offsets', 'クォータニオン変換と経由地点補正を自動適用'],
    help: ['Spawn an NPC with a custom appearance, set a waypoint route, play NPC actions or safely remove the NPC.', '外見を指定した NPC の生成、経由地点を通る案内、NPC 専用アクションの再生、安全な削除ができます。'],
  },
  interact: {
    ja: 'F キーで操作する地点', category: ['Gameplay objectives', 'プレイ目標'],
    timing: ['Approach and press F (unsuitable for sustained prone actions)', '近づいて F キーを押す（伏せ続ける操作には不向き）'],
    help: ['Place an interaction ring at a 3D position. Use a single confirmation or a branching option menu.', '指定した 3D 座標に操作リングを配置します。単一の確認操作や選択肢メニューによる分岐に対応します。'],
  },
  subtitle: {
    ja: '字幕キューと暗転', category: ['Story dialogue', 'ストーリー会話'],
    timing: ['Waits for the queued duration', 'キューの合計時間だけ待機'],
    help: ['Play subtitle lines in order with optional speaker names and a fade to or from black.', '話者名付きの字幕を順番に表示し、必要に応じて暗転やフェードを重ねます。'],
  },
  orgasmEdge: {
    ja: 'オーガズム発生の監視', category: ['Event listeners', 'イベント監視'],
    timing: ['Counts each onset once and unsubscribes on completion', '発生時のみ計数し、完了後に監視を解除'],
    help: ['Count each player orgasm once by detecting the start of the event.', 'プレイヤーのオーガズムの開始を検知し、各イベントを一度だけ数えます。'],
  },
  stageWarp: {
    ja: 'マップ切り替えと安全な移動', category: ['Spatial transitions', '空間移動'],
    timing: ['Confirms map across frames before placing the player', 'フレームをまたいでマップを確認してから配置'],
    help: ['Wait for the map change to finish before setting the player position and heading so the game cannot overwrite them during the transition.', 'マップの切り替え完了後に座標と向きを設定し、ゲーム標準の移動処理による上書きを防ぎます。'],
  },
  actionStep: {
    ja: 'アクションステップ', category: ['State and staging', '状態・演出'],
    timing: ['Runs immediately with an optional delay afterward', '即時実行し、必要に応じて待機'],
    help: ['Set coat state, change outfits, use toys or handcuffs, award RP, play sounds or assign variables.', '外套の開閉、衣装変更、グッズや手錠の装着、RP の付与、効果音の再生、変数への代入を行います。'],
  },
  rawCode: {
    ja: 'カスタム .code', category: ['Advanced extensions', '高度な拡張'],
    timing: ['Embedded verbatim and statically checked', 'コードをそのまま埋め込み、静的チェックを実行'],
    help: ['Write native V2 script snippets directly with live static validation.', 'V2 のネイティブスクリプトを直接記述し、リアルタイムの静的チェックを利用できます。'],
  },
};

export function v2NodeIntent<Id extends string>(id: Id, locale: UiLocale) {
  const entry = v2Catalog.nodeTypes.find(item => item.id === id);
  const text = lookup(nodeText, id);
  if (!entry || !text) return { id, label: id, category: '', timingBadge: '', help: '', color: '' };
  const { color } = entry;
  if (locale === 'zh-CN') {
    return { id, label: entry.labelZh, category: entry.category, timingBadge: entry.timingBadge, help: entry.helpZh, color };
  }
  const index = locale === 'en' ? 0 : 1;
  return {
    id, label: locale === 'en' ? entry.labelEn : text.ja, category: text.category[index],
    timingBadge: text.timing[index], help: text.help[index], color,
  };
}

const gameLocales: Readonly<Record<string, readonly [string, string, string]>> = {
  Sc: ['简体中文', 'Simplified Chinese', '簡体字中国語'],
  Tc: ['繁體中文', 'Traditional Chinese', '繁体字中国語'],
  Ja: ['日本語', 'Japanese', '日本語'],
  En: ['English', 'English', '英語'],
  Ko: ['한국어', 'Korean', '韓国語'],
};

export const gameLocaleLabel = (id: string, locale: UiLocale = 'zh-CN') => {
  const entry = lookup(gameLocales, id);
  if (!entry) return id;
  return locale === 'en' ? entry[1] : locale === 'ja' ? entry[2] : entry[0];
};


const playerNames: Readonly<Record<string, Translation>> = {
  "None": ["No action","アクションなし"],
  "OldOnaniNormal": ["Legacy seated masturbation","座位で自慰（旧版）"],
  "OldGanimataWalk": ["Legacy bowlegged walk","がに股歩き（旧版）"],
  "Pinpon": ["Ring doorbell","呼び鈴を鳴らす"],
  "ConbiniTakeGoods": ["Take convenience store goods","コンビニの商品を取る"],
  "CrouchCry": ["Crouch and cry","しゃがんで泣く"],
  "EatMedicine": ["Take medicine","薬を飲む"],
  "SadHandcuffAtMap": ["React to scene-mounted handcuffs","物体に固定された手錠を見て落ち込む"],
  "SwitchTimeStop": ["Toggle time stop","時間停止を切り替える"],
  "SwitchPistonMachine": ["Toggle piston machine","ピストンマシンを切り替える"],
  "PickingCoat": ["Pick up coat","コートを拾う"],
  "Pick": ["Pick up","拾う"],
  "Drop": ["Put down","置く"],
  "ChangeClothes": ["Change clothes","着替える"],
  "DroppingClothes": ["Drop clothes","服を落とす"],
  "HandOver": ["Hand over item","アイテムを渡す"],
  "InsertAnalPlug": ["Insert anal plug","アナルプラグを挿入"],
  "ExtractAnalPlug": ["Remove anal plug","アナルプラグを抜く"],
  "CommonEquip": ["Equip item","装備する"],
  "IntoWasher": ["Put in washing machine","洗濯機に入れる"],
  "TakeFromWasher": ["Take out of washing machine","洗濯機から取り出す"],
  "UseBuyMachine": ["Use vending machine","自動販売機を使う"],
  "DrinkWater": ["Drink water","水を飲む"],
  "PeeNormal": ["Use toilet","トイレで排尿"],
  "TakeOffPants": ["Take off underwear","下着を脱ぐ"],
  "TakeOnPants": ["Put on underwear","下着をはく"],
  "TakeOffBra": ["Take off bra","ブラを外す"],
  "TakeOnBra": ["Put on bra","ブラを着ける"],
  "Sad": ["Look sad","落ち込む"],
  "AttachHandcuffs": ["Apply handcuffs behind back","後ろ手に手錠をかける"],
  "PutHandcuffsOnMap": ["Attach handcuffs to an object","物体に手錠を固定する"],
  "HandcuffsAtMap": ["Wear handcuffs attached to an object","物体に固定された手錠をかける"],
  "UnlockHandcuffsAtMap": ["Unlock handcuffs attached to an object","物体に固定された手錠を外す"],
  "AttachEyeMask": ["Put on blindfold","目隠しを着ける"],
  "SwitchVibrator": ["Toggle vibrator","バイブを切り替える"],
  "PickUpItem": ["Pick up item","アイテムを拾う"],
  "SitDown": ["Sit down","座る"],
  "StandUp": ["Stand up","立ち上がる"],
  "PutDildoFloor": ["Place floor dildo","床にディルドを置く"],
  "PutDildoWall": ["Place wall dildo","壁にディルドを取り付ける"],
  "PickDildo": ["Pick up floor dildo","床のディルドを回収"],
  "SitDildo": ["Use dildo while seated","座ってディルドを使う"],
  "SitDildoPut": ["Place dildo while seated","座ったままディルドを置く"],
  "SitDildoPick": ["Pick up dildo while seated","座ったままディルドを拾う"],
  "SitDildoMoveAnal": ["Move seated dildo to anal position","座ったままディルドを肛門側へ移動"],
  "SitDildoMovePussy": ["Move seated dildo to vaginal position","座ったままディルドを膣側へ移動"],
  "PickDildoWall": ["Pick up wall dildo","壁のディルドを回収"],
  "GanimataWalk": ["Walk bowlegged","がに股で歩く"],
  "AhegaoDoublePiece": ["Ahegao double peace sign","アヘ顔ダブルピース"],
  "HipShake": ["Shake hips","腰を振る"],
  "GanimataHip": ["Bowlegged all-fours pose","がに股で四つんばい"],
  "KaikyakuFella": ["Spread-legged oral sex pose","開脚フェラのポーズ"],
  "Dogeza": ["Prostrate (dogeza)","土下座する"],
  "DogTintin": ["Begging dog pose","犬のおねだりポーズ"],
  "IBalance": ["Standing split balance","I 字バランス"],
  "WakimiseCrouch": ["Crouch with armpits exposed","しゃがんで脇を見せる"],
  "MituasiOnani": ["Masturbate on three limbs","三点支持で自慰"],
  "Tebura": ["Cover breasts with hands","手で胸を隠す"],
  "PeeKaikyaku": ["Urinate with legs spread","開脚して排尿"],
  "PeeDog": ["Urinate like a dog","犬のように排尿"],
  "ChikubiRotate": ["Play with nipples","乳首をいじる"],
  "OnaniYotuashi": ["Masturbate on all fours","四つんばいで自慰"],
  "OnaniNeGanimata": ["Masturbate lying on back","仰向けで自慰"],
  "OnaniNormal": ["Masturbate while seated","座って自慰"],
  "NeKataashiage": ["Raise one leg while lying on back","仰向けで片脚を上げる"],
  "OnaniArmKuri": ["Stimulate clitoris","クリトリスを刺激する"],
  "OnaniSikoru": ["Stroke penis (futanari)","ペニスをしごく（ふたなり）"],
  "GanimataKoshiHeko": ["Rock hips","腰を前後に動かす"],
  "Haigure": ["Haigure pose","ハイグレのポーズ"],
  "PeeStand": ["Urinate standing","立ったまま排尿"],
  "DogezaUpHead": ["Raise head during dogeza","土下座したまま顔を上げる"],
  "PoseEnd": ["End pose","ポーズを解除"],
  "SexStandBack": ["Standing sex from behind","立ちバック"],
  "SexKijoui": ["Cowgirl position","騎乗位"],
};

const booleanNames: Readonly<Record<string, Translation>> = {
  "Naked": ["Coat removed","コートを脱いでいる"],
  "FrontClosed": ["Coat closed at the front","コートの前が閉じている"],
  "FrontOpen1": ["Coat partly open at the front","コートの前が少し開いている"],
  "FrontOpen2": ["Coat fully open at the front","コートの前が全開"],
  "BackClosed": ["Coat closed at the back","コートの後ろ裾が閉じている"],
  "BackOpen": ["Coat lifted at the back","コートの後ろ裾がめくれている"],
  "Blindfolded": ["Blindfolded","目隠しをしている"],
  "NoHandcuffs": ["No handcuffs","手錠をかけていない"],
  "HandcuffsBack": ["Handcuffed behind back","後ろ手に手錠をかけている"],
  "HandcuffsObject": ["Handcuffed to an object","物体に手錠で固定されている"],
  "NormalHandcuffs": ["Standard handcuffs","通常の手錠"],
  "KeyedHandcuffs": ["Key-lock handcuffs","鍵付きの手錠"],
  "TimedHandcuffs": ["Timed handcuffs","タイマー式の手錠"],
  "Moving": ["Moving","移動中"],
  "Dashing": ["Dashing","ダッシュ中"],
  "Crouching": ["Crouching or prone","しゃがみ・伏せ状態"],
  "Sitting": ["Sitting","座っている"],
  "Peeing": ["Urinating","排尿中"],
  "Orgasm": ["Orgasming","オーガズム中"],
  "Futanari": ["Futanari state","ふたなり状態"],
  "Invisible": ["Invisibility active","透明化が有効"],
  "Bodypaint": ["Body paint active","ボディペイントが有効"],
  "InLight": ["In the light","光が当たっている"],
  "InOpenToilet": ["In an open toilet stall","扉の開いたトイレ個室にいる"],
  "IsDayTime": ["It is daytime","昼間である"],
  "NPCArea": ["In an NPC route area","NPC の行動範囲内にいる"],
  "NearNPC": ["Near an NPC","NPC の近くにいる"],
  "Watched": ["Watched by an NPC","NPC に見られている"],
  "ShowingOff": ["Showing off to an NPC","NPC に見せつけている"],
  "FPCamera": ["First-person camera","一人称視点"],
  "VibrationOff": ["Vibration off","振動オフ"],
  "VibrationLow": ["Low vibration","弱い振動"],
  "VibrationHigh": ["High vibration","強い振動"],
  "VibrationRandom": ["Random vibration","ランダム振動"],
  "PistonOff": ["Piston off","ピストン停止"],
  "PistonLow": ["Low piston speed","ピストン低速"],
  "PistonMedium": ["Medium piston speed","ピストン中速"],
  "PistonHigh": ["High piston speed","ピストン高速"],
  "PistonRandom": ["Random piston speed","ピストン速度ランダム"],
};

const numericNames: Readonly<Record<string, Translation>> = {
  "Ecstasy": ["Pleasure (0–1)","快感度（0～1）"],
  "Moisture": ["Urge to urinate (0–1)","尿意（0～1）"],
  "Detection": ["Current suspicion (0–1)","現在の不審度（0～1）"],
  "BaseDetection": ["Base exposure","基本露出度"],
  "Rank": ["Unlocked map rank","解放済みのマップランク"],
  "HeartRate": ["Heart rate","心拍数"],
};

const prefixNames: Readonly<Record<string, Translation>> = {
  "Action_": ["Performing player action","プレイヤーアクションを実行中"],
  "Exposed_": ["Exposed body part","露出している部位"],
  "AdultToy_": ["Toy equipped","グッズを装着"],
  "OwnsAdultToy_": ["Toy in inventory","グッズを所持"],
  "Cosplay_": ["Costume part worn","衣装パーツを着用"],
  "OwnsCosplay_": ["Costume part in inventory","衣装パーツを所持"],
  "Item_": ["Inventory item (compare quantity)","所持アイテム（個数の比較可）"],
  "Skill_": ["Active skill","有効なスキル"],
  "SubCondition_": ["Reusable condition reference","再利用条件を参照"],
  "MissionCompleted_": ["Previously completed native mission ID","クリア済みのゲーム内ミッション ID"],
  "MissionCurrCompleted_": ["Mission ID completed this outing","今回の外出でクリアしたミッション ID"],
  "DroneMissionCompleted_": ["Completed drone mission ID","クリア済みのドローンミッション ID"],
};

const exposedNames: Readonly<Record<string, Translation>> = {
  "None": ["No exposure","露出なし"],
  "Front": ["Front exposed","前側が露出"],
  "Upper": ["Upper body exposed","上半身が露出"],
  "HipCrouch": ["Rear exposed while crouching or prone","しゃがみ・伏せ状態で後ろ側が露出"],
  "Hip": ["Rear or buttocks exposed","後ろ側・お尻が露出"],
  "All": ["Entire body exposed","全身が露出"],
};

const selectorNames: Readonly<Record<string, Translation>> = {
  "NextIndex": ["Next node in order","順番どおりに次のノードへ"],
  "SpecificId": ["Jump to a specific ID","指定の ID に移動"],
  "RandomId": ["Jump to a random candidate ID","候補の ID からランダムに移動"],
};

const avatarNames: Readonly<Record<string, Translation>> = {
  "NewFemale": ["Modern female passerby","現行モデルの女性通行人"],
  "NewMale": ["Modern male passerby","現行モデルの男性通行人"],
  "PreviousFemale": ["Legacy female passerby","旧モデルの女性通行人"],
  "PreviousMale": ["Legacy male passerby","旧モデルの男性通行人"],
  "NewOba": ["Middle-aged female passerby","中年の女性通行人"],
  "NewOji": ["Middle-aged male passerby","中年の男性通行人"],
};

const npcNames: Readonly<Record<string, Translation>> = {
  "NoAction": ["Clear action and return to standing","アクションを解除して立つ"],
  "HandOver": ["Hand over item","アイテムを手渡す"],
  "BuyMachine": ["Use vending machine","自動販売機を操作する"],
  "ConbiniCrouch": ["Crouch (pair with Stand up)","しゃがむ（立ち上がりと併用）"],
  "ConbiniStand": ["Stand up from crouch","しゃがんだ状態から立ち上がる"],
  "ConbiniRegiScan": ["Scan at register","レジで商品をスキャンする"],
  "ConbiniTakeGoods": ["Take or receive item","商品を取る・アイテムを受け取る"],
  "FoundStranger": ["Spot a stranger","見知らぬ人に気づく"],
  "HandWash": ["Wash hands","手を洗う"],
  "Worry": ["Look around anxiously","不安そうに周囲を見回す"],
  "MalePeeing": ["Male urination","男性の排尿"],
};

const sfxNames: Readonly<Record<string, Translation>> = {
  "UiDecide": ["UI confirmation","決定音"],
  "UICompleteMission": ["Mission complete chime","ミッションクリア音"],
  "OpenDoor": ["Door opening","ドアを開ける音"],
  "UiCancel": ["UI cancel","キャンセル音"],
  "AttachHandcuffs": ["Handcuffs locking","手錠がかかる音"],
  "Pinpon": ["Doorbell chime","呼び鈴の音"],
  "Drone": ["Drone hum","ドローンの駆動音"],
  "Buy": ["Purchase confirmation","購入時の決済音"],
  "Equip": ["Item equipped","装備を着ける音"],
  "RankUp": ["Rank up","ランクアップ音"],
  "CloseDoor": ["Door closing","ドアを閉める音"],
  "PantsDetach": ["Underwear removal","下着を脱ぐ音"],
  "TimeStop": ["Time stop","時間停止の効果音"],
  "Syasei": ["Orgasm or ejaculation","オーガズム・射精の効果音"],
  "ClothesDrop": ["Clothes falling","服が落ちる音"],
  "ClothesSound": ["Fabric rustling","衣擦れの音"],
  "BraDetach": ["Bra unclasping","ブラを外す音"],
  "Breath2": ["Panting","荒い息づかい"],
  "MansionPostReceiveOpen": ["Mailbox opening","郵便受けを開ける音"],
  "ToiletHandWash": ["Water running during handwashing","手洗いの水音"],
  "MentalAlert": ["Mental alert chime","精神警戒の通知音"],
  "CommonEquip": ["Generic equip sound","汎用の装備音"],
};

const vibrationNames: Readonly<Record<string, Translation>> = {
  "Off": ["Off","オフ"],
  "Low": ["Low","弱"],
  "Medium": ["Medium (piston only)","中（ピストンのみ）"],
  "High": ["High","強"],
  "Random": ["Random","ランダム"],
};

const dropNames: Readonly<Record<string, Translation>> = {
  "Coat": ["Coat","コート"],
  "VibeRemocon": ["Vibrator remote","バイブのリモコン"],
  "HandcuffKey": ["Handcuff key","手錠の鍵"],
  "DildoFloor": ["Floor dildo","床用ディルド"],
  "DildoWall": ["Wall dildo","壁用ディルド"],
  "DildoAny": ["Any dildo (item conditions only)","任意のディルド（アイテム条件専用）"],
};

const inventoryNames: Readonly<Record<string, Translation>> = {
  "Water": ["Water","水"],
  "Dildo": ["Dildo","ディルド"],
  "VibeRemocon": ["Vibrator remote","バイブのリモコン"],
  "HandcuffKey": ["Handcuff key","手錠の鍵"],
  "InvisiblePotion": ["Invisibility potion","透明化ポーション"],
  "InvisibleInversePotion": ["Invisibility reversal potion","透明化解除ポーション"],
  "InvisiblePotionReusable": ["Reusable invisibility potion","透明化ポーション（無限）"],
  "FutanariPotion": ["Futanari potion","ふたなり化の薬"],
  "FutanariInversePotion": ["Futanari reversal potion","ふたなり化を解除する薬"],
  "BodyPaint": ["Body paint kit","ボディペイントセット"],
  "BodyPaintReusable": ["Reusable body paint kit","ボディペイントセット（無限）"],
  "BodyPaintWasher": ["Body paint remover kit","ボディペイント除去セット"],
  "DroneController": ["Drone controller","ドローンのリモコン"],
};

const skillNames: Readonly<Record<string, Translation>> = {
  "NpcDirect": ["Show NPC direction","NPC の方向を表示"],
  "AutoSlow": ["Automatic slow motion","自動スローモーション"],
  "AutoBaretaSlow": ["Automatic slow motion when spotted","見つかったときに自動でスロー"],
  "Slow": ["Slow motion","スローモーション"],
  "AutoAddMoisture": ["Frequent urge to urinate","尿意が増えやすい"],
  "Perspective": ["See through blindfold","目隠しを透視"],
  "DisableHideCostume": ["Wear personal clothes anywhere","どこでも私服を着る"],
  "NoReinforceEffect": ["Disable equipment and upgrade effects","装備・強化効果を無効化"],
  "CantDash": ["Disable dashing while exposed","露出中のダッシュを禁止"],
  "ContinueMission": ["Prevent mission interruption","ミッション中断を禁止"],
  "FixFps": ["Lock first-person view","一人称視点に固定"],
  "FixTps": ["Lock third-person view","三人称視点に固定"],
  "HideStrangeUi": ["Hardcore mode (hide suspicion gauge)","ハードコアモード（不審度ゲージを非表示）"],
  "TimeStop": ["Time stop","時間停止"],
  "Exhibitionism": ["Exhibitionism (prevents game over)","露出願望（ゲームオーバーを回避）"],
  "Sex": ["Seduction (allows sex without game over)","誘惑（セックスでゲームオーバーにならない）"],
};

const v2ActionNames: Readonly<Record<string, { category: Translation; name: Translation; help: Translation }>> = {
  setCoatState: { category: ["Outfits and appearance","衣装と外見"],
    name: ["Set coat state","コートの状態を設定"],
    help: ["Open or close the front or back of the coat using a verified game state.","確認済みのゲーム内状態を指定し、コートの前や後ろ裾を開閉します。"] },
  equipOutfitPreset: { category: ["Outfits and appearance","衣装と外見"],
    name: ["Equip outfit preset","衣装プリセットを着用"],
    help: ["Equip the parts from a built-in or project outfit preset.","内蔵またはプロジェクトの衣装プリセットに含まれるパーツを着用します。"] },
  equipCosplay: { category: ["Outfits and appearance","衣装と外見"],
    name: ["Equip costume parts","衣装パーツを着用"],
    help: ["Equip one or more selected parts.","選択した衣装パーツを着用します。"] },
  unequipCosplay: { category: ["Outfits and appearance","衣装と外見"],
    name: ["Remove costume parts","衣装パーツを外す"],
    help: ["Remove the selected costume parts.","指定した衣装パーツを外します。"] },
  unequipAllCosplay: { category: ["Outfits and appearance","衣装と外見"],
    name: ["Remove all costume parts","衣装パーツをすべて外す"],
    help: ["Remove all currently worn costume parts.","着用中の衣装パーツをすべて外します。"] },
  equipAdultToy: { category: ["Toys and restraints","グッズと拘束"],
    name: ["Equip toys","グッズを装着"],
    help: ["Equip the selected toys on the player.","プレイヤーに指定のグッズを装着します。"] },
  unequipAdultToy: { category: ["Toys and restraints","グッズと拘束"],
    name: ["Remove toys","グッズを外す"],
    help: ["Remove the selected toys from the player.","プレイヤーから指定のグッズを外します。"] },
  setVibrator: { category: ["Toys and restraints","グッズと拘束"],
    name: ["Set vibrator mode","バイブのモードを設定"],
    help: ["Set the vibration mode, including Off.","オフを含む振動モードを設定します。"] },
  setHandcuffs: { category: ["Toys and restraints","グッズと拘束"],
    name: ["Apply or remove handcuffs","手錠の着脱"],
    help: ["Apply handcuffs with the selected settings, or release them.","指定した設定で手錠をかけるか、手錠を外します。"] },
  addRp: { category: ["Rewards and feedback","報酬とフィードバック"],
    name: ["Award RP","RP を付与"],
    help: ["Award a fixed amount of RP immediately.","固定値の RP を即時に付与します。"] },
  playSound: { category: ["Rewards and feedback","報酬とフィードバック"],
    name: ["Play game sound","ゲームの効果音を再生"],
    help: ["Play a built-in sound effect at the chosen volume.","ゲーム内の効果音を指定の音量で再生します。"] },
  setPlayerAction: { category: ["Character staging","キャラクター演出"],
    name: ["Play player action","プレイヤーアクションを再生"],
    help: ["Play an animation for staging, such as picking up an item.","アイテムを拾う動作など、演出用のアニメーションを再生します。"] },
  setCanGameOver: { category: ["Game-over and suspicion","ゲームオーバーと不審度"],
    name: ["Toggle game over on capture","捕まったときのゲームオーバーを切り替え"],
    help: ["Control whether capture can end the game. This resets at mission cleanup.","捕まったときにゲームオーバーになるかを設定します。ミッション終了時に元に戻ります。"] },
  setSkipStrangeness: { category: ["Game-over and suspicion","ゲームオーバーと不審度"],
    name: ["Toggle NPC suspicion","NPC の警戒を切り替え"],
    help: ["Control whether passersby accumulate suspicion toward the player.","通行人がプレイヤーを見て不審度を上げるかどうかを切り替えます。"] },
  setStageDaytime: { category: ["Environment","環境"],
    name: ["Switch time of day","昼夜を切り替え"],
    help: ["Switch between day and night on the current map.","現在のマップで昼と夜を切り替えます。"] },
  setVariable: { category: ["State and variables","状態と変数"],
    name: ["Set mission variable","ミッション変数を設定"],
    help: ["Assign a value to a project session or save variable.","プロジェクトのセッション変数やセーブ変数に値を設定します。"] },
  dropItem: { category: ["Items","アイテム"],
    name: ["Place item at a position","指定地点にアイテムを置く"],
    help: ["Spawn an item at the specified position for the player to pick up.","プレイヤーが拾えるアイテムを指定地点に出現させます。"] },
  collectItem: { category: ["Items","アイテム"],
    name: ["Give or collect item","アイテムを渡す・回収"],
    help: ["Give the player an item or collect a dropped item.","プレイヤーにアイテムを渡すか、置かれたアイテムを回収します。"] },
};

export function outfitPresetLabel(preset: OutfitPresetDef, locale: UiLocale) {
  return builtinOutfitPresets.includes(preset) && locale !== 'zh-CN'
    ? cosplaySeriesLabel(preset.category ?? '', locale) : preset.name;
}

function dictionaryLabel(entries: readonly (Entry & { id: string })[], names: Readonly<Record<string, Translation>>) {
  return (id: string, locale: UiLocale) => label(entries.find(entry => entry.id === id), lookup(names, id), id, locale);
}

export const npcAvatarLabel = dictionaryLabel(v2Catalog.npcAvatarTypes, avatarNames);
export const npcActionLabel = dictionaryLabel(v2Catalog.npcActions, npcNames);
export const v2SoundLabel = dictionaryLabel(v2Catalog.soundEffects, sfxNames);
export const selectorTypeLabel = dictionaryLabel(dictionaries.conditions.selectorTypes, selectorNames);
export const dropItemLabel = dictionaryLabel(dictionaries.items.dropItemTypes, dropNames);
export const vibrationLabel = dictionaryLabel(dictionaries.items.vibrationLevels, vibrationNames);
const exposedLabel = dictionaryLabel(dictionaries.conditions.exposedParts, exposedNames);
const inventoryLabel = dictionaryLabel(dictionaries.items.inventoryItems, inventoryNames);
const skillLabel = dictionaryLabel(dictionaries.items.skills, skillNames);
const booleanLabel = dictionaryLabel(dictionaries.conditions.booleanTokens, booleanNames);
const numericLabel = dictionaryLabel(dictionaries.conditions.numericTokens, numericNames);

export function playerActionLabel(id: string, locale: UiLocale) {
  const entry = dictionaries.actions.playerActions.find(item => item.id === id);
  if (locale === 'zh-CN' || !entry) return entry?.labelZh ?? id;
  const variant = /^UseDildo(Floor|Wall)(Wait)?(Pussy|Anal|Fella)(EcstasyA|[1-5])?$/.exec(id);
  if (!variant) return label(entry, lookup(playerNames, id), id, locale);

  const [, mounting, wait, position, phase] = variant;
  const location = mounting === 'Floor' ? ['Floor dildo', '床用ディルド'] : ['Wall dildo', '壁用ディルド'];
  const use = position === 'Pussy' ? ['vaginal', '膣'] : position === 'Anal' ? ['anal', '肛門'] : ['oral', '口'];
  const detail = wait ? ['wait', '待機'] : phase === 'EcstasyA' ? ['orgasm', 'オーガズム'] : ['stage ' + phase, '段階 ' + phase];
  return locale === 'en' ? location[0] + ' (' + use[0] + ', ' + detail[0] + ')'
    : location[1] + '（' + use[1] + '・' + detail[1] + '）';
}

export function adjustOptionLabels<T extends { id: string; labelZh: string }>(
  options: readonly T[], locale: UiLocale, getLabel: (id: string, locale: UiLocale) => string,
) {
  return options.map(option => ({ ...option, labelZh: getLabel(option.id, locale) }));
}

export const costumeOptionLabel = (id: string, locale: UiLocale) => {
  const item = dictionaries.cosplay.parts.find(part => part.id === id);
  return item ? (locale === 'zh-CN' ? item.seriesLabelZh : cosplaySeriesLabel(item.seriesId, locale)) + ' · ' + cosplayPartLabel(item, locale) : id;
};

export function optionMatches(query: string, ...fields: string[]) {
  const text = fields.join(' ').toLowerCase();
  return query.trim().toLowerCase().split(/\s+/).every(word => text.includes(word));
}

export const actionOptionLabels = {
  stage: stageLabel, selectorType: selectorTypeLabel, dropItemType: dropItemLabel,
  cosplayPartList: costumeOptionLabel, adultToyList: toyLabel,
  handcuffType: handcuffLabel, vibrationLevel: vibrationLabel, playerAction: playerActionLabel,
};

export function conditionFamilyLabel(prefix: string, locale: UiLocale) {
  return label(dictionaries.conditions.prefixFamilies.find(item => item.prefix === prefix), lookup(prefixNames, prefix), prefix, locale);
}

const conditionOptions: Readonly<Record<string, (id: string, locale: UiLocale) => string>> = {
  boolean: booleanLabel, numeric: numericLabel, 'actions.playerActions': playerActionLabel,
  'conditions.exposedParts': exposedLabel, 'items_and_toys.adultToys': toyLabel,
  'cosplay.parts': costumeOptionLabel, 'items_and_toys.inventoryItems': inventoryLabel,
  'items_and_toys.skills': skillLabel,
};

export function conditionOptionLabel(source: string, id: string, locale: UiLocale) {
  return lookup(conditionOptions, source)?.(id, locale) ?? id;
}

const comparisons: Readonly<Record<string, [string, ...Translation]>> = {
  '==': ['等于', 'Equal to', '等しい'], '!=': ['不等于', 'Not equal to', '等しくない'],
  '>': ['大于', 'Greater than', 'より大きい'], '>=': ['大于或等于', 'At least', '以上'],
  '<': ['小于', 'Less than', '未満'], '<=': ['小于或等于', 'At most', '以下'],
};
export function comparisonLabel(operator: string, locale: UiLocale) {
  const names = lookup(comparisons, operator);
  return names ? operator + ' · ' + names[locale === 'zh-CN' ? 0 : locale === 'en' ? 1 : 2] : operator;
}

export function conditionSummary(ast: ConditionAst, locale: UiLocale): string {
  switch (ast.kind) {
    case 'and': return formatMessage(locale, 'editorANDGroup');
    case 'or': return formatMessage(locale, 'editorORGroup');
    case 'not': return formatMessage(locale, 'negatedCondition', conditionSummary(ast.child, locale));
    case 'raw': return formatMessage(locale, 'editorRawCondition');
    case 'boolean': return booleanLabel(ast.token, locale);
    case 'numeric': return numericLabel(ast.token, locale);
    case 'prefix': {
      const family = dictionaries.conditions.prefixFamilies.find(item => item.prefix === ast.prefix);
      return conditionFamilyLabel(ast.prefix, locale) + ' · ' + conditionOptionLabel(family?.valueSource ?? '', ast.value, locale);
    }
  }
}

export function v2ActionIntent<Id extends string>(id: Id, locale: UiLocale) {
  const entry = v2Catalog.v2Actions.find(item => item.type === id);
  const names = lookup(v2ActionNames, id);
  if (!entry || !names) return { id, category: '', label: id, help: '' };
  if (locale === 'zh-CN') return { id, category: entry.category, label: entry.labelZh + '（' + entry.apiName + '）', help: entry.helpZh };
  const index = locale === 'en' ? 0 : 1;
  return { id, category: names.category[index], label: names.name[index] + ' (' + entry.apiName + ')', help: names.help[index] };
}

export function spatialOptionLabel(option: ReturnType<typeof buildZoneAreaSpatialOptions>[number], zones: ZoneDef[], locale: UiLocale) {
  const zone = zones.find(item => item.id === option.zoneId);
  const name = zone?.label && zone.label !== zone.id ? zone.label + ' (' + zone.id + ')' : option.zoneId;
  const map = stageLabel(option.stage, locale);
  return [
    name,
    zone && zone.areas.length > 1 ? formatMessage(locale, 'spatialAreaIndex', option.areaIndex + 1) : '',
    map === option.stage ? map : map + ' (' + option.stage + ')',
    '(' + [option.x, option.y, option.z].map(value => value.toFixed(2)).join(', ') + ')',
  ].filter(Boolean).join(' · ');
}

export function displayOptionId(id: string, locale: UiLocale) {
  return locale === 'en' && /\p{Script=Han}/u.test(id) ? '' : id;
}

export function conditionErrorLabel(error: string, locale: UiLocale) {
  const match = /^(.+)（位置 (\d+)）$/u.exec(error);
  if (!match) return formatMessage(locale, 'conditionSyntaxError');

  const [, reason, position] = match;
  const bracket = /^括号不匹配，缺少 ([)\]])$/u.exec(reason);
  if (bracket) return formatMessage(locale, 'conditionMissingBracket', bracket[1], position);
  if (reason === '此处需要条件') return formatMessage(locale, 'conditionExpected', position);
  if (reason === '存在多余的括号、逗号或条件') return formatMessage(locale, 'conditionUnexpectedToken', position);
  return formatMessage(locale, 'conditionSyntaxError');
}
