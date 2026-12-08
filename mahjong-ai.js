
/* =====================================================
   GATE MAHJONG - CPU AI ENGINE
   ===================================================== */

"use strict";

(function (root) {
  const AI = {};

  const R = () => root.MahjongRule;

  // -----------------------------------------------------
  // 1. SHANTEN CALCULATION
  // -----------------------------------------------------

  function regularShanten(counts, fixedMelds = 0) {
    let best = 8;

    function dfs(c, melds, taatsu, pair) {
      const first = c.findIndex(n => n > 0);

      if (first === -1) {
        const usableTaatsu = Math.min(
          taatsu,
          4 - fixedMelds - melds
        );

        const shanten =
          8 - 2 * (fixedMelds + melds) -
          usableTaatsu - pair;

        best = Math.min(best, shanten);
        return;
      }

      const current = c[first];

      // Remove one isolated tile
      c[first]--;
      dfs(c, melds, taatsu, pair);
      c[first]++;

      // Triplet
      if (current >= 3 && melds + fixedMelds < 4) {
        c[first] -= 3;
        dfs(c, melds + 1, taatsu, pair);
        c[first] += 3;
      }

      // Sequence
      if (
        first < 27 &&
        first % 9 <= 6 &&
        c[first + 1] &&
        c[first + 2] &&
        melds + fixedMelds < 4
      ) {
        c[first]--;
        c[first + 1]--;
        c[first + 2]--;

        dfs(c, melds + 1, taatsu, pair);

        c[first]++;
        c[first + 1]++;
        c[first + 2]++;
      }

      // Head pair
      if (current >= 2 && pair === 0) {
        c[first] -= 2;
        dfs(c, melds, taatsu, 1);
        c[first] += 2;
      }

      // Pair as taatsu
      if (current >= 2 && taatsu < 4) {
        c[first] -= 2;
        dfs(c, melds, taatsu + 1, pair);
        c[first] += 2;
      }

      // Adjacent taatsu
      if (
        first < 27 &&
        first % 9 <= 7 &&
        c[first + 1] &&
        taatsu < 4
      ) {
        c[first]--;
        c[first + 1]--;

        dfs(c, melds, taatsu + 1, pair);

        c[first]++;
        c[first + 1]++;
      }

      // Gapped taatsu
      if (
        first < 27 &&
        first % 9 <= 6 &&
        c[first + 2] &&
        taatsu < 4
      ) {
        c[first]--;
        c[first + 2]--;

        dfs(c, melds, taatsu + 1, pair);

        c[first]++;
        c[first + 2]++;
      }
    }

    dfs([...counts], 0, 0, 0);
    return best;
  }

  function chiitoiShanten(counts) {
    const pairs = counts.filter(n => n >= 2).length;
    const unique = counts.filter(n => n > 0).length;

    return 6 - pairs + Math.max(0, 7 - unique);
  }

  function kokushiShanten(counts) {
    const required = [
      0, 8, 9, 17, 18, 26,
      27, 28, 29, 30, 31, 32, 33
    ];

    let unique = 0;
    let pair = false;

    for (const id of required) {
      if (counts[id] > 0) unique++;
      if (counts[id] > 1) pair = true;
    }

    return 13 - unique - (pair ? 1 : 0);
  }

  AI.shanten = function (hand, melds = [], sanma = false) {
    const counts = R().counts(hand);

    const normal = regularShanten(
      counts,
      melds.length
    );

    if (melds.length > 0)
      return normal;

    let best = Math.min(
      normal,
      chiitoiShanten(counts)
    );

    if (sanma)
      best = Math.min(best, kokushiShanten(counts));

    return best;
  };

  // -----------------------------------------------------
  // 2. TILE QUALITY
  // -----------------------------------------------------

  function tileQuality(counts, id) {
    let value = 0;

    const count = counts[id];

    if (count >= 2)
      value += 2.5;

    if (count >= 3)
      value += 2;

    if (id >= 27)
      return value;

    const rank = id % 9;

    if (rank > 0 && counts[id - 1])
      value += 1.1;

    if (rank < 8 && counts[id + 1])
      value += 1.1;

    if (rank > 1 && counts[id - 2])
      value += 0.5;

    if (rank < 7 && counts[id + 2])
      value += 0.5;

    if (rank === 0 || rank === 8)
      value -= 0.7;

    if (rank === 1 || rank === 7)
      value -= 0.2;

    return value;
  }

  // -----------------------------------------------------
  // 3. DISCARD EVALUATION
  // -----------------------------------------------------

  function visibleCount(id, state, playerIndex) {
    let n = 0;

    for (const p of state.players || []) {
      if (p.hand) {
        // The CPU does not inspect opponents' concealed hands.
        if (p.index === playerIndex) {
          n += p.hand.filter(t => tileId(t) === id).length;
        }
      }

      for (const t of p.river || [])
        if (tileId(t) === id) n++;

      for (const m of p.melds || [])
        n += R().meldTiles(m).filter(x => x === id).length;
    }

    return n;
  }

  function tileId(tile) {
    return typeof tile === "number" ? tile : tile.id;
  }

  function safetyScore(id, state, playerIndex) {
    let score = 0;

    for (let i = 0; i < state.players.length; i++) {
      if (i === playerIndex) continue;

      const opponent = state.players[i];

      if ((opponent.river || []).some(t => tileId(t) === id))
        score += 10;

      if (opponent.riichi) {
        if ((opponent.river || []).some(t => tileId(t) === id))
          score += 20;

        if (id >= 27)
          score -= 1;
      }
    }

    return score;
  }

  // -----------------------------------------------------
  // 4. DISCARD CHOICE
  // -----------------------------------------------------

  AI.chooseDiscard = function ({
    hand,
    melds = [],
    state,
    playerIndex,
    difficulty = 2
  }) {
    if (!hand || hand.length === 0)
      return -1;

    const sanma = state?.mode === "sanma";

    let candidates = [];

    for (let i = 0; i < hand.length; i++) {
      const test = [...hand];
      const discarded = test.splice(i, 1)[0];

      const shanten = AI.shanten(
        test,
        melds,
        sanma
      );

      const counts = R().counts(test);
      const quality = tileQuality(counts, tileId(discarded));

      const safety = state
        ? safetyScore(tileId(discarded), state, playerIndex)
        : 0;

      const visible = state
        ? visibleCount(tileId(discarded), state, playerIndex)
        : 0;

      let score =
        -shanten * 100 +
        quality * 2 +
        visible * 0.25 +
        safety * (difficulty === 3 ? 1.8 : 0.5);

      // Slightly preserve red fives
      if (discarded.red)
        score -= 4;

      // Difficulty-dependent decision variation
      if (difficulty === 1)
        score += Math.random() * 12;

      if (difficulty === 2)
        score += Math.random() * 4;

      if (difficulty === 3)
        score += Math.random() * 0.5;

      candidates.push({
        index: i,
        tile: discarded,
        shanten,
        score
      });
    }

    candidates.sort((a, b) =>
      b.score - a.score
    );

    return candidates[0].index;
  };

  // -----------------------------------------------------
  // 5. RIICHI DECISION
  // -----------------------------------------------------

  AI.shouldRiichi = function ({
    hand,
    melds = [],
    score = 25000,
    wallRemaining = 70,
    difficulty = 2
  }) {
    if (melds.length > 0 || score < 1000)
      return false;

    if (!R().isTenpai(hand, melds))
      return false;

    if (difficulty === 1)
      return wallRemaining > 15;

    if (difficulty === 2)
      return wallRemaining > 8;

    return true;
  };

  // -----------------------------------------------------
  // 6. CALL DECISION
  // -----------------------------------------------------

  AI.shouldCall = function ({
    hand,
    tile,
    type,
    melds = [],
    difficulty = 2,
    state
  }) {
    if (!tile || !["chi", "pon", "kan"].includes(type))
      return false;

    const ids = R().normalizeTiles(hand);
    const target = tileId(tile);
    const counts = R().counts(ids);

    if (type === "chi") {
      if (difficulty === 1)
        return false;

      if (target >= 27)
        return false;

      const rank = target % 9;

      const options = [
        rank >= 2 && counts[target - 2] && counts[target - 1],
        rank >= 1 && rank <= 7 &&
          counts[target - 1] && counts[target + 1],
        rank <= 6 && counts[target + 1] && counts[target + 2]
      ];

      if (!options.some(Boolean))
        return false;
    }

    if (type === "pon" && counts[target] < 2)
      return false;

    if (type === "kan" && counts[target] < 3)
      return false;

    const before = AI.shanten(ids, melds, state?.mode === "sanma");

    if (type === "chi" || type === "pon") {
      const test = [...ids];
      const remove = type === "chi" ? 2 : 2;

      for (let i = 0; i < remove; i++) {
        const index = test.indexOf(target);
        if (type === "pon" && index >= 0)
          test.splice(index, 1);
      }

      if (type === "pon") {
        const nextMelds = [
          ...melds,
          { type: "pon", tiles: [target,target,target], open: true }
        ];

        const after = AI.shanten(
          test,
          nextMelds,
          state?.mode === "sanma"
        );

        if (difficulty === 1) return false;
        return after <= before;
      }
    }

    return difficulty === 3;
  };

  // -----------------------------------------------------
  // 7. CPU PROFILE
  // -----------------------------------------------------

  AI.profile = function (difficulty) {
    const profiles = {
      1: {
        name: "初級",
        description: "基本的な牌効率",
        speed: 900,
        variation: 12
      },
      2: {
        name: "中級",
        description: "牌効率と簡単な守備判断",
        speed: 650,
        variation: 4
      },
      3: {
        name: "上級",
        description: "牌効率と安全牌を考慮",
        speed: 450,
        variation: 0.5
      }
    };

    return profiles[difficulty] || profiles[2];
  };

  AI.version = "1.0.0";

  root.MahjongAI = Object.freeze(AI);

})(typeof window !== "undefined" ? window : globalThis);
