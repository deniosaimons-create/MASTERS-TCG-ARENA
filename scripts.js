/* Masters TCG — motor de regras para TCG Arena.
 * Usa apenas eventos e funções documentados pela TCG Arena.
 * A plataforma executa scripts no contexto de cada jogador e só permite
 * movimentar as cartas do próprio jogador.
 */

const MASTERS = "MastersControl";
const MONSTERS = "Monsters";
const HAND = "Hand";
const DISCARD = "Discard";
const REMOVE = "Remove";

function mastersState() {
  if (!game.data[MASTERS]) game.data[MASTERS] = {};
  const s = game.data[MASTERS];
  const defaults = {
    hp: 8000, phase: "Inicial", normalSummonUsed: false, turnNumber: 0,
    pendingSummonId: "", pendingSummonName: "", pendingSummonLevel: 0,
    requiredTributes: 0, selectedTributes: [], authorizedSummons: [],
    handMonsters: [], fieldMonsters: [], effectCards: [], graveCards: [],
    attackUsed: [], positionChanged: [], modifiedPoints: {}, usedEffects: [],
    tributesThisGame: 0, targetPoints: 0, targetPosition: "ATK",
    testOpponentHp: 8000, testOpponentMonsters: 0,
    lastNotice: "Selecione um monstro da mão para iniciar uma invocação."
  };
  for (const [k,v] of Object.entries(defaults)) if (s[k] === undefined) s[k] = v;
  return s;
}

function mastersLog(message) {
  mastersState().lastNotice = message;
  functions.chatLog("Masters TCG: " + message);
}

function mastersCardData(card) {
  try { return functions.getCardData(card) || {}; } catch (_) { return {}; }
}

function mastersCardName(data) {
  return data.name || data.face?.front?.name || "Carta sem nome";
}

function mastersCardType(data) {
  return data.type || data.face?.front?.type || "";
}

function mastersSN(data) {
  return data.sn || data.id || "";
}

function mastersFindCard(runtimeId, sections) {
  for (const section of (sections || [HAND, MONSTERS, DISCARD, REMOVE, "SupportZone", "TrapSet", "FieldZone"])) {
    for (const card of (cards?.[section] || [])) if (card.id === runtimeId) return card;
  }
  return null;
}

function mastersTributeCount(data) {
  const sn = mastersSN(data);
  const name = mastersCardName(data);
  // Efeito específico escrito na própria carta prevalece sobre a tabela geral.
  if (sn === "SN-BYHQPJJ" || sn === "SN-Q5WUDC8" || name === "Força Delta" || name === "Força Gamma") return 1;
  if (sn === "SN-P6P6RY4" || name === "Alpha Dominion Zero") return -1; // somente invocação por efeito
  const level = Number(data.level || 0);
  if (level >= 1 && level <= 4) return 0;
  if (level >= 5 && level <= 7) return 1;
  if (level >= 8 && level <= 10) return 2;
  if (level > 10) return 2;
  return 0;
}

function mastersBuildOption(card, zone) {
  const data = mastersCardData(card);
  const type = mastersCardType(data);
  const points = Number(data.points || 0) + Number(mastersState().modifiedPoints[card.id] || 0);
  return {
    runtimeId: card.id,
    name: mastersCardName(data),
    sn: mastersSN(data),
    type,
    level: Number(data.level || 0),
    points,
    tributes: mastersTributeCount(data),
    zone,
    effect: data.effect || ""
  };
}

async function mastersRefreshBoard() {
  const s = mastersState();
  s.handMonsters = (cards?.[HAND] || [])
    .map(c => mastersBuildOption(c, HAND))
    .filter(c => c.type === "Monstro Normal" || c.type === "Monstro Efeito");
  s.fieldMonsters = (cards?.[MONSTERS] || []).map(c => mastersBuildOption(c, MONSTERS));
  s.effectCards = [...(cards?.[MONSTERS] || []), ...(cards?.SupportZone || []), ...(cards?.TrapSet || [])]
    .map(c => mastersBuildOption(c, c.position?.section || ""))
    .filter(c => c.effect);
  s.graveCards = (cards?.[DISCARD] || []).map(c => mastersBuildOption(c, DISCARD));
}

