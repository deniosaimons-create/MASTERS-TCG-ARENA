// MASTERS TCG — RELEASE 1.0.1
/* MASTERS TCG — Motor oficial de regras para TCG Arena.
 * Regras de turno, invocação, tributos, combate, efeitos, respostas e PV.
 * O motor respeita a permissão da plataforma: cada jogador altera apenas
 * cartas que pertencem a ele. Informações públicas do campo e PV são
 * sincronizadas pela seção compartilhada MastersMatch.
 */

const MASTERS = "MastersControl";
const MATCH = "MastersMatch";
const MONSTERS = "Monsters";
const HAND = "Hand";
const DECK = "Deck";
const DISCARD = "Discard";
const REMOVE = "Remove";
const SUPPORT = "SupportZone";
const TRAPS = "TrapSet";
const FIELD = "FieldZone";

const MANUAL_EFFECTS = new Set([
  "SN-VMV7RLT", "SN-4D8FBX6", "SN-9ZW2L6T", "SN-AZPAV8L", "SN-TS8F5MY",
  "SN-Z3BGYR2", "SN-UVG9VHC", "SN-EFPVHGG", "SN-KMPLAW2", "SN-5D2M9HB",
  "SN-BW59JD3", "SN-7AVPNBK", "SN-YXJ4XS2", "SN-GBVSD4P", "SN-UQA534U",
  "SN-PDNNDKS", "SN-EMM9CWU", "SN-4H7X8MC", "SN-5JQ4XA3", "SN-X29JLWW",
  "SN-8RDHRZ7", "SN-QJAVQ98", "SN-LTQDEFE", "SN-LK869YZ", "SN-Q2ZBB78",
  "SN-TSJUBJQ", "SN-D87KTY3", "SN-9YXB5MJ", "SN-QDGQASM", "SN-RHCUPNJ",
  "SN-RBEJNN3", "SN-9TMDTFW", "SN-Q2NEAXU", "SN-2ZCZSKS",
  "SN-S2NNWAN", "SN-VCRKL6P"
]);

function mastersIsDefeated() { return Number(mastersState().hp || 0) <= 0; }

function mastersState() {
  if (!game.data[MASTERS]) game.data[MASTERS] = {};
  const s = game.data[MASTERS];
  const defaults = {
    hp: 8000, initialized: false, phase: "Inicial", turnNumber: 0, opponentHandCount: 0,
    normalSummonUsed: false, pendingSummonId: "", pendingSummonName: "",
    requiredTributes: 0, selectedTributes: [], authorizedSummons: [],
    handCards: [], handMonsters: [], fieldMonsters: [], effectCards: [],
    graveCards: [], opponentMonsters: [], opponentFieldInitialized: false, opponentHp: "—", incomingRequests: [], chain: [],
    pendingEffect: null, effectCandidates: [], effectTriggerQueue: [], pendingAttackId: "",
    pendingAttackerName: "", pendingBattle: null, pendingDirectQuarter: false, requestSelectedCards: [],
    pendingRequestId: "", usedEffects: [], copyUsed: [], attackUsed: [],
    tributesThisTurn: 0, pendingDestructionIds: [], zynvoraActiveIds: [],
    extraAction: "", blockedActionNextTurn: "", blockedActionThisTurn: "", cannotAttackUntil: {},
    positionChanged: [], pendingSentinelaRequestId: "", pendingThroveorRequestId: "", pendingThroveorSourceId: "",
    lastNotice: "Partida pronta. Selecione uma ação no painel."
  };
  for (const [key, value] of Object.entries(defaults)) {
    if (s[key] === undefined) s[key] = value;
  }
  return s;
}

function mastersMatch() {
  if (!game.data[MATCH]) game.data[MATCH] = {};
  const m = game.data[MATCH];
  const defaults = {
    players: {}, requests: [], chain: [], pointMods: {}, pointOverrides: {}, pointMultipliers: {},
    typeOverrides: {}, disabledCards: {}, equipment: {}, equivalence: null, forcedAttack: {}, combatDestroyed: {},
    negateNextAction: {}, battlePending: null, lastBattle: null, requestSeq: 0
  };
  for (const [key, value] of Object.entries(defaults)) {
    if (m[key] === undefined) m[key] = value;
  }
  return m;
}

function mastersLog(message) {
  mastersState().lastNotice = message;
  functions.chatLog("Masters TCG: " + message);
}

function mastersCardData(card) {
  if (card?.runtimeId && !card?.id) {
    const override = game.data?.[MATCH]?.typeOverrides?.[card.runtimeId] || {};
    return {
      id: card.baseSN || card.sn || "", sn: card.sn || card.baseSN || "",
      name: override.copiedName || card.name || "Carta do oponente",
      type: override.cardType || card.type || "",
      level: Number(override.level ?? card.level ?? 0), points: Number(card.points || 0),
      monsterTyping: override.monsterTyping || card.monsterTyping || "",
      effect: override.copiedEffect || card.effect || ""
    };
  }
  try {
    const data = functions.getCardData(card) || {};
    const override = card?.id ? game.data?.[MATCH]?.typeOverrides?.[card.id] : null;
    if (!override) return data;
    const changes = {};
    if (override.monsterTyping) changes.monsterTyping = override.monsterTyping;
    if (override.copiedEffect) changes.effect = override.copiedEffect;
    return Object.keys(changes).length ? Object.assign({}, data, changes) : data;
  } catch (_) { return {}; }
}
function mastersCardName(data) { return data.name || data.face?.front?.name || "Carta sem nome"; }
function mastersCardType(data) { return data.type || data.face?.front?.type || ""; }
function mastersSN(data) { return data.sn || data.id || ""; }
function mastersEffectiveSN(card, data) { const id = card?.id || card?.runtimeId; return mastersMatch().typeOverrides[id]?.copySN || mastersSN(data); }
function mastersEffectsDisabled(card) {
  const id = card?.id || card?.runtimeId;
  const m = mastersMatch();
  return !!(m.disabledCards[id] || m.typeOverrides[id]?.type === "Efeito desativado");
}
function mastersLevel(data) { return Number(data.level || 0); }
function mastersIsMonster(data) {
  const t = mastersCardType(data);
  return t === "Monstro Normal" || t === "Monstro Efeito";
}
function mastersHasTyping(data, typing) {
  return String(data.monsterTyping || "").toLocaleLowerCase("pt-BR").includes(typing.toLocaleLowerCase("pt-BR"));
}
function mastersCurrentTyping(card, data) {
  const id = card?.id || card?.runtimeId;
  const override = mastersMatch().typeOverrides[id];
  return override?.monsterTyping || data.monsterTyping || "";
}
function mastersIsMachine(data) { return mastersHasTyping(data, "Máquina"); }
function mastersIsWarrior(data) { return mastersHasTyping(data, "Guerreiro"); }
function mastersIsDragon(data) { return mastersHasTyping(data, "Dragão"); }

function mastersTributeCount(data) {
  const sn = mastersSN(data);
  const name = mastersCardName(data);
  if (sn === "SN-P6P6RY4" || name === "Alpha Dominion Zero") return -1;
  if (sn === "SN-BYHQPJJ" || sn === "SN-Q5WUDC8" || name === "Força Delta" || name === "Força Gamma") return 1;
  const level = mastersLevel(data);
  if (level >= 1 && level <= 4) return 0;
  if (level >= 5 && level <= 7) return 1;
  if (level >= 8 && level <= 10) return 2;
  if (level > 10) return 2;
  return 0;
}

function mastersOwnSections() { return [HAND, MONSTERS, SUPPORT, TRAPS, FIELD, DISCARD, REMOVE, DECK]; }
function mastersFindCard(runtimeId, sections) {
  for (const section of (sections || mastersOwnSections())) {
    const found = (cards?.[section] || []).find(card => card.id === runtimeId);
    if (found) return found;
  }
  return null;
}
function mastersOpponentId() {
  const players = mastersMatch().players || {};
  return Object.keys(players).find(id => id !== game.playerId) || "";
}
function mastersOpponentRecord() {
  const id = mastersOpponentId();
  return id ? mastersMatch().players[id] : null;
}

function mastersCurrentPoints(card, data) {
  if (card?.runtimeId && !card?.id) return Number(card.points ?? data.points ?? 0);
  const m = mastersMatch();
  const id = card?.id || card?.runtimeId;
  if (m.equivalence && (m.equivalence.ids || []).includes(id)) return Number(m.equivalence.points || 0);
  let points = Number(data.points || 0);
  const override = m.pointOverrides[id];
  if (override && (override.untilTurn == null || override.untilTurn >= Number(game.turn?.count || 0))) points = Number(override.value || 0);
  else {
    const copy = m.typeOverrides[id];
    if (copy && copy.points != null && (copy.untilTurn == null || copy.untilTurn >= Number(game.turn?.count || 0))) points = Number(copy.points);
  }
  const pointMods = Array.isArray(m.pointMods[id]) ? m.pointMods[id] : m.pointMods[id] ? [m.pointMods[id]] : [];
  for (const mod of pointMods) if (mod.untilTurn == null || mod.untilTurn >= Number(game.turn?.count || 0)) points += Number(mod.delta || 0);
  if (m.disabledCards[id]) return 0;
  const ownField = cards?.[MONSTERS] || [];
  const ownData = ownField.map(c => ({ card: c, data: mastersCardData(c) }));
  const sn = mastersEffectiveSN(card, data);
  const isTapped = !!card.isTapped;
  if (!mastersEffectsDisabled(card)) {
    if (sn === "SN-WMX55BC" && ownData.some(x => x.card.id !== id && mastersIsWarrior(x.data))) points += 200;
    if (sn === "SN-BYHQPJJ" && ownData.some(x => mastersEffectiveSN(x.card, x.data) === "SN-Q5WUDC8")) points += 300;
    if (sn === "SN-Q5WUDC8" && ownData.some(x => mastersEffectiveSN(x.card, x.data) === "SN-BYHQPJJ")) points += 300;
    if (sn === "SN-P6P6RY4") points += (cards?.[DISCARD] || []).filter(c => mastersIsMachine(mastersCardData(c))).length * 100;
  }
  if (isTapped && [...(cards?.[SUPPORT] || []), ...(cards?.[FIELD] || [])].some(c => mastersSN(mastersCardData(c)) === "SN-7H9SAB8")) points += 200;
  const ownNinho = [...(cards?.[FIELD] || []), ...(cards?.[SUPPORT] || [])].some(c => mastersSN(mastersCardData(c)) === "SN-3PFLWH7");
  const opponentNinho = (mastersOpponentRecord()?.auras || []).some(a => a.sn === "SN-3PFLWH7");
  if (String(mastersCurrentTyping(card, data)).includes("Dragão") && (ownNinho || opponentNinho)) points += 100;
  if (mastersState().phase === "Batalha" && (cards?.[FIELD] || []).some(c => mastersSN(mastersCardData(c)) === "SN-4TULR3B")) points += 300;
  for (const equipment of Object.values(m.equipment || {})) if (equipment.targetId === id) points += Number(equipment.bonus || 0);
  const multiplier = m.pointMultipliers?.[id];
  if (multiplier && (multiplier.untilTurn == null || multiplier.untilTurn >= Number(game.turn?.count || 0))) points *= Number(multiplier.value || 1);
  return Math.max(0, Math.floor(points));
}
function mastersBuildOption(card, zone) {
  const data = mastersCardData(card);
  return {
    runtimeId: card.id || card.runtimeId, name: mastersMatch().typeOverrides[card.id || card.runtimeId]?.copiedName || mastersCardName(data), sn: mastersEffectiveSN(card, data),
    type: mastersMatch().typeOverrides[card.id || card.runtimeId]?.cardType || mastersCardType(data), level: mastersMatch().typeOverrides[card.id || card.runtimeId]?.level ?? mastersLevel(data), disabled: !!mastersMatch().disabledCards[card.id || card.runtimeId],
    tributes: mastersTributeCount(data), points: mastersCurrentPoints(card, data), monsterTyping: mastersCurrentTyping(card, data),
    zone, isTapped: !!card.isTapped, effect: data.effect || ""
  };
}

