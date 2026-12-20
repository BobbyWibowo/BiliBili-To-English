(function () {
  const ROOT = (window.BTE = window.BTE || {});
  const INLINE_CONFIDENCE = 0.8;
  const GROUP_ORDER = ["characters", "nameParts", "elements", "reactions", "nations", "npcs", "generic"];
  const GAMES = {
    genshin: {
      id: "genshin",
      title: "Genshin Impact",
      kb: "genshin-glossary",
      gameVersion: "7.3",
      groups: {
        characters: [
      ["爱诺", "Aino", 0.55],
      ["阿贝多", "Albedo", 0.92],
      ["艾尔海森", "Alhaitham", 0.97],
      ["埃洛伊", "Aloy", 0.92],
      ["阿罗夏", "Alyosha", 0.92],
      ["安柏", "Amber", 0.55],
      ["安娜丝塔夏", "Anastasya", 0.99],
      ["荒泷一斗", "Arataki Itto", 0.97],
      ["阿蕾奇诺", "Arlecchino", 0.97],
      ["白术", "Baizhu", 0.35],
      ["芭芭拉", "Barbara", 0.92],
      ["北斗", "Beidou", 0.35],
      ["班尼特", "Bennett", 0.92],
      ["坎蒂丝", "Candace", 0.92],
      ["夏洛蒂", "Charlotte", 0.92],
      ["恰斯卡", "Chasca", 0.92],
      ["夏沃蕾", "Chevreuse", 0.92],
      ["千织", "Chiori", 0.55],
      ["重云", "Chongyun", 0.55],
      ["茜特菈莉", "Citlali", 0.97],
      ["克洛琳德", "Clorinde", 0.97],
      ["柯莱", "Collei", 0.55],
      ["哥伦比娅", "Columbina", 0.97],
      ["赛诺", "Cyno", 0.55],
      ["塔利雅", "Dahlia", 0.92],
      ["达妮卡", "Danica", 0.92],
      ["迪希雅", "Dehya", 0.92],
      ["迪卢克", "Diluc", 0.92],
      ["迪奥娜", "Diona", 0.92],
      ["多莉", "Dori", 0.55],
      ["杜林", "Durin", 0.55],
      ["艾梅莉埃", "Emilie", 0.97],
      ["爱可菲", "Escoffier", 0.92],
      ["优菈", "Eula", 0.55],
      ["珐露珊", "Faruzan", 0.92],
      ["菲谢尔", "Fischl", 0.92],
      ["菲林斯", "Flins", 0.92],
      ["菲米尼", "Freminet", 0.92],
      ["芙宁娜", "Furina", 0.92],
      ["嘉明", "Gaming", 0.35],
      ["甘雨", "Ganyu", 0.35],
      ["五郎", "Gorou", 0.35],
      ["胡桃", "Hu Tao", 0.35],
      ["伊安珊", "Iansan", 0.92],
      ["伊法", "Ifa", 0.55],
      ["叶洛亚", "Illuga", 0.92],
      ["伊涅芙", "Ineffa", 0.92],
      ["雅珂达", "Jahoda", 0.92],
      ["琴", "Jean", 0.2],
      ["卡齐娜", "Kachina", 0.92],
      ["枫原万叶", "Kaedehara Kazuha", 0.97],
      ["凯亚", "Kaeya", 0.55],
      ["神里绫华", "Kamisato Ayaka", 0.97],
      ["神里绫人", "Kamisato Ayato", 0.97],
      ["卡维", "Kaveh", 0.55],
      ["刻晴", "Keqing", 0.55],
      ["基尼奇", "Kinich", 0.92],
      ["绮良良", "Kirara", 0.92],
      ["可莉", "Klee", 0.55],
      ["九条裟罗", "Kujou Sara", 0.97],
      ["久岐忍", "Kuki Shinobu", 0.92],
      ["蓝砚", "Lan Yan", 0.55],
      ["菈乌玛", "Lauma", 0.92],
      ["莱依拉", "Layla", 0.92],
      ["莉奈娅", "Linnea", 0.92],
      ["丽莎", "Lisa", 0.35],
      ["洛恩", "Lohen", 0.55],
      ["琳妮特", "Lynette", 0.92],
      ["林尼", "Lyney", 0.55],
      ["奇偶·男性", "Manekin", 0.35],
      ["奇偶·女性", "Manekina", 0.35],
      ["玛薇卡", "Mavuika", 0.92],
      ["米卡", "Mika", 0.55],
      ["米提亚", "Mitya", 0.92],
      ["莫娜", "Mona", 0.35],
      ["玛拉妮", "Mualani", 0.92],
      ["纳西妲", "Nahida", 0.92],
      ["娜维娅", "Navia", 0.92],
      ["奈芙尔", "Nefer", 0.92],
      ["那维莱特", "Neuvillette", 0.97],
      ["尼可", "Nicole", 0.55],
      ["妮露", "Nilou", 0.55],
      ["凝光", "Ningguang", 0.55],
      ["诺艾尔", "Noelle", 0.92],
      ["奥黛塔", "Odette", 0.92],
      ["欧洛伦", "Ororon", 0.92],
      ["布伦妮", "Prune", 0.92],
      ["七七", "Qiqi", 0.35],
      ["雷电将军", "Raiden Shogun", 0.97],
      ["雷泽", "Razor", 0.55],
      ["罗莎莉亚", "Rosaria", 0.97],
      ["桑多涅", "Sandrone", 0.92],
      ["珊瑚宫心海", "Sangonomiya Kokomi", 0.99],
      ["早柚", "Sayu", 0.55],
      ["赛索斯", "Sethos", 0.92],
      ["申鹤", "Shenhe", 0.55],
      ["鹿野院平藏", "Shikanoin Heizou", 0.99],
      ["希格雯", "Sigewinne", 0.92],
      ["丝柯克", "Skirk", 0.92],
      ["砂糖", "Sucrose", 0.35],
      ["达达利亚", "Tartaglia", 0.97],
      ["托马", "Thoma", 0.55],
      ["提纳里", "Tighnari", 0.92],
      ["旅行者", "Traveler", 0.3],
      ["瓦列里", "Valeriy", 0.92],
      ["瓦雷莎", "Varesa", 0.92],
      ["法尔伽", "Varka", 0.92],
      ["温迪", "Venti", 0.55],
      ["薇斯纳", "Vesna", 0.92],
      ["沃雅妮莎", "Vodyanitsa", 0.97],
      ["流浪者", "Wanderer", 0.3],
      ["莱欧斯利", "Wriothesley", 0.97],
      ["香菱", "Xiangling", 0.35],
      ["闲云", "Xianyun", 0.35],
      ["魈", "Xiao", 0.2],
      ["希诺宁", "Xilonen", 0.92],
      ["行秋", "Xingqiu", 0.55],
      ["辛焱", "Xinyan", 0.55],
      ["八重神子", "Yae Miko", 0.97],
      ["烟绯", "Yanfei", 0.55],
      ["瑶瑶", "Yaoyao", 0.55],
      ["夜兰", "Yelan", 0.55],
      ["宵宫", "Yoimiya", 0.55],
      ["梦见月瑞希", "Yumemizuki Mizuki", 0.99],
      ["云堇", "Yun Jin", 0.55],
      ["钟离", "Zhongli", 0.55],
      ["兹白", "Zibai", 0.55],
    ],
    nameParts: [
      ["荒泷", "Arataki", 0.55],
      ["绫华", "Ayaka", 0.4],
      ["绫人", "Ayato", 0.4],
      ["平藏", "Heizou", 0.35],
      ["胡", "Hu", 0.15],
      ["一斗", "Itto", 0.25],
      ["堇", "Jin", 0.18],
      ["枫原", "Kaedehara", 0.5],
      ["神里", "Kamisato", 0.45],
      ["万叶", "Kazuha", 0.3],
      ["心海", "Kokomi", 0.35],
      ["九条", "Kujou", 0.3],
      ["久岐", "Kuki", 0.45],
      ["蓝", "Lan", 0.15],
      ["神子", "Miko", 0.25],
      ["瑞希", "Mizuki", 0.4],
      ["雷电", "Raiden", 0.28],
      ["珊瑚宫", "Sangonomiya", 0.72],
      ["裟罗", "Sara", 0.4],
      ["鹿野院", "Shikanoin", 0.86],
      ["忍", "Shinobu", 0.12],
      ["将军", "Shogun", 0.15],
      ["桃", "Tao", 0.2],
      ["八重", "Yae", 0.28],
      ["砚", "Yan", 0.2],
      ["梦见月", "Yumemizuki", 0.5],
      ["云", "Yun", 0.15],
    ],
    elements: [
      ["风", "Anemo", 0.15],
      ["风元素", "Anemo", 0.9],
      ["冰", "Cryo", 0.15],
      ["冰元素", "Cryo", 0.9],
      ["草", "Dendro", 0.15],
      ["草元素", "Dendro", 0.9],
      ["雷", "Electro", 0.15],
      ["雷元素", "Electro", 0.9],
      ["元素", "Element", 0.45],
      ["岩", "Geo", 0.15],
      ["岩元素", "Geo", 0.9],
      ["水", "Hydro", 0.15],
      ["水元素", "Hydro", 0.9],
      ["火", "Pyro", 0.15],
      ["火元素", "Pyro", 0.9],
    ],
    reactions: [
      ["超激化", "Aggravate", 0.88],
      ["增幅反应", "Amplifying Reaction", 0.88],
      ["绽放", "Bloom", 0.4],
      ["烈绽放", "Burgeon", 0.9],
      ["燃烧", "Burning", 0.35],
      ["激化反应", "Catalyze Reaction", 0.88],
      ["结晶", "Crystallize", 0.4],
      ["感电", "Electro-Charged", 0.4],
      ["元素反应", "Elemental Reaction", 0.94],
      ["冻结", "Frozen", 0.35],
      ["超绽放", "Hyperbloom", 0.9],
      ["月曜反应", "Lunar Reaction", 0.9],
      ["月绽放", "Lunar-Bloom", 0.92],
      ["月感电", "Lunar-Charged", 0.92],
      ["月结晶", "Lunar-Crystallize", 0.92],
      ["融化", "Melt", 0.35],
      ["超载", "Overloaded", 0.4],
      ["原激化", "Quicken", 0.9],
      ["碎冰", "Shatter", 0.4],
      ["蔓激化", "Spread", 0.9],
      ["星烁反应", "Stellar Glimmer Reaction", 0.92],
      ["星扩散", "Stellar Swirl", 0.9],
      ["星超导", "Stellar-Conduct", 0.92],
      ["超导", "Superconduct", 0.4],
      ["扩散", "Swirl", 0.35],
      ["剧变反应", "Transformative Reaction", 0.9],
      ["蒸发", "Vaporize", 0.35],
    ],
    nations: [
      ["阿卡狄亚", "Arcadia", 0.92],
      ["白夜国", "Byakuyakoku", 0.9],
      ["奇琴乌图", "Chichen Uctokah", 0.94],
      ["德尔斐·皮托呢", "Delphi Pytho", 0.88],
      ["渊下宫", "Enkanomiya", 0.94],
      ["枫丹", "Fontaine", 0.55],
      ["亥珀波瑞亚", "Hyperborea", 0.96],
      ["稻妻", "Inazuma", 0.55],
      ["坎瑞亚", "Khaenri'ah", 0.94],
      ["琅玕", "Lang-Gan", 0.55],
      ["璃月", "Liyue", 0.55],
      ["蒙德", "Mondstadt", 0.55],
      ["纳塔", "Natlan", 0.55],
      ["纳塔兰提亚", "Natlantea", 0.94],
      ["挪德卡莱", "Nod-Krai", 0.96],
      ["奥奇卡纳塔", "Ochkanatlan", 0.94],
      ["旧蒙德", "Old Mondstadt", 0.88],
      ["雷穆利亚", "Remuria", 0.94],
      ["芬德尼尔", "Sal Vindagnyr", 0.86],
      ["沙尔·芬德尼尔", "Sal Vindagnyr", 0.88],
      ["至冬", "Snezhnaya", 0.5],
      ["须弥", "Sumeru", 0.5],
      ["提瓦特", "Teyvat", 0.95],
    ],
    npcs: [
      ["爱丽丝", "Alice", 0.85],
      ["安德留斯", "Andrius", 0.97],
      ["兰那罗", "Aranara", 0.9],
      ["阿斯莫代", "Asmoday", 0.97],
      ["若陀龙王", "Azhdaha", 0.97],
      ["巴巴托斯", "Barbatos", 0.97],
      ["巴尔泽布", "Beelzebul", 0.97],
      ["弥怒", "Bonanus", 0.55],
      ["浮舍", "Bosacius", 0.55],
      ["布耶尔", "Buer", 0.92],
      ["戴因斯雷布", "Dainsleif", 0.99],
      ["迭卡拉庇安", "Decarabian", 0.99],
      ["特瓦林", "Dvalin", 0.92],
      ["厄歌莉娅", "Egeria", 0.97],
      ["雷电影", "Ei", 0.9],
      ["芙卡洛斯", "Focalors", 0.97],
      ["花神", "Goddess of Flowers", 0.35],
      ["大慈树王", "Greater Lord Rukkhadevata", 0.95],
      ["归终", "Guizhong", 0.55],
      ["锅巴", "Guoba", 0.55],
      ["赫布里穆", "Haborym", 0.97],
      ["赫乌莉亚", "Havria", 0.97],
      ["天理", "Heavenly Principles", 0.45],
      ["卡皮塔诺", "Il Capitano", 0.94],
      ["多托雷", "Il Dottore", 0.92],
      ["应达", "Indarias", 0.55],
      ["伊斯塔露", "Istaroth", 0.97],
      ["菅名卡帕奇莉", "Kanna Kapatcir", 0.99],
      ["凯瑟琳", "Katheryne", 0.92],
      ["赤王", "King Deshret", 0.5],
      ["狐斋宫", "Kitsune Saiguu", 0.92],
      ["罗莎琳", "La Signora", 0.9],
      ["女士", "La Signora", 0.18],
      ["席诺拉", "La Signora", 0.92],
      ["小吉祥草王", "Lesser Lord Kusanali", 0.97],
      ["立本", "Liben", 0.55],
      ["萍姥姥", "Madame Ping", 0.92],
      ["雷电真", "Makoto", 0.9],
      ["马科修斯", "Marchosius", 0.97],
      ["伐难", "Menogias", 0.55],
      ["理水叠山真君", "Moon Carver", 0.99],
      ["摩拉克斯", "Morax", 0.97],
      ["削月筑阳真君", "Mountain Shaper", 0.99],
      ["纳贝里士", "Naberius", 0.97],
      ["尼伯龙根", "Nibelung", 0.97],
      ["奥奇坎", "Och-Kan", 0.92],
      ["奥罗巴斯", "Orobashi", 0.97],
      ["奥赛尔", "Osial", 0.92],
      ["派蒙", "Paimon", 0.55],
      ["潘塔罗涅", "Pantalone", 0.97],
      ["法涅斯", "Phanes", 0.92],
      ["皮耶罗", "Pierro", 0.92],
      ["原初的那一位", "Primordial One", 0.96],
      ["普契涅拉", "Pulcinella", 0.97],
      ["雷穆斯", "Remus", 0.9],
      ["岩王帝君", "Rex Lapis", 0.95],
      ["莱茵多特", "Rhinedottir", 0.97],
      ["若娜瓦", "Ronova", 0.92],
      ["鲁斯坦", "Rostam", 0.9],
      ["死之执政", "Ruler of Death", 0.9],
      ["生之执政", "Ruler of Life", 0.9],
      ["空之执政", "Ruler of Space", 0.9],
      ["时间之执政", "Ruler of Time", 0.9],
      ["笹百合", "Sasayuri", 0.92],
      ["天理的维系者", "Sustainer of Heavenly Principles", 0.98],
      ["蒂玛乌斯", "Timaeus", 0.97],
      ["提米", "Timmie", 0.55],
      ["冰神", "Tsaritsa", 0.3],
      ["冰之女皇", "Tsaritsa", 0.95],
      ["温妮莎", "Vennessa", 0.9],
      ["希巴拉克", "Xbalanque", 0.97],
      ["修库特尔", "Xiuhcoatl", 0.97],
    ],
        generic: [
          ["原神", "Genshin Impact", 1],
        ],
      },
    },
    honkaiStarRail: {
      id: "honkai-star-rail",
      title: "Honkai: Star Rail",
      kb: "honkai-star-rail-glossary",
      gameVersion: null,
      groups: {
        generic: [
          ["崩坏：星穹铁道", "Honkai: Star Rail", 1],
        ],
      },
    },
    zenlessZoneZero: {
      id: "zenless-zone-zero",
      title: "Zenless Zone Zero",
      kb: "zenless-zone-zero-glossary",
      gameVersion: null,
      groups: {
        generic: [
          ["绝区零", "Zenless Zone Zero", 1],
        ],
      },
    },
    petitPlanet: {
      id: "petit-planet",
      title: "Petit Planet",
      kb: "petit-planet-glossary",
      gameVersion: null,
      groups: {
        generic: [
          ["星布谷地", "Petit Planet", 1],
        ],
      },
    },
  };
  const GAME_ORDER = ["genshin", "honkaiStarRail", "zenlessZoneZero", "petitPlanet"];

  function normalizeNfc(value) {
    const text = String(value || "");
    if (!text || !/[\u0080-\uffff]/.test(text)) return text;
    const normalized = text.normalize("NFC");
    return normalized === text ? text : normalized;
  }

  GAME_ORDER.forEach((gameId) => {
    const game = GAMES[gameId];
    Object.keys(game.groups).forEach((group) => {
      game.groups[group] = game.groups[group].map(([zh, en, confidence]) => [
        normalizeNfc(zh),
        normalizeNfc(en),
        confidence,
      ]);
    });
  });

  const TOKEN_ALPHABET = "BCDFGHJKLMNPQRSTVWXYZ";
  const TOKEN_LENGTH = 8;
  const PROTECTED_TOKEN_RE = /BTG[BCDFGHJKLMNPQRSTVWXYZ]{8}/gi;
  let INDEX = null;

  function hash32(value) {
    let hash = 0x811c9dc5;
    for (let index = 0; index < value.length; index += 1) {
      hash ^= value.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash >>> 0;
  }

  function encodeToken(value) {
    let out = "";
    let remaining = value >>> 0;
    for (let index = 0; index < TOKEN_LENGTH; index += 1) {
      out = TOKEN_ALPHABET.charAt(remaining % TOKEN_ALPHABET.length) + out;
      remaining = Math.floor(remaining / TOKEN_ALPHABET.length);
    }
    return out;
  }

  function ensureIndex() {
    if (INDEX) return INDEX;
    const ALL = [];
    const BY_NAME = new Map();
    const INLINE_BY_NAME = new Map();
    GAME_ORDER.forEach((gameId) => {
      const game = GAMES[gameId];
      const groupNames = GROUP_ORDER.concat(
        Object.keys(game.groups).filter((group) => !GROUP_ORDER.includes(group))
      );
      groupNames.forEach((group) => {
        const rows = game.groups[group];
        if (!rows) return;
        rows.forEach(([zh, en, confidence]) => {
          ALL.push([zh, en, confidence, group, gameId]);
          BY_NAME.set(zh, { en, confidence, gameId, group });
          if (confidence >= INLINE_CONFIDENCE) INLINE_BY_NAME.set(zh, en);
        });
      });
    });
    const INLINE = Array.from(INLINE_BY_NAME.keys()).sort(
      (a, b) => Array.from(b).length - Array.from(a).length || a.localeCompare(b, "zh")
    );
    const TOKEN_BY_ZH = new Map();
    const EN_BY_TOKEN = new Map();
    const usedTokens = new Set();
    INLINE.forEach((zh) => {
      const en = INLINE_BY_NAME.get(zh);
      let salt = 0;
      let token = "";
      do {
        token = `BTG${encodeToken(hash32(`${zh}\u0000${en}\u0000${salt}`))}`;
        salt += 1;
      } while (usedTokens.has(token));
      usedTokens.add(token);
      TOKEN_BY_ZH.set(zh, token);
      EN_BY_TOKEN.set(token, en);
    });
    const INLINE_TRIE_ROOT = { children: new Map(), entry: null };
    INLINE.forEach((zh) => {
      let node = INLINE_TRIE_ROOT;
      for (const char of zh) {
        const codePoint = char.codePointAt(0);
        let child = node.children.get(codePoint);
        if (!child) {
          child = { children: new Map(), entry: null };
          node.children.set(codePoint, child);
        }
        node = child;
      }
      node.entry = { en: INLINE_BY_NAME.get(zh), token: TOKEN_BY_ZH.get(zh) };
    });
    const INLINE_START_CODES = new Uint8Array(0x10000);
    const INLINE_START_ASTRAL = new Set();
    INLINE.forEach((zh) => {
      const codePoint = zh.codePointAt(0);
      if (codePoint < 0x10000) INLINE_START_CODES[codePoint] = 1;
      else INLINE_START_ASTRAL.add(codePoint);
    });
    INDEX = {
      ALL,
      BY_NAME,
      INLINE_BY_NAME,
      INLINE,
      TOKEN_BY_ZH,
      EN_BY_TOKEN,
      INLINE_TRIE_ROOT,
      INLINE_START_CODES,
      INLINE_START_ASTRAL,
    };
    return INDEX;
  }

  function baseLanguage(value) {
    return String(value || "").trim().toLowerCase().split(/[-_]/)[0];
  }

  function isEnglishTarget(value) {
    return baseLanguage(value) === "en";
  }

  function normalizeKey(text) {
    return normalizeNfc(String(text || "").trim());
  }

  function exact(text) {
    const key = normalizeKey(text);
    if (!key) return null;
    const hit = ensureIndex().BY_NAME.get(key);
    return hit ? hit.en : null;
  }

  const ENVELOPE_PAIRS = [
    ["（", "）"],
    ["(", ")"],
    ["「", "」"],
    ["『", "』"],
    ["《", "》"],
    ["【", "】"],
    ["[", "]"],
    ["“", "”"],
    ['"', '"'],
    ["‘", "’"],
    ["'", "'"],
  ];
  const ENVELOPE_TERMINAL_RE = /[。.!！?？…]+$/;

  function exactEnvelope(text) {
    const source = normalizeNfc(String(text || ""));
    if (!source || source.includes("\n") || source.includes("\r")) return null;
    let working = source;
    let wrapped = false;
    let outer = "";
    const outerMatch = working.match(ENVELOPE_TERMINAL_RE);
    if (outerMatch) {
      outer = outerMatch[0];
      working = working.slice(0, -outer.length);
      wrapped = true;
    }
    let open = "";
    let close = "";
    for (const [left, right] of ENVELOPE_PAIRS) {
      if (working.length <= left.length + right.length) continue;
      if (working.startsWith(left) && working.endsWith(right)) {
        open = left;
        close = right;
        working = working.slice(left.length, -right.length);
        wrapped = true;
        break;
      }
    }
    let inner = "";
    if (open) {
      const innerMatch = working.match(ENVELOPE_TERMINAL_RE);
      if (innerMatch) {
        inner = innerMatch[0];
        working = working.slice(0, -inner.length);
      }
    }
    if (!wrapped || !working) return null;
    const hit = ensureIndex().BY_NAME.get(working);
    if (!hit) return null;
    return `${open}${hit.en}${inner}${close}${outer}`;
  }

  function confidence(text) {
    const hit = ensureIndex().BY_NAME.get(normalizeKey(text));
    return hit ? hit.confidence : 0;
  }

  function isInline(text) {
    const hit = ensureIndex().BY_NAME.get(normalizeKey(text));
    return !!(hit && hit.confidence >= INLINE_CONFIDENCE);
  }

  function replaceInline(text, targetLanguage, render) {
    if (!isEnglishTarget(targetLanguage)) return { text: String(text || ""), applied: false };
    let out = normalizeNfc(String(text || ""));
    if (!out) return { text: out, applied: false };
    const { INLINE, INLINE_TRIE_ROOT, INLINE_START_CODES, INLINE_START_ASTRAL } = ensureIndex();
    if (!INLINE.length) return { text: out, applied: false };
    const parts = [];
    let applied = false;
    let last = 0;
    let index = 0;
    while (index < out.length) {
      const codePoint = out.codePointAt(index);
      const step = codePoint > 0xffff ? 2 : 1;
      const startsTerm = codePoint < 0x10000
        ? INLINE_START_CODES[codePoint] === 1
        : INLINE_START_ASTRAL.has(codePoint);
      if (!startsTerm) {
        index += step;
        continue;
      }
      let node = INLINE_TRIE_ROOT;
      let matched = null;
      let end = index;
      let probe = index;
      while (probe < out.length) {
        const current = out.codePointAt(probe);
        node = node.children.get(current);
        if (!node) break;
        probe += current > 0xffff ? 2 : 1;
        if (node.entry) {
          matched = node.entry;
          end = probe;
        }
      }
      if (matched) {
        parts.push(out.slice(last, index), " ", render(matched), " ");
        last = end;
        index = end;
        applied = true;
      } else {
        index += step;
      }
    }
    if (parts.length) {
      if (last < out.length) parts.push(out.slice(last));
      out = parts.join("");
    }
    return {
      applied,
      text: normalizeNfc(
        out
          .replace(/[ \t]{2,}/g, " ")
          .replace(/[ \t]+\n/g, "\n")
          .replace(/\n[ \t]+/g, "\n")
          .replace(/^[ \t]+|[ \t]+$/g, "")
      ),
    };
  }

  function inline(text, targetLanguage) {
    return replaceInline(text, targetLanguage, (entry) => entry.en).text;
  }

  function inlineProtected(text, targetLanguage) {
    return replaceInline(text, targetLanguage, (entry) => entry.token).text;
  }

  function inlineProtectedInfo(text, targetLanguage) {
    return replaceInline(text, targetLanguage, (entry) => entry.token);
  }

  function tokensIn(text) {
    const found = new Map();
    String(text || "").replace(PROTECTED_TOKEN_RE, (match) => {
      const token = match.toUpperCase();
      found.set(token, (found.get(token) || 0) + 1);
      return match;
    });
    return found;
  }

  function restore(text) {
    const source = normalizeNfc(String(text || ""));
    if (!tokensIn(source).size) return source;
    const { EN_BY_TOKEN } = ensureIndex();
    return source.replace(
      PROTECTED_TOKEN_RE,
      (match) => EN_BY_TOKEN.get(match.toUpperCase()) || match
    );
  }

  function stripProtectedTokens(text) {
    return String(text || "").replace(PROTECTED_TOKEN_RE, " ");
  }

  function missingTokens(source, output) {
    const expected = tokensIn(source);
    if (!expected.size) return false;
    const actual = tokensIn(output);
    for (const [token, count] of expected) {
      if ((actual.get(token) || 0) < count) return true;
    }
    return false;
  }

  ROOT.HoyoverseGlossary = {
    gameOrder: GAME_ORDER,
    games: GAMES,
    inlineConfidence: INLINE_CONFIDENCE,
    get entries() {
      return ensureIndex().ALL;
    },
    get indexed() {
      return INDEX !== null;
    },
    exact,
    exactEnvelope,
    confidence,
    isInline,
    inline,
    inlineProtected,
    inlineProtectedInfo,
    restore,
    stripProtectedTokens,
    missingTokens,
    isEnglishTarget,
  };
})();