async function mastersInitialize() {
  const s = mastersState();
  if (!s.initialized) {
    s.hp = 8000;
    s.phase = "Inicial";
    s.normalSummonUsed = false;
    s.turnNumber = game.turn?.isMyTurn ? 1 : 0;
    s.initialized = true;
    await functions.changeCounterValue(0, 8000);
    mastersLog("Partida inicializada com 8.000 PV.");
  }
  await mastersRefreshBoard();
}

async function mastersSetLife(value) {
  const s = mastersState();
  const n = Math.max(0, Math.floor(Number(value) || 0));
  s.hp = n;
  await functions.changeCounterValue(0, n);
  if (n === 0) mastersLog("Seus pontos de vida chegaram a zero. Você perdeu a partida.");
}

async function mastersAdjustLife(delta) {
  await mastersSetLife(mastersState().hp + Number(delta || 0));
}

function mastersSetTestOpponentHp(value) {
  mastersState().testOpponentHp = Math.max(0, Math.floor(Number(value) || 0));
}
function mastersSetTestOpponentMonsters(value) {
  mastersState().testOpponentMonsters = Math.max(0, Math.floor(Number(value) || 0));
}
function mastersSetTargetPoints(value) {
  mastersState().targetPoints = Math.max(0, Math.floor(Number(value) || 0));
}
function mastersSetTargetPosition(value) {
  if (value === "ATK" || value === "DEF") mastersState().targetPosition = value;
}

function mastersSetPhase(phase) {
  const s = mastersState();
  const allowed = ["Inicial", "Batalha", "Final"];
  if (!allowed.includes(phase)) return;
  if (!game.turn?.isMyTurn) return mastersLog("Não é seu turno.");
  const order = { Inicial: 1, Batalha: 2, Final: 3 };
  if (order[phase] < order[s.phase]) return mastersLog("Não é possível retornar a uma fase anterior neste turno.");
  s.phase = phase;
  mastersLog("Fase alterada para " + phase + ".");
}

async function mastersHandleNewTurn() {
  const s = mastersState();
  if (game.turn?.isMyTurn) {
    s.turnNumber = Number(s.turnNumber || 0) + 1;
    s.phase = "Inicial";
    s.normalSummonUsed = false;
    s.attackUsed = [];
    s.positionChanged = [];
    s.usedEffects = [];
    s.selectedTributes = [];
    s.pendingSummonId = "";
    s.pendingSummonName = "";
    // Desvira as criaturas no começo do turno. A troca de posição durante o
    // turno fica limitada a uma vez por criatura pelo controle abaixo.
    const field = cards?.[MONSTERS] || [];
    const tapped = field.filter(c => c.isTapped);
    if (tapped.length) await functions.updateCards(tapped, { isTapped: false });
    mastersLog("Seu turno começou. Fase Inicial; Invocação Normal e ataques reiniciados.");
  }
  await mastersRefreshBoard();
}

function mastersSelectSummon(runtimeId) {
  const s = mastersState();
  const card = mastersFindCard(runtimeId, [HAND]);
  if (!card) return mastersLog("A criatura selecionada não está mais na mão.");
  const data = mastersCardData(card);
  const type = mastersCardType(data);
  if (type !== "Monstro Normal" && type !== "Monstro Efeito") return mastersLog("Somente monstros podem ser invocados por esta ação.");
  const tributeCount = mastersTributeCount(data);
  if (tributeCount < 0) return mastersLog("Esta carta só pode ser invocada pelo efeito indicado em sua própria carta.");
  s.pendingSummonId = runtimeId;
  s.pendingSummonName = mastersCardName(data);
  s.pendingSummonLevel = Number(data.level || 0);
  s.requiredTributes = tributeCount;
  s.selectedTributes = [];
  mastersLog("Selecionado: " + s.pendingSummonName + ". São necessários " + tributeCount + " tributo(s).");
}