function mastersPublishPublicState() {
  const s = mastersState();
  const m = mastersMatch();
  const existing = m.players[game.playerId];
  const current = existing || { hp: s.hp, field: [], auras: [] };
  const pseudo = game.pseudo || current.pseudo || "Jogador";
  const hp = Number.isFinite(Number(s.hp)) ? Number(s.hp) : Number(current.hp || 8000);
  if (current.pseudo !== pseudo) current.pseudo = pseudo;
  if (Number(current.hp) !== hp) current.hp = hp;
  if (current.phase !== s.phase) current.phase = s.phase;
  const handCount = (cards?.[HAND] || []).length;
  if (Number(current.handCount || 0) !== handCount) current.handCount = handCount;
  const oldFieldIds = (current.field || []).map(c => c.runtimeId);
  if (m.equivalence) {
    const otherFields = Object.entries(m.players).filter(([id]) => id !== game.playerId).flatMap(([, player]) => player.field || []);
    const ownCards = cards?.[MONSTERS] || [];
    const presentIds = new Set([...ownCards.map(c => c.id), ...otherFields.map(c => c.runtimeId)]);
    const basePoints = Object.assign({}, m.equivalence.basePoints || {});
    for (const id of Object.keys(basePoints)) if (!presentIds.has(id)) delete basePoints[id];
    const ids = Object.keys(basePoints);
    if (!ids.length) m.equivalence = null;
    else {
      const points = Math.round(ids.reduce((sum, id) => sum + Number(basePoints[id] || 0), 0) / ids.length);
      if (JSON.stringify(m.equivalence.ids || []) !== JSON.stringify(ids) || JSON.stringify(m.equivalence.basePoints || {}) !== JSON.stringify(basePoints) || Number(m.equivalence.points) !== points) m.equivalence = { ids, basePoints, points };
    }
  }
  const newField = (cards?.[MONSTERS] || []).map(card => {
    const data = mastersCardData(card);
    return {
      runtimeId: card.id, sn: mastersEffectiveSN(card, data), baseSN: mastersSN(data), name: mastersMatch().typeOverrides[card.id]?.copiedName || mastersCardName(data),
      points: mastersCurrentPoints(card, data), isTapped: !!card.isTapped,
      monsterTyping: mastersCurrentTyping(card, data), level: mastersMatch().typeOverrides[card.id]?.level ?? mastersLevel(data),
      type: mastersMatch().typeOverrides[card.id]?.cardType || mastersCardType(data), effect: data.effect || "", effectsDisabled: mastersEffectsDisabled(card)
    };
  });
  const newAuras = [...(cards?.[FIELD] || []), ...(cards?.[SUPPORT] || [])].map(c => ({ sn: mastersSN(mastersCardData(c)), name: mastersCardName(mastersCardData(c)) }));
  if (JSON.stringify(current.field || []) !== JSON.stringify(newField)) current.field = newField;
  if (JSON.stringify(current.auras || []) !== JSON.stringify(newAuras)) current.auras = newAuras;
  const newIds = newField.map(c => c.runtimeId);
  const forced = Object.assign({}, m.forcedAttack);
  let forcedChanged = false;
  for (const [attackerId, targetId] of Object.entries(forced)) {
    if (oldFieldIds.includes(targetId) && !newIds.includes(targetId)) { delete forced[attackerId]; forcedChanged = true; }
  }
  if (forcedChanged) m.forcedAttack = forced;
  const count = current.field.length;
  if (current.monsterCount !== count) current.monsterCount = count;
  if (!existing) m.players[game.playerId] = current;
}

async function mastersRefreshBoard() {
  const s = mastersState();
  s.handCards = (cards?.[HAND] || []).map(c => mastersBuildOption(c, HAND));
  s.handMonsters = s.handCards.filter(c => c.type === "Monstro Normal" || c.type === "Monstro Efeito");
  s.fieldMonsters = (cards?.[MONSTERS] || []).map(c => mastersBuildOption(c, MONSTERS));
  s.graveCards = (cards?.[DISCARD] || []).map(c => mastersBuildOption(c, DISCARD));
  s.effectCards = [...(cards?.[MONSTERS] || []), ...(cards?.[SUPPORT] || []), ...(cards?.[TRAPS] || []), ...(cards?.[FIELD] || [])]
    .map(c => mastersBuildOption(c, c.position?.section || ""))
    .filter(c => MANUAL_EFFECTS.has(c.sn));
  const opp = mastersOpponentRecord();
  s.opponentHp = opp ? Number.isFinite(Number(opp.hp)) ? Number(opp.hp) : 8000 : "—";
  s.opponentHandCount = Number(opp?.handCount || 0);
  s.chain = mastersMatch().chain.slice();
  s.incomingRequests = mastersMatch().requests.filter(r => r.targetPlayerId === game.playerId && r.status === "pending");
  if (s.pendingEffect) mastersRefreshEffectCandidates();
  mastersPublishPublicState();
  await mastersCleanupEquipment();
}

async function mastersSyncSharedLife() {
  const s = mastersState();
  const record = mastersMatch().players[game.playerId];
  if (record && Number.isFinite(Number(record.hp)) && Number(record.hp) !== Number(s.hp)) {
    s.hp = Number(record.hp);
    await functions.changeCounterValue(0, s.hp);
  }
  const opp = mastersOpponentRecord();
  s.opponentHp = opp ? Number.isFinite(Number(opp.hp)) ? Number(opp.hp) : 8000 : "—";
  s.opponentHandCount = Number(opp?.handCount || 0);
  s.chain = mastersMatch().chain.slice();
  s.incomingRequests = mastersMatch().requests.filter(r => r.targetPlayerId === game.playerId && r.status === "pending");
}

async function mastersInitialize() {
  const s = mastersState();
  const m = mastersMatch();
  if (!m.players[game.playerId]) {
    m.players[game.playerId] = { pseudo: game.pseudo || "Jogador", hp: 8000, phase: "Inicial", field: [], auras: [], monsterCount: 0 };
  }
  if (!s.initialized) {
    s.hp = Number.isFinite(Number(m.players[game.playerId].hp)) ? Number(m.players[game.playerId].hp) : 8000;
    s.phase = "Inicial";
    s.turnNumber = game.turn?.isMyTurn ? 1 : 0;
    s.initialized = true;
    await functions.changeCounterValue(0, s.hp);
  }
  await mastersRefreshBoard();
  mastersLog("Motor Masters TCG inicializado.");
}

async function mastersOnSharedUpdate() {
  await mastersSyncSharedLife();
  await mastersRefreshBoard();
  await mastersCheckPendingResolutions();
}

async function mastersSetLife(value) {
  const s = mastersState();
  const n = Math.max(0, Math.floor(Number(value) || 0));
  s.hp = n;
  mastersMatch().players[game.playerId] = mastersMatch().players[game.playerId] || {};
  mastersMatch().players[game.playerId].hp = n;
  await functions.changeCounterValue(0, n);
  if (n === 0) mastersLog("Seus pontos de vida chegaram a zero. Você perdeu a partida.");
  mastersPublishPublicState();
}
async function mastersAdjustLife(delta) { await mastersSetLife(mastersState().hp + Number(delta || 0)); }
function mastersDamageOpponent(amount, reason) {
  const m = mastersMatch();
  const oppId = mastersOpponentId();
  if (!oppId) return mastersLog("Dano calculado: " + amount + " PV. O adversário ainda não está conectado para receber a atualização.");
  const opp = m.players[oppId];
  opp.hp = Math.max(0, (Number.isFinite(Number(opp.hp)) ? Number(opp.hp) : 8000) - Math.max(0, Number(amount || 0)));
  m.players[oppId] = opp;
  mastersLog((reason || "Efeito") + ": o oponente perdeu " + amount + " PV. PV restantes: " + opp.hp + ".");
  if (opp.hp === 0) mastersLog("Os pontos de vida do oponente chegaram a zero. Você venceu a partida.");
}
function mastersConsumeNegateNextAction(playerId) {
  if (!game.turn?.isMyTurn) return false;
  const m = mastersMatch();
  if (!m.negateNextAction[playerId]) return false;
  const next = Object.assign({}, m.negateNextAction);
  delete next[playerId];
  m.negateNextAction = next;
  return true;
}
async function mastersGainLife(amount, reason) {
  const s = mastersState();
  await mastersSetLife(s.hp + Math.max(0, Number(amount || 0)));
  mastersLog((reason || "Efeito") + ": você ganhou " + amount + " PV.");
}

function mastersSetPhase(phase) {
  const s = mastersState();
  if (!game.turn?.isMyTurn) return mastersLog("Não é seu turno.");
  const allowed = ["Inicial", "Batalha", "Final"];
  if (!allowed.includes(phase)) return;
  const order = { Inicial: 1, Batalha: 2, Final: 3 };
  if (order[phase] < order[s.phase]) return mastersLog("Não é possível retornar a uma fase anterior neste turno.");
  s.phase = phase;
  mastersMatch().players[game.playerId].phase = phase;
  mastersPublishPublicState();
  mastersLog("Fase alterada para " + phase + ".");
}

async function mastersHandleNewTurn() {
  const s = mastersState();
  const m = mastersMatch();
  const nextPointMods = Object.assign({}, m.pointMods);
  const nextPointOverrides = Object.assign({}, m.pointOverrides);
  const nextTypeOverrides = Object.assign({}, m.typeOverrides);
  let modsChanged = false;
  for (const [id, value] of Object.entries(nextPointMods)) {
    const list = Array.isArray(value) ? value : [value];
    const active = list.filter(mod => mod.untilTurn == null || mod.untilTurn >= Number(game.turn?.count || 0));
    if (active.length !== list.length) {
      if (active.length) nextPointMods[id] = active;
      else delete nextPointMods[id];
      modsChanged = true;
    }
  }
  for (const [id, mod] of Object.entries(nextPointOverrides)) if (mod.untilTurn != null && mod.untilTurn < Number(game.turn?.count || 0)) { delete nextPointOverrides[id]; modsChanged = true; }
  const nextPointMultipliers = Object.assign({}, m.pointMultipliers || {});
  for (const [id, mod] of Object.entries(nextPointMultipliers)) if (mod.untilTurn != null && mod.untilTurn < Number(game.turn?.count || 0)) { delete nextPointMultipliers[id]; modsChanged = true; }
  for (const [id, mod] of Object.entries(nextTypeOverrides)) if (mod.untilTurn != null && mod.untilTurn < Number(game.turn?.count || 0)) { delete nextTypeOverrides[id]; modsChanged = true; }
  if (modsChanged) { m.pointMods = nextPointMods; m.pointOverrides = nextPointOverrides; m.pointMultipliers = nextPointMultipliers; m.typeOverrides = nextTypeOverrides; }
  s.zynvoraActiveIds = s.zynvoraActiveIds.filter(id => {
    const activeCard = mastersFindCard(id, [MONSTERS]);
    return !!activeCard && !mastersEffectsDisabled(activeCard) && mastersEffectiveSN(activeCard, mastersCardData(activeCard)) === "SN-6EF92ML";
  });
  if (game.turn?.isMyTurn) {
    const previousTurnPlayer = mastersOpponentId();
    if (previousTurnPlayer) {
      const forced = Object.assign({}, m.forcedAttack || {});
      const negates = Object.assign({}, m.negateNextAction || {});
      delete forced[previousTurnPlayer];
      delete negates[previousTurnPlayer];
      m.forcedAttack = forced;
      m.negateNextAction = negates;
    }
    s.turnNumber += 1;
    s.phase = "Inicial";
    s.normalSummonUsed = false;
    s.attackUsed = [];
    s.positionChanged = [];
    s.usedEffects = [];
    s.copyUsed = [];
    s.tributesThisTurn = 0;
    s.pendingSummonId = "";
    s.selectedTributes = [];
    s.pendingAttackId = "";
    s.pendingDirectQuarter = false;
    m.players[game.playerId] = m.players[game.playerId] || { hp: s.hp, pseudo: game.pseudo || "Jogador", field: [], auras: [], monsterCount: 0 };
    m.players[game.playerId].phase = "Inicial";
    s.blockedActionThisTurn = s.blockedActionNextTurn || "";
    s.blockedActionNextTurn = "";
    s.extraAction = "";
    const blocked = m.negateNextAction[game.playerId];
    if (blocked) mastersLog("Sua próxima ação será anulada por um efeito ativo.");
    mastersLog("Seu turno começou. Compra automática aplicada pela configuração do jogo.");
  } else {
    for (const id of s.zynvoraActiveIds.slice()) {
      const card = mastersFindCard(id, [MONSTERS]);
      if (!card) { s.zynvoraActiveIds = s.zynvoraActiveIds.filter(x => x !== id); continue; }
      mastersDamageOpponent(200, "Zynvora");
    }
  }
  await mastersRefreshBoard();
}

