/* =====================================================
   GATE MAHJONG - GAME ENGINE
   ===================================================== */

"use strict";

(function (root) {
  const G = {};

  const R = () => root.MahjongRule;

  const WINDS = ["東", "南", "西", "北"];

  const copy = obj => JSON.parse(JSON.stringify(obj));

  function idOf(tile) {
    return typeof tile === "number" ? tile : tile.id;
  }

  function sanma(mode) {
    return mode === "sanma";
  }

  function meldPhysicalCount(melds) {
    return melds.reduce(
      (n, m) => n + m.tiles.length, 0
    );
  }

  function concealedExpected(player, drawn = false) {
    return (drawn ? 14 : 13) -
      meldPhysicalCount(player.melds);
  }

  // -----------------------------------------------------
  // 1. GAME CREATION
  // -----------------------------------------------------

  G.create = function ({
    mode = "tonpu",
    difficulty = 2,
    startingPoints,
    redDora = true
  } = {}) {
    if (!["sanma", "tonpu", "hanchan"].includes(mode))
      throw new Error("不正な対局モードです");

    const count = sanma(mode) ? 3 : 4;

    const initialPoints = startingPoints ||
      (count === 3 ? 35000 : 25000);

    const players = Array.from(
      { length: count },
      (_, i) => ({
        id: i,
        name: i === 0 ? "あなた" : "CPU " + i,
        score: initialPoints,
        hand: [],
        melds: [],
        river: [],
        riichi: false,
        doubleRiichi: false,
        ippatsu: false,
        temporaryFuriten: false,
        riichiFuriten: false,
        permanentFuriten: false,
        riichiDiscard: null,
        northTiles: [],
        drawn: false,
        lastDraw: null,
        win: false
      })
    );

    const wall = R().createWall(sanma(mode));

    if (!redDora) {
      wall.forEach(t => {
        if (t.red) t.red = false;
      });
    }

    const deadWall = wall.splice(-14, 14);

    const state = {
      mode,
      difficulty,
      count,
      players,
      wall,
      deadWall,
      turn: 0,
      dealer: 0,
      roundWind: 0,
      handNumber: 0,
      honba: 0,
      kyotaku: 0,
      currentDiscard: null,
      currentPhase: "draw",
      lastAction: null,
      doraIndicators: [deadWall[4].id],
      uraIndicators: [deadWall[5].id],
      kanCount: 0,
      ended: false,
      winner: null,
      history: [],
      redDora,
      startPoints: initialPoints
    };

    // Deal 13 tiles to every player.
    for (let n = 0; n < 13; n++) {
      for (const player of players) {
        player.hand.push(wall.pop());
      }
    }

    // Dealer receives the first extra tile.
    players[0].hand.push(wall.pop());
    players.forEach(p =>
      p.hand.sort((a, b) => a.id - b.id)
    );

    players[0].drawn = true;
    players[0].lastDraw = players[0].hand.at(-1);

    state.currentPhase = "discard";

    G.log(state, "対局開始");
    G.log(state, "東家はあなたです");

    return state;
  };

  // -----------------------------------------------------
  // 2. LOG
  // -----------------------------------------------------

  G.log = function (state, message) {
    state.history.unshift({
      time: Date.now(),
      message
    });

    if (state.history.length > 200)
      state.history.pop();
  };

  // -----------------------------------------------------
  // 3. DRAW
  // -----------------------------------------------------

  G.draw = function (state, playerIndex = state.turn) {
    if (state.ended)
      throw new Error("対局は終了しています");

    if (state.currentPhase !== "draw")
      throw new Error("現在はツモできません");

    if (playerIndex !== state.turn)
      throw new Error("順番が違います");

    if (!state.wall.length) {
      G.drawEnd(state);
      return null;
    }

    const player = state.players[playerIndex];
    const tile = state.wall.pop();

    player.hand.push(tile);
    player.drawn = true;
    player.lastDraw = tile;
    player.temporaryFuriten = false;

    player.hand.sort((a, b) => a.id - b.id);

    state.currentPhase = "discard";

    G.log(
      state,
      player.name + "がツモ"
    );

    return tile;
  };

  // -----------------------------------------------------
  // 4. DISCARD
  // -----------------------------------------------------

  G.discard = function (state, playerIndex, handIndex) {
    if (state.ended)
      throw new Error("対局終了");

    if (state.currentPhase !== "discard")
      throw new Error("現在は打牌できません");

    if (playerIndex !== state.turn)
      throw new Error("順番が違います");

    const player = state.players[playerIndex];

    if (!Number.isInteger(handIndex) ||
        handIndex < 0 ||
        handIndex >= player.hand.length)
      throw new Error("牌の選択が不正です");

    if (player.riichi &&
        !player.drawn)
      throw new Error("リーチ後の打牌が不正です");

    const tile = player.hand[handIndex];

    // Riichi player may only discard their drawn tile.
    if (player.riichi && player.lastDraw !== tile)
      throw new Error("リーチ後はツモ切りのみ可能です");

    player.hand.splice(handIndex, 1);
    player.river.push({
      id: tile.id,
      red: !!tile.red,
      tsumogiri: tile === player.lastDraw,
      riichi: false,
      called: false
    });

    player.drawn = false;
    player.lastDraw = null;

    state.currentDiscard = {
      tile,
      player: playerIndex,
      riverIndex: player.river.length - 1
    };

    state.currentPhase = "claim";
    state.lastAction = "discard";

    if (player.riichi) {
      player.river[player.river.length - 1].riichi = true;
    }

    G.log(
      state,
      player.name + "：" + R().tile.name(tile.id) + "を打牌"
    );

    // Check whether the discarded tile is the last tile.
    if (!state.wall.length) {
      state.lastDiscardWasLastTile = true;
    }

    return tile;
  };

  // -----------------------------------------------------
  // 5. FURITEN
  // -----------------------------------------------------

  G.isFuriten = function (state, playerIndex) {
    const player = state.players[playerIndex];

    const waits = R().waits(
      player.hand,
      player.melds,
      sanma(state.mode)
    );

    const ownDiscards = player.river.map(t => t.id);

    const permanent = waits.some(id =>
      ownDiscards.includes(id)
    );

    player.permanentFuriten = permanent;

    return permanent ||
      player.temporaryFuriten ||
      player.riichiFuriten;
  };

  // -----------------------------------------------------
  // 6. RON
  // -----------------------------------------------------

  G.canRon = function (state, playerIndex) {
    if (state.currentPhase !== "claim")
      return false;

    const discard = state.currentDiscard;

    if (!discard || discard.player === playerIndex)
      return false;

    const player = state.players[playerIndex];

    if (G.isFuriten(state, playerIndex))
      return false;

    const testHand = [
      ...player.hand,
      discard.tile.id
    ];

    const result = R().evaluate(
      testHand,
      player.melds,
      {
        tsumo: false,
        dealer: playerIndex === state.dealer,
        seatWind: (playerIndex - state.dealer + state.count) %
          state.count,
        roundWind: state.roundWind,
        riichi: player.riichi,
        doraIndicators: state.doraIndicators,
        uraIndicators: state.uraIndicators,
        sanma: sanma(state.mode),
        honba: state.honba
      }
    );

    return result.win === true;
  };

  G.ron = function (state, playerIndex) {
    if (!G.canRon(state, playerIndex))
      throw new Error("ロンできません");

    return G.win(state, playerIndex, false);
  };

  // -----------------------------------------------------
  // 7. TSUMO
  // -----------------------------------------------------

  G.canTsumo = function (state, playerIndex) {
    if (state.currentPhase !== "discard" ||
        state.turn !== playerIndex)
      return false;

    const player = state.players[playerIndex];

    const result = R().evaluate(
      player.hand,
      player.melds,
      {
        tsumo: true,
        dealer: playerIndex === state.dealer,
        seatWind: (playerIndex - state.dealer + state.count) %
          state.count,
        roundWind: state.roundWind,
        riichi: player.riichi,
        doraIndicators: state.doraIndicators,
        uraIndicators: state.uraIndicators,
        sanma: sanma(state.mode),
        honba: state.honba
      }
    );

    return result.win === true;
  };

  G.tsumo = function (state, playerIndex) {
    if (!G.canTsumo(state, playerIndex))
      throw new Error("ツモできません");

    return G.win(state, playerIndex, true);
  };

  // -----------------------------------------------------
  // 8. WIN SETTLEMENT
  // -----------------------------------------------------

  G.win = function (state, winner, tsumo) {
    const player = state.players[winner];

    const result = R().evaluate(
      player.hand,
      player.melds,
      {
        tsumo,
        dealer: winner === state.dealer,
        seatWind: (winner - state.dealer + state.count) %
          state.count,
        roundWind: state.roundWind,
        riichi: player.riichi,
        doraIndicators: state.doraIndicators,
        uraIndicators: state.uraIndicators,
        sanma: sanma(state.mode),
        honba: state.honba
      }
    );

    if (!result.win)
      throw new Error("役がありません");

    if (tsumo) {
      const base = result.score;

      for (let i = 0; i < state.count; i++) {
        if (i === winner) continue;

        let payment;

        if (winner === state.dealer) {
          payment = base.payments.each;
        } else {
          payment = i === state.dealer
            ? base.payments.dealer
            : base.payments.nonDealer;
        }

        if (sanma(state.mode) && !base.payments.nonDealer &&
            winner !== state.dealer) {
          payment = base.payments.dealer;
        }

        state.players[i].score -= payment;
        player.score += payment;
      }
    } else {
      const loser = state.currentDiscard.player;
      const payment = result.score.payments.ron;

      state.players[loser].score -= payment;
      player.score += payment;
    }

    if (state.kyotaku > 0) {
      player.score += state.kyotaku * 1000;
      state.kyotaku = 0;
    }

    player.win = true;

    state.ended = true;
    state.currentPhase = "ended";
    state.winner = winner;
    state.result = {
      type: tsumo ? "tsumo" : "ron",
      winner,
      score: result
    };

    G.log(
      state,
      player.name + "が" +
      (tsumo ? "ツモ" : "ロン") +
      "！"
    );

    return state.result;
  };

  // -----------------------------------------------------
  // 9. RIICHI
  // -----------------------------------------------------

  G.canRiichi = function (state, playerIndex) {
    const player = state.players[playerIndex];

    if (player.riichi ||
        player.melds.some(m => m.open) ||
        player.score < 1000 ||
        state.wall.length < 4)
      return false;

    if (player.hand.length !== concealedExpected(player, true))
      return false;

    return R().isTenpai(
      player.hand,
      player.melds,
      sanma(state.mode)
    );
  };

  G.riichi = function (state, playerIndex) {
    if (!G.canRiichi(state, playerIndex))
      throw new Error("リーチできません");

    const player = state.players[playerIndex];

    const firstTurn = player.river.length === 0 &&
      state.players.every(p => p.river.length === 0);

    player.riichi = true;
    player.doubleRiichi = firstTurn;
    player.ippatsu = true;
    player.score -= 1000;

    state.kyotaku++;

    G.log(
      state,
      player.name + "が" +
      (firstTurn ? "ダブルリーチ" : "リーチ")
    );

    return true;
  };

  // -----------------------------------------------------
  // 10. CALL VALIDATION
  // -----------------------------------------------------

  G.canPon = function (state, playerIndex) {
    if (state.currentPhase !== "claim" ||
        state.currentDiscard.player === playerIndex)
      return false;

    const player = state.players[playerIndex];
    const id = state.currentDiscard.tile.id;

    return player.hand.filter(t => t.id === id).length >= 2;
  };

  G.canChi = function (state, playerIndex) {
    if (state.currentPhase !== "claim" ||
        state.currentDiscard.player === playerIndex)
      return false;

    // Only the next player can chi.
    const next = (state.currentDiscard.player + 1) %
      state.count;

    if (playerIndex !== next)
      return false;

    const player = state.players[playerIndex];
    const id = state.currentDiscard.tile.id;

    if (id >= 27)
      return false;

    const c = R().counts(player.hand);

    const r = id % 9;

    return (
      (r >= 2 && c[id - 2] && c[id - 1]) ||
      (r >= 1 && r <= 7 && c[id - 1] && c[id + 1]) ||
      (r <= 6 && c[id + 1] && c[id + 2])
    );
  };

  // -----------------------------------------------------
  // 11. CALL MELD
  // -----------------------------------------------------

  G.call = function (state, playerIndex, type, usedIds) {
    if (!["chi", "pon"].includes(type))
      throw new Error("この鳴きは未対応です");

    if (type === "chi" && !G.canChi(state, playerIndex))
      throw new Error("チーできません");

    if (type === "pon" && !G.canPon(state, playerIndex))
      throw new Error("ポンできません");

    const player = state.players[playerIndex];
    const discard = state.currentDiscard;
    const id = discard.tile.id;

    if (!Array.isArray(usedIds) || usedIds.length !== 2)
      throw new Error("鳴く牌を2枚選んでください");

    const temp = [...player.hand];

    for (const usedId of usedIds) {
      const index = temp.findIndex(t => t.id === usedId);

      if (index < 0)
        throw new Error("手牌が一致しません");

      temp.splice(index, 1);
    }

    const group = [id, ...usedIds].sort((a, b) => a - b);

    if (type === "pon" &&
        !group.every(x => x === id))
      throw new Error("ポンの牌が不正です");

    if (type === "chi" &&
        (group[0] >= 27 ||
         group[0] % 9 > 6 ||
         group[1] !== group[0] + 1 ||
         group[2] !== group[0] + 2))
      throw new Error("チーの牌が不正です");

    player.hand = temp;

    player.melds.push({
      type,
      tiles: group,
      open: true,
      from: discard.player
    });

    state.players[discard.player]
      .river[discard.riverIndex].called = true;

    // Calls interrupt ippatsu.
    state.players.forEach(p => p.ippatsu = false);

    state.turn = playerIndex;
    state.currentPhase = "discard";
    state.currentDiscard = null;

    player.drawn = true;
    player.lastDraw = null;

    G.log(
      state,
      player.name + "が" +
      (type === "chi" ? "チー" : "ポン")
    );

    return true;
  };

  // -----------------------------------------------------
  // 12. KAN
  // -----------------------------------------------------

  G.canAnkan = function (state, playerIndex, id) {
    const p = state.players[playerIndex];

    return p.hand.filter(t => t.id === id).length === 4 &&
      state.currentPhase === "discard" &&
      state.turn === playerIndex &&
      state.kanCount < 4;
  };

  G.ankan = function (state, playerIndex, id) {
    if (!G.canAnkan(state, playerIndex, id))
      throw new Error("暗槓できません");

    const p = state.players[playerIndex];

    p.hand = p.hand.filter(t => t.id !== id);

    p.melds.push({
      type: "ankan",
      tiles: [id, id, id, id],
      open: false
    });

    G.afterKan(state, playerIndex);
    G.log(state, p.name + "が暗槓");
  };

  G.canKakan = function (state, playerIndex, id) {
    const p = state.players[playerIndex];

    return p.melds.some(m =>
      m.type === "pon" &&
      m.tiles[0] === id &&
      m.open
    ) && p.hand.some(t => t.id === id) &&
      state.turn === playerIndex &&
      state.currentPhase === "discard";
  };

  G.kakan = function (state, playerIndex, id) {
    if (!G.canKakan(state, playerIndex, id))
      throw new Error("加槓できません");

    const p = state.players[playerIndex];
    const meld = p.melds.find(m =>
      m.type === "pon" && m.tiles[0] === id
    );

    p.hand.splice(
      p.hand.findIndex(t => t.id === id), 1
    );

    meld.tiles.push(id);
    meld.type = "kakan";

    G.afterKan(state, playerIndex);
    G.log(state, p.name + "が加槓");
  };

  G.afterKan = function (state, playerIndex) {
    if (state.kanCount >= 4)
      throw new Error("槓の上限です");

    if (state.deadWall.length <= 1)
      throw new Error("嶺上牌がありません");

    const replacement = state.deadWall.shift();

    // Preserve the 14-tile dead wall.
    const moved = state.wall.pop();
    if (moved) state.deadWall.push(moved);

    state.players[playerIndex].hand.push(replacement);
    state.players[playerIndex].lastDraw = replacement;
    state.players[playerIndex].drawn = true;

    state.kanCount++;

    if (state.deadWall.length >= 2)
      state.doraIndicators.push(state.deadWall[0].id);

    state.currentPhase = "discard";
  };

  // -----------------------------------------------------
  // 13. NORTH EXTRACTION (SANMA)
  // -----------------------------------------------------

  G.nuki = function (state, playerIndex, handIndex) {
    if (!sanma(state.mode))
      throw new Error("北抜きは三人麻雀のみです");

    const p = state.players[playerIndex];

    if (state.turn !== playerIndex ||
        state.currentPhase !== "discard")
      throw new Error("現在は北抜きできません");

    const tile = p.hand[handIndex];

    if (!tile || tile.id !== 30)
      throw new Error("北を選択してください");

    if (!state.wall.length)
      throw new Error("補充牌がありません");

    p.hand.splice(handIndex, 1);
    p.northTiles.push(tile);

    const replacement = state.wall.pop();

    p.hand.push(replacement);
    p.lastDraw = replacement;
    p.drawn = true;

    G.log(state, p.name + "が北抜き");

    return replacement;
  };

  // -----------------------------------------------------
  // 14. DRAW END
  // -----------------------------------------------------

  G.drawEnd = function (state) {
    if (state.ended)
      return;

    const tenpai = [];
    const noten = [];

    state.players.forEach((p, i) => {
      if (R().isTenpai(
        p.hand,
        p.melds,
        sanma(state.mode)
      )) {
        tenpai.push(i);
      } else {
        noten.push(i);
      }
    });

    const total = state.count === 3 ? 2000 : 3000;

    if (tenpai.length > 0 &&
        noten.length > 0) {
      const gain = total / tenpai.length;
      const loss = total / noten.length;

      tenpai.forEach(i =>
        state.players[i].score += gain
      );

      noten.forEach(i =>
        state.players[i].score -= loss
      );
    }

    state.ended = true;
    state.currentPhase = "ended";
    state.result = {
      type: "draw",
      tenpai,
      noten
    };

    G.log(state, "流局");

    return state.result;
  };

  // -----------------------------------------------------
  // 15. TURN PROGRESSION
  // -----------------------------------------------------

  G.nextTurn = function (state) {
    if (state.ended)
      return false;

    if (state.currentPhase !== "claim")
      throw new Error("打牌後でなければ進めません");

    const discard = state.currentDiscard;

    if (discard) {
      state.players.forEach(p => {
        if (p.riichi && p.ippatsu)
          p.ippatsu = false;
      });
    }

    state.turn = (state.turn + 1) % state.count;
    state.currentDiscard = null;
    state.currentPhase = "draw";

    return true;
  };

  // -----------------------------------------------------
  // 16. ROUND ADVANCEMENT
  // -----------------------------------------------------

  G.nextHand = function (state) {
    if (!state.ended)
      throw new Error("局が終了していません");

    const result = state.result;

    const dealerWon =
      result && result.winner === state.dealer;

    const dealerTenpai =
      result && result.type === "draw" &&
      result.tenpai.includes(state.dealer);

    if (dealerWon || dealerTenpai) {
      state.honba++;
    } else {
      state.honba = 0;
      state.dealer = (state.dealer + 1) % state.count;
      state.handNumber++;

      if (state.dealer === 0)
        state.roundWind++;
    }

    const totalHands =
      state.mode === "hanchan"
        ? state.count * 2
        : state.count;

    if (state.roundWind * state.count +
        state.handNumber >= totalHands) {
      state.matchEnded = true;
      return false;
    }

    const fresh = G.create({
      mode: state.mode,
      difficulty: state.difficulty,
      startingPoints: state.startPoints,
      redDora: state.redDora
    });

    // Preserve scores and match position.
    fresh.players.forEach((p, i) => {
      p.score = state.players[i].score;
    });

    fresh.dealer = state.dealer;
    fresh.roundWind = state.roundWind;
    fresh.handNumber = state.handNumber;
    fresh.honba = state.honba;
    fresh.kyotaku = state.kyotaku;

    Object.assign(state, fresh);

    return true;
  };

  // -----------------------------------------------------
  // 17. PUBLIC API
  // -----------------------------------------------------

  G.version = "1.0.0";

  root.MahjongGame = Object.freeze(G);

})(typeof window !== "undefined" ? window : globalThis);