function mastersToggleTribute(runtimeId) {
  const s = mastersState();
  if (!s.pendingSummonId) return mastersLog("Selecione primeiro o monstro que deseja invocar.");
  const card = mastersFindCard(runtimeId, [MONSTERS]);
  if (!card) return mastersLog("O tributo selecionado não está no seu campo.");
  if (runtimeId === s.pendingSummonId) return;
  const idx = s.selectedTributes.indexOf(runtimeId);
  if (idx >= 0) s.selectedTributes.splice(idx, 1);
  else if (s.selectedTributes.length < s.requiredTributes) s.selectedTributes.push(runtimeId);
  else return mastersLog("Você já selecionou a quantidade máxima de tributos.");
  s.lastNotice = "Tributos selecionados: " + s.selectedTributes.length + "/" + s.requiredTributes + ".";
}

function mastersCancelSummon() {
  const s = mastersState();
  s.pendingSummonId = "";
  s.pendingSummonName = "";
  s.pendingSummonLevel = 0;
  s.requiredTributes = 0;
  s.selectedTributes = [];
  mastersLog("Seleção de invocação cancelada.");
}

async function mastersConfirmNormalSummon() {
  const s = mastersState();
  if (!game.turn?.isMyTurn) return mastersLog("Você só pode invocar durante seu próprio turno.");
  if (!["Inicial", "Final"].includes(s.phase)) return mastersLog("Invocação Normal permitida somente na Fase Inicial ou Final.");
  if (s.normalSummonUsed) return mastersLog("Sua Invocação Normal deste turno já foi utilizada.");
  const target = mastersFindCard(s.pendingSummonId, [HAND]);
  if (!target) return mastersLog("Selecione uma criatura que esteja na sua mão.");
  const data = mastersCardData(target);
  const required = mastersTributeCount(data);
  if (required < 0) return mastersLog("Esta criatura exige uma invocação por efeito específico.");
  if (s.selectedTributes.length !== required) return mastersLog("Invocação bloqueada: nível " + Number(data.level || 0) + " exige " + required + " tributo(s); você selecionou " + s.selectedTributes.length + ".");
  const tributes = s.selectedTributes.map(id => mastersFindCard(id, [MONSTERS]));
  if (tributes.some(c => !c)) return mastersLog("Um ou mais tributos não estão mais no campo. Atualize a seleção.");
  // Autoriza o movimento antes de chamar a API, pois onCardsEnter é disparado
  // como consequência da movimentação.
  s.authorizedSummons.push(target.id);
  if (tributes.length) {
    await functions.moveCards(tributes, DISCARD);
    s.tributesThisGame += tributes.length;
  }
  await functions.moveCard(target, MONSTERS);
  s.normalSummonUsed = true;
  s.pendingSummonId = "";
  s.pendingSummonName = "";
  s.selectedTributes = [];
  s.requiredTributes = 0;
  await mastersRefreshBoard();
  mastersLog(mastersCardName(data) + " foi invocado. Tributos utilizados: " + required + ".");
}

async function mastersHandleMonsterEntry(transitionCards) {
  const s = mastersState();
  for (const card of (transitionCards || [])) {
    const id = card.id;
    const authIndex = s.authorizedSummons.indexOf(id);
    if (authIndex >= 0) {
      s.authorizedSummons.splice(authIndex, 1);
      continue;
    }
    const source = card.position?.section || HAND;
    // Não deixa uma criatura entrar no campo por arraste manual, ignorando
    // tributos, fase e limite de Invocação Normal.
    if (source === HAND || source === DISCARD || source === REMOVE) {
      const backTo = source === DISCARD ? DISCARD : source === REMOVE ? REMOVE : HAND;
      const current = mastersFindCard(id, [MONSTERS]);
      if (current) await functions.moveCard(current, backTo);
      mastersLog("Invocação bloqueada: use o painel para validar fase, limite e tributos.");
    }
  }
  await mastersRefreshBoard();
}

async function mastersSpecialSummon(card, fromSection) {
  const s = mastersState();
  if (!card) return false;
  s.authorizedSummons.push(card.id);
  await functions.moveCard(card, MONSTERS);
  await mastersRefreshBoard();
  return true;
}