function mastersSelectSummon(runtimeId) {
  const s = mastersState();
  const card = mastersFindCard(runtimeId, [HAND]);
  if (!card) return mastersLog("A criatura selecionada não está na mão.");
  const data = mastersCardData(card);
  if (!mastersIsMonster(data)) return mastersLog("Somente monstros podem ser invocados por esta ação.");
  const required = mastersTributeCount(data);
  if (required < 0) return mastersLog("Alpha Dominion Zero só pode ser invocado pelo efeito de Conexão Cibernética.");
  s.pendingSummonId = runtimeId;
  s.pendingSummonName = mastersCardName(data);
  s.requiredTributes = required;
  s.selectedTributes = [];
  mastersLog("Selecionado: " + s.pendingSummonName + ". Tributos exigidos: " + required + ".");
}
function mastersToggleTribute(runtimeId) {
  const s = mastersState();
  if (!s.pendingSummonId) return mastersLog("Selecione primeiro o monstro que deseja invocar.");
  if (!mastersFindCard(runtimeId, [MONSTERS])) return mastersLog("O tributo precisa estar no seu campo.");
  if (mastersMatch().disabledCards[runtimeId]) return mastersLog("Esta carta não pode ser utilizada como tributo.");
  const index = s.selectedTributes.indexOf(runtimeId);
  if (index >= 0) s.selectedTributes.splice(index, 1);
  else if (s.selectedTributes.length < s.requiredTributes) s.selectedTributes.push(runtimeId);
  else return mastersLog("Quantidade máxima de tributos já selecionada.");
}
function mastersCancelSummon() {
  const s = mastersState();
  s.pendingSummonId = ""; s.pendingSummonName = ""; s.requiredTributes = 0; s.selectedTributes = [];
  mastersLog("Invocação cancelada.");
}
async function mastersConfirmNormalSummon() {
  const s = mastersState();
  const m = mastersMatch();
  if (mastersIsDefeated()) return mastersLog("Você não pode realizar ações após perder por pontos de vida.");
  if (!game.turn?.isMyTurn) return mastersLog("Invocação Normal permitida somente no seu turno.");
  if (!( ["Inicial", "Final"].includes(s.phase)) && s.extraAction !== "summon") return mastersLog("Invocação Normal permitida somente na Fase Inicial ou Final.");
  if (s.blockedActionThisTurn === "summon") { s.blockedActionThisTurn = ""; if (s.extraAction === "summon") s.extraAction = ""; return mastersLog("Sua Invocação Normal foi anulada pelo efeito de Artykhos/Tributo pelo Futuro."); }
  if (s.normalSummonUsed && s.extraAction !== "summon") return mastersLog("Sua Invocação Normal deste turno já foi utilizada.");
  const target = mastersFindCard(s.pendingSummonId, [HAND]);
  if (!target) return mastersLog("Selecione uma criatura que esteja na sua mão.");
  const data = mastersCardData(target);
  if (!mastersIsMonster(data)) return mastersLog("Somente criaturas podem receber Invocação Normal.");
  const required = mastersTributeCount(data);
  if (required < 0) return mastersLog("Esta criatura exige invocação por efeito específico.");
  if (s.selectedTributes.length !== required) return mastersLog("Invocação bloqueada: nível " + mastersLevel(data) + " exige " + required + " tributo(s); foram selecionados " + s.selectedTributes.length + ".");
  const tributes = s.selectedTributes.map(id => mastersFindCard(id, [MONSTERS]));
  if (tributes.some(c => !c)) return mastersLog("Um tributo não está mais no campo.");
  if (s.extraAction === "summon") s.extraAction = "";
  if (mastersConsumeNegateNextAction(game.playerId)) return mastersLog("Sua Invocação Normal foi negada por um efeito ativo.");
  s.authorizedSummons.push(target.id);
  if (tributes.length) {
    await functions.moveCards(tributes, DISCARD);
    s.tributesThisTurn += tributes.length;
  }
  await functions.moveCard(target, MONSTERS);
  s.normalSummonUsed = true;
  s.pendingSummonId = ""; s.pendingSummonName = ""; s.requiredTributes = 0; s.selectedTributes = [];
  await mastersRefreshBoard();
  mastersLog(mastersCardName(data) + " foi invocado com " + required + " tributo(s).");
}

async function mastersSpecialSummon(card, destination) {
  if (mastersIsDefeated() || !card || !mastersIsMonster(mastersCardData(card))) return false;
  mastersState().authorizedSummons.push(card.id);
  await functions.moveCard(card, destination || MONSTERS);
  return true;
}
async function mastersHandleMonsterEntry(transitionCards) {
  const s = mastersState();
  const enteringIds = new Set((transitionCards || []).map(c => c.id));
  for (const oldCard of (transitionCards || [])) {
    const id = oldCard.id;
    const authIndex = s.authorizedSummons.indexOf(id);
    const authorized = authIndex >= 0;
    if (authorized) s.authorizedSummons.splice(authIndex, 1);
    const source = oldCard.position?.section || HAND;
    const current = mastersFindCard(id, [MONSTERS]);
    if (!authorized && current && [HAND, DISCARD, REMOVE, DECK, SUPPORT, TRAPS, FIELD].includes(source)) {
      await functions.moveCard(current, source === HAND ? HAND : source);
      mastersLog("Invocação bloqueada. Use o painel para validar a origem e o método de invocação.");
    } else if (current) {
      const enteredData = mastersCardData(current);
      if (mastersIsMachine(enteredData)) {
        const lines = (cards?.[MONSTERS] || []).filter(c => !enteringIds.has(c.id) && mastersEffectiveSN(c, mastersCardData(c)) === "SN-X85EX8B" && !mastersEffectsDisabled(c));
        for (const line of lines) {
          mastersSetPointMod(line.id, 300, Number(game.turn?.count || 0));
        }
      }
    }
  }
  await mastersRefreshBoard();
}
async function mastersHandleSupportEntry(transitionCards) {
  for (const oldCard of (transitionCards || [])) {
    const source = oldCard.position?.section || HAND;
    const current = mastersFindCard(oldCard.id, [SUPPORT]);
    if (!current) continue;
    if (source !== HAND) { await functions.moveCard(current, source); mastersLog("Cartas de Magia só podem ser ativadas da mão."); continue; }
    if (mastersIsDefeated()) { await functions.moveCard(current, HAND); continue; }
    const data = mastersCardData(oldCard);
    if (mastersCardType(data) !== "Magia") { await functions.moveCard(current, HAND); mastersLog("Somente cartas de Magia podem entrar na Zona de Suporte."); continue; }
    if (!game.turn?.isMyTurn || (!(["Inicial", "Final"].includes(mastersState().phase)) && mastersState().extraAction !== "spell")) {
      await functions.moveCard(current, HAND);
      mastersLog("Magias só podem ser ativadas na Fase Inicial ou Final do seu turno.");
      continue;
    }
    if (mastersState().blockedActionThisTurn === "spell") {
      mastersState().blockedActionThisTurn = "";
      if (mastersState().extraAction === "spell") mastersState().extraAction = "";
      await functions.moveCard(current, HAND);
      mastersLog("Sua próxima Magia foi bloqueada por um efeito ativo.");
      continue;
    }
    if (mastersState().extraAction === "spell") mastersState().extraAction = "";
    if (mastersConsumeNegateNextAction(game.playerId)) {
      await functions.moveCard(current, HAND);
      mastersLog("A ativação da Magia foi negada por um efeito ativo.");
      continue;
    }
    if (String(data.monsterTyping || "").includes("Magia de Campo")) await functions.moveCard(current, FIELD);
  }
  await mastersRefreshBoard();
}
async function mastersHandleTrapEntry(transitionCards) {
  for (const oldCard of (transitionCards || [])) {
    const source = oldCard.position?.section || HAND;
    const current = mastersFindCard(oldCard.id, [TRAPS]);
    if (!current) continue;
    if (source !== HAND) { await functions.moveCard(current, source); mastersLog("Armadilhas só podem ser posicionadas da mão."); continue; }
    if (mastersIsDefeated()) { await functions.moveCard(current, HAND); continue; }
    if (mastersCardType(mastersCardData(current)) !== "Armadilha") { await functions.moveCard(current, HAND); mastersLog("Somente cartas de Armadilha podem entrar na Zona de Armadilhas."); continue; }
    if (!game.turn?.isMyTurn) { await functions.moveCard(current, HAND); mastersLog("Armadilhas só podem ser baixadas no seu turno."); continue; }
    if (mastersConsumeNegateNextAction(game.playerId)) { await functions.moveCard(current, HAND); mastersLog("O posicionamento da Armadilha foi negado por um efeito ativo."); continue; }
    await functions.hideCards([current], "opponent-only");
  }
  await mastersRefreshBoard();
}

function mastersQueueRequest(type, targetPlayerId, payload) {
  const m = mastersMatch();
  m.requestSeq += 1;
  const request = Object.assign({
    id: "req-" + m.requestSeq + "-" + String(game.turn?.count || 0),
    type, requesterId: game.playerId, targetPlayerId, status: "pending",
    createdTurn: Number(game.turn?.count || 0)
  }, payload || {});
  m.requests.push(request);
  m.requests = m.requests.slice();
  mastersLog("Solicitação enviada ao adversário: " + (request.description || type) + ".");
  return request;
}
function mastersToggleRequestCard(runtimeId) {
  const s = mastersState();
  const idx = s.requestSelectedCards.indexOf(runtimeId);
  if (idx >= 0) s.requestSelectedCards.splice(idx, 1);
  else s.requestSelectedCards.push(runtimeId);
}
async function mastersProcessRequest(requestId) {
  const s = mastersState();
  const m = mastersMatch();
  const request = m.requests.find(r => r.id === requestId && r.targetPlayerId === game.playerId && r.status === "pending");
  if (!request) return mastersLog("Solicitação não encontrada ou já processada.");
  if (request.type === "discard_hand") {
    const count = Number(request.count || 1);
    if (s.requestSelectedCards.length !== count || s.requestSelectedCards.some(id => !mastersFindCard(id, [HAND]))) return mastersLog("Selecione exatamente " + count + " carta(s) válidas da sua mão.");
  }
  if (request.type === "confusion") {
    const a = mastersFindCard(request.cardA, [MONSTERS]);
    const b = mastersFindCard(request.cardB, [MONSTERS]);
    if (!a || !b || a.id === b.id || a.isTapped) return mastersLog("As duas criaturas da Confusão Interna precisam continuar no campo, e a primeira deve estar em Ataque.");
  }
  if (!["merlin_mode1", "discard_hand", "confusion", "force_attack"].includes(request.type) && !mastersFindCard(request.targetRuntimeId, mastersOwnSections())) return mastersLog("A carta solicitada não está mais disponível.");
  request.status = "processing";
  m.requests = m.requests.slice();
  if (request.type === "merlin_mode1") {
    const count = (cards?.[HAND] || []).length;
    if (count) await functions.moveCards(cards[HAND], DISCARD);
    await functions.shuffleSection(DECK);
    if (count) await functions.draw(count);
  } else if (request.type === "discard_hand") {
    const count = Number(request.count || 1);
    if (s.requestSelectedCards.length !== count) return mastersLog("Selecione exatamente " + count + " carta(s) da sua mão.");
    const selected = s.requestSelectedCards.map(id => mastersFindCard(id, [HAND]));
    if (selected.some(c => !c)) return mastersLog("Uma carta selecionada não está mais na mão.");
    await functions.moveCards(selected, DISCARD);
    s.requestSelectedCards = [];
  } else if (request.type === "confusion") {
    const a = mastersFindCard(request.cardA, [MONSTERS]);
    const b = mastersFindCard(request.cardB, [MONSTERS]);
    if (!a || !b || a.id === b.id) return mastersLog("As duas criaturas da Confusão Interna precisam continuar no campo.");
    if (a.isTapped) return mastersLog("A primeira criatura escolhida precisa estar em Ataque para iniciar a Confusão Interna.");
    const pa = mastersCurrentPoints(a, mastersCardData(a));
    const pb = mastersCurrentPoints(b, mastersCardData(b));
    await mastersDamageOwnLife(Math.abs(pa - pb), "Confusão Interna");
  } else {
    const card = mastersFindCard(request.targetRuntimeId, mastersOwnSections());
    if (request.type !== "force_attack" && !card) return mastersLog("A carta solicitada não está mais disponível.");
    if (request.type === "destroy_card") {
      if (request.reason === "combat") m.combatDestroyed = Object.assign({}, m.combatDestroyed, { [card.id]: Number(request.combatAttackerPoints || 0) });
      await mastersMoveToGrave(card, true);
    } else if (request.type === "discard_card" || request.type === "negate_card") {
      await mastersMoveToGrave(card, false);
    } else if (request.type === "transfer_card") {
      await functions.giveCardTo(card, request.requesterId, request.destination || MONSTERS);
      if (request.pointsMode === "half") {
        m.pointOverrides = Object.assign({}, m.pointOverrides, { [card.id]: { value: Math.floor(Number(request.originalPoints || 0) / 2), untilTurn: null } });
        m.pointMultipliers = Object.assign({}, m.pointMultipliers || {});
        delete m.pointMultipliers[card.id];
      }
      if (request.pointsMode === "zero") m.pointOverrides = Object.assign({}, m.pointOverrides, { [card.id]: { value: 0, untilTurn: null } });
    } else if (request.type === "tap_card") {
      await functions.updateCards([card], { isTapped: true });
    } else if (request.type === "force_attack") {
      m.forcedAttack = Object.assign({}, m.forcedAttack, { [game.playerId]: request.targetRuntimeId });
    }
  }
  request.status = "resolved";
  request.resolvedBy = game.playerId;
  m.requests = m.requests.slice();
  s.pendingRequestId = "";
  await mastersRefreshBoard();
  mastersLog("Solicitação processada.");
  mastersNextEffectTrigger();
}
async function mastersDamageOwnLife(amount) { await mastersSetLife(mastersState().hp - Math.max(0, Number(amount || 0))); }

async function mastersMoveToGrave(card, destroyed) {
  if (!card) return;
  if (destroyed) mastersState().pendingDestructionIds.push(card.id);
  await functions.moveCard(card, DISCARD);
}

