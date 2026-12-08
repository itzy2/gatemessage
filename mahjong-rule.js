
/* =========================================================
   GATE MAHJONG - RIICHI MAHJONG RULE ENGINE
   Version 1.0
   Tile IDs:
   0-8   Manzu
   9-17  Pinzu
   18-26 Souzu
   27-33 Honors
   ========================================================= */

"use strict";

(function (root) {
  const R = {};

  const HONOR_NAMES = [
    "東", "南", "西", "北", "白", "發", "中"
  ];

  const YAKUMAN = [
    "国士無双", "四暗刻", "大三元", "小四喜",
    "大四喜", "字一色", "清老頭", "緑一色",
    "九蓮宝燈", "四槓子"
  ];

  const clamp = (n, min, max) =>
    Math.max(min, Math.min(max, n));

  // -------------------------------------------------------
  // 1. TILE UTILITIES
  // -------------------------------------------------------

  R.tile = {
    name(id) {
      if (!Number.isInteger(id) || id < 0 || id > 33)
        return "?";

      if (id >= 27)
        return HONOR_NAMES[id - 27];

      return String(id % 9 + 1) +
        ["萬", "筒", "索"][Math.floor(id / 9)];
    },

    suit(id) {
      if (id >= 27) return "z";
      return ["m", "p", "s"][Math.floor(id / 9)];
    },

    rank(id) {
      return id >= 27 ? 0 : id % 9 + 1;
    },

    isHonor(id) {
      return id >= 27;
    },

    isTerminal(id) {
      return id < 27 && (id % 9 === 0 || id % 9 === 8);
    },

    isTerminalOrHonor(id) {
      return id >= 27 || this.isTerminal(id);
    },

    isGreen(id) {
      return [19, 20, 21, 23, 25, 32].includes(id);
    },

    isValid(id) {
      return Number.isInteger(id) && id >= 0 && id <= 33;
    }
  };

  R.counts = function (tiles) {
    const c = Array(34).fill(0);

    for (const t of tiles || []) {
      const id = typeof t === "number" ? t : t.id;

      if (!R.tile.isValid(id))
        throw new Error("不正な牌ID: " + id);

      c[id]++;
    }

    return c;
  };

  R.normalizeTiles = function (tiles) {
    return (tiles || []).map(t =>
      typeof t === "number" ? t : t.id
    );
  };

  // -------------------------------------------------------
  // 2. TILE WALL
  // -------------------------------------------------------

  R.createWall = function (sanma = false) {
    const wall = [];

    for (let id = 0; id < 34; id++) {
      if (sanma && id >= 1 && id <= 7)
        continue;

      for (let n = 0; n < 4; n++) {
        wall.push({
          id,
          red:
            (id === 4 || id === 13 || id === 22) &&
            n === 0
        });
      }
    }

    return R.shuffle(wall);
  };

  R.shuffle = function (array) {
    const a = [...array];

    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }

    return a;
  };

  // -------------------------------------------------------
  // 3. MELD UTILITIES
  // -------------------------------------------------------

  R.isOpen = function (melds) {
    return (melds || []).some(m => m.open === true);
  };

  R.meldTiles = function (meld) {
    return (meld.tiles || []).map(t =>
      typeof t === "number" ? t : t.id
    );
  };

  R.validateMelds = function (melds) {
    for (const m of melds || []) {
      const tiles = R.meldTiles(m);

      if (!["chi", "pon", "kan", "ankan", "kakan"].includes(m.type))
        throw new Error("不明な面子タイプ");

      if (tiles.length !== 3 && tiles.length !== 4)
        throw new Error("面子の牌数が不正です");

      if (!tiles.every(R.tile.isValid))
        throw new Error("面子に不正な牌があります");
    }

    return true;
  };

  function meldCount(melds) {
    return (melds || []).length;
  }

  // -------------------------------------------------------
  // 4. HAND DECOMPOSITION
  // -------------------------------------------------------

  function standardDecompositions(counts, needed, current, result) {
    let first = counts.findIndex(n => n > 0);

    if (first === -1) {
      if (needed === 0)
        result.push(current.map(x => ({ ...x })));
      return;
    }

    if (needed <= 0)
      return;

    // Triplet
    if (counts[first] >= 3) {
      counts[first] -= 3;

      current.push({
        type: "pon",
        tiles: [first, first, first],
        open: false
      });

      standardDecompositions(
        counts, needed - 1, current, result
      );

      current.pop();
      counts[first] += 3;
    }

    // Sequence
    if (
      first < 27 &&
      first % 9 <= 6 &&
      counts[first + 1] > 0 &&
      counts[first + 2] > 0
    ) {
      counts[first]--;
      counts[first + 1]--;
      counts[first + 2]--;

      current.push({
        type: "chi",
        tiles: [first, first + 1, first + 2],
        open: false
      });

      standardDecompositions(
        counts, needed - 1, current, result
      );

      current.pop();

      counts[first]++;
      counts[first + 1]++;
      counts[first + 2]++;
    }
  }

  R.decompose = function (hand, melds = []) {
    const tiles = R.normalizeTiles(hand);
    const fixed = [...melds];

    R.validateMelds(fixed);

    if (tiles.length + fixed.reduce(
      (n, m) => n + R.meldTiles(m).length, 0
    ) !== 14) {
      return [];
    }

    const needed = 4 - fixed.length;

    if (needed < 0)
      return [];

    const counts = R.counts(tiles);
    const results = [];

    for (let pair = 0; pair < 34; pair++) {
      if (counts[pair] < 2)
        continue;

      counts[pair] -= 2;

      const groups = [];

      standardDecompositions(
        counts, needed, [], groups
      );

      for (const group of groups) {
        results.push({
          pair,
          groups: [...fixed, ...group]
        });
      }

      counts[pair] += 2;
    }

    return results;
  };

  R.isChiitoitsu = function (hand, melds = []) {
    if (melds.length)
      return false;

    const c = R.counts(hand);

    return c.filter(n => n === 2).length === 7 &&
      c.every(n => n === 0 || n === 2);
  };

  R.isKokushi = function (hand, melds = []) {
    if (melds.length)
      return false;

    const c = R.counts(hand);

    const required = [
      0, 8, 9, 17, 18, 26,
      27, 28, 29, 30, 31, 32, 33
    ];

    if (hand.length !== 14)
      return false;

    return required.every(id => c[id] >= 1) &&
      required.some(id => c[id] >= 2) &&
      c.every((n, id) =>
        required.includes(id) || n === 0
      );
  };

  R.isAgari = function (hand, melds = []) {
    const tiles = R.normalizeTiles(hand);

    if (tiles.length + melds.reduce(
      (n, m) => n + R.meldTiles(m).length, 0
    ) !== 14) {
      return false;
    }

    return R.decompose(tiles, melds).length > 0 ||
      R.isChiitoitsu(tiles, melds) ||
      R.isKokushi(tiles, melds);
  };

  // -------------------------------------------------------
  // 5. TENPAI
  // -------------------------------------------------------

  R.waits = function (hand, melds = [], sanma = false) {
    const waits = [];
    const tiles = R.normalizeTiles(hand);
    const counts = R.counts(tiles);

    for (let id = 0; id < 34; id++) {
      if (sanma && id >= 1 && id <= 7)
        continue;

      if (counts[id] >= 4)
        continue;

      if (R.isAgari([...tiles, id], melds))
        waits.push(id);
    }

    return waits;
  };

  R.isTenpai = function (hand, melds = [], sanma = false) {
    return R.waits(hand, melds, sanma).length > 0;
  };

  // -------------------------------------------------------
  // 6. YAKU UTILITIES
  // -------------------------------------------------------

  function groupIsTriplet(g) {
    return g.type === "pon" ||
      g.type === "kan" ||
      g.type === "ankan" ||
      g.type === "kakan";
  }

  function groupIsSequence(g) {
    return g.type === "chi";
  }

  function isClosed(melds, riichi) {
    return !R.isOpen(melds);
  }

  function allSimple(ids) {
    return ids.every(id =>
      id < 27 && id % 9 >= 1 && id % 9 <= 7
    );
  }

  function allTerminalOrHonor(ids) {
    return ids.every(id => R.tile.isTerminalOrHonor(id));
  }

  function allHonors(ids) {
    return ids.every(id => id >= 27);
  }

  function allTerminals(ids) {
    return ids.every(id => id < 27 && R.tile.isTerminal(id));
  }

  function allGreen(ids) {
    return ids.every(id => R.tile.isGreen(id));
  }

  function allSameSuit(ids) {
    const suits = new Set(ids.map(id => R.tile.suit(id)));
    return suits.size === 1;
  }

  function suitedSuits(ids) {
    return new Set(
      ids.filter(id => id < 27).map(id => R.tile.suit(id))
    );
  }

  function sequenceKey(g) {
    return g.tiles[0];
  }

  function countYakuhai(ids, pair, groups, ctx) {
    let han = 0;
    const names = [];

    const valueTiles = [31, 32, 33];

    if (ctx.seatWind !== undefined)
      valueTiles.push(27 + ctx.seatWind);

    if (ctx.roundWind !== undefined)
      valueTiles.push(27 + ctx.roundWind);

    for (const id of new Set(valueTiles)) {
      if (groups.some(g =>
        groupIsTriplet(g) && g.tiles[0] === id
      )) {
        han++;
        names.push("役牌 " + R.tile.name(id));
      }
    }

    return { han, names };
  }

  // -------------------------------------------------------
  // 7. YAKU DETECTION
  // -------------------------------------------------------

  R.detectYaku = function (
    hand,
    melds = [],
    context = {},
    decomposition = null
  ) {
    const ids = R.normalizeTiles(hand);
    const closed = isClosed(melds, context.riichi);
    const dec = decomposition ||
      R.decompose(ids, melds)[0];

    const result = [];
    const add = (name, han) => {
      if (han > 0)
        result.push({ name, han });
    };

    if (R.isKokushi(ids, melds)) {
      return [{ name: "国士無双", han: 13, yakuman: true }];
    }

    if (context.daburuRiichi)
      add("ダブル立直", 2);
    else if (context.riichi && closed)
      add("立直", 1);

    if (context.ippatsu && context.riichi && closed)
      add("一発", 1);

    if (context.tsumo && closed)
      add("門前清自摸和", 1);

    if (context.rinshan)
      add("嶺上開花", 1);

    if (context.chankan)
      add("槍槓", 1);

    if (context.haitei)
      add("海底摸月", 1);

    if (context.houtei)
      add("河底撈魚", 1);

    if (R.isChiitoitsu(ids, melds)) {
      add("七対子", 2);

      if (allSimple(ids))
        add("断么九", 1);

      if (allHonors(ids))
        add("字一色", 13);

      return result;
    }

    if (!dec)
      return result;

    const groups = dec.groups;
    const pair = dec.pair;

    const groupTiles = groups.flatMap(g => g.tiles);
    const allIds = [...groupTiles, pair, pair];

    if (allSimple(allIds))
      add("断么九", 1);

    const yakuhai = countYakuhai(
      allIds, pair, groups, context
    );

    yakuhai.names.forEach(name => add(name, 1));

    const sequences = groups.filter(groupIsSequence);
    const triplets = groups.filter(groupIsTriplet);

    if (triplets.length === 4)
      add("対々和", 2);

    if (triplets.filter(g => !g.open).length >= 3)
      add("三暗刻", 2);

    if (groups.filter(g =>
      g.type === "kan" ||
      g.type === "ankan" ||
      g.type === "kakan"
    ).length >= 3)
      add("三槓子", 2);

    // Sanshoku doujun
    for (let n = 0; n <= 6; n++) {
      if ([0, 1, 2].every(suit =>
        sequences.some(g =>
          g.tiles[0] === suit * 9 + n
        )
      )) {
        add("三色同順", closed ? 2 : 1);
        break;
      }
    }

    // Ittsu
    for (let suit = 0; suit < 3; suit++) {
      const starts = [0, 3, 6].map(n => suit * 9 + n);

      if (starts.every(n =>
        sequences.some(g => g.tiles[0] === n)
      )) {
        add("一気通貫", closed ? 2 : 1);
        break;
      }
    }

    // Iipeikou / Ryanpeikou
    if (closed) {
      const keys = sequences.map(sequenceKey);
      const pairs = keys.reduce((n, key, i) =>
        n + (keys.indexOf(key) < i ? 1 : 0), 0);

      if (pairs >= 2)
        add("二盃口", 3);
      else if (pairs >= 1)
        add("一盃口", 1);
    }

    const allTiles = allIds;
    const hasHonor = allTiles.some(id => id >= 27);
    const hasTerminal = allTiles.some(id =>
      id < 27 && R.tile.isTerminal(id)
    );

    const hasSimple = allTiles.some(id =>
      id < 27 && !R.tile.isTerminal(id)
    );

    const hasSequence = sequences.length > 0;
    const everyGroupHasTerminalOrHonor =
      groups.every(g =>
        g.tiles.some(id => R.tile.isTerminalOrHonor(id))
      ) &&
      R.tile.isTerminalOrHonor(pair);

    if (everyGroupHasTerminalOrHonor && hasSequence) {
      if (!hasHonor)
        add("純全帯么九", closed ? 3 : 2);
      else
        add("混全帯么九", closed ? 2 : 1);
    }

    if (!hasSequence && allTerminalOrHonor(allTiles))
      add("混老頭", 2);

    if (allTerminals(allTiles))
      add("清老頭", 13);

    if (allHonors(allTiles))
      add("字一色", 13);

    if (allGreen(allTiles))
      add("緑一色", 13);

    const suits = suitedSuits(allTiles);

    if (suits.size === 1) {
      if (!hasHonor)
        add("清一色", closed ? 6 : 5);
      else
        add("混一色", closed ? 3 : 2);
    }

    // Shousangen
    const dragonTriplets = triplets.filter(g =>
      [31, 32, 33].includes(g.tiles[0])
    );

    if (dragonTriplets.length === 2 &&
        [31, 32, 33].includes(pair))
      add("小三元", 2);

    // Yakuman: Daisangen
    if (dragonTriplets.length === 3)
      add("大三元", 13);

    // Yakuman: winds
    const windTriplets = triplets.filter(g =>
      g.tiles[0] >= 27 && g.tiles[0] <= 30
    );

    if (windTriplets.length === 4)
      add("大四喜", 26);
    else if (windTriplets.length === 3 &&
             pair >= 27 && pair <= 30)
      add("小四喜", 13);

    // Chuuren Poutou
    if (closed && !hasHonor && allSameSuit(allIds)) {
      const suit = Math.floor(allIds[0] / 9);
      const c = Array(9).fill(0);

      allIds.forEach(id => c[id - suit * 9]++);

      const base = [3,1,1,1,1,1,1,1,3];

      if (c.every((n, i) => n >= base[i]))
        add("九蓮宝燈", 13);
    }

    // Suuankou
    if (closed &&
        triplets.filter(g => !g.open).length === 4)
      add("四暗刻", 13);

    // Pinfu
    const pairValue =
      pair >= 31 ||
      pair === 27 + (context.seatWind || 0) ||
      pair === 27 + (context.roundWind || 0);

    const allSequences =
      groups.every(g => groupIsSequence(g));

    if (closed && allSequences && !pairValue &&
        context.tsumo && context.pinfuEligible)
      add("平和", 1);

    return result;
  };

  // -------------------------------------------------------
  // 8. FU CALCULATION
  // -------------------------------------------------------

  R.calculateFu = function (
    hand,
    melds = [],
    context = {},
    decomposition = null
  ) {
    if (R.isChiitoitsu(hand, melds))
      return 25;

    const dec = decomposition ||
      R.decompose(hand, melds)[0];

    if (!dec)
      return 0;

    const closed = !R.isOpen(melds);

    if (context.pinfu && context.tsumo)
      return 20;

    let fu = 20;

    if (closed && !context.tsumo)
      fu += 10;

    if (context.tsumo)
      fu += 2;

    const pair = dec.pair;

    if ([31, 32, 33].includes(pair))
      fu += 2;

    if (pair === 27 + (context.seatWind || 0))
      fu += 2;

    if (pair === 27 + (context.roundWind || 0))
      fu += 2;

    for (const g of dec.groups) {
      if (!groupIsTriplet(g))
        continue;

      const id = g.tiles[0];
      const terminal = R.tile.isTerminalOrHonor(id);
      const kan = g.tiles.length === 4;
      const open = g.open && !(
        g.type === "ankan"
      );

      let value = 2;

      if (terminal) value *= 2;
      if (kan) value *= 4;
      if (!open) value *= 2;

      fu += value;
    }

    if (context.waitType === "tanki" ||
        context.waitType === "kanchan" ||
        context.waitType === "penchan")
      fu += 2;

    if (fu === 20 && !context.tsumo)
      fu = 30;

    return Math.ceil(fu / 10) * 10;
  };

  // -------------------------------------------------------
  // 9. DORA
  // -------------------------------------------------------

  R.nextDora = function (indicator) {
    if (indicator >= 27) {
      if (indicator <= 30)
        return 27 + ((indicator - 27 + 1) % 4);

      return 31 + ((indicator - 31 + 1) % 3);
    }

    const suit = Math.floor(indicator / 9);
    const rank = indicator % 9;

    return suit * 9 + ((rank + 1) % 9);
  };

  R.countDora = function (
    hand,
    melds = [],
    indicators = [],
    uraIndicators = [],
    riichi = false
  ) {
    const tiles = [
      ...R.normalizeTiles(hand),
      ...melds.flatMap(R.meldTiles)
    ];

    const countIndicators = list =>
      list.reduce((total, indicator) => {
        const dora = R.nextDora(indicator);
        return total + tiles.filter(id => id === dora).length;
      }, 0);

    let dora = countIndicators(indicators);

    const red = (hand || []).filter(t =>
      typeof t === "object" && t.red
    ).length;

    dora += red;

    if (riichi)
      dora += countIndicators(uraIndicators);

    return dora;
  };

  // -------------------------------------------------------
  // 10. SCORE CALCULATION
  // -------------------------------------------------------

  R.basePoints = function (han, fu, yakuman = false) {
    if (yakuman)
      return 8000;

    if (han <= 0)
      return 0;

    if (han >= 13)
      return 8000;

    if (han >= 11)
      return 6000;

    if (han >= 8)
      return 4000;

    if (han >= 6)
      return 3000;

    if (han >= 5)
      return 2000;

    const raw = fu * Math.pow(2, han + 2);

    return Math.min(2000, raw);
  };

  R.calculateScore = function ({
    han,
    fu,
    dealer = false,
    tsumo = false,
    sanma = false,
    yakuman = false,
    honba = 0
  }) {
    if (han <= 0 && !yakuman)
      throw new Error("役がないため和了できません");

    const base = R.basePoints(han, fu, yakuman);
    const ceil100 = n => Math.ceil(n / 100) * 100;

    let payments = {};
    let total = 0;

    if (!tsumo) {
      const points = ceil100(base * (dealer ? 6 : 4));
      total = points + honba * 300;
      payments.ron = total;
    } else if (dealer) {
      const each = ceil100(base * 2);
      total = each * (sanma ? 2 : 3) +
        honba * 100 * (sanma ? 2 : 3);
      payments.each = each + honba * 100;
    } else {
      const dealerPay = ceil100(base * 2);
      const otherPay = ceil100(base);

      if (sanma) {
        total = dealerPay + otherPay + honba * 200;
        payments.dealer = dealerPay + honba * 100;
        payments.other = otherPay + honba * 100;
      } else {
        total = dealerPay + otherPay * 2 + honba * 300;
        payments.dealer = dealerPay + honba * 100;
        payments.nonDealer = otherPay + honba * 100;
      }
    }

    return {
      han,
      fu,
      basePoints: base,
      total,
      payments
    };
  };

  // -------------------------------------------------------
  // 11. FULL HAND EVALUATION
  // -------------------------------------------------------

  R.evaluate = function (
    hand,
    melds = [],
    context = {}
  ) {
    if (!R.isAgari(hand, melds)) {
      return {
        win: false,
        reason: "和了形ではありません"
      };
    }

    const candidates = [];
    const decompositions = R.decompose(hand, melds);

    for (const dec of decompositions) {
      const yaku = R.detectYaku(
        hand, melds, context, dec
      );

      const yakuman = yaku.some(y => y.yakuman);

      const han = yaku.reduce((n, y) => n + y.han, 0);

      if (han <= 0)
        continue;

      const fu = R.calculateFu(
        hand, melds, context, dec
      );

      const dora = R.countDora(
        hand,
        melds,
        context.doraIndicators || [],
        context.uraIndicators || [],
        !!context.riichi
      );

      const totalHan = han + dora;

      const score = R.calculateScore({
        han: totalHan,
        fu,
        dealer: !!context.dealer,
        tsumo: !!context.tsumo,
        sanma: !!context.sanma,
        yakuman,
        honba: context.honba || 0
      });

      candidates.push({
        win: true,
        yaku,
        han,
        dora,
        totalHan,
        fu,
        score,
        decomposition: dec
      });
    }

    if (!candidates.length) {
      return {
        win: false,
        reason: "役がありません"
      };
    }

    candidates.sort((a, b) =>
      b.score.total - a.score.total ||
      b.totalHan - a.totalHan ||
      b.fu - a.fu
    );

    return candidates[0];
  };

  // -------------------------------------------------------
  // 12. EXPORTED API
  // -------------------------------------------------------

  R.version = "1.0.0";

  root.MahjongRule = Object.freeze(R);

})(typeof window !== "undefined" ? window : globalThis);