async function mastersHandleDiscardEntry(transitionCards) {
  const s = mastersState();
  for (const oldCard of (transitionCards || [])) {
    const source = oldCard.position?.section;
    const data = mastersCardData(oldCard);
    const sn = mastersSN(data);
    // Aprendiz do Último Selo: recupera 200 PV quando monstro próprio sai
    // do campo para o Cemitério, inclusive por tributo.
    if (source === MONSTERS && (data.type === "Monstro Normal" || data.type === "Monstro Efeito")) {
      const apprentice = (cards?.[MONSTERS] || []).find(c => mastersSN(mastersCardData(c)) === "SN-4TNK9CP");
      if (apprentice) await mastersAdjustLife(200);
    }
    // Raptor HK9: ao ser destruído, invoca Módulo de Sobrevivência da mão.
    if (sn === "SN-CQPAKZP" && source === MONSTERS) {
      const moduleCard = (cards?.[HAND] || []).find(c => mastersSN(mastersCardData(c)) === "SN-UR5ULQQ");
      if (moduleCard) {
        await mastersSpecialSummon(moduleCard, HAND);
        mastersLog("Raptor HK9 ativou seu efeito e invocou Módulo de Sobrevivência da mão.");
      }
    }
  }
  await mastersRefreshBoard();
}

async function mastersResolveAttack(runtimeId) {
  const s = mastersState();
  if (!game.turn?.isMyTurn) return mastersLog("Você só pode atacar no seu turno.");
  if (s.phase !== "Batalha") return mastersLog("Ataques só podem ser realizados na Fase de Batalha.");
  if (Number(game.turn?.count || 0) <= 1) return mastersLog("Não é permitido atacar no primeiro turno da partida.");
  const attacker = mastersFindCard(runtimeId, [MONSTERS]);
  if (!attacker) return mastersLog("O atacante não está no seu campo.");
  if (s.attackUsed.includes(runtimeId)) return mastersLog("Esta criatura já atacou neste turno.");
  const aData = mastersCardData(attacker);
  const aPoints = Number(aData.points || 0) + Number(s.modifiedPoints[runtimeId] || 0);
  if (s.testOpponentMonsters <= 0) {
    s.testOpponentHp = Math.max(0, s.testOpponentHp - aPoints);
    s.attackUsed.push(runtimeId);
    mastersLog("Ataque direto: o oponente de teste recebeu " + aPoints + " de dano. PV restantes: " + s.testOpponentHp + ".");
    return;
  }
  const dPoints = Math.max(0, Number(s.targetPoints || 0));
  if (!dPoints) return mastersLog("Informe os pontos da criatura defensora antes de resolver o combate.");
  const dPos = s.targetPosition;
  s.attackUsed.push(runtimeId);
  if (dPos === "ATK") {
    if (aPoints > dPoints) {
      s.testOpponentHp = Math.max(0, s.testOpponentHp - (aPoints - dPoints));
      mastersLog("O defensor perde o combate e deve ser enviado ao Cemitério. Dano ao oponente: " + (aPoints-dPoints) + ". Como o oponente não está acessível neste painel solo, mova a carta dele manualmente.");
    } else if (aPoints < dPoints) {
      await functions.moveCard(attacker, DISCARD);
      await mastersSetLife(s.hp - (dPoints - aPoints));
      mastersLog("Seu monstro perdeu o combate, foi enviado ao Cemitério e você recebeu " + (dPoints-aPoints) + " de dano.");
    } else {
      await functions.moveCard(attacker, DISCARD);
      mastersLog("Combate empatado: seu monstro foi enviado ao Cemitério. O monstro adversário também deve ser enviado.");
    }
  } else {
    if (aPoints > dPoints) {
      mastersLog("O defensor em DEF foi derrotado. Envie-o ao Cemitério manualmente no lado do oponente.");
    } else if (aPoints < dPoints) {
      await functions.moveCard(attacker, DISCARD);
      await mastersSetLife(s.hp - (dPoints - aPoints));
      mastersLog("Seu atacante perdeu para a defesa, foi enviado ao Cemitério e você recebeu " + (dPoints-aPoints) + " de dano.");
    } else {
      await functions.moveCard(attacker, DISCARD);
      mastersLog("Combate empatado contra DEF: seu atacante foi enviado ao Cemitério.");
    }
  }
  await mastersRefreshBoard();
}

async function mastersRecoverFromGrave(runtimeId) {
  const card = mastersFindCard(runtimeId, [DISCARD]);
  if (!card) return mastersLog("Carta não encontrada no Cemitério.");
  await functions.moveCard(card, HAND);
  mastersLog(mastersCardName(mastersCardData(card)) + " foi recuperada do Cemitério para a mão.");
  await mastersRefreshBoard();
}