function mastersEffectConfig(sn) {
  const configs = {
    "SN-EFPVHGG": { zones: { Discard: 1 } },
    "SN-RCMJ4CQ": { zones: { Discard: 1 } },
    "SN-JWJS4WX": { zones: { Deck: 1 }, filter: "monster" },
    "SN-UVG9VHC": { zones: { Monsters: 2 } },
    "SN-GBVSD4P": { zones: { Monsters: 1, Opponent: 1 }, total: 1, filter: "machine" },
    "SN-UQA534U": { zones: { Monsters: 1, Opponent: 1 }, total: 1, filter: "monster" },
    "SN-PDNNDKS": { zones: { Monsters: 1 }, filter: "machine" },
    "SN-Q2ZBB78": { zones: { Monsters: 1, Opponent: 1 }, total: 1, filter: "monster" },
    "SN-8RDHRZ7": { zones: { Discard: 1 }, filter: "monster" },
    "SN-QJAVQ98": { zones: { Discard: 1 }, filter: "monster" },
    "SN-LTQDEFE": { zones: { Discard: 1 }, filter: "monster", conditionalHand: 2 },
    "SN-D87KTY3": { zones: { Hand: 3 } },
    "SN-9TMDTFW": { zones: { Monsters: 1, Hand: 1 }, total: 1, excludeSource: true },
    "SN-Q2NEAXU": { zones: { Monsters: 2, Hand: 2 } },
    "SN-S2NNWAN": { zones: { Opponent: 1 }, filter: "monster" },
    "SN-VMV7RLT": { zones: { Opponent: 2 }, filter: "monster" },
    "SN-YXJ4XS2": { zones: { Monsters: 1 } },
    "SN-EMM9CWU": { zones: { Monsters: 1, Opponent: 1 }, total: 1, filter: "monster" },
    "SN-9YXB5MJ": { zones: { Monsters: 1, Opponent: 1 }, total: 1, filter: "monster", excludeSource: true },
    "SN-RBEJNN3": { zones: { Monsters: 1 } },
    "SN-RHCUPNJ": { zones: { Hand: 1 } },
    "SN-EG3WF84": { zones: { Monsters: 1, Opponent: 1, }, filter: "monster" },
    "SN-EBGZ45Q": { zones: { Hand: 2 } },
    "SN-X29JLWW": { zones: { Opponent: 1 }, filter: "monster" },
    "SN-5JQ4XA3": { zones: { DeckTop3Machine: 1 } }
  };
  return configs[sn] || { zones: {} };
}

function mastersStartEffectSelection(cardId, snOverride, sourceName) {
  const s = mastersState();
  if (s.pendingEffect || mastersMatch().chain.length) {
    s.effectTriggerQueue.push({ cardId, sn: snOverride || "", sourceName: sourceName || "" });
    mastersLog("Efeito disparado e colocado na fila de resolução.");
    return true;
  }
  const source = mastersFindCard(cardId, mastersOwnSections());
  if (!source) { mastersLog("A carta que disparou o efeito não está mais disponível para resolução."); return false; }
  const data = mastersCardData(source);
  const sn = snOverride || mastersEffectiveSN(source, data);
  const config = mastersEffectConfig(sn);
  s.pendingEffect = { cardId, sn, sourceName: sourceName || mastersCardName(data), zones: config.zones, selectedByZone: {}, config };
  for (const zone of Object.keys(config.zones || {})) s.pendingEffect.selectedByZone[zone] = [];
  mastersRefreshEffectCandidates();
  if (!mastersHasEnoughEffectCandidates(s.pendingEffect)) {
    s.pendingEffect = null; s.effectCandidates = [];
    mastersLog("O efeito de " + (sourceName || mastersCardName(data)) + " não possui alvos válidos para resolver.");
    mastersNextEffectTrigger();
    return false;
  }
  mastersLog("Selecione os alvos e custos de " + (sourceName || mastersCardName(data)) + ".");
  return true;
}
function mastersNextEffectTrigger() {
  const s = mastersState();
  if (s.pendingEffect || mastersMatch().chain.length) return;
  while (s.effectTriggerQueue.length) {
    const next = s.effectTriggerQueue.shift();
    if (mastersFindCard(next.cardId, mastersOwnSections())) {
      mastersStartEffectSelection(next.cardId, next.sn || "", next.sourceName || "");
      return;
    }
  }
}
function mastersRefreshEffectCandidates() {
  const s = mastersState();
  if (!s.pendingEffect) { s.effectCandidates = []; return; }
  const p = s.pendingEffect;
  const config = p.config || {};
  const candidates = [];
  for (const zone of Object.keys(p.zones || {})) {
    let sourceCards = [];
    if (zone === "Monsters") sourceCards = (cards?.[MONSTERS] || []).map(c => mastersBuildOption(c, MONSTERS));
    else if (zone === "Hand") sourceCards = (cards?.[HAND] || []).map(c => mastersBuildOption(c, HAND));
    else if (zone === "Discard") sourceCards = (cards?.[DISCARD] || []).map(c => mastersBuildOption(c, DISCARD));
    else if (zone === "Deck") sourceCards = (cards?.[DECK] || []).map(c => mastersBuildOption(c, DECK));
    else if (zone === "Opponent") sourceCards = (s.opponentMonsters || []).map(c => Object.assign({}, c, { zone: "Opponent" }));
    else if (zone === "DeckTop3Machine") sourceCards = (cards?.[DECK] || []).slice(-3).map(c => mastersBuildOption(c, DECK));
    sourceCards = sourceCards.filter(item => {
      if (config.excludeSource && item.runtimeId === p.cardId) return false;
      if (config.filter === "monster" && item.type !== "Monstro Normal" && item.type !== "Monstro Efeito") return false;
      if (config.filter === "machine" && !String(item.monsterTyping || "").includes("Máquina")) return false;
      if (zone === "DeckTop3Machine" && !String(item.monsterTyping || "").includes("Máquina")) return false;
      const itemId = item.id || item.runtimeId;
      if (p.config?.excludeSource && itemId === p.cardId) return false;
      return true;
    });
    if (p.sn === "SN-EG3WF84" && zone === "Opponent" && mastersMatch().lastBattle?.defenderId) {
      sourceCards = sourceCards.filter(item => item.runtimeId !== mastersMatch().lastBattle.defenderId);
    }
    for (const item of sourceCards) candidates.push(Object.assign({}, item, { zone }));
  }
  s.effectCandidates = candidates;
}
function mastersHasEnoughEffectCandidates(pending) {
  const config = pending?.config || {};
  const counts = {};
  for (const candidate of mastersState().effectCandidates || []) counts[candidate.zone] = (counts[candidate.zone] || 0) + 1;
  if (config.total != null) return Object.values(counts).reduce((sum, count) => sum + count, 0) >= Number(config.total);
  return Object.entries(pending?.zones || {}).every(([zone, required]) => (counts[zone] || 0) >= Number(required));
}
function mastersToggleEffectTarget(runtimeId, zone) {
  const s = mastersState();
  const p = s.pendingEffect;
  if (!p) return;
  const selected = p.selectedByZone[zone] || (p.selectedByZone[zone] = []);
  const idx = selected.indexOf(runtimeId);
  if (idx >= 0) selected.splice(idx, 1);
  else {
    const required = Number(p.zones[zone] || (p.sn === "SN-9TMDTFW" ? 1 : 0));
    if (selected.length >= required) return mastersLog("Quantidade máxima selecionada para " + zone + ".");
    if (p.config?.total != null) {
      const totalSelected = Object.values(p.selectedByZone).reduce((sum, ids) => sum + ids.length, 0);
      if (totalSelected >= Number(p.config.total)) return mastersLog("Selecione apenas " + p.config.total + " alvo(s) no total.");
    }
    selected.push(runtimeId);
  }
  if (p.sn === "SN-LTQDEFE" && zone === "Discard") {
    const target = mastersFindCard((p.selectedByZone.Discard || [])[0], [DISCARD]);
    if (target && mastersLevel(mastersCardData(target)) >= 5) p.zones.Hand = 2;
    else { delete p.zones.Hand; p.selectedByZone.Hand = []; }
    mastersRefreshEffectCandidates();
    if (!mastersHasEnoughEffectCandidates(p)) {
      s.pendingEffect = null; s.effectCandidates = [];
      mastersLog("Revoada dos Reanimados: não há duas cartas na mão para pagar o custo deste monstro.");
      mastersNextEffectTrigger();
    }
  }
}
function mastersChooseEffectType(type) {
  const p = mastersState().pendingEffect;
  if (!p || p.sn !== "SN-EMM9CWU") return mastersLog("Não há escolha de tipo pendente.");
  if (!["Máquina", "Guerreiro", "Dragão", "Bruxo", "Besta", "Fada", "Morto-vivo"].includes(type)) return mastersLog("Tipo de monstro inválido.");
  p.chosenType = type;
}
function mastersChooseAction(action) {
  const p = mastersState().pendingEffect;
  if (!p) return;
  if (p.sn === "SN-UVG9VHC") {
    if (!["merlin_discard_all", "merlin_discard_three"].includes(action)) return mastersLog("Escolha um dos dois modos de Merlin.");
    if (action === "merlin_discard_three" && (Number(mastersOpponentRecord()?.handCount || 0) < 3 || (cards?.[HAND] || []).length < 3)) return mastersLog("Este modo exige pelo menos três cartas na sua mão e três na mão do oponente.");
    p.chosenAction = action;
    if (action === "merlin_discard_all") { delete p.zones.Hand; p.selectedByZone.Hand = []; }
    if (action === "merlin_discard_three") p.zones.Hand = 3;
    mastersRefreshEffectCandidates();
    return;
  }
  if (!["SN-QDGQASM", "SN-RHCUPNJ"].includes(p.sn) || !["summon", "attack", "spell", "effect"].includes(action)) return mastersLog("A ação escolhida não é válida para este efeito.");
  p.chosenAction = action;
}

