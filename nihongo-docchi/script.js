/* ===================================================
   その日本語どっち？ - ゲームロジック
   意味や言い方がゆれていることばの二択クイズ。1回10問。
   問題は3タイプ：
     g = 真逆に覚えがちな意味（役不足 など）
     i = 字面や語感のイメージに引っぱられる意味（姑息 など）
     m = 似た言い回しが混ざったもの（足をすくわれる／足元をすくわれる など）
   タイプごとの正答率から「覚えちがいタイプ」を診断する。
   「本来」の基準は文化庁「国語に関する世論調査」と国語辞典を参考にしている。
=================================================== */
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const BEST_KEY = "nihongo-docchi-best";
  const LIMIT = 10;                       // 1問の制限時間（秒）
  const PER_TYPE = { g: 3, i: 4, m: 3 };  // 1回に出す数（合計10問）

  // [タイプ, 問題文, 本来の答え, よくある答え, ひとこと解説]
  // g・i は「ことば → 意味」、m は「意味 → 言い方」
  const RAW = [
    // ---- g：真逆に覚えがち ----
    ["g", "役不足", "力量に対して、役目が軽すぎる", "力量に対して、役目が重すぎる", "力が足りないほうは「力不足」。"],
    ["g", "情けは人のためならず", "人に親切にすると、巡り巡って自分に返ってくる", "親切にするのは、結局その人のためにならない", "「人のため（だけ）ではない」、つまり自分のためにもなる、という意味。"],
    ["g", "気が置けない", "遠慮や気づかいがいらない", "油断できず、気を許せない", "「気を置く」は気をつかうこと。それがいらない間柄をいう。"],
    ["g", "流れに棹さす", "流れに乗って、勢いをつける", "流れに逆らって、勢いを止める", "棹で川底を突くと、舟は流れに乗って進む。"],
    ["g", "天地無用", "上下を逆さまにしてはいけない", "上下を気にしなくてよい", "「他言無用」と同じで、「無用」は「してはいけない」の意味。"],
    ["g", "他山の石", "他人の誤った言動を、自分を磨く参考にする", "他人の立派な言動を、自分の手本にする", "よその山の粗い石でも、自分の玉を磨くのに使える、という故事から。"],
    ["g", "煮詰まる", "議論が出つくして、結論が出る段階になる", "議論が行きづまって、結論が出せなくなる", "先に進めなくなるほうは「行き詰まる」。"],
    ["g", "琴線に触れる", "感動や共鳴を呼び起こす", "怒りを買ってしまう", "怒らせるほうは「逆鱗に触れる」。"],
    ["g", "浮き足立つ", "不安で落ち着かず、逃げ腰になる", "うれしくて、うきうきする", "かかとが浮いて、今にも逃げ出しそうな状態のこと。"],
    ["g", "噴飯もの", "おかしくて、思わず吹き出してしまうこと", "腹が立って、しかたがないこと", "食べかけのご飯を噴き出すほど、おかしいこと。"],
    ["g", "やおら", "ゆっくりと", "急に、いきなり", "「やおら立ち上がる」は、ゆっくり立ち上がる様子。"],
    ["g", "失笑する", "こらえきれずに、吹き出して笑う", "笑いも出ないほど、あきれる", "「失」は、うっかり出てしまうこと（失言・失火と同じ）。"],
    ["g", "おもむろに", "落ち着いて、ゆっくりと", "不意に、突然", "漢字で書くと「徐に」。徐行の「徐」。"],

    // ---- i：字面・語感のイメージ ----
    ["i", "姑息", "その場しのぎ", "ひきょう", "「姑」はしばらく、「息」は休むこと。一時のがれをいう。"],
    ["i", "破天荒", "だれもできなかったことを、初めて成しとげる", "豪快で、大胆にふるまう", "「天荒」（未開の地）を破った、という故事から。"],
    ["i", "憮然", "失望して、ぼんやりしている様子", "腹を立てて、むっとしている様子", "「憮」は、がっかりして心がうつろになること。"],
    ["i", "辛党", "お酒が好きな人", "辛い食べ物が好きな人", "「甘党」の反対。甘いものより酒、という人のこと。"],
    ["i", "奇特", "行いが感心で、ほめるべきこと", "奇妙で、変わっていること", "「奇特な人」は、本来はほめ言葉。"],
    ["i", "割愛する", "惜しいと思うものを、思いきって省く", "いらないものを、切り捨てる", "「愛」着を「割」く。いらないから省くのではない。"],
    ["i", "檄を飛ばす", "自分の主張を広く伝えて、同意を求める", "元気のない人を、励まして活気づける", "「檄」は、人々に決起をうながす文書。「激」励とは別の字。"],
    ["i", "話のさわり", "話のいちばんの聞かせどころ、要点", "話の最初の部分", "義太夫節の、いちばんの聞かせどころを指すことばから。"],
    ["i", "御の字", "大いにありがたい", "一応、納得できる", "「御」の字をつけたくなるほど、ありがたいもの。"],
    ["i", "確信犯", "正しいと信じて行う行為（をする人）", "悪いとわかっていて行う行為（をする人）", "信念にもとづいて行われる犯罪、という法律のことばから。"],
    ["i", "なし崩し", "少しずつ済ませていくこと", "なかったことにすること", "漢字で書くと「済し崩し」。借金を少しずつ返すことから。"],
    ["i", "知恵熱", "赤ちゃんに突然出る熱", "頭を使いすぎたときに出る熱", "知恵がつきはじめる頃に出る熱、とされたことから。"],
    ["i", "すべからく", "当然、ぜひとも（〜すべきだ）", "すべて、みんな", "「すべからく〜べし」の形で使うことば。「すべて」とは別。"],
    ["i", "うがった見方", "物事の本質をとらえた見方", "疑ってかかるような見方", "「穿つ」は穴を掘ること。深く掘り下げる、という意味。"],
    ["i", "にやける", "なよなよしている", "薄笑いを浮かべている", "漢字で書くと「若気る」。「にやにや」とは別のことば。"],
    ["i", "手をこまねく", "何もせずに、ただ見ている", "準備して、待ちかまえる", "腕組みをしたまま、何もしない様子から。"],
    ["i", "まんじりともせず", "一睡もしないで", "じっと動かないで", "「まんじり」は、ちょっと眠ること。"],
    ["i", "砂をかむよう", "味気なくて、つまらない様子", "悔しくて、たまらない様子", "砂をかんでも、何の味もしないことから。"],
    ["i", "名前負け", "名前が立派すぎて、中身が追いつかない", "相手の名前や評判に、気おくれする", "負けている相手は、自分の名前。"],
    ["i", "号泣する", "大声をあげて泣く", "声を出さずに、激しく涙を流す", "「号」は、大声でさけぶこと（怒号・号令と同じ）。"],
    ["i", "一姫二太郎", "1人目は女の子、2人目は男の子がよい", "女の子1人と、男の子2人がよい", "人数ではなく、生まれる順番のこと。"],
    ["i", "敷居が高い", "不義理などをして、その人の家に行きにくい", "高級すぎて、入りにくい", "後ろめたさがあって、敷居をまたぎにくいこと。"],
    ["i", "潮時", "何かをするのに、ちょうどよい時期", "ものごとの終わり、やめどき", "潮の満ち引きの、ちょうどよい時のこと。やめるとき専用ではない。"],
    ["i", "世間ずれ", "世の中でもまれて、ずる賢くなっている", "世の中の考えから、ずれている", "漢字で書くと「世間擦れ」。ずれているのではなく、擦れている。"],
    ["i", "ぞっとしない", "あまり感心しない、面白くない", "恐ろしくない", "この「ぞっと」は、強く心が動くこと。"],
    ["i", "枯れ木も山のにぎわい", "つまらないものでも、ないよりはまし", "人が集まれば、にぎやかになる", "自分をへりくだって言うことば。人に向けて言うと失礼になる。"],
    ["i", "小春日和", "冬のはじめの、春のように暖かい晴れた日", "春のはじめの、暖かい晴れた日", "「小春」は旧暦10月（今の11月ごろ）の別名。"],
    ["i", "雨模様", "雨が降りそうな様子", "小雨が降ったりやんだりしている様子", "「模様」は、そうなりそうな気配のこと。"],
    ["i", "元旦", "1月1日の朝", "1月1日のまる一日", "「旦」は地平線から日が昇る形。一日中をさすのは「元日」。"],
    ["i", "五月晴れ", "梅雨の合間の晴れ", "5月のさわやかな晴れ", "旧暦の5月は梅雨の時期。今は新暦5月の晴れにも使う。"],
    ["i", "性癖", "性質のかたより、くせ", "性的な好み", "「性」は性質のこと。"],

    // ---- m：言い回しの混同 ----
    ["m", "すきを突かれて、失敗させられる", "足をすくわれる", "足元をすくわれる", "すくわれるのは「足」。「足元を見る」と混ざりやすい。"],
    ["m", "冷たくされて、話しかけるきっかけもない", "取り付く島もない", "取り付く暇もない", "海で、たどり着ける島がないことから。"],
    ["m", "実力があって、だれもが認める", "押しも押されもせぬ", "押しも押されぬ", "「押すに押されぬ」と混ざった形が「押しも押されぬ」。"],
    ["m", "激しく怒る", "怒り心頭に発する", "怒り心頭に達する", "「心頭」は心の中。怒りは心の中から「発する」。"],
    ["m", "夢中になって、のぼせあがる", "熱に浮かされる", "熱にうなされる", "うなされるのは「悪い夢に」。"],
    ["m", "言ったそばから、すぐに", "舌の根の乾かぬうちに", "舌の先の乾かぬうちに", "「舌先三寸」と混ざりやすい。"],
    ["m", "前の人と同じ失敗をくり返す", "二の舞を演じる", "二の舞を踏む", "「二の足を踏む」（ためらう）と混ざりやすい。"],
    ["m", "前に負けた相手に勝って、恥をすすぐ", "雪辱を果たす", "雪辱を晴らす", "「雪」がすでに「すすぐ」の意味。晴らすのは「屈辱」。"],
    ["m", "わずかな時間もむだにせず、打ち込む", "寸暇を惜しんで", "寸暇を惜しまず", "惜しまないと、時間をむだにすることになる。「骨身を惜しまず」と混ざりやすい。"],
    ["m", "大きな声を出して、どなる", "声を荒らげる（あららげる）", "声を荒げる（あらげる）", "本来は「あららげる」。今は「あらげる」も広く使われている。"],
    ["m", "することがなくて、時間をもてあます", "間が持てない", "間が持たない", "本来は「持てない」。今は「持たない」と言う人のほうが多い。"],
    ["m", "もう一度、はじめからやり直す", "新規まき直し", "新規まき返し", "種を「蒔き直す」ことから。「巻き返し」と混ざりやすい。"],
    ["m", "大勢が入り乱れて、大混乱する", "上を下への大騒ぎ", "上や下への大騒ぎ", "上のものを下へ、下のものを上へ、というほどの混乱。"],
    ["m", "だれにでも、にこにこと明るくふるまう", "愛嬌を振りまく", "愛想を振りまく", "「愛想」は振りまくものではなく、「いい・悪い」「尽かす」もの。"],
    ["m", "先頭に立って、指図する", "采配を振る", "采配を振るう", "采配は、大将が手に持って「振る」道具。"],
    ["m", "大勢の中から、特に選び出される", "白羽の矢が立つ", "白羽の矢が当たる", "いけにえを求める神が、家の屋根に矢を「立てた」という言い伝えから。"],
    ["m", "世間の議論を引き起こす", "物議を醸す", "物議を呼ぶ", "「論議を呼ぶ」と混ざりやすい。"],
    ["m", "ほしくなる、やってみたくなる", "食指が動く", "食指をそそられる", "そそられるのは「食欲」。食指は人さし指のこと。"],
    ["m", "話や歌の合間に、ことばをはさむ", "合いの手を入れる", "合いの手を打つ", "打つのは「相づち」。"],
    ["m", "不満が解消して、すっきりする", "溜飲を下げる", "溜飲を晴らす", "晴らすのは「うっぷん」。"],
    ["m", "隠れていたことが、世間に知られる", "明るみに出る", "明るみになる", "「明るみ」は明るい場所のこと。なるのは「明らかに」。"],
    ["m", "世間から注目される", "脚光を浴びる", "脚光を集める", "脚光は舞台のライト。集めるのは「注目」。"],
    ["m", "いつも心にかけておく", "念頭に置く", "念頭に入れる", "入れるのは「頭に」「考えに」。"],
    ["m", "その場に応じて、すばやく機転がきく", "目端が利く", "目鼻が利く", "「鼻が利く」と混ざりやすい。「目鼻」は「つく」もの。"],
    ["m", "いざというときにだけ使う、とっておきの手段", "伝家の宝刀", "天下の宝刀", "家に代々「伝」わる名刀のこと。"],
    ["m", "企業が、卒業よりずっと前に学生の採用を決める", "青田買い", "青田刈り", "実る前の田を買うこと。刈ってしまうと収穫できない。"],
    ["m", "全力をつくして、打ち込む", "心血を注ぐ", "心血を傾ける", "傾けるのは「全力」「心」。"],
    ["m", "ねらいを定める", "照準を合わせる", "照準を当てる", "当てるのは「焦点」。"],
    ["m", "存続するか、滅びるかの大事なとき", "存亡の機", "存亡の危機", "本来は「存亡の機」。今は「存亡の危機」と言う人が大多数。"],
  ];
  const QUESTIONS = RAW.map((r, id) => ({ id, t: r[0], q: r[1], ok: r[2], ng: r[3], note: r[4] }));

  const TYPES = {
    g: {
      label: "真逆に覚えがち",
      name: "あべこべ覚えタイプ",
      text: "意味を「真逆」に覚えていることばが多め。「役不足」と「力不足」のように、対になることばとセットで覚え直すと直りやすい。",
    },
    i: {
      label: "字面のイメージ",
      name: "字面でピンとくるタイプ",
      text: "漢字や響きの印象から、意味を推測しがち。「姑息＝ひきょう」のように、イメージが本来の意味を上書きしている。語源を1つ知ると、一気に覚えられる。",
    },
    m: {
      label: "言い回しの混同",
      name: "言い回しミックスタイプ",
      text: "よく似た2つの言い回しが、頭の中で混ざっている。「足をすくう」と「足元を見る」のように、元の2つに分けて覚えるとすっきりする。",
    },
  };
  const PERFECT = { name: "弱点なしタイプ", text: "3タイプとも全問正解。辞書を引く側ではなく、辞書を作る側の人。" };

  const RANKS = [
    { min: 10, name: "歩く国語辞典" },
    { min: 8, name: "ことばの達人" },
    { min: 6, name: "なかなかの読書家" },
    { min: 4, name: "現代語ネイティブ" },
    { min: -1, name: "ことばは生きもの派" },
  ];

  const seen = new Set();   // この訪問中に出した問題（なるべく重ならないようにする）
  const state = {
    phase: "start",         // start | ask | note | result
    set: [],
    idx: 0,
    opts: [],               // 画面に出している2つの選択肢 [{ text, ok }]
    shownAt: 0,
    raf: 0,
    answers: [],            // { q, correct, time, timeout }
  };

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  // タイプごとに決まった数を、まだ出していない問題から選ぶ
  function pickSet() {
    const take = (t, n) => {
      const all = QUESTIONS.filter((q) => q.t === t);
      let pool = all.filter((q) => !seen.has(q.id));
      if (pool.length < n) { all.forEach((q) => seen.delete(q.id)); pool = all; }
      const picked = shuffle(pool).slice(0, n);
      picked.forEach((q) => seen.add(q.id));
      return picked;
    };
    return shuffle([...take("g", PER_TYPE.g), ...take("i", PER_TYPE.i), ...take("m", PER_TYPE.m)]);
  }

  // ---------- 進行 ----------
  function startGame() {
    cancelAnimationFrame(state.raf);
    state.set = pickSet();
    state.idx = 0;
    state.answers = [];
    $("score").textContent = "0";
    showScreen("play");
    ask();
  }

  function ask() {
    const q = state.set[state.idx];
    state.phase = "ask";
    $("q-no").textContent = String(state.idx + 1);
    $("q-kicker").textContent = q.t === "m" ? "本来の言い方は？" : "本来の意味は？";
    const main = $("q-main");
    main.textContent = q.q;
    main.className = "q-main " + (q.t === "m" ? "meaning" : q.q.length > 6 ? "long" : "word");
    $("q-mark").className = "q-mark";
    $("q-mark").textContent = "";
    state.opts = shuffle([{ text: q.ok, ok: true }, { text: q.ng, ok: false }]);
    document.querySelectorAll(".opt").forEach((b, i) => {
      b.className = "opt";
      b.disabled = false;
      $("opt-" + i).textContent = state.opts[i].text;
    });
    $("note").classList.add("hidden");
    state.shownAt = performance.now();
    tick();
  }

  function tick() {
    if (state.phase !== "ask") return;
    const left = Math.max(0, LIMIT - (performance.now() - state.shownAt) / 1000);
    $("time").textContent = left.toFixed(1);
    $("timebar-fill").style.transform = `scaleX(${left / LIMIT})`;
    if (left <= 0) { answer(-1); return; }
    state.raf = requestAnimationFrame(tick);
  }

  // i は選んだ選択肢の番号。時間切れは -1
  function answer(i) {
    if (state.phase !== "ask") return;
    state.phase = "note";
    cancelAnimationFrame(state.raf);
    const q = state.set[state.idx];
    const time = Math.min(LIMIT, (performance.now() - state.shownAt) / 1000);
    const correct = i >= 0 && state.opts[i].ok;
    state.answers.push({ q, correct, time, timeout: i < 0 });
    document.querySelectorAll(".opt").forEach((b, k) => {
      b.disabled = true;
      if (state.opts[k].ok) b.classList.add("right");
      else if (k === i) b.classList.add("wrong");
      else b.classList.add("rest");
    });
    const mark = $("q-mark");
    mark.textContent = correct ? "○" : "×";
    mark.className = "q-mark " + (correct ? "ok" : "ng");
    $("score").textContent = String(state.answers.filter((a) => a.correct).length);
    const head = $("note-head");
    head.textContent = correct ? "○ 正解" : i < 0 ? "× 時間切れ" : "× ざんねん";
    head.className = "note-head " + (correct ? "ok" : "ng");
    $("note-body").textContent = `本来は「${q.ok}」。${q.note}`;
    $("btn-next").textContent = state.idx === state.set.length - 1 ? "結果を見る" : "次へ";
    $("note").classList.remove("hidden");
  }

  function next() {
    if (state.phase !== "note") return;
    state.idx++;
    if (state.idx >= state.set.length) finish();
    else ask();
  }

  // ---------- 結果 ----------
  function finish() {
    const ans = state.answers;
    const s = ans.filter((a) => a.correct).length;
    const rank = RANKS.find((r) => s >= r.min);
    const best = loadBest();
    const isNew = best === null || s > best;
    if (isNew) saveBest(s);

    // タイプごとの正解数。いちばん正答率の低いタイプが「覚えちがいタイプ」
    const by = {};
    for (const t of ["i", "g", "m"]) {
      const list = ans.filter((a) => a.q.t === t);
      by[t] = { n: list.length, c: list.filter((a) => a.correct).length };
    }
    let weak = null;
    for (const t of ["i", "g", "m"]) {
      const rate = by[t].c / by[t].n;
      if (rate < 1 && (weak === null || rate < by[weak].c / by[weak].n)) weak = t;
    }
    const diag = weak ? TYPES[weak] : PERFECT;

    $("result-score").textContent = String(s);
    $("result-rank").textContent = rank.name;
    $("result-best").innerHTML = isNew ? '<span class="badge-new">NEW RECORD</span> 自己ベスト更新！' : `自己ベスト ${best} / 10`;
    $("diag-name").textContent = diag.name;
    $("diag-text").textContent = diag.text;
    $("bars").innerHTML = ["g", "i", "m"].map((t) =>
      `<div class="bar-row${t === weak ? " weak" : ""}"><span class="bar-name">${TYPES[t].label}</span>` +
      `<span class="bar-track"><span class="bar-fill" style="display:block;width:${(by[t].c / by[t].n) * 100}%"></span></span>` +
      `<span class="bar-num">${by[t].c}/${by[t].n}</span></div>`).join("");
    const avg = ans.reduce((a, b) => a + b.time, 0) / ans.length;
    $("st-time").textContent = avg.toFixed(1) + "秒";
    $("st-timeout").textContent = String(ans.filter((a) => a.timeout).length);

    // ふり返り。m は言い方そのものが答えなので、まちがいのほうを添える
    $("review").innerHTML = ans.map((a) => {
      const q = a.q;
      const body = q.t === "m"
        ? `<span class="rv-word">${q.ok}</span><span class="rv-ans">＝ ${q.q}（×「${q.ng}」）</span>`
        : `<span class="rv-word">${q.q}</span><span class="rv-ans">＝ ${q.ok}</span>`;
      return `<li><span class="rv-mark ${a.correct ? "ok" : "ng"}">${a.correct ? "○" : "×"}</span><span>${body}<span class="rv-note">${q.note}</span></span></li>`;
    }).join("");

    const url = `${location.origin}${location.pathname}`;
    const text = `その日本語どっち？ 📖 10問中 ${s}問正解【${rank.name}】\n覚えちがいタイプ：${diag.name}\n#Ludom`;
    $("btn-share-x").href = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
    $("share-note").textContent = "";
    $("btn-copy").onclick = async () => {
      try { await navigator.clipboard.writeText(text + "\n" + url); $("share-note").textContent = "コピーしました"; }
      catch (e) { $("share-note").textContent = text + "\n" + url; }
    };
    showScreen("result");
  }

  function loadBest() {
    try { const v = localStorage.getItem(BEST_KEY); return v === null ? null : Number(v); } catch (e) { return null; }
  }
  function saveBest(v) { try { localStorage.setItem(BEST_KEY, String(v)); } catch (e) { /* 保存できなくても遊べる */ } }

  function showScreen(name) {
    for (const s of ["start", "play", "result"]) $("screen-" + s).classList.toggle("hidden", s !== name);
    if (name !== "play") state.phase = name;
    window.scrollTo(0, 0);
  }

  // ---------- 入力 ----------
  document.querySelectorAll(".opt").forEach((b) => {
    b.addEventListener("click", () => answer(Number(b.dataset.i)));
  });
  const KEYS = { 1: 0, 2: 1, a: 0, b: 1 };
  document.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
    const k = e.key.toLowerCase();
    if (state.phase === "ask" && k in KEYS) {
      answer(KEYS[k]);
    } else if (e.key === "Enter" || e.key === " ") {
      if (state.phase === "note") { e.preventDefault(); next(); }
      else if (e.key === "Enter" && (state.phase === "start" || state.phase === "result")) { e.preventDefault(); startGame(); }
    }
  });

  function init() {
    const best = loadBest();
    if (best !== null) { $("start-best").classList.remove("hidden"); $("start-best-value").textContent = String(best); }
    $("btn-start").addEventListener("click", startGame);
    $("btn-retry").addEventListener("click", startGame);
    $("btn-next").addEventListener("click", next);
    showScreen("start");
  }
  init();
})();