async function mastersActivateEffect(runtimeId) {
  const s = mastersState();
  const card = mastersFindCard(runtimeId, [MONSTERS, "SupportZone", "TrapSet", "FieldZone"]);
  if (!card) return mastersLog("Carta não encontrada em uma zona de ativação.");
  const data = mastersCardData(card);
  const sn = mastersSN(data);
  if (s.usedEffects.includes(runtimeId)) return mastersLog("O efeito desta carta já foi utilizado neste turno.");
  if (!game.turn?.isMyTurn) return mastersLog("Você só pode ativar efeitos durante seu turno, salvo resposta de Armadilha.");
  if (mastersCardType(data) === "Magia" && !["Inicial", "Final"].includes(s.phase)) return mastersLog("Magias só podem ser ativadas na Fase Inicial ou Final.");
  if (sn === "SN-9ZW2L6T") { // Dedo-Leve
    await functions.draw(1);
    s.usedEffects.push(runtimeId);
    return mastersLog("Dedo-Leve comprou uma carta extra.");
  }
  if (sn === "SN-AZPAV8L") { // Contrato de Destruição
    const deck = await functions.getDeck();
    if (deck.length < 3) return mastersLog("Contrato de Destruição exige três cartas no topo do Deck.");
    const top = deck.slice(-3);
    await functions.moveCards(top, REMOVE);
    s.testOpponentHp = Math.max(0, s.testOpponentHp - 300);
    s.usedEffects.push(runtimeId);
    return mastersLog("Contrato de Destruição baniu três cartas do topo e causou 300 de dano ao oponente de teste.");
  }
  if (sn === "SN-4D8FBX6") { // Flecha do Crepúsculo
    const warrior = (cards?.[MONSTERS] || []).some(c => String(mastersCardData(c).monsterTyping || "").includes("Guerreiro"));
    if (!warrior) return mastersLog("Flecha do Crepúsculo exige um monstro Guerreiro no campo.");
    s.testOpponentHp = Math.max(0, s.testOpponentHp - 200);
    s.usedEffects.push(runtimeId);
    return mastersLog("Flecha do Crepúsculo causou 200 de dano direto.");
  }
  if (sn === "SN-EFPVHGG") { // Recolher das Cinzas handled by grave buttons
    return mastersLog("Use o botão da carta desejada na seção Recuperar carta do Cemitério.");
  }
  if (sn === "SN-TSJUBJQ") { // Missão de Reconhecimento
    if (Number(s.testOpponentMonsters) <= (cards?.[MONSTERS] || []).length) return mastersLog("Missão de Reconhecimento: o oponente não controla mais monstros que você.");
    await functions.draw(1);
    s.usedEffects.push(runtimeId);
    return mastersLog("Missão de Reconhecimento comprou uma carta.");
  }
  if (sn === "SN-D87KTY3") { // Caçador da Lua
    if ((cards?.[HAND] || []).length < 3) return mastersLog("Caçador da Lua exige três cartas na mão como custo.");
    return mastersLog("O custo de descarte de três cartas precisa ser selecionado; a ativação não foi executada para evitar descartar cartas erradas.");
  }
  if (sn === "SN-9TMDTFW") { // Nocturnus
    if ((cards?.[MONSTERS] || []).length < 2 || s.hp < 800) return mastersLog("Nocturnus exige outro monstro no campo e 800 PV como custo.");
    return mastersLog("Selecione explicitamente o monstro a sacrificar antes de ativar Nocturnus; nenhum custo foi pago.");
  }
  if (sn === "SN-Q2NEAXU") { // Solaris
    if ((cards?.[MONSTERS] || []).length < 2 || (cards?.[HAND] || []).length < 2) return mastersLog("Solaris exige dois monstros no campo e duas cartas na mão como custo.");
    return mastersLog("Solaris exige selecionar os dois monstros e as duas cartas da mão. Nenhum custo foi pago.");
  }
  mastersLog("Este efeito está catalogado, mas exige seleção de alvo, escolha de modo ou resposta de cadeia. Nenhuma ação foi executada automaticamente.");
}

// Exporta também helpers usados nos blueprints e eventos.