function mastersCanActivateTrap(card, sn) {
  const m = mastersMatch();
  const battle = m.battlePending;
  const chain = m.chain;
  const responseToChain = chain.length > 0 && chain[chain.length - 1].playerId !== game.playerId;
  const responseToBattle = battle && battle.status === "defender_response" && battle.defenderOwner === game.playerId;
  const attackTrigger = m.lastBattle && m.lastBattle.turnCount === Number(game.turn?.count || 0) && m.lastBattle.destroyedAny;
  if (sn === "SN-TS8F5MY") return !!responseToChain;
  if (sn === "SN-4H7X8MC") {
    if (!responseToChain) return false;
    const previous = chain[chain.length - 1];
    const targetIds = previous.params?.selectedByZone?.Opponent || [];
    return (cards?.[MONSTERS] || []).some(c => targetIds.includes(c.id) && mastersIsMachine(mastersCardData(c)));
  }
  if (sn === "SN-5D2M9HB") return !!(responseToBattle && battle.defenderIsMachine);
  if (sn === "SN-KMPLAW2") return !!(responseToBattle && battle.defenderIsMachine && battle.defenderPosition === "ATK");
  if (sn === "SN-LK869YZ") return !!attackTrigger;
  return false;
}
async function mastersActivateEffect(runtimeId) {
  const s = mastersState();
  const m = mastersMatch();
  const card = mastersFindCard(runtimeId, [MONSTERS, SUPPORT, TRAPS, FIELD]);
  if (!card) return mastersLog("Carta não encontrada em uma zona de ativação.");
  const data = mastersCardData(card);
  const sn = mastersEffectiveSN(card, data);
  const type = mastersCardType(data);
  if (!MANUAL_EFFECTS.has(sn)) return mastersLog("Esta carta não possui efeito manual ativável no painel.");
  const section = card.position?.section;
  const rejectActivation = async message => {
    if (type === "Magia" && section === SUPPORT) await functions.moveCard(card, HAND);
    mastersLog(message);
    return false;
  };
  if (type === "Monstro Efeito" && section !== MONSTERS) return mastersLog("Efeitos de monstros só podem ser ativados enquanto a criatura estiver na zona de Monstros.");
  if (type === "Magia" && ![SUPPORT, FIELD].includes(section)) return mastersLog("Magias só podem ser ativadas enquanto estiverem em uma zona de suporte.");
  if (type === "Armadilha" && section !== TRAPS) return mastersLog("Armadilhas só podem ser ativadas enquanto estiverem na zona de Armadilhas.");
  if (mastersMatch().typeOverrides[runtimeId]?.type === "Efeito desativado" || mastersMatch().disabledCards[runtimeId]) return mastersLog("Os efeitos ou ações desta criatura estão desativados.");
  if (sn === "SN-9YXB5MJ" && s.copyUsed.includes(runtimeId)) return mastersLog("O Palhaço Silencioso já copiou uma criatura neste turno.");
  if (s.usedEffects.includes(runtimeId) && ["SN-9ZW2L6T", "SN-AZPAV8L", "SN-VCRKL6P", "SN-BW59JD3", "SN-5JQ4XA3", "SN-9TMDTFW", "SN-Q2NEAXU", "SN-EMM9CWU", "SN-S2NNWAN", "SN-RBEJNN3", "SN-RHCUPNJ", "SN-2ZCZSKS"].includes(sn)) return rejectActivation("Este efeito já foi utilizado neste turno.");
  if (type === "Armadilha" && !mastersCanActivateTrap(card, sn)) return mastersLog("Esta Armadilha ainda não possui uma condição de resposta válida.");
  if (sn === "SN-2ZCZSKS" && (game.turn?.isMyTurn || mastersOpponentRecord()?.phase !== "Batalha")) return mastersLog("Guerreiro Corajoso só pode ativar este efeito durante a Fase de Batalha do oponente.");
  if (type !== "Armadilha" && !game.turn?.isMyTurn && sn !== "SN-2ZCZSKS" && s.extraAction !== "effect") return rejectActivation("Esta ação só pode ser ativada no seu turno.");
  if (type !== "Armadilha" && game.turn?.isMyTurn && s.blockedActionThisTurn === (type === "Magia" ? "spell" : "effect")) { s.blockedActionThisTurn = ""; if (s.extraAction === (type === "Magia" ? "spell" : "effect")) s.extraAction = ""; return rejectActivation("Esta ação foi anulada por um efeito ativo."); }
  if (type === "Magia" && (!game.turn?.isMyTurn || !["Inicial", "Final"].includes(s.phase)) && s.extraAction !== "spell") return rejectActivation("Magias só podem ser ativadas na Fase Inicial ou Final do seu turno.");
  if (type === "Monstro Efeito" && !game.turn?.isMyTurn && s.extraAction !== "effect") {
    const opp = mastersOpponentRecord();
    if (!(sn === "SN-2ZCZSKS" && opp?.phase === "Batalha")) return mastersLog("Este efeito só pode ser ativado no seu turno.");
  }
  if (sn === "SN-AZPAV8L" && (cards?.[DECK] || []).length < 3) return rejectActivation("Contrato de Destruição exige três cartas no Deck para ativar.");
  if (sn === "SN-VCRKL6P" && s.tributesThisTurn < 1) return mastersLog("Senhoria da Floresta só pode ser ativada se ao menos um monstro tiver sido tributado neste turno.");
  if (sn === "SN-TSJUBJQ" && (mastersOpponentRecord()?.monsterCount || 0) <= (cards?.[MONSTERS] || []).length) return rejectActivation("Missão de Reconhecimento exige que o oponente controle mais monstros que você.");
  if (["SN-9ZW2L6T", "SN-TSJUBJQ"].includes(sn) && !(cards?.[DECK] || []).length) return rejectActivation("O Deck está vazio; este efeito não pode comprar uma carta.");
  if (sn === "SN-4D8FBX6") {
    const hasWarrior = (cards?.[MONSTERS] || []).some(c => mastersIsWarrior(mastersCardData(c))) || (s.opponentMonsters || []).some(c => mastersIsWarrior(mastersCardData(c)));
    if (!hasWarrior) return rejectActivation("Flecha do Crepúsculo exige ao menos um Guerreiro em qualquer campo.");
  }
  if (sn === "SN-BW59JD3" && !(cards?.[DECK] || []).length) return mastersLog("O Deck está vazio.");
  if (sn === "SN-5JQ4XA3" && (cards?.[DECK] || []).length < 3) return rejectActivation("Protocolo de Telemetria exige três cartas no Deck.");
  if (sn === "SN-9TMDTFW" && s.hp < 800) return mastersLog("Nocturnus exige 800 PV para pagar o custo.");
  if (sn === "SN-UVG9VHC" && (cards?.[MONSTERS] || []).length < 2) return mastersLog("Merlin exige dois monstros no campo para serem tributados.");
  if (sn === "SN-7AVPNBK") {
    const modules = ["Módulo de Conexão A", "Módulo de Conexão B"];
    const present = modules.every(name => [...(cards?.[MONSTERS] || []), ...(cards?.[HAND] || [])].some(c => mastersCardName(mastersCardData(c)) === name));
    const alphaAvailable = [...(cards?.[HAND] || []), ...(cards?.[DECK] || [])].some(c => mastersSN(mastersCardData(c)) === "SN-P6P6RY4");
    if (!present) return rejectActivation("Conexão Cibernética exige Módulo de Conexão A e Módulo de Conexão B; essas duas cartas não constam no conjunto atual de 64 cartas.");
    if (!alphaAvailable) return rejectActivation("Alpha Dominion Zero não foi encontrado na mão ou no Deck.");
  }
  if (type !== "Armadilha" && s.extraAction === (type === "Magia" ? "spell" : "effect")) s.extraAction = "";
  if (mastersConsumeNegateNextAction(game.playerId)) return rejectActivation("A ação foi negada por um efeito ativo.");
  if (sn === "SN-5JQ4XA3") {
    const topThree = (cards?.[DECK] || []).slice(-3);
    if (!topThree.some(c => mastersIsMachine(mastersCardData(c)))) {
      await mastersQueueChain(runtimeId, sn, { selectedByZone: { DeckTop3Machine: [] } });
      return mastersLog("Nenhuma Máquina entre as três cartas do topo. O Deck será embaralhado na resolução.");
    }
  }
  if (sn === "SN-UVG9VHC") {
    s.pendingEffect = { cardId: runtimeId, sn, sourceName: mastersMatch().typeOverrides[runtimeId]?.copiedName || mastersCardName(data), zones: { Monsters: 2 }, selectedByZone: { Monsters: [] }, config: mastersEffectConfig(sn) };
    s.effectCandidates = [];
    mastersRefreshEffectCandidates();
    if (!mastersHasEnoughEffectCandidates(s.pendingEffect)) { s.pendingEffect = null; s.effectCandidates = []; return mastersLog("Merlin não possui dois monstros disponíveis para tributar."); }
    return mastersLog("Merlin exige dois tributos. Depois escolha um dos dois modos de efeito.");
  }
  const config = mastersEffectConfig(sn);
  if (sn === "SN-QDGQASM") {
    s.pendingEffect = { cardId: runtimeId, sn, sourceName: mastersCardName(data), zones: {}, selectedByZone: {}, config };
    s.effectCandidates = [];
    return mastersLog("Escolha a ação do próximo turno que será antecipada.");
  }
  if (Object.keys(config.zones || {}).length) {
    const started = mastersStartEffectSelection(runtimeId);
    if (!started && type === "Magia") { const source = mastersFindCard(runtimeId, [SUPPORT]); if (source) await functions.moveCard(source, HAND); }
    return;
  }
  await mastersQueueChain(runtimeId, sn, {});
}

async function mastersQueueChain(cardId, sn, params) {
  const s = mastersState();
  const card = mastersFindCard(cardId, mastersOwnSections());
  const data = card ? mastersCardData(card) : {};
  const type = mastersCardType(data);
  if (type === "Armadilha") await functions.hideCards([card], "no");
  const m = mastersMatch();
  if (s.extraAction === "spell" && type === "Magia") s.extraAction = "";
  if (s.extraAction === "effect" && type !== "Magia" && type !== "Armadilha") s.extraAction = "";
  m.chain.push({
    id: "chain-" + (m.chain.length + 1) + "-" + Number(game.turn?.count || 0) + "-" + String(cardId),
    playerId: game.playerId, cardId, sn, name: mastersMatch().typeOverrides[cardId]?.copiedName || mastersCardName(data), type,
    sourceSection: card?.position?.section || "", params: params || {}, turnCount: Number(game.turn?.count || 0)
  });
  m.chain = m.chain.slice();
  mastersLog(mastersCardName(data) + " foi ativada. A cadeia aguarda respostas e resolução do último elo.");
}

async function mastersCommitEffect() {
  const s = mastersState();
  const p = s.pendingEffect;
  if (!p) return;
  const config = p.config || {};
  const selected = p.selectedByZone || {};
  if (p.sn === "SN-9TMDTFW") {
    const total = (selected.Monsters || []).length + (selected.Hand || []).length;
    if (total !== 1) return mastersLog("Nocturnus exige selecionar exatamente um sacrifício, do campo ou da mão.");
  } else if (config.total != null) {
    const total = Object.values(selected).reduce((sum, ids) => sum + ids.length, 0);
    if (total !== Number(config.total)) return mastersLog("Selecione exatamente " + config.total + " alvo(s) no total.");
  } else {
    for (const [zone, count] of Object.entries(p.zones || {})) {
      if ((selected[zone] || []).length !== Number(count)) return mastersLog("Selecione " + count + " carta(s) da zona " + zone + ".");
    }
  }
  if (p.sn === "SN-LTQDEFE") {
    const graveTarget = mastersFindCard((selected.Discard || [])[0], [DISCARD]);
    const needsDiscard = graveTarget && mastersLevel(mastersCardData(graveTarget)) >= 5;
    if (needsDiscard && (selected.Hand || []).length !== 2) return mastersLog("Para reviver um monstro de nível 5 ou superior, descarte duas cartas da mão.");
    if (!needsDiscard) selected.Hand = [];
  }
  if (p.sn === "SN-EMM9CWU" && !p.chosenType) return mastersLog("Escolha o novo tipo do monstro.");
  if (["SN-QDGQASM", "SN-RHCUPNJ", "SN-UVG9VHC"].includes(p.sn) && !p.chosenAction) return mastersLog("Escolha o modo ou a ação do efeito.");
  const params = { selectedByZone: JSON.parse(JSON.stringify(selected)), chosenType: p.chosenType || "", chosenAction: p.chosenAction || "" };
  const cardId = p.cardId;
  const sn = p.sn;
  s.pendingEffect = null;
  s.effectCandidates = [];
  await mastersQueueChain(cardId, sn, params);
}
async function mastersCancelPendingEffect() {
  const s = mastersState();
  s.pendingEffect = null; s.effectCandidates = [];
  mastersLog("Seleção de efeito cancelada.");
  await mastersRefreshBoard();
  mastersNextEffectTrigger();
}

function mastersSelectedCards(params, zone) {
  const ids = params?.selectedByZone?.[zone] || [];
  if (zone === "Opponent") return ids.map(id => (mastersState().opponentMonsters || []).find(c => c.runtimeId === id)).filter(Boolean);
  const section = zone === "Monsters" ? MONSTERS : zone === "Hand" ? HAND : zone === "Discard" ? DISCARD : zone === "Deck" || zone === "DeckTop3Machine" ? DECK : null;
  return section ? ids.map(id => mastersFindCard(id, [section])).filter(Boolean) : [];
}
function mastersSetPointMod(id, delta, untilTurn) {
  const m = mastersMatch();
  const existing = Array.isArray(m.pointMods[id]) ? m.pointMods[id].slice() : m.pointMods[id] ? [m.pointMods[id]] : [];
  existing.push({ delta: Number(delta || 0), untilTurn: untilTurn == null ? null : Number(untilTurn) });
  m.pointMods = Object.assign({}, m.pointMods, { [id]: existing });
}
function mastersSetPointOverride(id, value, untilTurn) {
  const m = mastersMatch();
  m.pointOverrides = Object.assign({}, m.pointOverrides, { [id]: { value: Number(value || 0), untilTurn: untilTurn == null ? null : Number(untilTurn) } });
}
function mastersSetTypeOverride(id, type, untilTurn) {
  const m = mastersMatch();
  const previous = m.typeOverrides[id] || {};
  m.typeOverrides = Object.assign({}, m.typeOverrides, { [id]: Object.assign({}, previous, { type, monsterTyping: type, untilTurn: untilTurn == null ? null : Number(untilTurn) }) });
}
function mastersMarkUsed(cardId) {
  const s = mastersState();
  if (!s.usedEffects.includes(cardId)) s.usedEffects.push(cardId);
}
async function mastersMoveSpellAfterResolution(link) {
  if (link.type === "Armadilha") {
    const trap = mastersFindCard(link.cardId, [TRAPS]);
    if (trap) await functions.moveCard(trap, DISCARD);
    return;
  }
  const persistent = ["SN-7H9SAB8", "SN-4TULR3B", "SN-3PFLWH7", "SN-GBVSD4P", "SN-UQA534U", "SN-AZPAV8L", "SN-RHCUPNJ"];
  if (link.type === "Magia" && !persistent.includes(link.sn)) {
    const spell = mastersFindCard(link.cardId, [SUPPORT, FIELD]);
    if (spell) await functions.moveCard(spell, DISCARD);
  }
}

async function mastersResolveTopChain() {
  const m = mastersMatch();
  if (!m.chain.length) return mastersLog("Não há elos pendentes na cadeia.");
  const link = m.chain[m.chain.length - 1];
  if (link.playerId !== game.playerId) return mastersLog("Aguardando o dono do último elo resolver o efeito.");
  m.chain.pop();
  m.chain = m.chain.slice();
  await mastersResolveEffect(link);
  await mastersMoveSpellAfterResolution(link);
  await mastersRefreshBoard();
  if (m.chain.length) mastersLog("Elo resolvido. Próximo elo: " + m.chain[m.chain.length - 1].name + ".");
  else { mastersLog("Cadeia resolvida."); mastersNextEffectTrigger(); }
}

