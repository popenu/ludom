/* ===================================================
   注文おぼえて - ゲームロジック
   1ラウンドは「注文を聞く → 調理を待つ → 配膳する」の3段階。
   注文は { emoji, name, table }。同じラウンドに同じ料理は出さないので、
   料理ごとに正解のテーブルは1つに決まる。
   ラウンドごとに注文が1品ずつ増え、3回まちがえると終了。
=================================================== */
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const BEST_KEY = "chumon-best";
  const MUTE_KEY = "chumon-mute";
  const LIVES = 3;
  const SERVE_MS = 7000;    // 1品を配膳するまでの制限時間
  const GAP_MS = 220;       // 注文と注文のあいだ

  const MENU = [
    ["🍺", "生ビール"], ["🍶", "日本酒"], ["🍗", "からあげ"], ["🍢", "おでん"],
    ["🥟", "ぎょうざ"], ["🍣", "おすし"], ["🍟", "ポテト"], ["🥗", "サラダ"],
    ["🍙", "おにぎり"], ["🍜", "ラーメン"], ["🍤", "えび天"], ["🍳", "たまご焼き"],
    ["🐟", "焼き魚"], ["🍕", "ピザ"], ["🍡", "だんご"], ["🍅", "冷やしトマト"],
    ["🍵", "お茶"], ["🍨", "アイス"],
  ];

  // ラウンド r（1〜）の注文数・テーブル数・1品を見せる時間
  function roundConfig(r) {
    return {
      orders: Math.min(r + 2, 14),
      tables: r <= 2 ? 3 : r <= 4 ? 4 : r <= 6 ? 5 : 6,
      showMs: r <= 2 ? 1400 : r <= 4 ? 1250 : 1100,
    };
  }

  const RANKS = [
    { min: 33, name: "伝説の店長", comment: "伝票がいらない。お客さんの顔と注文が、全部つながっている。" },
    { min: 25, name: "ベテラン店員", comment: "忙しい金曜の夜でも、安心してホールを任せられる。" },
    { min: 18, name: "バイトリーダー", comment: "5品くらいなら余裕。新人に教える側の記憶力。" },
    { min: 12, name: "ふつうのバイト", comment: "4品をこえると、あやしくなる。人として標準です。" },
    { min: 7, name: "研修中", comment: "伝票に書けば大丈夫。書けないゲームなのが悪い。" },
    { min: -1, name: "初日のバイト", comment: "最初はみんなこう。まずは3品から覚えよう。" },
  ];

  const state = {
    phase: "start",    // start | listen | serve | between | over | result
    round: 0,
    cfg: null,
    lives: LIVES,
    served: 0,
    perfectRounds: 0,
    maxSpan: 0,        // ノーミスで終えたラウンドの最大の注文数
    roundMiss: 0,
    orders: [],
    queue: [],
    cur: null,
    tableEls: [],
    dishStart: 0,
    raf: 0,
    timers: [],
  };
  const later = (fn, ms) => state.timers.push(setTimeout(fn, ms));
  const randInt = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  // ---------- 音 ----------
  let actx = null;
  let muted = false;
  function tone(type, f0, f1, dur, vol, delay) {
    if (muted) return;
    if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; } }
    if (actx.state === "suspended") actx.resume();
    const t0 = actx.currentTime + (delay || 0);
    const o = actx.createOscillator(), g = actx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t0);
    o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(g).connect(actx.destination);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  }
  const sfx = {
    order() { tone("triangle", 660, 880, 0.09, 0.16); },
    dish() { tone("sine", 990, 990, 0.12, 0.14); tone("sine", 1320, 1320, 0.16, 0.1, 0.07); },
    ok() { tone("triangle", 587, 587, 0.08, 0.2); tone("triangle", 880, 880, 0.12, 0.2, 0.07); },
    ng() { tone("sawtooth", 196, 120, 0.28, 0.2); },
    clear() { [523, 659, 784].forEach((f, i) => tone("triangle", f, f, 0.14, 0.2, i * 0.09)); },
  };

  // ---------- 画面部品 ----------
  function buildTables(n) {
    const wrap = $("tables");
    wrap.style.setProperty("--cols", n === 4 ? 2 : 3);
    wrap.innerHTML = "";
    state.tableEls = [];
    for (let t = 0; t < n; t++) {
      const b = document.createElement("button");
      b.className = "table";
      b.setAttribute("aria-label", `${t + 1}番テーブル`);
      b.innerHTML = `<span class="table-no">${t + 1}<small>番</small></span><span class="dishes"></span>`;
      // タッチは pointerdown で即反応させる
      b.addEventListener("pointerdown", (e) => { e.preventDefault(); pick(t); });
      wrap.appendChild(b);
      state.tableEls.push(b);
    }
  }

  function setCounter(label, html) {
    $("counter-label").textContent = label;
    const m = $("counter-main");
    m.innerHTML = html;
    m.classList.remove("pop");
    void m.offsetWidth;
    m.classList.add("pop");
  }
  const setBar = (v) => { $("timebar-fill").style.transform = `scaleX(${Math.max(0, Math.min(1, v))})`; };

  function addTag(el, text, ng) {
    const s = document.createElement("span");
    s.className = "tag" + (ng ? " ng" : "");
    s.textContent = text;
    el.appendChild(s);
    later(() => s.remove(), 900);
  }

  function replay(el, cls) {
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
  }

  function updateHud() {
    $("round").textContent = String(state.round);
    $("served").textContent = String(state.served);
    let s = "";
    for (let i = 0; i < LIVES; i++) s += `<span class="${i < state.lives ? "" : "lost"}">❤️</span>`;
    $("lives").innerHTML = s;
  }

  // ---------- 注文 ----------
  function makeOrders(cfg) {
    const items = shuffle(MENU).slice(0, cfg.orders);
    // まず各テーブルに1品ずつ。残りはランダムだが、1つのテーブルに偏りすぎないようにする
    const cap = Math.ceil(cfg.orders / cfg.tables) + 1;
    const count = new Array(cfg.tables).fill(0);
    const first = shuffle(Array.from({ length: cfg.tables }, (_, i) => i));
    const list = items.map((m, i) => {
      let t;
      if (i < cfg.tables) t = first[i];
      else do { t = randInt(0, cfg.tables - 1); } while (count[t] >= cap);
      count[t]++;
      return { emoji: m[0], name: m[1], table: t };
    });
    return shuffle(list);
  }

  // ---------- 進行 ----------
  function startGame() {
    state.timers.forEach(clearTimeout);
    state.timers = [];
    cancelAnimationFrame(state.raf);
    Object.assign(state, { round: 0, lives: LIVES, served: 0, perfectRounds: 0, maxSpan: 0 });
    showScreen("play");
    nextRound();
  }

  function nextRound() {
    state.round++;
    const cfg = roundConfig(state.round);
    state.cfg = cfg;
    state.roundMiss = 0;
    state.phase = "listen";
    buildTables(cfg.tables);
    state.orders = makeOrders(cfg);
    updateHud();
    setBar(1);
    setCounter(`ラウンド ${state.round}`, `<span>注文は ${cfg.orders}品<small>だれが何を頼んだか、覚えて</small></span>`);
    let t = 1400;
    state.orders.forEach((o, i) => {
      later(() => showOrder(o, i), t);
      later(() => { if (o.bubble) o.bubble.remove(); }, t + cfg.showMs);
      t += cfg.showMs + GAP_MS;
    });
    later(() => setCounter("厨房で調理中…", '<span class="dish-emoji">🔥</span><span>しばらくお待ちを</span>'), t);
    later(startServe, t + 1000);
  }

  function showOrder(o, i) {
    const b = document.createElement("span");
    b.className = "bubble";
    b.innerHTML = `<span class="bubble-emoji">${o.emoji}</span><span class="bubble-name">${o.name}</span>`;
    state.tableEls[o.table].appendChild(b);
    o.bubble = b;
    setCounter(`注文を聞いています（${i + 1}/${state.orders.length}）`, `<span>${o.table + 1}番さん<small>「${o.name}、ください」</small></span>`);
    setBar(1 - (i + 1) / state.orders.length);
    sfx.order();
  }

  function startServe() {
    state.queue = shuffle(state.orders);
    serveNext();
  }

  function serveNext() {
    if (!state.queue.length) { roundClear(); return; }
    const cur = state.queue.shift();
    state.cur = cur;
    state.phase = "serve";
    setCounter(`これは何番さん？ テーブルをタップ（あと${state.queue.length + 1}品）`, `<span class="dish-emoji">${cur.emoji}</span><span>${cur.name}</span>`);
    sfx.dish();
    state.dishStart = performance.now();
    tick();
  }

  function tick() {
    if (state.phase !== "serve") return;
    const left = 1 - (performance.now() - state.dishStart) / SERVE_MS;
    setBar(left);
    if (left <= 0) { miss(-1); return; }
    state.raf = requestAnimationFrame(tick);
  }

  function pick(t) {
    if (state.phase !== "serve" || t >= state.tableEls.length) return;
    cancelAnimationFrame(state.raf);
    if (t === state.cur.table) hit(t);
    else miss(t);
  }

  function putDish(t, wrong) {
    const s = document.createElement("span");
    if (wrong) s.className = "wrong";
    s.textContent = state.cur.emoji;
    state.tableEls[t].querySelector(".dishes").appendChild(s);
  }

  function hit(t) {
    state.phase = "between";
    state.served++;
    putDish(t, false);
    replay(state.tableEls[t], "ok");
    addTag(state.tableEls[t], "まいど！", false);
    sfx.ok();
    updateHud();
    later(serveNext, 400);
  }

  // t はタップしたテーブル（時間切れは -1）
  function miss(t) {
    state.phase = "between";
    state.lives--;
    state.roundMiss++;
    const right = state.tableEls[state.cur.table];
    if (t >= 0) {
      replay(state.tableEls[t], "ng");
      addTag(state.tableEls[t], "頼んでないよ", true);
    } else {
      $("counter-label").textContent = "時間切れ…";
    }
    // 正しいテーブルを見せて、料理はそこへ届ける
    right.classList.add("answer");
    addTag(right, "こっち！", false);
    putDish(state.cur.table, true);
    sfx.ng();
    updateHud();
    later(() => {
      right.classList.remove("answer");
      if (t >= 0) state.tableEls[t].classList.remove("ng");
      if (state.lives <= 0) gameOver();
      else serveNext();
    }, 1100);
  }

  function roundClear() {
    state.phase = "between";
    const perfect = state.roundMiss === 0;
    if (perfect) {
      state.perfectRounds++;
      state.maxSpan = Math.max(state.maxSpan, state.orders.length);
    }
    setBar(0);
    setCounter(`ラウンド ${state.round} おわり`, perfect
      ? '<span class="dish-emoji">🎉</span><span>ノーミス！</span>'
      : '<span class="dish-emoji">👍</span><span>つぎは1品ふえます</span>');
    sfx.clear();
    later(nextRound, 1400);
  }

  function gameOver() {
    state.phase = "over";
    setBar(0);
    setCounter("3回まちがえました", '<span class="dish-emoji">🏮</span><span>本日は閉店</span>');
    later(finish, 1300);
  }

  // ---------- 結果 ----------
  function finish() {
    const s = state.served;
    const rank = RANKS.find((r) => s >= r.min);
    const best = loadNum(BEST_KEY);
    const isNew = best === null || s > best;
    if (isNew) saveStr(BEST_KEY, String(s));
    $("result-score").textContent = String(s);
    $("result-rank").textContent = rank.name;
    $("result-best").innerHTML = isNew ? '<span class="badge-new">NEW RECORD</span> 自己ベスト更新！' : `自己ベスト ${best} 品`;
    $("result-comment").textContent = rank.comment;
    $("st-round").textContent = String(state.round);
    $("st-perfect").textContent = String(state.perfectRounds);
    $("st-span").textContent = state.maxSpan + "品";
    const url = `${location.origin}${location.pathname}`;
    const text = `注文おぼえて 🏮 ${s}品を配膳【${rank.name}】\nラウンド${state.round}まで到達・一度に覚えた最大 ${state.maxSpan}品\n#Ludom`;
    $("btn-share-x").href = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
    $("share-note").textContent = "";
    $("btn-copy").onclick = async () => {
      try { await navigator.clipboard.writeText(text + "\n" + url); $("share-note").textContent = "コピーしました"; }
      catch (e) { $("share-note").textContent = text + "\n" + url; }
    };
    showScreen("result");
  }

  function loadNum(key) {
    try { const v = localStorage.getItem(key); return v === null ? null : Number(v); } catch (e) { return null; }
  }
  function saveStr(key, v) { try { localStorage.setItem(key, v); } catch (e) { /* 保存できなくても遊べる */ } }

  function showScreen(name) {
    for (const s of ["start", "play", "result"]) $("screen-" + s).classList.toggle("hidden", s !== name);
    if (name !== "play") state.phase = name;
    window.scrollTo(0, 0);
  }

  function setMuted(m) {
    muted = m;
    $("btn-mute").textContent = m ? "🔇" : "🔊";
    saveStr(MUTE_KEY, m ? "1" : "0");
  }

  // ---------- 入力 ----------
  document.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
    if (state.phase === "serve" && /^[1-6]$/.test(e.key)) {
      const t = Number(e.key) - 1;
      if (t < state.tableEls.length) {
        const b = state.tableEls[t];
        b.classList.add("pressed");
        setTimeout(() => b.classList.remove("pressed"), 90);
        pick(t);
      }
    } else if ((state.phase === "start" || state.phase === "result") && e.key === "Enter") {
      e.preventDefault();
      startGame();
    }
  });

  function init() {
    setMuted(loadNum(MUTE_KEY) === 1);
    const best = loadNum(BEST_KEY);
    if (best !== null) { $("start-best").classList.remove("hidden"); $("start-best-value").textContent = String(best); }
    $("btn-start").addEventListener("click", startGame);
    $("btn-retry").addEventListener("click", startGame);
    $("btn-mute").addEventListener("click", () => setMuted(!muted));
    updateHud();
    showScreen("start");
  }
  init();
})();
