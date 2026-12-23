/*
 * Masters TCG — automações iniciais para TCG Arena
 * Compatível com a API de scripting documentada pela TCG Arena.
 * Cada jogador controla seus próprios pontos de vida e estado de turno.
 */

function mastersState() {
  if (!game.data.MastersControl) {
    game.data.MastersControl = {
      hp: 8000,
      phase: "Inicial",
      normalSummonUsed: false,
      turnNumber: 0
    };
  }
  return game.data.MastersControl;
}

function initializeMastersControl() {
  const state = mastersState();
  state.hp = 8000;
  state.phase = "Inicial";
  state.normalSummonUsed = false;
  state.turnNumber = game.turn.count || 0;
  functions.chatLog("Masters TCG: painel de partida inicializado. Pontos de vida: 8000.");
}

async function setLifePoints(value) {
  const state = mastersState();
  const nextValue = Math.max(0, Math.floor(Number(value) || 0));
  state.hp = nextValue;
  await functions.changeCounterValue(0, nextValue);
  functions.chatLog("Pontos de vida atualizados: " + nextValue + ".");

  if (nextValue === 0) {
    functions.chatLog("Pontos de vida zerados. A partida deve ser encerrada conforme as regras do Masters TCG.");
  }
}

async function adjustLifePoints(amount) {
  const state = mastersState();
  await setLifePoints(state.hp + Number(amount));
}

function markNormalSummon() {
  const state = mastersState();
  if (state.normalSummonUsed) {
    functions.chatLog("A Invocação Normal deste turno já foi utilizada.");
    return;
  }
  state.normalSummonUsed = true;
  functions.chatLog("Invocação Normal registrada como utilizada.");
}

function setMastersPhase(phase) {
  const allowed = ["Inicial", "Batalha", "Final"];
  if (!allowed.includes(phase)) return;
  const state = mastersState();
  state.phase = phase;
  functions.chatLog("Fase alterada para: " + phase + ".");
}

function handleMastersNewTurn() {
  if (!game.turn.isMyTurn) return;
  const state = mastersState();
  state.turnNumber = game.turn.count || (state.turnNumber + 1);
  state.phase = "Inicial";
  state.normalSummonUsed = false;
  functions.chatLog("Seu turno começou. Fase Inicial; Invocação Normal disponível.");
}