async function mastersResolveEffect(link) {
  const s = mastersState();
  const m = mastersMatch();
  const card = mastersFindCard(link.cardId, mastersOwnSections());
  const params = link.params || {};
  const chosen = params.selectedByZone || {};
  const own = zone => mastersSelectedCards(params, zone);
  const oppId = mastersOpponentId();
  const opp = mastersOpponentRecord();
  const targetOpp = (chosen.Opponent || [])[0];
  const targetOpp2 = (chosen.Opponent || [])[1];

  switch (link.sn) {
    case "SN-9ZW2L6T": // Dedo-Leve
      await functions.draw(1); mastersMarkUsed(link.cardId); break;
    case "SN-AZPAV8L": { // Contrato de Destruição
      const deck = cards?.[DECK] || [];
      if (deck.length < 3) return mastersLog("Contrato de Destruição exige três cartas no Deck.");
      await functions.moveCards(deck.slice(-3), REMOVE);
      mastersDamageOpponent(300, "Contrato de Destruição"); mastersMarkUsed(link.cardId); break;
    }
    case "SN-4D8FBX6": { // Flecha do Crepúsculo
      const hasWarrior = (cards?.[MONSTERS] || []).some(c => mastersIsWarrior(mastersCardData(c)));
      if (!hasWarrior && !(s.opponentMonsters || []).some(c => String(c.monsterTyping || "").includes("Guerreiro"))) return mastersLog("Flecha do Crepúsculo exige um monstro Guerreiro em campo.");
      mastersDamageOpponent(200, "Flecha do Crepúsculo"); break;
    }
    case "SN-TSJUBJQ":
      if (Number(opp?.monsterCount || 0) <= (cards?.[MONSTERS] || []).length) return mastersLog("Missão de Reconhecimento: o oponente não controla mais monstros que você.");
      await functions.draw(1); break;
    case "SN-VCRKL6P":
      await mastersGainLife(300 * Number(s.tributesThisTurn || 0), "Senhoria da Floresta"); mastersMarkUsed(link.cardId); break;
    case "SN-Z3BGYR2": { // Magia de Equivalência
      const allFields = Object.values(m.players || {}).flatMap(player => player.field || []);
      const ids = allFields.map(x => x.runtimeId);
      if (!ids.length) return mastersLog("Não há monstros em campo para distribuir os pontos.");
      const basePoints = Object.fromEntries(allFields.map(x => [x.runtimeId, Number(x.points || 0)]));
      const total = Object.values(basePoints).reduce((sum, points) => sum + points, 0);
      m.equivalence = { ids, basePoints, points: Math.floor(total / ids.length) };
      break;
    }
    case "SN-EFPVHGG": { // Recolher das Cinzas
      const target = own("Discard")[0]; if (target) await functions.moveCard(target, HAND); break;
    }
    case "SN-RCMJ4CQ": { // Drone de Busca
      const target = own("Discard")[0]; if (target) await functions.moveCard(target, HAND); break;
    }
    case "SN-JWJS4WX": { // Cão Selvagem de Âmbar
      const target = own("Deck")[0];
      if (target) { await functions.moveCard(target, REMOVE); const moved = mastersFindCard(target.id, [REMOVE]); if (moved) await functions.moveCard(moved, DECK); }
      break;
    }
    case "SN-GBVSD4P": {
      const targetId = (chosen.Monsters || [])[0]?.id || (params.selectedByZone?.Opponent || [])[0];
      if (targetId) m.equipment = Object.assign({}, m.equipment, { [link.cardId]: { ownerId: game.playerId, targetId, bonus: 300 } });
      break;
    }
    case "SN-UQA534U": {
      const targetId = (chosen.Monsters || [])[0]?.id || (params.selectedByZone?.Opponent || [])[0];
      if (targetId) m.equipment = Object.assign({}, m.equipment, { [link.cardId]: { ownerId: game.playerId, targetId, bonus: 150 } });
      break;
    }
    case "SN-PDNNDKS": {
      const target = own("Monsters")[0]; if (target) mastersSetPointMod(target.id, 400, Number(game.turn?.count || 0)); break;
    }
    case "SN-Q2ZBB78": {
      const targetId = own("Monsters")[0]?.id || (params.selectedByZone?.Opponent || [])[0];
      if (targetId) mastersSetPointMod(targetId, 150, null);
      break;
    }
    case "SN-BW59JD3": { // Cientista de Montagem
      const top = (cards?.[DECK] || []).slice(-1)[0];
      if (!top) return mastersLog("O Deck está vazio.");
      const d = mastersCardData(top);
      if (mastersIsMachine(d)) await functions.moveCard(top, HAND);
      else await functions.shuffleSection(DECK);
      mastersMarkUsed(link.cardId); break;
    }
    case "SN-5JQ4XA3": { // Protocolo de Telemetria
      const target = own("DeckTop3Machine")[0];
      if (target) await functions.moveCard(target, HAND);
      else await functions.shuffleSection(DECK);
      mastersMarkUsed(link.cardId);
      break;
    }
    case "SN-UVG9VHC": { // Merlin, o Oráculo da Magia
      if (params.chosenAction === "merlin_discard_three" && (!oppId || Number(opp?.handCount || 0) < 3)) return mastersLog("O modo de Merlin exige que o oponente tenha pelo menos três cartas na mão.");
      if (params.chosenAction === "merlin_discard_three" && (cards?.[HAND] || []).length !== 3) return mastersLog("O modo de Merlin exige três cartas disponíveis na sua mão antes de pagar os tributos.");
      const tributes = own("Monsters");
      if (tributes.length !== 2) return mastersLog("Merlin exige dois monstros como tributo.");
      await functions.moveCards(tributes, DISCARD); s.tributesThisTurn += 2;
      if (params.chosenAction === "merlin_discard_all") {
        const count = (cards?.[HAND] || []).length;
        if (count) await functions.moveCards(cards[HAND], DISCARD);
        await functions.shuffleSection(DECK);
        if (count) await functions.draw(count);
        if (oppId) mastersQueueRequest("merlin_mode1", oppId, { description: "Descartar a mão, embaralhar o Deck e comprar a mesma quantidade por Merlin" });
      } else if (params.chosenAction === "merlin_discard_three") {
        const hand = own("Hand");
        if (hand.length !== 3) return mastersLog("Merlin exige descartar três cartas da sua mão neste modo.");
        await functions.moveCards(hand, DISCARD);
        if (oppId) mastersQueueRequest("discard_hand", oppId, { count: 3, description: "Escolher três cartas da mão para descartar por Merlin" });
      }
      break;
    }
    case "SN-D87KTY3": { // Caçador da Lua
      const hand = own("Hand"); await functions.moveCards(hand, DISCARD);
      mastersDamageOpponent(150, "Caçador da Lua"); await mastersGainLife(150, "Caçador da Lua"); mastersMarkUsed(link.cardId); break;
    }
    case "SN-S2NNWAN": { // A Dama do Crepúsculo
      const enemy = targetOpp && oppId ? opp.field.find(x => x.runtimeId === targetOpp) : null;
      if (!enemy) return mastersLog("O monstro escolhido não está mais no campo adversário.");
      mastersQueueRequest("transfer_card", oppId, { targetRuntimeId: targetOpp, destination: MONSTERS, pointsMode: "half", originalPoints: enemy.points, description: "Transferir " + enemy.name + " para o campo adversário com metade dos pontos" });
      mastersMarkUsed(link.cardId); break;
    }
    case "SN-VMV7RLT": { // Confusão Interna
      if (!oppId || !targetOpp || !targetOpp2) return mastersLog("Confusão Interna exige dois monstros do oponente.");
      mastersQueueRequest("confusion", oppId, { cardA: targetOpp, cardB: targetOpp2, description: "Resolver Confusão Interna entre dois monstros do seu campo" }); break;
    }
    case "SN-YXJ4XS2": { // Danificar Código
      const target = own("Monsters")[0];
      if (!target || !oppId) return mastersLog("Danificar Código exige um monstro próprio e um adversário conectado.");
      await functions.giveCardTo(target, oppId, MONSTERS);
      mastersSetPointOverride(target.id, 0, null);
      m.disabledCards = Object.assign({}, m.disabledCards, { [target.id]: true });
      break;
    }
    case "SN-EMM9CWU": { // O Cientista Louco
      const targetId = own("Monsters")[0]?.id || (params.selectedByZone?.Opponent || [])[0];
      if (targetId) mastersSetTypeOverride(targetId, params.chosenType, Number(game.turn?.count || 0));
      mastersMarkUsed(link.cardId); break;
    }
    case "SN-9YXB5MJ": { // O Palhaço Silencioso
      const target = own("Monsters")[0] || (s.opponentMonsters || []).find(c => c.runtimeId === (params.selectedByZone?.Opponent || [])[0]);
      if (target && card) {
        const targetId = target.id || target.runtimeId;
        const td = mastersCardData(target);
        const targetOverride = m.typeOverrides[targetId] || {};
        const points = m.pointOverrides[targetId]?.value ?? targetOverride.points ?? Number(td.points || 0);
        m.pointOverrides = Object.assign({}, m.pointOverrides);
        delete m.pointOverrides[card.id];
        const targetMultiplier = m.pointMultipliers?.[targetId];
        m.pointMultipliers = Object.assign({}, m.pointMultipliers || {});
        if (targetMultiplier) m.pointMultipliers[card.id] = { value: Number(targetMultiplier.value || 1), untilTurn: Number(game.turn?.count || 0) };
        else delete m.pointMultipliers[card.id];
        m.typeOverrides = Object.assign({}, m.typeOverrides, { [card.id]: {
          copySN: mastersEffectiveSN(target, td), copiedName: targetOverride.copiedName || mastersCardName(td), copiedEffect: td.effect || "",
          monsterTyping: targetOverride.monsterTyping || mastersCurrentTyping(target, td), type: mastersEffectsDisabled(target) ? "Efeito desativado" : (targetOverride.type || td.monsterTyping),
          cardType: targetOverride.cardType || mastersCardType(td), level: targetOverride.level ?? mastersLevel(td), points,
          untilTurn: Number(game.turn?.count || 0)
        } });
      }
      if (!s.copyUsed.includes(link.cardId)) s.copyUsed.push(link.cardId);
      break;
    }
    case "SN-QJAVQ98":
    case "SN-8RDHRZ7": { // O Necromante
      const target = own("Discard")[0];
      if (target && card) {
        const targetData = mastersCardData(target);
        const previous = m.typeOverrides[target.id] || {};
        m.typeOverrides = Object.assign({}, m.typeOverrides, { [target.id]: Object.assign({}, previous, { type: "Efeito desativado", monsterTyping: previous.monsterTyping || mastersCurrentTyping(target, targetData), untilTurn: null }) });
        await mastersSpecialSummon(target, MONSTERS);
        m.pointMultipliers = Object.assign({}, m.pointMultipliers, {
          [card.id]: { value: 0.5, untilTurn: null },
          [target.id]: { value: 0.5, untilTurn: null }
        });
      }
      break;
    }
    case "SN-LTQDEFE": { // Revoada dos Reanimados
      const target = own("Discard")[0]; if (!target) break;
      const level = mastersLevel(mastersCardData(target));
      if (level >= 5) await functions.moveCards(own("Hand"), DISCARD);
      await mastersSpecialSummon(target, MONSTERS);
      const revived = mastersFindCard(target.id, [MONSTERS]);
      if (revived) await functions.updateCards([revived], { isTapped: true });
      if (!s.cannotAttackUntil) s.cannotAttackUntil = {};
      s.cannotAttackUntil[target.id] = Number(game.turn?.count || 0) + 1;
      break;
    }
    case "SN-9TMDTFW": { // Nocturnus
      const sacrifice = (own("Monsters")[0] || own("Hand")[0]);
      if (!sacrifice || s.hp < 800) return mastersLog("Nocturnus exige outro monstro/carta da mão e 800 PV.");
      await functions.moveCard(sacrifice, DISCARD);
      await mastersSetLife(s.hp - 800);
      mastersDamageOpponent(800, "Nocturnus"); mastersMarkUsed(link.cardId); break;
    }
    case "SN-Q2NEAXU": { // Solaris
      const monsters = own("Monsters"); const hand = own("Hand");
      if (monsters.length !== 2 || hand.length !== 2) return mastersLog("Solaris exige dois monstros e duas cartas da mão.");
      await functions.moveCards(monsters, DISCARD); await functions.moveCards(hand, DISCARD);
      mastersDamageOpponent(800, "Solaris"); mastersMarkUsed(link.cardId); break;
    }
    case "SN-RBEJNN3": { // Artykhos
      const sacrifice = own("Monsters")[0]; if (!sacrifice || !oppId) return mastersLog("Artykhos exige um monstro para sacrificar.");
      await functions.moveCard(sacrifice, DISCARD); m.negateNextAction = Object.assign({}, m.negateNextAction, { [oppId]: true }); mastersMarkUsed(link.cardId); break;
    }
    case "SN-RHCUPNJ": { // Tributo pelo Futuro
      const discard = own("Hand")[0]; if (discard) await functions.moveCard(discard, DISCARD);
      s.extraAction = params.chosenAction; s.blockedActionNextTurn = params.chosenAction; mastersMarkUsed(link.cardId); break;
    }
    case "SN-QDGQASM":
      s.extraAction = params.chosenAction; s.blockedActionNextTurn = params.chosenAction; mastersMarkUsed(link.cardId); break;
    case "SN-6EF92ML": { // Zynvora
      const deck = cards?.[DECK] || [];
      if (deck.length < 2) return mastersLog("Zynvora exige duas cartas no Deck para banir.");
      await functions.moveCards(deck.slice(-2), REMOVE);
      if (!s.zynvoraActiveIds.includes(link.cardId)) s.zynvoraActiveIds.push(link.cardId);
      break;
    }
    case "SN-X29JLWW": { // Sentinela de Combate
      const enemy = targetOpp && oppId ? opp.field.find(x => x.runtimeId === targetOpp) : null;
      if (!enemy) return mastersLog("Sentinela de Combate exige um monstro adversário.");
      const request = mastersQueueRequest("destroy_card", oppId, { targetRuntimeId: targetOpp, description: "Destruir " + enemy.name + " para resolver Sentinela de Combate" });
      s.pendingSentinelaRequestId = request.id;
      break;
    }
    case "SN-7AVPNBK": {
      const modules = ["Módulo de Conexão A", "Módulo de Conexão B"].map(name => [...(cards?.[HAND] || []), ...(cards?.[MONSTERS] || [])].find(c => mastersCardName(mastersCardData(c)) === name));
      if (modules.some(c => !c)) return mastersLog("Conexão Cibernética exige Módulo de Conexão A e B, ausentes do arquivo de cartas atual.");
      const alpha = [...(cards?.[HAND] || []), ...(cards?.[DECK] || [])].find(c => mastersSN(mastersCardData(c)) === "SN-P6P6RY4");
      if (!alpha) return mastersLog("Alpha Dominion Zero não está na mão ou no Deck para ser invocado.");
      await functions.moveCards(modules, DISCARD);
      await mastersSpecialSummon(alpha, MONSTERS);
      break;
    }
    case "SN-TS8F5MY": // Feitiço de Cancelamento
    case "SN-4H7X8MC": { // Protocolo Antivírus
      const previous = m.chain[m.chain.length - 1];
      if (!previous || previous.playerId === game.playerId) return mastersLog("Não há efeito adversário para anular.");
      if (link.sn === "SN-4H7X8MC") {
        const ownMachineIds = (cards?.[MONSTERS] || []).filter(c => mastersIsMachine(mastersCardData(c))).map(c => c.id);
        const targeted = [...(previous.params?.selectedByZone?.Opponent || [])];
        if (!ownMachineIds.some(id => targeted.includes(id))) return mastersLog("Protocolo Antivírus só pode anular um efeito que tenha escolhido um monstro Máquina seu como alvo.");
      }
      m.chain.pop();
      m.chain = m.chain.slice();
      if (link.sn === "SN-4H7X8MC" || ["Magia", "Armadilha"].includes(previous.type)) {
        mastersQueueRequest("negate_card", previous.playerId, { targetRuntimeId: previous.cardId, description: link.sn === "SN-4H7X8MC" ? "Enviar ao Cemitério a carta cujo efeito foi anulado pelo Protocolo Antivírus" : "Enviar ao Cemitério a carta cuja ação foi anulada" });
      }
      break;
    }
    case "SN-5D2M9HB": { // Choque Cibernético
      const battle = m.battlePending;
      if (!battle || battle.defenderOwner !== game.playerId || !battle.defenderIsMachine) return mastersLog("Choque Cibernético exige um monstro Máquina seu como alvo de ataque.");
      battle.cancelled = true;
      m.battlePending = Object.assign({}, battle);
      mastersQueueRequest("tap_card", battle.attackerOwner, { targetRuntimeId: battle.attackerId, description: "Colocar o monstro atacante em Defesa por Choque Cibernético" });
      break;
    }
    case "SN-KMPLAW2": { // Barragem de Emergência
      const battle = m.battlePending;
      if (!battle || battle.defenderOwner !== game.playerId || !battle.defenderIsMachine || battle.defenderPosition !== "ATK") return mastersLog("Barragem exige uma Máquina em Ataque que seja alvo de ataque.");
      const defender = mastersFindCard(battle.defenderId, [MONSTERS]);
      if (defender) await functions.updateCards([defender], { isTapped: true });
      mastersSetPointMod(battle.defenderId, 300, Number(game.turn?.count || 0));
      battle.defenderPosition = "DEF"; battle.defenderPoints += 300;
      m.battlePending = Object.assign({}, battle);
      break;
    }
    case "SN-LK869YZ": { // Ataque Inesperado
      const battle = m.lastBattle;
      if (!battle || !battle.destroyedAny) return mastersLog("Ataque Inesperado só pode ser ativada após uma destruição em combate.");
      const damage = Math.floor(Math.abs(Number(battle.attackerPoints || 0) - Number(battle.defenderPoints || 0)) / 2);
      mastersDamageOpponent(damage, "Ataque Inesperado"); break;
    }
    case "SN-2ZCZSKS": { // Guerreiro Corajoso
      const oppRecord = mastersOpponentRecord();
      if (!oppId || oppRecord?.phase !== "Batalha") return mastersLog("Guerreiro Corajoso só pode ativar durante a Fase de Batalha do oponente.");
      m.forcedAttack = Object.assign({}, m.forcedAttack, { [oppId]: link.cardId }); mastersMarkUsed(link.cardId); break;
    }
    case "SN-EBGZ45Q": { // Vulkharyon
      const hand = own("Hand"); if (hand.length !== 2) return mastersLog("Vulkharyon exige descartar duas cartas.");
      await functions.moveCards(hand, DISCARD);
      if (m.lastBattle) mastersDamageOpponent(Math.abs(m.lastBattle.attackerPoints - m.lastBattle.defenderPoints), "Vulkharyon");
      break;
    }
    case "SN-EG3WF84": { // Throveor
      const sacrifice = own("Monsters")[0];
      const enemy = targetOpp && oppId ? opp.field.find(x => x.runtimeId === targetOpp) : null;
      if (!sacrifice || !enemy) return mastersLog("Throveor exige sacrificar um monstro e escolher outro monstro inimigo.");
      const damage = Math.abs(mastersCurrentPoints(card, mastersCardData(card)) - Number(enemy.points || 0));
      await functions.moveCard(sacrifice, DISCARD);
      mastersDamageOpponent(damage, "Throveor");
      break;
    }
    case "SN-D2NGCMM":
      mastersLog("Retaliação Imediata não possui instrução mecânica definida no texto da carta."); break;
    default:
      mastersLog("O efeito " + link.name + " não possui uma resolução automática segura definida.");
  }
}

async function mastersHandleDiscardEntry(transitionCards) {
  const s = mastersState();
  const transitions = transitionCards || [];
  const leavingApprentices = transitions.filter(c => c.position?.section === MONSTERS && mastersEffectiveSN(c, mastersCardData(c)) === "SN-4TNK9CP" && !mastersEffectsDisabled(c)).length;
  const activeApprentices = (cards?.[MONSTERS] || []).filter(c => mastersEffectiveSN(c, mastersCardData(c)) === "SN-4TNK9CP" && !mastersEffectsDisabled(c)).length + leavingApprentices;
  for (const oldCard of transitions) {
    const source = oldCard.position?.section;
    const data = mastersCardData(oldCard);
    const sn = mastersEffectiveSN(oldCard, data);
    if (source === SUPPORT && mastersMatch().equipment[oldCard.id]) {
      const equipment = Object.assign({}, mastersMatch().equipment);
      delete equipment[oldCard.id];
      mastersMatch().equipment = equipment;
    }
    if (source === MONSTERS && mastersIsMonster(data)) {
      if (activeApprentices) await mastersAdjustLife(200 * activeApprentices, "Aprendiz do Último Selo");
    }
    const wasDestroyed = s.pendingDestructionIds.includes(oldCard.id);
    if (wasDestroyed) s.pendingDestructionIds = s.pendingDestructionIds.filter(id => id !== oldCard.id);
    if (source === MONSTERS && !mastersEffectsDisabled(oldCard) && wasDestroyed && sn === "SN-CQPAKZP") {
      const moduleCard = (cards?.[HAND] || []).find(c => mastersSN(mastersCardData(c)) === "SN-UR5ULQQ") || (cards?.[DECK] || []).find(c => mastersSN(mastersCardData(c)) === "SN-UR5ULQQ");
      if (moduleCard) await mastersSpecialSummon(moduleCard, MONSTERS);
    }
    if (source === MONSTERS && !mastersEffectsDisabled(oldCard) && wasDestroyed && sn === "SN-JWJS4WX") mastersStartEffectSelection(oldCard.id, "SN-JWJS4WX", "Cão Selvagem de Âmbar");
    if (!mastersEffectsDisabled(oldCard) && sn === "SN-RCMJ4CQ") mastersStartEffectSelection(oldCard.id, "SN-RCMJ4CQ", "Drone de Busca");
    if (source === MONSTERS && sn === "SN-6EF92ML") s.zynvoraActiveIds = s.zynvoraActiveIds.filter(id => id !== oldCard.id);
    const forcedAttack = Object.assign({}, mastersMatch().forcedAttack || {});
    let forcedChanged = false;
    for (const [ownerId, forcedId] of Object.entries(forcedAttack)) if (forcedId === oldCard.id) { delete forcedAttack[ownerId]; forcedChanged = true; }
    if (forcedChanged) mastersMatch().forcedAttack = forcedAttack;
    if (source === MONSTERS) {
      const combatDestroyed = mastersMatch().combatDestroyed;
      if (Object.prototype.hasOwnProperty.call(combatDestroyed, oldCard.id)) {
        const attackerPoints = Number(combatDestroyed[oldCard.id] || 0);
        if (wasDestroyed && sn === "SN-2ZCZSKS" && !mastersEffectsDisabled(oldCard)) mastersDamageOpponent(Math.floor(attackerPoints / 4), "Guerreiro Corajoso");
        const nextCombatDestroyed = Object.assign({}, combatDestroyed);
        delete nextCombatDestroyed[oldCard.id];
        mastersMatch().combatDestroyed = nextCombatDestroyed;
      }
    }
  }
  await mastersRefreshBoard();
}


async function mastersTogglePosition(runtimeId) {
  const s = mastersState();
  if (mastersIsDefeated()) return mastersLog("Você não pode alterar posições após perder por pontos de vida.");
  if (!game.turn?.isMyTurn) return mastersLog("A posição só pode ser alterada no seu turno.");
  if (mastersMatch().disabledCards[runtimeId]) return mastersLog("Esta carta não pode alterar sua posição.");
  if (s.positionChanged.includes(runtimeId)) return mastersLog("Esta criatura já mudou de posição neste turno.");
  const card = mastersFindCard(runtimeId, [MONSTERS]);
  if (!card) return mastersLog("Criatura não encontrada no seu campo.");
  if (mastersConsumeNegateNextAction(game.playerId)) return mastersLog("A mudança de posição foi anulada por um efeito ativo.");
  const nextTapped = !card.isTapped;
  await functions.updateCards([card], { isTapped: nextTapped });
  s.positionChanged.push(runtimeId);
  await mastersRefreshBoard();
  mastersLog(mastersCardName(mastersCardData(card)) + " mudou para " + (nextTapped ? "Defesa" : "Ataque") + ".");
}

function mastersChooseAttacker(runtimeId) {
  const s = mastersState();
  if (!game.turn?.isMyTurn) return mastersLog("Ataques só podem ser declarados no seu turno.");
  if (s.phase !== "Batalha") return mastersLog("Ataques só podem ser declarados na Fase de Batalha.");
  if (s.pendingAttackId) return mastersLog("Resolva o ataque atual antes de declarar outro.");
  if (Number(game.turn?.count || 0) <= 1) return mastersLog("Não é permitido atacar no primeiro turno da partida.");
  const attacker = mastersFindCard(runtimeId, [MONSTERS]);
  if (!attacker) return mastersLog("Atacante não encontrado no seu campo.");
  if (mastersMatch().disabledCards[runtimeId]) return mastersLog("Esta carta não pode realizar ações.");
  if (attacker.isTapped) return mastersLog("Uma criatura em Defesa não pode atacar.");
  if (s.cannotAttackUntil && Number(game.turn?.count || 0) < Number(s.cannotAttackUntil[runtimeId] || 0)) return mastersLog("Esta criatura ainda não pode atacar.");
  const data = mastersCardData(attacker);
  const effectiveSN = mastersEffectiveSN(attacker, data);
  const used = s.attackUsed.filter(id => id === runtimeId).length;
  const maxAttacks = !mastersEffectsDisabled(attacker) && (effectiveSN === "SN-P6P6RY4" || effectiveSN === "SN-JE7NXS7") ? 2 : 1;
  if (used >= maxAttacks && s.extraAction !== "attack") return mastersLog("Esta criatura já utilizou todos os ataques disponíveis neste turno.");
  if (s.blockedActionThisTurn === "attack") { s.blockedActionThisTurn = ""; if (s.extraAction === "attack") s.extraAction = ""; return mastersLog("Seu próximo ataque foi anulado por um efeito ativo."); }
  if (s.extraAction === "attack") s.extraAction = "";
  if (mastersConsumeNegateNextAction(game.playerId)) return mastersLog("Seu ataque foi anulado por um efeito ativo.");
  s.pendingDirectQuarter = !mastersEffectsDisabled(attacker) && effectiveSN === "SN-JE7NXS7" && used >= 1;
  s.pendingAttackId = runtimeId;
  s.pendingAttackerName = mastersMatch().typeOverrides[runtimeId]?.copiedName || mastersCardName(data);
  mastersLog("Atacante selecionado: " + s.pendingAttackerName + ". Selecione um monstro adversário ou ataque diretamente se o campo estiver vazio.");
}
async function mastersResolveDirectAttack() {
  const s = mastersState();
  const m = mastersMatch();
  if (!game.turn?.isMyTurn || s.phase !== "Batalha") return mastersLog("Ataques diretos só podem ser resolvidos na sua Fase de Batalha.");
  if (!s.pendingAttackId) return mastersLog("Selecione primeiro o atacante.");
  if (m.forcedAttack[game.playerId] && (s.opponentMonsters || []).length) return mastersLog("Guerreiro Corajoso obriga você a atacar o monstro designado.");
  if ((s.opponentMonsters || []).length && !s.pendingDirectQuarter) return mastersLog("Não é possível atacar diretamente enquanto o oponente controlar monstros.");
  const attacker = mastersFindCard(s.pendingAttackId, [MONSTERS]);
  if (!attacker) return mastersLog("Atacante não encontrado.");
  const data = mastersCardData(attacker);
  const damage = s.pendingDirectQuarter ? Math.floor(mastersCurrentPoints(attacker, data) / 4) : mastersCurrentPoints(attacker, data);
  mastersDamageOpponent(damage, "Ataque direto de " + mastersCardName(data));
  if (damage > 0 && mastersOpponentId() && !mastersEffectsDisabled(attacker) && mastersEffectiveSN(attacker, data) === "SN-6EF92ML" && !s.zynvoraActiveIds.includes(attacker.id)) {
    const topTwo = (cards?.[DECK] || []).slice(-2);
    if (topTwo.length === 2) {
      await functions.moveCards(topTwo, REMOVE);
      s.zynvoraActiveIds.push(attacker.id);
      mastersLog("Zynvora ativou seu efeito: o oponente perderá 200 PV no início de cada um dos seus turnos.");
    } else mastersLog("Zynvora causou dano, mas não havia duas cartas no Deck para banir e ativar o efeito contínuo.");
  }
  s.attackUsed.push(attacker.id);
  if (m.forcedAttack[game.playerId]) { const next = Object.assign({}, m.forcedAttack); delete next[game.playerId]; m.forcedAttack = next; }
  s.pendingAttackId = ""; s.pendingAttackerName = ""; s.pendingDirectQuarter = false;
  m.lastBattle = { attackerId: attacker.id, attackerOwner: game.playerId, attackerPoints: damage, defenderPoints: 0, destroyedAny: false, turnCount: Number(game.turn?.count || 0) };
}
function mastersChooseDefender(runtimeId) {
  const s = mastersState();
  const m = mastersMatch();
  if (!s.pendingAttackId) return mastersLog("Selecione primeiro o atacante.");
  if (s.pendingDirectQuarter) return mastersLog("O segundo ataque de Ruptura U-215 é direto; use o botão Ataque direto.");
  const attacker = mastersFindCard(s.pendingAttackId, [MONSTERS]);
  const defender = (s.opponentMonsters || []).find(c => c.runtimeId === runtimeId);
  const oppId = mastersOpponentId();
  if (!attacker || !defender || !oppId) return mastersLog("Atacante ou defensor não encontrado.");
  if (m.forcedAttack[game.playerId] && m.forcedAttack[game.playerId] !== runtimeId) return mastersLog("Guerreiro Corajoso obrigou este ataque a ser direcionado a ele.");
  const aData = mastersCardData(attacker);
  m.battlePending = {
    attackerId: attacker.id, attackerOwner: game.playerId, attackerName: mastersCardName(aData),
    attackerPoints: mastersCurrentPoints(attacker, aData), attackerSN: mastersEffectiveSN(attacker, aData),
    defenderId: defender.runtimeId, defenderOwner: oppId, defenderName: defender.name,
    defenderPoints: Number(defender.points || 0), defenderSN: defender.sn,
    defenderPosition: defender.isTapped ? "DEF" : "ATK",
    defenderIsMachine: String(defender.monsterTyping || "").includes("Máquina"),
    status: "defender_response", cancelled: false, turnCount: Number(game.turn?.count || 0)
  };
  mastersLog("Ataque declarado contra " + defender.name + ". O defensor pode responder antes da resolução.");
}
function mastersPassBattleResponse() {
  const m = mastersMatch();
  const battle = m.battlePending;
  if (!battle || battle.defenderOwner !== game.playerId || battle.status !== "defender_response") return mastersLog("Não há janela de resposta para você.");
  if (m.chain.length) return mastersLog("Resolva todos os elos da cadeia antes de encerrar a janela de resposta.");
  m.battlePending = Object.assign({}, battle, { status: "attacker_resolution" });
  mastersLog("Janela de resposta encerrada. O atacante pode resolver o combate.");
}
async function mastersResolvePendingBattle() {
  const s = mastersState();
  const m = mastersMatch();
  if (!game.turn?.isMyTurn || s.phase !== "Batalha") return mastersLog("O combate só pode ser resolvido na Fase de Batalha do atacante.");
  const b = m.battlePending;
  if (!b || b.attackerOwner !== game.playerId || b.status !== "attacker_resolution") return mastersLog("Aguardando o defensor encerrar a janela de resposta.");
  if (m.chain.length) return mastersLog("Resolva todos os elos da cadeia antes de calcular o combate.");
  const attacker = mastersFindCard(b.attackerId, [MONSTERS]);
  if (!attacker) { m.battlePending = null; s.pendingAttackId = ""; s.pendingAttackerName = ""; s.pendingDirectQuarter = false; return mastersLog("O atacante não está mais no campo."); }
  if (b.cancelled) {
    s.attackUsed.push(attacker.id); s.pendingAttackId = ""; s.pendingAttackerName = ""; s.pendingDirectQuarter = false; m.battlePending = null;
    if (m.forcedAttack[game.playerId]) { const next = Object.assign({}, m.forcedAttack); delete next[game.playerId]; m.forcedAttack = next; }
    mastersLog("Ataque negado por efeito de Armadilha."); return;
  }
  const aData = mastersCardData(attacker);
  const defenderNow = mastersOpponentRecord()?.field?.find(c => c.runtimeId === b.defenderId);
  if (!defenderNow) { m.battlePending = null; s.pendingAttackId = ""; s.pendingAttackerName = ""; s.pendingDirectQuarter = false; return mastersLog("O defensor saiu do campo antes da resolução. Se ainda não houver monstros adversários, declare o ataque direto."); }
  const defenderSN = defenderNow.sn || b.defenderSN;
  const defenderPosition = defenderNow.isTapped ? "DEF" : "ATK";
  if (defenderSN === "SN-CSFH5NU" && !defenderNow.effectsDisabled) mastersSetPointMod(attacker.id, -200, Number(game.turn?.count || 0));
  const attackPoints = mastersCurrentPoints(attacker, aData);
  const defenderPoints = Number(defenderNow.points ?? b.defenderPoints ?? 0);
  const isAtk = defenderPosition === "ATK";
  const diff = Math.abs(attackPoints - defenderPoints);
  let destroyedAny = false;
  let defenderDestroyed = false;
  let defenderDestroyRequest = null;
  if (isAtk && attackPoints > defenderPoints || !isAtk && attackPoints > defenderPoints) {
    defenderDestroyed = true;
    defenderDestroyRequest = mastersQueueRequest("destroy_card", b.defenderOwner, { targetRuntimeId: b.defenderId, reason: "combat", combatAttackerPoints: attackPoints, description: "Enviar " + (defenderNow.name || b.defenderName) + " ao Cemitério após perder o combate" });
    destroyedAny = true;
    if (isAtk) mastersDamageOpponent(diff, "Dano de combate");
  } else if (isAtk && attackPoints < defenderPoints) {
    m.combatDestroyed = Object.assign({}, m.combatDestroyed, { [attacker.id]: attackPoints });
    await mastersMoveToGrave(attacker, true);
    await mastersDamageOwnLife(diff);
    destroyedAny = true;
  } else if (isAtk && attackPoints === defenderPoints) {
    m.combatDestroyed = Object.assign({}, m.combatDestroyed, { [attacker.id]: attackPoints });
    await mastersMoveToGrave(attacker, true);
    defenderDestroyRequest = mastersQueueRequest("destroy_card", b.defenderOwner, { targetRuntimeId: b.defenderId, reason: "combat", combatAttackerPoints: attackPoints, description: "Enviar " + (defenderNow.name || b.defenderName) + " ao Cemitério por empate" });
    destroyedAny = true;
  } else if (!isAtk && attackPoints < defenderPoints) {
    m.combatDestroyed = Object.assign({}, m.combatDestroyed, { [attacker.id]: attackPoints });
    await mastersMoveToGrave(attacker, true);
    destroyedAny = true;
  }
  s.attackUsed.push(attacker.id);
  if (m.forcedAttack[game.playerId]) { const next = Object.assign({}, m.forcedAttack); delete next[game.playerId]; m.forcedAttack = next; }
  s.pendingAttackId = ""; s.pendingAttackerName = ""; s.pendingDirectQuarter = false;
  m.lastBattle = {
    attackerId: b.attackerId, attackerOwner: b.attackerOwner, attackerPoints: attackPoints,
    defenderId: b.defenderId, defenderOwner: b.defenderOwner, defenderPoints,
    defenderPosition, destroyedAny, defenderDestroyed, turnCount: Number(game.turn?.count || 0)
  };
  m.battlePending = null;
  if (defenderDestroyed && !mastersEffectsDisabled(attacker) && mastersEffectiveSN(attacker, aData) === "SN-EG3WF84" && (mastersOpponentRecord()?.field || []).length > 1 && defenderDestroyRequest) {
    s.pendingThroveorRequestId = defenderDestroyRequest.id;
    s.pendingThroveorSourceId = attacker.id;
  }
  await mastersRefreshBoard();
  await mastersCheckPendingResolutions();
  mastersLog("Combate resolvido. Diferença de pontos: " + diff + ".");
  if (defenderDestroyed && !mastersEffectsDisabled(attacker) && mastersEffectiveSN(attacker, aData) === "SN-EBGZ45Q" && defenderPosition === "DEF") {
    mastersStartEffectSelection(attacker.id, "SN-EBGZ45Q", "Vulkharyon — efeito após destruir monstro em Defesa");
  }
}

async function mastersRecoverFromGrave(runtimeId) {
  const card = mastersFindCard(runtimeId, [DISCARD]);
  if (!card) return mastersLog("Carta não encontrada no Cemitério.");
  await functions.moveCard(card, HAND);
  await mastersRefreshBoard();
  mastersLog(mastersCardName(mastersCardData(card)) + " foi recuperada para a mão.");
}



async function mastersCleanupEquipment() {
  const m = mastersMatch();
  const fieldIds = new Set(Object.values(m.players).flatMap(player => (player.field || []).map(c => c.runtimeId)));
  const nextEquipment = Object.assign({}, m.equipment);
  let changed = false;
  for (const [equipmentId, equipment] of Object.entries(m.equipment)) {
    if (fieldIds.has(equipment.targetId) || equipment.ownerId !== game.playerId) continue;
    const card = mastersFindCard(equipmentId, [SUPPORT]);
    if (card) await functions.moveCard(card, DISCARD);
    delete nextEquipment[equipmentId];
    changed = true;
  }
  if (changed) m.equipment = nextEquipment;
}

async function mastersCheckPendingResolutions() {
  const s = mastersState();
  const automaticTypes = new Set(["destroy_card", "discard_card", "negate_card", "transfer_card", "tap_card", "merlin_mode1", "confusion"]);
  const pending = mastersMatch().requests.filter(r => r.targetPlayerId === game.playerId && r.status === "pending" && automaticTypes.has(r.type));
  for (const request of pending) await mastersProcessRequest(request.id);
  if (s.pendingThroveorRequestId) {
    const request = mastersMatch().requests.find(r => r.id === s.pendingThroveorRequestId);
    if (!request || ["resolved", "failed"].includes(request.status)) {
      const sourceId = s.pendingThroveorSourceId;
      const resolved = request?.status === "resolved";
      s.pendingThroveorRequestId = ""; s.pendingThroveorSourceId = "";
      if (resolved && (mastersOpponentRecord()?.field || []).length) mastersStartEffectSelection(sourceId, "SN-EG3WF84", "Throveor — escolha um monstro seu para sacrificar e outro inimigo para comparar");
      else mastersLog("Throveor: a destruição necessária não foi concluída ou não restaram alvos.");
    }
  }
  if (s.pendingVulkharyonRequestId) {
    const request = mastersMatch().requests.find(r => r.id === s.pendingVulkharyonRequestId);
    if (!request || ["resolved", "failed"].includes(request.status)) {
      const sourceId = s.pendingVulkharyonSourceId;
      const resolved = request?.status === "resolved";
      s.pendingVulkharyonRequestId = ""; s.pendingVulkharyonSourceId = "";
      if (resolved && mastersFindCard(sourceId, [MONSTERS]) && (cards?.[HAND] || []).length >= 2) mastersStartEffectSelection(sourceId, "SN-EBGZ45Q", "Vulkharyon — descarte duas cartas para causar dano de diferença");
      else if (resolved) mastersLog("Vulkharyon: efeito opcional indisponível, pois não há duas cartas na mão ou a criatura saiu do campo.");
    }
  }
  if (!s.pendingSentinelaRequestId) { mastersNextEffectTrigger(); return; }
  const request = mastersMatch().requests.find(r => r.id === s.pendingSentinelaRequestId);
  if (!request || request.status === "failed") { s.pendingSentinelaRequestId = ""; mastersLog("Sentinela de Combate: a destruição não foi concluída."); mastersNextEffectTrigger(); return; }
  if (request.status !== "resolved") return;
  s.pendingSentinelaRequestId = "";
  const top = (cards?.[DECK] || []).slice(-1)[0];
  if (!top) { mastersLog("Sentinela de Combate: o Deck está vazio para a compra."); mastersNextEffectTrigger(); return; }
  await functions.moveCard(top, HAND);
  const drawn = mastersFindCard(top.id, [HAND]);
  if (drawn && mastersIsMonster(mastersCardData(drawn))) {
    await functions.moveCard(drawn, REMOVE);
    mastersDamageOpponent(120, "Sentinela de Combate");
  } else if (drawn) {
    await functions.moveCard(drawn, DECK);
    await functions.shuffleSection(DECK);
  }
  await mastersRefreshBoard();
  mastersNextEffectTrigger();
}

async function mastersHandleSharedRequests() {
  await mastersSyncSharedLife();
  await mastersRefreshBoard();
}


// Atualização final do estado local após eventos de cartas e solicitações.
async function mastersOnCardsUpdate() { await mastersRefreshBoard(); }
