# 証券管理ツール 詳細設計書

最終更新: 2026-07-02
ステータス: §0 が現状実装、§1〜13 は**目標アーキテクチャ**（Sheets/Cron/通知/React は未実装＝次フェーズ）
関連: [REQUIREMENTS.md](./REQUIREMENTS.md) / [HANDOFF.md](./HANDOFF.md)

> **注意**: 本書の §1〜13 は当初の目標設計（React/Vite・Cloudflare・Google Sheets・Cron・通知）。
> 実際の実装はこれと一部異なります。**現状の実装は §0 を参照**してください。

---

## 0. 現状実装サマリ（2026-06-01）

- **技術**: バニラ HTML/CSS/JS（**ビルド無し**。React/Vite ではない）＋ Cloudflare Pages Functions。
- **保存**: ブラウザ **localStorage**（キー `sm_data_v1`、列設定は `sm_colprefs_v2`、**列フィルター**は `sm_filters_v1`（分析・個別銘柄のライブ状態）と `sm_filter_presets_v1`（パターン＝3タブ共通））。Sheets/KV は未実装。
- **描画パフォーマンス**（2026-07-01）: ①**列フィルターの詳細パネル開閉は全再描画しない**（`fltToggle` は `render()` を呼ばず `#flt-host-<scope>` のDOMと `#flt-toggle-<scope>` ボタンだけ差し替え＋`scheduleFit`）。開閉が一覧再計算を伴わず即時化（大量銘柄で約2000ms→数十ms）。フィルタ値の変更・追加削除は従来どおり `fltRerender→render`。②**1描画中だけ有効な計算メモ**（`calcMemoBegin/End`。`render()` の最外側で開始・終了）で `calc.evaluate/totalHolding/lastBuyInfo` を銘柄ごとに1回に（保有・取引履歴の重複走査を削減。描画外はメモOFF＝常に最新をその場計算で古い値が残らない）。データ・保存・同期・表示結果は不変。
- **共通列フィルター**（2026-06-26）: 分析・個別銘柄・銘柄マスタの3タブで**同一のフィルターパネル**を共用（`fltState[scope]` / `filterPanelHtml(scope)` / `applyColFilters(secs, scope)`、`scope='holdings'|'analysis'|'secmaster'`）。項目を追加して数値=範囲 / 選択肢=複数選択（いずれか一致）で絞る。対象列は `filterableCols(scope)`（分析=ANALYSIS列、個別銘柄=現在市場の列、銘柄マスタ=固定キー）。**次回起動時の引継ぎ**＝分析・個別銘柄のみ `loadFilterState`/`saveFilterState` で永続（銘柄マスタは保存しない）。**パターン**（名前付きプリセット）は3タブ共通の1リストで、適用時はそのタブに無い列キーを無視。個別銘柄の旧 種別/会社/口座/カテゴリ ドロップダウンはこのパネルへ統合（`setFilter`/`clearFilter` 廃止）。
- **銘柄マスタの起動時ソート（2026-08-06）**: 既定は **追加日 降順 → 更新日 降順 → コード 昇順** の3段（`SM_DEFAULT_SORT='_default'` ＋ `smDefaultCmp`。追加日/更新日が未設定の銘柄は末尾）。「最近追加/更新した銘柄が上に来る」ため、取込・登録直後の確認が速い。ヘッダをクリックすると従来どおりその列の単一キーソート（`sortValue`）に切り替わり、既定キーは列に無いのでソート矢印は出ない。ソート状態は端末内メモリのみ（リロードで既定に戻る）。
- **銘柄名検索の正規化**（2026-06-26）: `searchNorm()`＝`NFKC`（全角英数字→半角・半角カナ→全角カナ）＋小文字化＋カタカナ→ひらがな。保有・銘柄マスタ・分析・カルテの銘柄名/コード検索すべてに適用（`secMatchesQuery`）。**銘柄カルテ**は市場選択を廃止し、コード/ティッカー/銘柄名のいずれかで検索（複数一致は候補リスト→選択、`karteMatches`）。
- **デプロイ**: GitHub のブランチ `claude/securities-portfolio-tool-WGIsF`（既定＝本番）への push で **CF Pages 自動デプロイ**。
- **API（Pages Functions）**: `/api/price`（Yahoo価格・**日足で前日比正常化**）、`/api/info`（日本語名・セクター/業種・EPS/発行済株式数）、`/api/splits`（分割）、`/api/history`（終値時系列・チャート用）。Finnhub は `FINNHUB_API_KEY` 設定時のみ米株に使用。
- **描画パフォーマンス追補**（2026-07-02）: ①**列幅の自動調整 `autoFitColumns` の layout thrashing を除去**（旧: セルごとに計測用spanへ `innerHTML` 書換→`offsetWidth` 読みを繰り返し、行×列ぶんの強制リフローで一覧描画が約1秒。新: 全セルの計測spanを先に生成→1回のレイアウトでまとめて `offsetWidth` を読む。計測は同じ offsetWidth ベースで精度不変。render 約1091ms→150ms）。②**ランキング順位バッジ `/api/ranking` の取得をタブ表示のたびから外し、株価更新時（`api.refreshAll` 末尾）のみに**（保有銘柄タブを開くたびの通信・引っかかりを解消。`_render` の取得トリガー廃止）。③**日次更新（`refreshAll` 価格 / `refreshMeta` 情報）から投信(FUND)を除外**（Yahooに無い協会コードへの無駄な問い合わせで更新が遅くなるため。投信名はコードマスタの「名称取得」で個別取得）。④**高値(5年/52週)の補完取得**（日次高値取得後に追加・取込した銘柄は `withHighs=false` の通常更新で高値が取れず残り下落率が出ないため、`refreshAll` 末尾で `allSecs` から `high5y` 欠けを拾い `highs=1` で10件ずつ補完＝取込・手動価格更新の双方で自己修復）。
- **高値補完の毎回リトライ抑制（2026-07-24）**: 上記④の補完取得は成功日 `highsAt !== today()` で対象を拾うが、**Yahooが5年チャートを返せない銘柄（新形式コード・上場間もない・コード誤り等）は `highsAt` が永久に古いまま**で、株価更新のたびに毎回1件リトライされていた（「5年高値を取得中… 1/1件」が毎回・表の5年高値列は空欄のまま）。**連続失敗回数 `highsFail`（成功で0リセット）と試行日 `highsTriedAt` を新設**し、補完対象を「今日成功済みでない」かつ「`highsFail < 3` なら毎回／`>= 3` なら `highsTriedAt !== today()`（1日1回）」に変更。狙いは**両立**——(a) 一時的失敗（瞬断・レート制限）は数回まで毎回リトライして当日中に回復、(b) 新規/取込銘柄は `highsFail=0` で必ず初回に取得、(c) 恒久的に取れない銘柄だけ1日1回に抑制（翌日再試行＝ティッカー復活で拾う）。`highsFail`/`highsTriedAt` は `refreshPrice`（補完経路・常に highs=1）で毎回更新、`refreshAll` 主ループは `withHighs` の時のみ更新（highs を投げない通常更新は据え置き）。既存高値を null で潰さない方針は不変。
- **マーケットランキングの列設定（`MKTRANK` スコープ・2026-07-16）**: マーケット（ランキング）タブの列を保有銘柄と同じ「列」ボタン（`openColPicker('MKTRANK')`）で表示/非表示・並べ替え・幅・列名を変更可能にした。土台は既存の列基盤を再利用（`colPrefs['MKTRANK']` / `getColOrder` / `colHeadHtml` / `colTag`）。利用可能列は `MKTRANK_KEYS`（`colsForScope('MKTRANK')` が MASTER_COLS と交差）、既定表示は `DEFAULT_VISIBLE.MKTRANK`（＝従来相当。順位/コード/名称は先頭固定でピッカー対象外）。行描画 `mktRankRow` は、**市場データ列（`MKTRANK_IT_KEYS`＝現在値/前日比/前日終値/値幅/5年・52週高値/高値比/1年・3年安値/安値からの上昇率/売買代金/時価総額）をランキング取得値 `it` から描画（`store.data.prices` は非参照＝買いサイン判定に無影響／追加取得ゼロ）**。それ以外の列は登録済み銘柄のみ既存 `COL_RENDERERS(sec)` に委譲（カテゴリ/格付/ラベル等のツール内情報を紐づけ表示）、未登録は「—」。取得は従来の `highs=1` 1回のままで、今まで捨てていた `high52w/low1y/low3y/prevClose/volume` を `loadRanking` で `it` に保持するだけ。ソートは順位固定＋列ヘッダクリックで `mktSortVal`（市場列=it値／ツール列=`sortValue(sec)`）。`marketRow` の ctx 構築は `rowContext(sec)` に抽出して共用。Google同期は `_colPrefs` に自動同梱。
- **マーケットランキングの配当列（`MKTRANK_HYBRID_KEYS`・2026-07-17）**: ランキングに **配当利回り（`divYield`）／配当per株（`dividend`）** を追加。**追加取得ゼロ**＝米株は既存のYahoo screener（`/api/ranking`）の**同一レスポンス**に `trailingAnnualDividendYield`（小数。×100で%）と `trailingAnnualDividendRate` が含まれるため、捨てずに `it` へ載せるだけ。日本株のランキングHTMLには配当が無い。そこで市場データ列（`it` 専用）／ツール内情報列（登録済み銘柄専用）の二分に収まらない**第3の「ハイブリッド列」`MKTRANK_HYBRID_KEYS`** を導入し、`mktHybridValue` が **`it` の値 → 無ければ登録済み銘柄のマスタ値（`calc.divYield(sec)`）** の順で解決する（＝米株は全50行、日本株は登録済みのみ表示、それ以外は「—」）。描画/ソート/背景色ルールの3経路すべてに通すこと（`mktHybridCell` / `mktSortVal` / `mktCfValue`）。
  - **ADR（表示通貨≠財務通貨）の配当は載せない**: `currency`(USD) と `financialCurrency`(BRL/KRW/EUR等) が食い違う銘柄は、**配当が現地通貨建てなのに株価がUSD**のため Yahoo の `trailingAnnualDividendYield` 自体が壊れる（実測: ITUB 39.75%／BBD 35.30%／SKHY 1912.61%）。`rate/price` で自前計算しても同じ汚染値になるので**検算では検出できない**。`rankUs` で `currency !== financialCurrency` なら `dividend`/`divYield` を `null` にして「—」表示にする（`info.js` の `foreign` ガードと同じ思想。NOK等の誤差が小さいケースも巻き込むが、**誤った数値を出すより「—」が安全**）。
- **日本株ランキングの現在値・前日比の取得元を二重化（2026-11-11・v20261111-0034）**: 以前は日本株ランキングの現在値・前日比・前日終値を `/api/price?highs=1`（**本人ログイン必須**の鍵つきAPI）だけに頼っており、未ログイン／トークン失効／Yahoo 429 のいずれでも全行「—」になった。`functions/api/ranking.js` `parseJpRanking` が Yahoo!ファイナンスのランキング表から **取引値・前日比（額と%）・出来高** も読むようにし（見出し `<th scope="col">` の文言で列を対応づけ。売買代金＝取引値/前日比/売買代金、時価総額＝取引値/発行済み株式数/時価総額/単元株数、値上がり・値下がり＝取引値/前日比/出来高。`prevClose = 取引値 − 前日比額`）、`fetchRankingItems` は **価格APIが取れた銘柄はその値、取れなかった銘柄はランキング取得元の値** を使う。時価総額ランキングは取得元に前日比が無いので、価格APIが失敗した時の前日比だけは「—」のまま。
  - **高値・安値は前回値を引き継ぐ**: 5年高値・52週高値・1年/3年/5年安値・10年高値/安値は価格APIでしか取れない。今回取れなかった銘柄は `mktPrevHighs(market)`（同じ市場の全ランキングキャッシュから銘柄コード単位で集める）の値を残し、「更新」しただけで取れていた値が「—」に潰れないようにする。
  - **失敗理由を画面に出す**: `mktPriceFail`（`'auth'`＝401/403、`'err'`＝全滅、`null`＝正常。端末の一時状態なので保存しない）をマーケットタブのランキング切替の横に表示。`'auth'` の後にトークンが変わっていれば（＝ログインし直した）`mktRetryAfterLogin()` が表示中のランキングを1回だけ取り直す（`loadRanking('cur')`。同じトークンでは繰り返さない＝`mktFailToken`）。
  - **時価総額列のフォールバック**: `mktCapOf(it, market)` ＝ランキング取得値 → 無ければ登録済み銘柄の `calc.marketCap`。日本株の売買代金/値上がり/値下がりランキングは取得元に時価総額が無く、登録済みでも「—」だったのを解消（未登録銘柄は従来どおり「—」）。
- **列「ルール上の次回購入」（2026-11-07 すみぽん依頼）**: 買増固定値（`fixedBuyPrice`）を無視し、買い増しルールだけで計算した次回購入（トリガー）。`calc.evaluateRule(sec)`＝`_evaluate(sec, {ignoreFixed:true})`（メモは `_calcMemo.evr`）、値は `calc.ruleTrigger`。固定値が効いている銘柄だけ「次回購入」と異なる（同じ銘柄は薄字表示＋tooltip「＝次回購入と同じ」）。判定本体（`evaluate`・サイン・通知）には影響しない参考列。配線: `MASTER_COLS`/`COL_RENDERERS`/`DEFAULT_VISIBLE`(US/JP/SIGNAL・次回購入の直後)/`sortValue`/`cfCellValue`＋`CF_NUMERIC_KEYS`＋`CF_MONEY_KEYS`/`colDefaultWidth`/銘柄詳細（固定値の銘柄のみ行を追加）。派生値のためフォーム・取込・一括変更・通知差し込みは対象外。
- **銘柄名セルのラベルを独立列へ（2026-11-07 すみぽん指示）**: 銘柄名セル（`COL_RENDERERS.name`）は名前リンクだけにし、同居していたランキングバッジ（時価N/代金N）・決算チップ・留意タグ・ETFタグをそれぞれ列 `rankBadge`（ランキング）/`earnLabel`（決算ラベル）/`watch`（留意銘柄）/既存 `detailType` で表示する。理由: セルは `overflow:hidden; white-space:nowrap` のため、バッジが並ぶと名前が右へ押し出されて見えず「銘柄名リンクがクリックできない」状態になっていた。3列は US/JP/SIGNAL/ANALYSIS の `DEFAULT_VISIBLE` に銘柄名直後で登録（既存ユーザーの列設定は `reconcileColPrefs` が「直前列の直後」に補完するので、銘柄名の隣に自動で現れる）。ソート: ランキングは上位順（無しは末尾）、決算ラベルは次回決算日順（`earnNext` と同じ）、留意銘柄はマスタ順。表示専用のためフォーム・取込・一括変更は `rankBadge`/`earnLabel` 非対応（`watch` は既存フィールド）。ダッシュボードの簡易サイン表（固定列）には載せていない。
- **列パターン（名前付き列レイアウトの複数管理・2026-11-06）**: 保有銘柄(US/JP)・買い増しサイン・マーケットランキング・決算カレンダー・分析の各表で、列の表示/並び/幅/列名/固定範囲の組み合わせを「列パターン」として複数保存し、「列」ボタン左のセレクト（`colPatternSelHtml`）で切り替える（用途例: ポートフォリオ確認用／割安感チェック用）。保存・名前変更・削除は列ピッカー（`openColPicker`）内の「列パターン」行。データは `colPrefs['<scope>#layouts']`＝`[{id, name, cols, sticky, updatedAt, deleted}]`、適用中は `colPrefs['<scope>#layoutId']`（どちらも `_colPrefs` として Google 同期）。**適用中はピッカーでの編集が `touchColPrefs`→`colLayoutWriteBack` でそのパターンへ自動書き戻し**（別パターンに切り替えて戻しても編集が残る）。「なし」は従来どおり `colPrefs[scope]` だけが変わる自由レイアウト（パターンを適用すると自由レイアウトは上書きされるので、残したい時は先に保存する）。同期: `sync-merge.js` `mergeColPrefs3way` で `#layouts` は **id 単位・updatedAt 新しい方・削除はトンボストン**（`mergeRecordsTomb`）、`#layoutId` は他の疑似キーと同じ `_ts` 後勝ち。**米国株↔日本株の列設定コピー（`copyColLayout`・2026-11-07）**: コピー元でパターン適用中なら、コピー先の同名パターンを上書き（無ければ同名で作成）して適用する。コピー元が未適用なら、コピー先もパターンを外して自由レイアウトに入れる（適用中の別パターンを黙って書き換えない）。
- **列「時価1位まで」＝市場の時価総額1位までの上昇余地（2026-08-06）**: 保有銘柄/銘柄マスタ/サインの列 `capToTop`。**同じ市場（日米別）の時価総額1位の時価総額 ÷ その銘柄の時価総額** を「◯.◯◯倍」で表示（例: 1位 5T・自分 1T → 5.00倍＝+400%の上昇余地）。**原則1倍を下回らない**（1位自身は1.00倍＝「1位」表示）。tooltip に1位の銘柄名・時価総額・上昇率(%)を出す。分子（市場の時価総額1位）は **`store.data.mktTopCap = { US/JP: {code,name,cap,at} }`（トップレベル・sync SCHEMA に `['map', byAt]` で登録）** に保持（**原通貨の実額**。US=USD / JP=円。`calc.marketCap` は百万単位なので比較時に ×1e6）。**当初 `settings` 配下に置いたが即バグ化したので移設した（2026-08-06）**——`settings` の同期は `singleTs`＝**オブジェクトまるごと後勝ち**なので、「端末が自動で毎日書き込む値」を入れると、スマホがアプリを開いただけで `settings._updatedAt` が更新され、**PCで変えた設定（画面の並び順 `navOrder` 等）を丸ごと巻き戻す**（実際に発生）。**教訓: `settings` に書いてよいのはユーザーの明示操作だけ。自動取得・派生キャッシュは独立キー＋キー単位マージにする。**更新経路は3つで、**主経路は描画時の自己補完 `ensureTopMarketCap`**（分子が未取得 or 前日以前なら `kind=marketcap&count=1` を市場ごと**1日1回**だけ取得→取れたら再描画。失敗しても当日は再試行しない＝毎描画リトライ防止）。残る2つは追加取得ゼロの相乗り——②株価更新時のランキング順位バッジ取得 `loadRankBadges`（`count=10` を日米とも1日1回取得済み）の1位、③マーケットタブで時価総額ランキング（全市場）を表示した時（`loadRanking`。**キャッシュ表示でも `syncTopCapFromCache` で反映**＝表示中ランキングと列の分子がズレない）。競合しても古い記録で新しい記録を上書きしないよう、`mktTopCap[market].at` に取得時刻(ms)を持たせて比較する。Google同期対象（`mktTopCap` を SCHEMA に登録済み。**`settings` には一切書かない**）。1位が未取得のうちは「—」（tooltip で取得方法を案内）。**配線**: `MASTER_COLS`／`COL_RENDERERS`／`DEFAULT_VISIBLE`(US/JP/MKTRANK)／`sortValue`／`cfCellValue`＋`CF_NUMERIC_KEYS`（背景色ルール可・倍率なので `CF_MONEY_KEYS` には入れない）／`colDefaultWidth`／銘柄詳細ドロワー。**表示場所（2026-08-06 追加）**: 保有銘柄・買い増しサインに加えて、①**銘柄マスタ**（固定列 `SM_COLS` に「時価1位まで」を追加。ヘッダクリックで `sortValue` ソート・背景色ルールも適用）、②**銘柄カルテ**のファンダボックス（時価総額の下に「時価総額1位まで ◯.◯◯倍（+◯%） 1位 ◯◯」）、③**マーケットのランキング**（列設定 `MKTRANK` の既定表示。**ハイブリッド列** `MKTRANK_HYBRID_KEYS` として実装＝ランキング取得値 `it.marketCap` から算出→無ければ登録済み銘柄の `calc.capToTop`）。米株ランキングは全種別（売買代金/値上がり等）で `marketCap` が付くので**未登録銘柄でも倍率が出る**。日本株ランキングは時価総額ランキング以外に時価総額が無いため、未登録は「—」・登録済みはツール内の値で補完。表示テキストは `capToTopFmt`／セルは `capToTopTd`／ランキング行用の算出は `capToTopOf` に共通化（4箇所で同じ見た目・同じtooltip）。**自動算出の派生値なので、銘柄編集フォーム・取込（GI/汎用往復）・一括変更・転記用には通さない**（手入力する項目ではないため）。
- **非同期取得の完了後は「現在タブ」を確認してから描画する（2026-07-17）**: `#app` は全タブ共有の1コンテナなので、**await を挟む処理の完了後に各タブの `renderXxx()` を無条件で呼ぶと、ユーザーが移動した先のタブを上書きする**。マーケットは `loadRanking` の取得（数秒）中に別タブへ移ると、完了時の `renderMarketTab()` が現在のタブへマーケット画面を描画し「数秒後に前のタブへ戻される」ように見えた（`currentView`／ナビ／タイトルは移動先のまま＝中身だけ差し替わる）。対策＝`renderMarketTab()` 冒頭で `currentView !== 'market'` なら描画しない（取得結果は `store.data.mktRanking` に保存済みなので、戻れば表示され取得は無駄にならない）。**同種の非同期描画を足す時は同じガードを入れる**（`render()` 経由なら `currentView` で分岐するので安全）。
- **データモデル（store）**: `securities / holdings / transactions / rules / categories / investCategories / labelDefs / prices / fx / meta / indices / amountHistory / amountSnapshots / analyses / priceScenarios / importHistory / importMappings / matrixBands / matrixSettings`。
  - `watchDefs`（**留意銘柄マスタ**・2026-10-15）= `{ key, name, color, sortOrder, deleted? }` の配列（`DEFAULT_WATCH_DEFS`＝注意 `watch`/パス `pass`/再調査 `recheck`）。銘柄側 `securities[].watch` が **key を参照**（注意だけは従来互換で `true` 保存。`watchKind()` が 'watch' に正規化）。名前・色（`LABEL_COLORS` 共有）・並び順をマスタ「留意銘柄マスタ」(`openWatchMaster`)で編集し、ユーザー区分を追加できる（`store.add/update/removeWatchDef`。key は不変なので改名で銘柄の追従は不要、削除はトンボストン `deleted:true` ＋割当銘柄を通常へ。「注意」は削除不可、「通常」は未設定の予約名）。**配線**: 銘柄編集フォーム（`watchSelectOpts`）＋保存patch（`watchFromSelect`）/ 名前列のタグ `watchTag`（色はマスタ、CSSクラス `.tag.watch(-key)` は既定色のフォールバック）/ 列フィルタ `watch`（「注意」の value は旧プリセット互換で `'1'`）/ 一括変更（`SM_BULK_FIELDS`・`bulkValueHtml`・`bulkConvert`）/ 取込・出力（`watchParse` がマスタの名前・key・従来表記を受理、`watchLabel` が名前で出力。ヘッダ別名 ウォッチ/留意銘柄/注意銘柄）/ 詳細ドロワー・カルテ（`watchTag`）/ 同期（`sync-merge.js` SCHEMA `watchDefs` records・key キー）/ 部分復元 `RESTORE_SCOPES` masters。判定・通知には使わない。
  - `labelDefs`（**銘柄ラベル＝複数タグのマスタ**・2026-07-02）= `{ name, color, sortOrder }` の配列（`DEFAULT_LABELS`＝半導体/宇宙/防衛/高配当）。**投資テーマ・分類のタグで、1銘柄に複数付与できる**（`securities[].labels` = 名前の配列）。投資カテゴリ（単一選択）とは別物として共存。狙い＝前提（テーマ）が崩れた時に**ラベルで絞り込み→一括判断（売却等）**。色は `LABEL_COLORS` 共有、`labelsTag()`/`labelsTagOne()` で描画。マスタ「銘柄ラベル マスタ」(`openLabelMaster`)で編集（`store.add/update/removeLabelDef`。改名は銘柄へ追従、削除は銘柄配列から除去）。取込・出力の直列化は **`; ` 区切り**（`serializeLabels`/`parseLabels`、区切りは `; , 、／/ |` 許容）、未登録ラベルは取込時に `ensureLabelDefs` で自動追加。**配線**: 銘柄編集フォーム（チェックボックス＋新規追加テキスト）＋保存patch / 表の列（`MASTER_COLS`「labels」・`COL_RENDERERS`・`DEFAULT_VISIBLE`(US/JP)・`sortValue`・`colDefaultWidth`）/ **列フィルタ**（`fltSelectSpec` multi=true＝いずれか一致・`applyColFilters` の multi 分岐。ついでに investCategory もフィルタ可に）/ 一括変更（`SM_BULK_FIELDS` の `labelAdd`/`labelRemove`＝銘柄ごとの配列に加除。`bulkPatch(field,val,sec)` に第3引数 sec を追加）/ 取込（`GI_FIELDS/GI_GROUPS/GI_AUTOMAP/giParseValue`・`GENERIC_MAP/HEADER`末尾・`parseGeneric`・`genericFieldValue`・`ANALYSIS_COLMAP`）/ 詳細ドロワー・銘柄カルテ / Google同期（`sync-merge.js` SCHEMA に `labelDefs` を records で登録）。**インライン編集は非対応**（複数タグを1セルで編集するのは操作性が悪いため、フォーム/一括/マスタで編集）。
  - `investCategories`（**投資カテゴリ＝分析枠ラベルマスタ**・2026-07-01）= `{ name, color, sortOrder }` の配列（`DEFAULT_INVEST_CATEGORIES`＝テーマ/お遊び/コア/王道/主力/準主力/投機/宝くじ/防御・配当）。**既存の `categories`（投資額カテゴリ・金額付き）とは完全に別管理**。銘柄側フィールドは `securities[].investCategory`（銘柄が「どういう枠か」＝高配当狙い/テーマ株 等のラベル。金額計算には一切関与しない）。色は `LABEL_COLORS` を共有し `investCategoryTag()` で描画。マスタ「投資カテゴリ マスタ」(`openInvestCategoryMaster`)で名前・色・並び順を編集（`add/update/removeInvestCategory`。改名は銘柄へ追従、削除は銘柄を null）。**配線**: 銘柄編集フォーム＋保存patch / 表の列（`MASTER_COLS`・`COL_RENDERERS`・`DEFAULT_VISIBLE`(US/JP)・`sortValue`・`INLINE_FIELDS`・銘柄マスタ`SM_COLS`）/ 一括変更（`SM_BULK_FIELDS`・`bulkValueHtml`）/ 取込（`GI_FIELDS/GI_SEC_FIELDS/GI_GROUPS/GI_FIXED_KEYS/GI_AUTOMAP`・`GENERIC_MAP/HEADER`末尾[22]・`parseGeneric`・`exportGeneric`・`ANALYSIS_COLMAP`「投資カテゴリ」列・`IMPORT_DOMAINS.investCategory`(canAdd)）/ 詳細ドロワー・銘柄カルテ。**取込方針**: 既存「カテゴリ」列は従来どおり金額カテゴリへ、新「投資カテゴリ」列を追加（既存フローは不変）。後方互換は `load()` の `||=` と `restoreBundle` 内 `store.load()` で自動シード。
  - `matrixBands`: レポートの分布マトリックスの取得額レンジ（`{max, label, color}` の配列。max=null で「それ以上」）。マスタ「マトリックス レンジ設定」で編集。
  - **取引サマリー（レポート内タブ・円換算）**（2026-07-09 改）: 期間トグル `reportPeriod`＝`all`（全期間）/`year`（年別・`reportYear` を年プルダウンで選択）/`month`（月別・`reportYear`＋`reportMonthNum` を年/月プルダウンで選択）。年の選択肢は取引データに存在する年（`txnYears`・降順）。期間セレクタ（プルダウン）はトグルの**左**に置き、トグル自体は右端固定＝月別に切替えてもトグル位置が動かない（`.txn-head-ctrls` を `margin-left:auto` で右寄せ、内部順は セレクタ→トグル→絞り込み）。集計・明細一覧は共通の `txnInPeriod()` が期間＋絞り込みで抽出。買い/売り行クリックで明細一覧モーダル（`openTxnList`）。**汎用フィルタ `txnFilter`**（`{market, labels[], labelMode}`・セッション状態）＝「🔎 絞り込み」(`openTxnFilter`)で 市場（ALL/US/JP）と銘柄ラベル（選択を除外 `exclude` / 選択のみ `include`）を指定。判定は `txnSecMatchesFilter`。**取引サマリーの金額・件数・明細一覧のみに効き**、保有・資産集計・判定など他の扱いは不変（短期投資ラベルを「選択を除外」にする用途を汎用化。旧 `labelDefs.excludeFromTxn` フラグ方式は本フィルタに置換して廃止）。適用中はフィルタチップ＋クリアを表示。**モーダルは枠外（オーバーレイ）クリック／Escで閉じる**（`modal-overlay` の click 委譲・keydown。ドロワーも従来どおり枠外クリックで閉じる）。
  - **推移グラフ**（2026-09-10 すみぽん指示・v20260910-1510）: 表の上にバニラSVGの推移グラフ（`renderTxnChart`/`txnChartSvg`）。買い＝青棒・売り＝橙棒（並列）・ネット（買い−売り）＝折れ線＋点（正=緑/負=赤）。区切り（`txnChartBuckets`）は期間トグル連動: **月別＝選択年月を末尾とする直近12ヶ月**／**年別＝最初の取引年〜今年（年単位・全期間）**／**全期間＝最初の取引月〜今月（月単位）**。絞り込み `txnFilter` はグラフにも効く。選択中の年/月は帯で強調。ホバーで区切りの買い/売り/ネット・件数、クリックでその区切りを選択（全期間では**その月の月別へ**ドリルダウン）。高さは「表＋注記が窓に収まる残り」（160〜340px）＋ `main.content` の実はみ出し量で自己補正（ルール6）。幅0（レイアウト未確定）時は rAF で再試行。**取引サマリーの初期表示は月別**（`reportPeriod='month'`）。
  - **共通ドル円換算レート `settings.masterUsdJpy`（初期値100・2026-06-30）**: 米国株($)を円換算して「評価のものさし」にする共通レート（実勢レートではない）。マスタ「ドル円換算レート（マスタ評価用）」で編集（`saveFxRate`）。**2用途で共用**: ①**背景色ルール**＝金額系列（`CF_MONEY_KEYS`：価格・取得価額・評価額・取得単価・時価総額 等のネイティブ通貨列）は US のとき `cfConvVal` で「ドル×レート＝円相当」に換算してから範囲判定（表示は$のまま色だけ円相当。%・倍率・株数・スコア・既に円の `acqJpy` は対象外）。②**マトリックス**の取得額円換算（`masterUsdJpy()`）。旧 `matrixSettings.usdJpy` は load 時に `masterUsdJpy` へ移行（後方互換で参照フォールバックも残す）。`matrixSettings` は `matrixBands` の同期タイブレーク用 `_updatedAt` 専用に縮小。
  - `securities` は分析メタ（**最新分析のミラー**）＋ `nameOverride/sectorOverride/industryOverride`（手動上書き、自動取得で潰れない）、`fixedBuyPrice`（買増固定値）、`prevBuyPrice`、`baseHighMode/baseHighManual`、`watch`（注意フラグ＝「注意」タグ表示。2026-06-30以降は保有銘柄タブが保有有無に関わらず全銘柄表示になったため一覧の出し分けには使わない。絞り込みは列フィルタで行う）、`enabled`（判定対象）、`splitHistory[]`、`manualUpdatedAt`、`principalSold/principalSoldAmount`（元本売却・情報管理のみ）、`memo`（自由記述メモ・2026-06-20。判定には影響しない。フォーム/列「メモ」/詳細ドロワー/汎用往復(取込⇄出力)に配線）。
  - `holdings` = `{ id, securityId, broker, accountType, quantity, avgCost, acqJpy?, evalJpy?, source?, updatedAt?, origBuyAmount? }`。`evalJpy`（**投信の評価額(円)・保有単位**・2026-07-02）= 投信(FUND)は価格を自動取得しないため、**証券会社×口座ごとに評価額を手入力**する値（保有直接編集フォームの投信行に入力欄・新規追加行にも）。表示・損益率・マネフォ用転記は `h.evalJpy` を優先し、未入力の保有だけ共有単価 `prices['FUND:ticker'].price × 口数` で概算補完（`calc.valueNative`/`pnlPctNative` の FUND 分岐、`fundSavedRows`・資産一括エクスポート `excelExportGenerate` の投信行）。投信取込3経路（証券会社CSV自動仕分け・新規コード登録・投信取込）でも保有ごとに `evalJpy` を保存。**投信コード**は転記2種＋資産一括エクスポートすべてに `sec.ticker`（協会コード）を出力（旧: コード列を空文字固定にしていた不具合を修正）。マネックス投信CSVは口数列名が「保有数」（`detectFundHeader` の口数regexに追加）／投信専用取込は非strict（`parseFundRows` の strict は株ファイル混在の moomoo/楽天のみ）。`origBuyAmount`（**売却前購入額**・原通貨・2026-06-20）= 一旦売却→他社で買い直し（損出し）等で「最初の購入額」を保有レコード単位で残す手入力値（例: 100万で買い80万で売却し80万で買い直した銘柄は、買い直した保有レコードに `origBuyAmount=100万` を入れると、その保有の取得価額80万を**置換**して「購入額（本来）」に100万が出る）。金額（総額）なので**分割調整(applySplit)の対象外**。これを集計した列が **`origCost`「購入額（本来）」**（`calc.originalCostNative`＝保有ごとに `origBuyAmount` があればそれ・無ければ取得価額`avgCost×quantity` を合算）。保有を直接編集フォームで入力、US/JP一覧の既定列・詳細ドロワー「保有」に表示。**汎用往復**（`GENERIC_MAP/HEADER`「売却前購入額」列＝保有単位・`parseGeneric`は `row` 直下・`runGenericImport` の保有付与・`exportGeneric` は保有行の `r[20]`）に配線。
  - `analyses`（**銘柄分析の履歴**・2026-06-13）= `{ id, securityId, analysisDate, overallGrade, rating, buyGrade, starValuation, starStrength, starRisk, priority, recoAmount, analysisNote, createdAt, updatedAt }`。**自然キー＝`securityId|analysisDate`**（1銘柄×1評価日＝1件、別評価日は別レコード＝履歴）。銘柄レコードの平置き分析フィールドは `latestAnalysis`（評価日が最も新しい1件）の**ミラー**で、表・ソート・ドロワー・背景色・取込往復などの既存配線はそのミラーを参照する（`amountHistory`/`amountSnapshots` と同じ「履歴は別ストア・現在値は本体」方式）。記録の入口は **①銘柄編集フォーム「分析メタ」保存**（評価日キーで upsert→ `syncLatestAnalysis` でミラー更新）と **②分析結果の取込**（評価日ごとに upsert。古い評価日も履歴として残す＝旧実装の stale 破棄は廃止）。閲覧は編集フォームの **「分析履歴」ボタン→モーダル（閲覧専用・評価日降順）**。後方互換で初回 load 時に既存の平置き分析（`analysisDate` あり）を履歴へ1件起こす（`_migrateAnalyses`・自然キーで冪等）。
  - `priceScenarios`（**株価シナリオ分析の履歴**・2026-08-25）= `{ id, securityId, scenarioDate, scenarioPrice, stBear, stBase, stBull, mtBear, mtBase, mtBull, createdAt, updatedAt }`。**短期・中期×弱気/ベース/強気の予想株価レンジ**。自然キー＝`securityId|scenarioDate`（sync SCHEMA `ps:` records）。**銘柄分析(analyses)とは別の分析・別の日付体系なので別マスタ**（同じ analyses に混ぜると `syncLatestAnalysis`/`syncLatestScenario` が互いのフィールドを null で潰し合うため）。銘柄平置き（`scenarioDate/scenarioPrice/stBear...mtBull`）は `latestScenario` のミラー（analyses と同方式。`upsertScenario`→`syncLatestScenario`）。レンジは文字列で **`"1000~1500"` に正規化して保存**（`scNormRange`。入力は「1000～1500」「1,000-1,500」等を許容、単一値も可。数値化できない文字列はそのまま保持＝表示のみ）。派生値 **「現在値がどのレンジにいるか」＝`scPosition(sec,'st'|'mt')`**（弱気未満/弱気圏/弱気〜ベース/ベース圏/ベース〜強気/強気圏/強気超えの7段階。**レベル1〜7**の数値を持ち、タグは `SC_POS_COLORS`＝レベル別の既定色（red/orange/gold/blue/cyan/green/purple・`labelColorStyle`）、**セル背景はマスタの背景色ルールで変更可**＝`CF_NUMERIC_KEYS`/`cfCellValue` に `stScenPos`/`mtScenPos` を登録しレベル値で範囲指定。一部レンジ未入力でも「弱気=2/ベース=4/強気=6」の基準ランクからレベルを安定割当）。表のレンジ列は**改行なしの1行**「弱気 / ベース / 強気」を `/` 区切りで表示（縦並びは行が高くなりNG・2026-08-25 すみぽん指示）。**配線**: 銘柄編集フォーム「株価シナリオ」欄＋保存patch＋履歴upsert / 表の列（`stScenario`/`mtScenario`＝弱・ベ・強を1セル縦並び、`stScenPos`/`mtScenPos`＝位置タグ、`scenarioDate`/`scenarioPrice`。**既定非表示**・列設定でON。`sortValue` はレンジ列=ベース下限・位置列=下→上の序数）/ 取込（GI: `GI_FIELDS`グループ「株価シナリオ」・`GI_AUTOMAP`「分析日/分析時株価/短期弱気…」・`giParseValue`＋`runGenericImport` で履歴upsert／汎用往復: `GENERIC_MAP/HEADER` 末尾8列・`parseGeneric`・`genericFieldValue`＝正規化形式のまま往復）/ 詳細ドロワー「株価シナリオ」ボックス・銘柄カルテの評価分析ボックス / 分析履歴モーダルに「株価シナリオ履歴」表 / **分割調整 `applySplit` の対象**（分析時株価＋6レンジを平置き・履歴とも÷比率。履歴を調整しないと次のミラーで未調整値が戻るため）。**一括変更・転記用には通さない**（銘柄ごとに固有のレンジで一括設定・転記の用途がないため）。
  - `meta`（`market:ticker`キー）= 名前/セクター/業種/PER/EPS/配当/時価総額/sharesOut の自動取得キャッシュ。
  - `prices`（`market:ticker`キー）= price/prevClose/high5y/high52w/low1y/low3y（＋各 *Date）／low5y/high10y/low10y。`low1y/low3y`＝直近1年/3年の最安値（情報表示専用。買い増し判定には未使用）。**株価レンジ列（2026-11-06）**: `range1y`（1年安値〜52週高値）/`range5y`（5年安値〜5年高値）/`range10y`（10年安値〜10年高値）を保有銘柄・サイン・マーケットランキングの列に追加（`rangeTd`＝「安値 – 高値」＋現在値の位置バー、ソートは位置%＝`rangePos`）。取得は `highs=1` の Yahoo 日足を **5y→10y** に拡張し、5年高値/5年安値は直近260週の窓・10年高値/安値は取得範囲全体で算出（`functions/api/price.js` `fetchYahooChart`）。既存キャッシュの移行は `store.load` で `high10y` 未取得なら `highsAt` を落とし、当日の高値補完取得(`refreshHighsBg`)で取り直す。自動取得の派生値のため、フォーム・取込・一括変更・背景色ルールは対象外。`indices` = 参考指数 price/prevClose。
- **市場**: 日本株(JP)/米国株(US)のみ。**投信(FUND)は除外**（2026-05-30判断。後方互換で定義は残るがUI選択不可）。
- **一覧の表示条件**: 「保有あり(数量>0) または 注意銘柄」のみ。売却済み・非注意は銘柄マスタタブで管理。
- **タブ**: ダッシュボード/米国株/日本株/サイン/分割/レポート/銘柄マスタ/マスタ・設定。
- **未実装（§1〜13の目標のうち）**: Googleログイン、Sheets保存、Cron、KV、定時通知(LINE/Resend)、資産推移グラフ、サイン履歴の永続化。→ 次フェーズ（HANDOFF §4）。

---

## 1. システム構成

```
        ┌─────────────────────────────────────────────┐
        │            Cloudflare                        │
        │                                              │
  ┌───┐ │  ┌──────────────┐    ┌──────────────────┐   │
  │PC │─┼─▶│ Pages (SPA)  │    │ Pages Functions  │   │
  └───┘ │  │ React/Vite   │───▶│  /api/*  (REST)  │   │
  ┌───┐ │  └──────────────┘    └────────┬─────────┘   │
  │スマホ│─┘                              │             │
  └───┘    ┌──────────────────┐          ▼             │
           │ Cron Trigger      │   ┌──────────────┐    │
           │ (Scheduled Worker)│──▶│ Sheets + KV  │    │
           │ 価格取得/判定/通知 │   └──────────────┘    │
           └─────┬──────┬──────┘                       │
                 │      │      └────────────────────────┘
                 ▼      ▼              ▼          ▼
            ┌────────┐┌────────┐ ┌────────┐ ┌────────┐
            │Finnhub ││Yahoo Fin│ │LINE API│ │Resend  │
            │(米株RT) ││(日株/為替)│ │(push)  │ │(mail)  │
            └────────┘└────────┘ └────────┘ └────────┘
```

> **構成図の D1 ボックスは「Google スプレッドシート（Sheets API）」に置き換え**、
> さらに価格キャッシュ用の **Cloudflare KV** を併設する（下記参照）。

- **Pages (SPA)**: フロントエンド。レスポンシブ。`/api` を叩く
- **Pages Functions**: REST API。**Google Sheets への読み書きを集約（唯一の書き手）**、
  KV価格キャッシュ参照、オンデマンド価格取得のプロキシ
- **Scheduled Worker (Cron)**: 価格取得→**KVキャッシュ更新**→買い増し判定→サイン記録→定時通知
- **保管先 = Google スプレッドシート**: 資産データの原本（銘柄・保有・取引・ルール・金額マスタ・
  サイン・資産推移・設定）。自分のGoogleドライブに常に残り、ホスト非依存
- **KV（価格キャッシュ）**: 現在値・前日終値・為替など頻繁更新の一時データ。**Sheetsには書かない**
- **認証**: Google OAuth（許可アカウントのみ）
- **外部API**: Finnhub（米株/ETF）/ Yahoo（日株・為替）/ LINE / Resend

> 設計の要点: **頻繁更新（価格）は KV、永続資産データは Sheets** に切り分け、Sheets APIの
> レート制限を回避。無料・データ所有・ホスト非依存を満たす。Sheets書込はバックエンドに一本化し
> read-modify-write で扱う（単一ユーザー前提）。
> Pages と Cron Worker は機能分担。価格取得・判定ロジックは共通モジュール化して両者から呼ぶ。

---

## 2. データモデル（Google スプレッドシートのタブ構成）

**保管先は Google スプレッドシート**。1枚のスプレッドシートに、下記の各テーブルを
**タブ（シート）として 1:1 で対応**させる。各タブの 1 行目をヘッダ（列名）とし、
`id` は連番、関連は `*_id` 列で参照する（RDB的な使い方）。

> 価格・為替（`prices`/`fx`）は **Sheetsに置かず Cloudflare KV に保持**（頻繁更新の一時データ）。
> 5年高値など日次更新の参照値は `securities` タブに持つ（書込頻度が低く制限に当たらない）。

**タブ一覧**: `securities` / `fundamentals` / `holdings` / `transactions` /
`category_amount_master` / `amount_master_history` / `security_amount_snapshot` /
`rule_master` / `signals` / `portfolio_snapshots` / `settings`

### 2.1 関連（リレーション）
- `securities` 1 ─ N `transactions` / `holdings` / `signals` / `security_amount_snapshot`
- `securities` N ─ 1 `rule_master`（適用ルール） / `category_amount_master`（カテゴリ）
- `category_amount_master` 1 ─ N `amount_master_history`（金額の版管理）
- `holdings` は `securities`×`broker`×`account_type` 単位

### 2.2 各タブの列定義
下記は **論理スキーマ**（列＝Sheetsのカラム）。型は参考（Sheetsは値ベース）。
SQLライクに記すが、実体は各タブの列。

```sql
-- 銘柄マスタ（市場・分類・ファンダ・戦略メタ。保有有無に関わらず管理＝ウォッチ含む）
CREATE TABLE securities (
  id            INTEGER PRIMARY KEY,
  market        TEXT NOT NULL CHECK (market IN ('JP','US','FUND')), -- 日本株/米国株/投信
  ticker        TEXT,                     -- JP:"7203", US:"AAPL"。投信はNULL可
  fund_code     TEXT,                     -- 日本投信のファンドコード/ISIN（market=FUND時）
  name          TEXT NOT NULL,
  currency      TEXT NOT NULL,            -- 'JPY' | 'USD'
  asset_class   TEXT NOT NULL DEFAULT 'stock', -- 'stock'|'etf'|'fund'
  is_etf        INTEGER NOT NULL DEFAULT 0,
  -- 分類
  sector        TEXT,
  industry      TEXT,
  market_cap    REAL,                     -- 時価総額（参考表示・分類用）
  -- 戦略メタ（分析シート相当）
  overall_grade TEXT,                     -- 総合評価 S/A/B/C/D
  rating        TEXT,                     -- 銘柄格付 S/A/B/C/D
  buy_grade     TEXT,                     -- 買い時評価
  category      TEXT,                     -- 金額カテゴリ（王道・鉄板/主力・成長/準主力/防御・配当/有望な投機/お遊び/対象外）
  star_valuation INTEGER, star_strength INTEGER, star_risk INTEGER, -- ★評価
  priority      INTEGER,                  -- 購入優先順位
  note          TEXT,                     -- 備考
  watch         INTEGER NOT NULL DEFAULT 0, -- 留意銘柄（旧称: 注意銘柄）の区分。通常=false / 注意=true（従来互換） / それ以外＝留意銘柄マスタ watchDefs の key（既定 'pass'=パス・'recheck'=再調査、ユーザー追加分は自動採番 'w…'）。2026-10-01 追加・2026-10-15 マスタ化。表示・絞り込み専用で、買い増しサインの判定・通知には使わない（app.js の watchKind / watchTag / watchParse / watchFromSelect）
  -- 買い増し設定
  rule_id       INTEGER REFERENCES rule_master(id),
  base_high_mode TEXT DEFAULT NULL,       -- 個別上書き(任意): '5y'|'52w'|'all'|'manual'
  base_high_manual REAL DEFAULT NULL,
  prev_buy_price REAL DEFAULT NULL,       -- 「前回購入価格」手動入力値（買い取引が無い場合のaddon基準）
  high_5y       REAL,                     -- 5年高値（日次更新, 基準高値の算出用）
  high_52w      REAL,
  high_all      REAL,
  high_updated_at TEXT,
  enabled       INTEGER NOT NULL DEFAULT 1, -- 買い増し判定対象か（投信は通常0）
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  UNIQUE(market, ticker, fund_code)
);

-- ファンダメンタル（セクター一覧シート相当。別ソース取得・日次更新）
CREATE TABLE fundamentals (
  security_id   INTEGER PRIMARY KEY REFERENCES securities(id),
  per           REAL,   -- 株価収益率
  eps           REAL,   -- 1株当たり利益
  dividend      REAL,   -- 1株配当
  revenue       REAL,   -- 売上高
  shares_out    REAL,   -- 発行済株式数
  current_ratio REAL,
  fetched_at    TEXT
);

-- 保有（銘柄×証券会社×口座種別の単位で保有）
CREATE TABLE holdings (
  id            INTEGER PRIMARY KEY,
  security_id   INTEGER NOT NULL REFERENCES securities(id),
  broker        TEXT NOT NULL,            -- 'SBI'|'楽天'|'Webull'|'moomoo'
  account_type  TEXT NOT NULL,            -- '特定'|'NISA'|'一般' など
  quantity      REAL NOT NULL DEFAULT 0,  -- 保有数量（端株=小数対応）
  avg_cost      REAL NOT NULL DEFAULT 0,  -- 平均取得単価（原通貨）
  acquired_cost REAL NOT NULL DEFAULT 0,  -- 取得価額（原通貨）
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  UNIQUE(security_id, broker, account_type)
);

-- 取引履歴（買い/売り）。判定は銘柄(security)単位のため security_id を保持
CREATE TABLE transactions (
  id          INTEGER PRIMARY KEY,
  security_id INTEGER NOT NULL REFERENCES securities(id),
  broker      TEXT,                       -- 約定した証券会社
  account_type TEXT,                      -- 特定/NISA
  type        TEXT NOT NULL CHECK (type IN ('buy','sell')),
  price       REAL NOT NULL,              -- 約定単価（原通貨）
  quantity    REAL NOT NULL,
  amount      REAL NOT NULL,              -- 約定金額（原通貨）= price*quantity
  fx_rate     REAL,                       -- 約定時USDJPY（米株のみ）
  traded_at   TEXT NOT NULL,
  source      TEXT NOT NULL DEFAULT 'manual', -- 'manual'|'csv'
  note        TEXT
);

-- 買い増しルール マスタ（テンプレート）
CREATE TABLE rule_master (
  id              INTEGER PRIMARY KEY,
  name            TEXT NOT NULL,          -- 例: "標準ルール"
  initial_drop_pct REAL NOT NULL DEFAULT 40,  -- 初回: 基準高値からの下落%
  addon_drop_pct  REAL NOT NULL DEFAULT 20,   -- 買い増し: 前回購入からの下落%
  base_high_mode  TEXT NOT NULL DEFAULT '5y', -- '5y'|'52w'|'all'|'manual'
  rearm           INTEGER NOT NULL DEFAULT 1, -- 価格が戻って再割込み時に再通知するか
  is_default      INTEGER NOT NULL DEFAULT 0,
  updated_at      TEXT NOT NULL
);

-- カテゴリ別 金額マスタ（1回あたり推奨エントリー額＝買い増し額）
-- amount_jpy は日本株の金額（円）。米国株は amount_jpy / 100 をドルとして解決
CREATE TABLE category_amount_master (
  category    TEXT PRIMARY KEY,          -- '王道・鉄板'|'主力・成長'|'準主力'|'防御・配当'|'有望な投機'|'お遊び'|'対象外'
  label       TEXT,                      -- 位置づけ（文明のインフラ 等）
  amount_jpy  REAL NOT NULL,             -- 日本株の金額（円）例: 80000,60000,50000,40000,25000,15000,0
  sort_order  INTEGER NOT NULL,
  updated_at  TEXT NOT NULL
);
-- 解決ルール: JP → amount_jpy(円) / US → amount_jpy / 100 (ドル)
-- 初期値: 王道80000/主力60000/準主力50000/防御40000/投機25000/お遊び15000/対象外0

-- 金額マスタの版管理（一括変更の履歴。「旧」値の保持）
CREATE TABLE amount_master_history (
  id            INTEGER PRIMARY KEY,
  category      TEXT NOT NULL,
  amount_jpy    REAL NOT NULL,
  effective_from TEXT NOT NULL,
  effective_to   TEXT,                   -- NULL=現行
  reason        TEXT
);

-- 銘柄ごとの「適用された金額」スナップショット履歴
-- （マスタ変更前 or カテゴリ変更前の金額を銘柄単位で後から参照できるように保持）
CREATE TABLE security_amount_snapshot (
  id          INTEGER PRIMARY KEY,
  security_id INTEGER NOT NULL REFERENCES securities(id),
  category    TEXT NOT NULL,
  amount_jpy  REAL NOT NULL,             -- その時点で銘柄に適用されていた金額（円基準）
  recorded_at TEXT NOT NULL,
  trigger     TEXT NOT NULL              -- 'category_change'|'master_change'
);

-- 価格・為替は Sheets タブにしない。Cloudflare KV に保持（§2.3 参照）:
--   price:{market}:{ticker} = { price, prev_close, fetched_at, source }
--   fx:USDJPY               = { rate, fetched_at }
-- ※ 5年/52週/上場来高値（基準高値の算出用）は日次更新のため securities タブの
--    high_5y / high_52w / high_all 列に保持する。

-- 買い増しサイン状態（銘柄単位）
CREATE TABLE signals (
  id            INTEGER PRIMARY KEY,
  security_id   INTEGER NOT NULL REFERENCES securities(id),
  type          TEXT NOT NULL CHECK (type IN ('initial','addon')),
  base_value    REAL NOT NULL,           -- 基準高値 or 前回購入価格
  trigger_price REAL NOT NULL,           -- 発火閾値
  current_price REAL NOT NULL,           -- 発火時点の現在値
  reco_amount   REAL,                    -- 推奨買い増し額（カテゴリ由来。US=ドル/JP=円）
  reco_currency TEXT,                    -- 'JPY'|'USD'
  status        TEXT NOT NULL DEFAULT 'pending', -- pending|notified|snoozed|done|expired
  fired_at      TEXT NOT NULL,
  notified_at   TEXT,
  snooze_until  TEXT,
  resolved_at   TEXT
);

-- 資産推移スナップショット（レポート/グラフ用）
CREATE TABLE portfolio_snapshots (
  id           INTEGER PRIMARY KEY,
  taken_at     TEXT NOT NULL,
  total_jpy    REAL NOT NULL,            -- 総資産（円換算）
  cost_jpy     REAL NOT NULL,            -- 取得原価（円換算）
  pnl_jpy      REAL NOT NULL,            -- 評価損益（円）
  fx_rate      REAL
);

-- アプリ設定（機密はSecretsで管理、ここは非機密の運用設定）
CREATE TABLE settings (
  key          TEXT PRIMARY KEY,         -- 'notify_line'|'notify_email'|'quiet_hours'...
  value        TEXT
);
```

> 機密情報（Finnhub APIキー、LINEトークン、Resend APIキー、**Google Sheets アクセス用の
> サービスアカウント鍵/OAuthトークン**）は Sheets ではなく Cloudflare の **環境変数 / Secrets** に保存する。

### 2.3 価格キャッシュ（KV。Sheets外）
- `price:{market}:{ticker}` → `{ price, prev_close, fetched_at }`
- `fx:USDJPY` → `{ rate, fetched_at }`
- KV は頻繁更新の一時データ専用。喪失しても次回ポーリングで再取得でき、資産データには影響しない。

### 2.4 Google Sheets アクセス方式
- バックエンド（Pages Functions / Cron Worker）が **サービスアカウント or OAuth** で
  Sheets API を呼ぶ。**書き込みはバックエンドに一本化**（唯一の書き手）。
- 読み取りは `spreadsheets.values.batchGet`、書き込みは `batchUpdate` でまとめて実行。
- 並行制御: 単一ユーザー前提のため read-modify-write で十分。`updated_at` で楽観的整合性を担保。
- レート目安: Sheets API は 60 req/min/user・300 req/min/project。価格はKVに退避するため、
  Sheets呼び出しはユーザー操作時と定時のみ＝**制限に到達しない**。

---

## 2.5 株式分割・併合の反映（2026-05-30 追加）

**比率** `r = 分割後株数 / 分割前株数`（1:5分割→r=5、5:1併合→r=0.2）。取得元は `/api/splits`（Yahoo chart の `events.splits`、`r = numerator/denominator`）。実施前（予告）の分割は無料では安定取得できないため**実施日以降のみ**検知する。

**検知と承認**（日次・起動時 `dailyStartup`）:
- 各銘柄の `splitHistory:[{date, ratio, label, status}]` に無い分割を `/api/splits` から検出
- **過去（today より前）** の新規分割 → `status:'recorded'`（記録のみ・調整しない＝既に反映済みとみなす）
- **当日以降** → `status:'pending'` で承認待ち。承認モーダルで個別/一括承認（取込日時と分割日を表示し、二重調整を目視回避）
- 承認 → `applySplit` 実行 → `status:'applied'`。スキップ → `status:'skipped'`

**`applySplit(secId, date, r)` が調整する対象**（手入力項目・保有・取引のみ。mode='full'は保有も）:
- 保有(mode='full'): `quantity ×= r` / `avgCost /= r`（取得価額は不変）
- 手動の `prevBuyPrice /= r`、`baseHighManual /= r`、**`fixedBuyPrice /= r`（買増固定値）**
- 分割日より前の取引: `price /= r` / `quantity ×= r`

**調整しないもの**（自動取得で自己補正・または金額/算出値で不変）:
- **価格キャッシュ（現在値・前日終値・52週/5年高値・1年/3年安値）は削除も調整もしない**（SEC-48）。
  YahooはEx-date以降は分割調整済みの値を返すため。※当初は delete していたが「自動取得データが消える」ため廃止。
- EPS・発行済株式数・1株配当（Yahoo が分割反映済み）／ PER・時価総額・配当利回り（常に算出）
- 1回購入額（金額）・取得価額（数量×単価で不変）

**推奨処理（recommendSplitMode）**: 保有が分割前なら「全部」、保有は分割後でも手入力項目(前回購入・手動高値・買増固定値)が**手入力日 < 分割日**なら「手入力のみ」、何も無ければ「スキップ」。一括調整モーダルに推奨列＋現→後プレビュー（取得単価/前回購入/買増固定値）。

---

## 3. 買い増し判定ロジック

### 3.1 基準高値の決定（base high）
銘柄の `base_high_mode`（個別上書き）→ 適用ルールの `base_high_mode` の順で解決：
- `5y`  → `securities.high_5y`
- `52w` → `securities.high_52w`
- `all` → `securities.high_all`
- `manual` → `holdings.base_high_manual`

### 3.2 判定アルゴリズム（擬似コード）
```
for each enabled holding h:
    price = kv_price(s.market, s.ticker)   # KVキャッシュから現在値
    if price is null: continue
    rule = resolve_rule(h)
    if h.quantity == 0 or no buy transactions:
        # 初回購入トリガー
        base = base_high(h)                      # 例: 5年高値
        trigger = base * (1 - rule.initial_drop_pct/100)   # 例 ×0.60
        type = 'initial'
    else:
        # 買い増しトリガー
        last_buy = latest buy transaction price of h
        last_buy_date = latest buy transaction date of h   # tradedAt(YYYY-MM-DD)
        type = 'addon'
        # 「買い増しも初回基準」フラグ（securities.addon_from_high / sec.addonFromHigh）:
        # ONなら買い増しでも常に初回と同じ判定＝ base_high × (1 - initial_drop_pct/100)。
        # 前回購入単価に依らずトリガーが動かない（1回目を少額で買っても次回購入ラインが下がらず、
        # 同じ初回ライン=例−40%で残り全額を買い増せる）。addon_drop_pct は使わない。baseSource='初回固定'。
        # 買増固定値(fixed_buy_price)があればそちらが優先。高値更新オプションより優先。
        if s.addon_from_high:
            base = base_high(h)
            trigger = base * (1 - rule.initial_drop_pct/100)
        # 高値更新オプション（rule.high_reset_mode）: 「前回購入より後に最高値を更新した」場合は初回ルールで判定。
        # 判定は時間軸（最高値の付いた日 > 前回購入日）。値の大小ではなく日付で比較する。
        #   ※旧実装は base_high > last_buy の値比較で、暴落後に買った銘柄が常に高値更新扱いになる誤判定があった。
        #   高値の日付(high_5y_date 等)・前回購入日(取引履歴)が両方そろう時のみ発動。片方でも無ければ通常addon。
        elif rule.high_reset_mode and last_buy_date and base_high_date(h) and base_high_date(h) > last_buy_date:
            base = base_high(h)
            trigger = base * (1 - rule.initial_drop_pct/100)   # 高値から初回下落率
        else:
            base = last_buy
            trigger = base * (1 - rule.addon_drop_pct/100)      # 例 ×0.80

    if price <= trigger:
        amt_jpy = category_amount_jpy(s.category)     # カテゴリ→金額（円）
        # US=ドル(÷100) / JP=円
        reco = amt_jpy / 100 if s.market=='US' else amt_jpy
        reco_ccy = 'USD' if s.market=='US' else 'JPY'
        upsert_signal(s, type, base, trigger, price, reco, reco_ccy)
    else:
        # 価格が戻った場合、rearm=1 なら既存pending/notifiedを解除して再武装
        maybe_rearm(s, rule)
```

> 判定対象は `securities.enabled=1` かつ `market in ('JP','US')` の個別株/ETF のみ。
> 投信（market='FUND'）は資産表示には含めるが判定対象外（要件どおり）。
> 「前回購入価格」は銘柄(security)単位で全口座の買い取引を横断して直近のものを採用。
> ただし **`transactions.skipPrevBuy = true` の買いは前回購入の候補から除外**する（下記）。

#### 前回購入から除外する取引（skipPrevBuy）
取引記録フォーム／取引履歴の一括取込の **「前回購入額を更新しない」** チェックで、その買い取引に
`skipPrevBuy: true` を付与できる。用途は「買ったが次回購入ラインの基準にはしたくない」買い
（打診買い・端株の買い増し・損出しの買い直し等）。

- **効かせる場所は1つだけ**: `calc.lastBuyInfo`（サーバーは `signal.js resolveLastBuy`）の
  買い取引の絞り込みで除外する。前回購入単価・前回購入日を使う全機能（次回購入トリガー＝addon基準・
  前回からの下落率・高値更新判定の日付比較・チャートの橙破線・列表示）はここを経由するため一括で効く。
- **効かない場所**: 保有数量・平均取得単価・取得円(acqJpy)・購入回数(buyCount)・取引サマリー。
  これらには通常の買いとして反映される（＝`ledgerOnly` とは直交する別フラグ。併用可）。
- **全ての買いが除外された場合**は、買い取引が無い時と同じフォールバック
  （手入力 `prevBuyPrice` → 保有の平均取得単価「みなし」）になる。みなしの平均取得単価には
  除外した買いも含まれる点に注意（完全に無視したい場合は「前回購入価格」を手入力する）。
- 取引編集で解除できるよう、`updateTransaction` は適用前に `skipPrevBuy` を `delete` する
  （`settleJpy` / `ledgerOnly` と同じ「フォーム送信値で完全上書き」方式）。

### 3.3 「あと何%で買い増し」表示用の計算
一覧・サイン画面で表示する **トリガーまでの残り下落率**：
```
remaining_drop_pct = (price - trigger_price) / price * 100   # >0: あとこれだけ下落で到達
distance = price / trigger_price - 1                          # 参考値
```
- `remaining_drop_pct <= 0` の銘柄は「到達済み（買いサイン）」として強調表示

### 3.4 重複通知の防止と再武装（rearm）
- サイン発火 → `status = pending` で作成。通知後 `notified`。
- 同一トリガーが続く間は再通知しない。
- ユーザー操作:
  - **買いを記録** → buy transaction を追加 → **数量加算＋平均取得単価を加重平均で更新**、
    前回購入価格も更新 → 既存サインを `done` にし、次回判定で新しい基準で再計算。
  - **売りを記録** → sell transaction を追加 → **数量のみ減算。平均取得単価は不変**、
    前回購入価格にも影響しない（addonトリガーの基準は直近の buy のまま）。
  - **スヌーズ** → `status = snoozed`, `snooze_until` 設定（例: 当日24時）。
- 初期保有は transaction を介さず holdings に直接登録可。買い取引が無い銘柄の addon 基準は
  `securities.base_high_manual` ではなく別途「前回購入価格」手動入力値を用いる。
- `rearm = 1` の場合、価格が `trigger_price` を上回って戻った後に再度割り込むと、
  既存サインを `expired` にして新規発火（再通知）。`rearm = 0` なら据え置き。

---

## 3.5 取込時のマスタ値変換（importAliases）
マスタ管理項目を取り込む時、取込値がマスタの正規値と一致しないと金額参照などが静かに失敗する。これを防ぐ仕組み。

- **対象ドメイン**（`IMPORT_DOMAINS`）: `category`（カテゴリ別金額マスタ。fields=category）/ `grade`（S〜D固定。fields=overallGrade, rating, buyGrade）/ `detailType`（個別株/ETF固定）/ `rule`（ルールマスタ。fields=ruleName）。基準高値モードは別途 `normBaseHighMode` で正規化済みのため対象外。
- 備考: 旧「推奨カテゴリ(recoCategory)」フィールドは廃止し、カテゴリ(category)に一本化（買い増し金額の正）。分析シートの「カテゴリ」列・汎用取込の双方から `category` に取り込む。
- **照合**: `normKey`（NFKC＋trim）で表記ゆれを吸収して比較。一致すればマスタ正規値に置換。
- **未登録値**: 取込実行時に収集し、**変換モーダル**（`openImportConvertModal`）で「①既存マスタ値に変換／②新規マスタ追加（category のみ）／③スキップ」を選択。`[取り込まない（中止）]` で取込全体を中止（1件も書き込まない＝確認後にまとめて反映する設計）。
- **記憶**: 選んだ対応は `store.data.importAliases[domain][normKey(raw)] = 正規値 | '__skip__'` に保存し、次回以降は確認なしで自動変換。「マスタ・設定 > 取込変換マスタ」（`openImportAliasMaster`）で閲覧・削除可。
- **適用経路**: 汎用取込（`runGenericImport` / `runBrokerImport` の `row._sec`）と 分析結果取込（`importAnalysis`）。固定形式・保有取込は保有データのみのため対象外。
- 実装核: `resolveMaster(domain,raw)` / `convMaster(field,raw)` / `ensureMasterConversions(pairs)`。

---

## 4. 金額マスタの版管理（重要）

買い増し金額は **カテゴリ別金額マスタ1本**（王道80k/主力60k/準主力50k/防御40k/投機25k/
お遊び15k/対象外0、円。米国株は÷100ドル）。価格非依存の固定値。
要件「マスタで一括変更」かつ「変更前の金額を銘柄ごとに保持」を満たす（固定値シートの「旧」列に相当）。

### 4.1 データの持ち方
1. `category_amount_master.amount_jpy` … 各カテゴリの**現行金額**（既定表示・新規判定で使用）
2. `amount_master_history` … マスタ金額の**版管理**（category, effective_from/to）
3. `security_amount_snapshot` … **銘柄ごと**に、その時点で適用されていた金額のスナップショット

### 4.2 一括変更の処理フロー
```
PATCH /api/masters/category/{category}  { amount_jpy: newAmount }
  1) amount_master_history: 現行行(category)の effective_to = now（締め）
  2) amount_master_history: 新行を effective_from=now, amount_jpy=newAmount で追加
  3) 当該カテゴリの全 security に対し、変更"前"の金額を
     security_amount_snapshot に trigger='master_change' で記録
  4) category_amount_master.amount_jpy = newAmount に更新
```
→ 「現在の金額は一括変更」しつつ、各銘柄の **過去に適用されていた金額** を
  `security_amount_snapshot` から時系列で参照できる。

### 4.3 銘柄のカテゴリ変更時
- 変更前の（旧カテゴリの現行）金額を `security_amount_snapshot`
  （trigger='category_change'）に記録してから変更。

### 4.4 カテゴリ割当のガイドライン（鉄の掟）
- アプリは「銘柄に割り当てられたカテゴリ」と金額を保持する（カテゴリ判定は分析側の判断）。
- 掟: ①価格非依存の固定値 ②80kは安易に付けず迷えば60k ③一国限定/低シェアは最大50k
  ④キャピタルゲイン見込み薄（横ばい/低ROE）は強制的に40k以下。

---

## 5. API 仕様（REST / Pages Functions）

ベースパス `/api`。認証必須（§8）。レスポンスはJSON。

| メソッド | パス | 概要 |
|---------|------|------|
| GET | `/portfolio/summary?market=US\|JP\|FUND\|all` | 総資産・損益・前日比・サイン件数・内訳。**市場フィルタ対応** |
| GET | `/holdings?market=&broker=&account=&category=` | 保有一覧（現在値・損益・**残り下落率（通知単価まで）**・サイン状態）。市場/証券会社/口座/カテゴリで絞込 |
| GET/POST | `/securities` | 銘柄マスタ（分類・戦略メタ・ファンダ・ウォッチ）参照/追加 |
| GET/PATCH/DELETE | `/securities/{id}` | 銘柄詳細・編集（カテゴリ・ルール・基準高値上書き等）・削除 |
| POST | `/securities/{id}/holdings` | 保有（証券会社×口座）の追加/更新 |
| POST | `/securities/{id}/transactions` | 購入/売却の記録 |
| GET | `/securities/{id}/amount-history` | 銘柄ごとの適用金額スナップショット履歴 |
| GET | `/signals?market=` | サイン一覧（残り下落率・カテゴリ推奨額）。市場フィルタ |
| POST | `/signals/{id}/buy` | サインから購入記録（→ done） |
| POST | `/signals/{id}/snooze` | スヌーズ |
| GET | `/rules` / POST/PATCH/DELETE | ルールマスタ管理 |
| GET `/masters/category` / PATCH `/masters/category/{c}` | カテゴリ別金額マスタ（一括変更は §4.2） |
| GET | `/masters/category/history` | 金額マスタの変更履歴 |
| POST | `/import/preview` | CSVアップロード→列マッピング→プレビュー |
| POST | `/import/commit` | プレビュー確定→取込 |
| GET | `/reports/portfolio-history` | 資産推移（portfolio_snapshots） |
| GET | `/prices/refresh` | オンデマンド価格更新（画面表示時） |
| GET/PUT | `/settings` | 通知先・通知時間帯等 |

---

## 6. 株価データソース仕様

### 6.1 米国株・米国上場ETF（Finnhub・ほぼリアルタイム）
- Quote: `GET https://finnhub.io/api/v1/quote?symbol=AAPL&token=KEY`
  - `c`=現在値, `pc`=前日終値, `h/l/o` 当日高安始
- ETF（QLD/SOXL/EDV/VNM 等）も同じティッカーで取得可
- 5年/52週高値: candle/metric エンドポイント、または日足を集計して `high_5y/high_52w` を更新
- レート制限: 無料60回/分。保有米株数に応じバッチ化し、Cronは1分間隔
- 補足: ファンダ（PER/EPS/配当）は Finnhub の metric 等で取得し `fundamentals` を更新（日次）

### 6.2 日本株（Yahoo Finance系・15〜20分遅延）
- Quote: `query1.finance.yahoo.com/v8/finance/chart/7203.T`（現在値・前日終値）
- 5年高値: `range=5y&interval=1d` の日足から max(high) を算出
- Cronは15分間隔

### 6.3 日本の投資信託（非ETF・基準価額／日次）
- ティッカー無し。`fund_code`（協会コード/ISIN）で識別
- 基準価額は1日1回更新。取得元候補: 投信協会の公表データ、Yahoo!ファイナンス日本版の
  ファンドページ等。安定した無料APIが無い場合は **当面手入力**でも可
- 資産表示・合計には反映するが **買い増し判定の対象外**

### 6.4 為替
- `USDJPY=X` を Yahoo から取得、KV `fx:USDJPY` を更新

---

## 7. 定期実行（Cron Trigger）設計

| ジョブ | 頻度 | 処理 |
|--------|------|------|
| 米株価格更新＋判定 | 米国市場オープン中 毎1分 | Finnhubで保有米株を更新→§3判定→**サイン記録**（送信はしない） |
| 日本株価格更新＋判定 | 東証オープン中 毎15分 | Yahooで保有日本株を更新→§3判定→**サイン記録** |
| **日本株 通知送信** | **7:45 / 11:00 / 17:00 (JST)** | 未通知の日本株サインをまとめてLINE/メール送信 |
| **米国株 通知送信** | **24:00 / 7:00 (JST)** | 未通知の米国株サインをまとめてLINE/メール送信 |
| 投信基準価額更新 | 1日1回 | 日本投信の基準価額を取得（or 手入力反映）。判定はしない |
| ファンダ更新 | 1日1回 | PER/EPS/配当等 fundamentals を更新 |
| 高値リフレッシュ | 1日1回 | high_5y/52w/all を再計算 |
| 資産スナップショット | 1日1回（市場クローズ後） | portfolio_snapshots へ記録（市場別内訳も） |
| 為替更新 | 毎15分 | USDJPY更新 |

> **判定と通知の分離**: 価格更新ジョブはサインを `pending` で記録するだけ。
> 通知送信ジョブが定時に起動し、`status='pending'`（当該市場）をまとめて配信して `notified` に更新。
> これにより市場ごとの定時通知（日本株3回/米国株2回）を実現する。

- 取引時間判定はJST/EST（夏時間考慮）で実装。
- 価格更新ジョブはサイン記録のみ。通知は上記の定時送信ジョブが担当（判定と通知を分離）。

---

## 8. 通知設計

### 8.1 LINE（Messaging API push）
- `POST https://api.line.me/v2/bot/message/push`（Bearer: チャネルアクセストークン）
- メッセージ例:
  ```
  【買い増しサイン】トヨタ(7203) 初回
  現在値 2,450円 ≦ トリガー 2,460円（5年高値4,100円 −40%）
  カテゴリ: 主力・成長 → 推奨買い増し 60,000円
  （米国株なら ÷100 で $600 と表示）
  ```

### 8.2 メール（Resend）
- `POST https://api.resend.com/emails`（Bearer: APIキー）
- **既存のResendアカウントを利用可**。本アプリ用のAPIキーを別発行し、送信元アドレスを分ける。
- 同等内容をHTMLメールで送信。複数サインは定時にまとめて1通に集約。

### 8.3 配信制御（定時バッチ）
- **送信は市場ごとの定時のみ**（JST）: 日本株 7:45/11:00/17:00、米国株 24:00/7:00。
- 各定時に `status='pending'` の当該市場サインを集約配信し `notified` に更新。
- 同一サインは1回のみ通知（§3.4）。`notified_at` で管理。失敗時はリトライ（指数バックオフ）。

---

## 9. CSV取込設計

> **フェーズ3に後ろ倒し**: 実CSVサンプルが未提供のため、まずは手入力を中核とする。
> サンプル入手後に証券会社別プロファイルを実装。

- 対応（将来）: SBI / 楽天 / Webull / moomoo / 汎用CSV
- 文字コード自動判定（Shift_JIS / UTF-8 BOM）
- フロー: アップロード → プロファイル選択（or 自動判定）→ **列マッピング** → プレビュー → 取込
- 取込時の突合: `market + ticker` で既存銘柄を判定し「新規追加 / 数量・平均取得単価を更新」を選択
- 銘柄ごとのプロファイル（列名→項目）を保存し次回以降は自動マッピング

---

### 9.1 汎用取込の保存フォーマット（2026-07-29 修正）
`store.data.importFormats[] = {id, name, mapping:{列見出し→フィールドkey}, fixed:{固定値}}`。
- **保存は全列**。取込まない列は `''` を明示的に持たせる（「取込まないと決めた列」と「保存時に無かった列」を読込時に区別するため）。
- **読込は 3段階**: ①見出しの完全一致 → ②**正規化キー一致**（NFKC＋空白/★☆除去＋小文字化。`★リスク`と`リスク`、全角半角ゆれを吸収）→ ③どちらにも無い見出しは**自動対応（`giAutoField`）を残す**。
- **修正前の不具合**: 読込が `fmt.mapping[h] || ''` だけだったため、保存時と見出しの表記が少しでも違う列（`コード`↔`ティッカー`、`★リスク`↔`リスク` など）は自動対応ごと空に潰され、「保存したのに読み込むと一部の列だけリセットされる」状態になっていた。
- 適用結果は toast に「保存 n列 / 自動 m列」で出す（どこが自動割当かを気づけるように）。

## 10. 認証・セキュリティ・データ保持

- **データ保持**: 資産データは **自分の Google スプレッドシートに保存**（システム・オブ・レコード）。
  ホスト・端末・ブラウザに依存せず、いつでもSheetsで直接閲覧でき、Googleドライブに原本が残る。
  価格・為替は KV キャッシュ（喪失しても再取得可、資産データに影響なし）。
- **認証 = Googleログイン（OAuth）**: パスワードの代わりに Google アカウントで認証。
  - 推奨実装: **Cloudflare Access** の Google IdP 連携。許可するメールアドレス（本人）を
    Access ポリシーで限定し、アプリ全体（Pages/Functions）を保護。
  - 代替: アプリ内で Google OAuth を実装しセッションCookie発行。
  - 認証で使う Google アカウントと、Sheets を置く Google アカウントは同一にできる。
- **Sheets アクセス**: バックエンドがサービスアカウント or OAuth で Sheets API を利用。
  サービスアカウント方式の場合、対象スプレッドシートをそのサービスアカウントに共有する。
- 外部APIキー（Finnhub）・通知トークン（LINE）・Resend APIキー・**Sheetsアクセス鍵**は
  Cloudflare の **Secrets / 環境変数** に保存。Sheetsには機密を置かない。
- HTTPS（Cloudflare標準）。
- **バックアップ**: 保管先がSheetsのため原本は常にGoogleドライブにあり、コピー作成も容易。

---

## 11. フロント構成（案）

- React + Vite + TypeScript、状態管理は軽量（TanStack Query でAPIキャッシュ）
- ルーティング: `/`（ダッシュボード）, `/holdings`, `/securities/:id`, `/signals`,
  `/rules`, `/masters`, `/import`, `/reports`, `/settings`
- **市場分離UI**: ダッシュボードは合算＋市場フィルタ。保有一覧・サインは
  **市場タブ（米国株 / 日本株 / 投信）** で独立表示。市場ごとに独立スクロール/集計
- チャート: 軽量ライブラリ（例: Recharts / lightweight-charts）でトリガーライン重畳
- レスポンシブ: スマホ=カード/縦並び、PC=テーブル。共通コンポーネントで
  「残り下落率（通知単価まで）」バッジ表示

---

## 12. 実装フェーズ（提案）

- **フェーズ1（MVP）**: Sheetsタブ作成＋Sheets APIアクセス→手入力で保有登録→
  価格取得（米株/日株/為替, KVキャッシュ）→評価額・残り下落率表示→買い増し判定→定時LINE/メール通知。
  認証はGoogleログイン
- **フェーズ2**: カテゴリ別金額マスタ＋版管理、ルールマスタ、
  証券会社×口座管理、CSV取込、ダッシュボード/サイン一覧の作り込み、市場タブ分離
- **フェーズ3**: 銘柄詳細チャート、ファンダ/戦略メタ、投信の基準価額取得、
  資産推移レポート（証券会社×資産クラス集計）、認証強化、バックアップ/エクスポート

---

## 13. 残論点（実装着手前に確認）

1. LINE公式アカウント（Messaging API チャネル）の準備可否
2. ログインを許可する Google アカウント（本人のメール）と、Sheets を置く Google アカウント
3. （将来）SBI/楽天/Webull/moomoo の実CSVサンプル（CSV取込はフェーズ3）

> 解決済み: 売却=数量のみ減算・単価不変 / 認証=Googleログイン / 金額=カテゴリ別マスタ /
> 通知時刻=日本株7:45,11:00,17:00・米国株24:00,7:00 / 保管先=Google スプレッドシート。

---

## 14. Googleログイン＋Sheets保存（方式A: ブラウザ完結 / GIS）（2026-06-01 設計）

> 当初設計（§10）はサーバー集約＋サービスアカウントだったが、**個人利用1人**のため、
> 秘密鍵を持たない **ブラウザ完結（Google Identity Services）** を採用する（すみぽん選定）。

> **更新（2026-06-10）**: データ同期は **Drive 自動マージ同期（§14.x dsync）に一本化**し、
> **Sheets 手動保存/読込（`_appdata` 方式）は廃止**した（Drive同期が上位互換のため）。これに伴い
> OAuthスコープから機微な `spreadsheets` を外し、**`drive.file`（アプリ作成ファイルのみ）＋`openid email`** に軽量化。
> 同意画面の項目が減り、再ログインの手順が軽くなる。トークン失効時は **`prompt:''` のサイレント再取得**で
> セッションが有効なら無音延長（401時に1回リトライ／自動同期前にも試行）。手動バックアップは JSON 書出し/読込で代替。
> 以下 §14.1〜14.2 の Sheets 記述は歴史的経緯（現行は Drive のみ）。

### 14.1 方式
- **Google Identity Services (GIS)** の OAuth トークンフロー（`google.accounts.oauth2.initTokenClient`）で、
  ブラウザから直接アクセストークンを取得し、**Sheets REST API をブラウザから呼ぶ**。
- 必要なのは **OAuthクライアントID（公開・ウェブ用）のみ**。**クライアントシークレット不要**。
- スコープ: `https://www.googleapis.com/auth/spreadsheets`（読み書き）＋ `openid email`（許可メール照合用）。
- 許可アカウント制限: 取得したアクセストークンで `userinfo` を引き、メールを**アプリ内allowlist**と照合。
  不一致ならトークン破棄＋拒否。
- トークンは**メモリ保持のみ**（永続化しない）。失効（約1時間）したら再取得（GISが再プロンプト）。

### 14.2 保存形式（v1 = JSONブロブ）
- スプレッドシート（`spreadsheetId` を設定で保持）に専用タブ **`_appdata`** を用意し、
  **セル A1 に `store.data` の JSON を丸ごと文字列で保存**。
- 読込: `values.get(_appdata!A1)` → JSON.parse → `store.replaceAll()` で差し替え。
- 保存: `values.update(_appdata!A1)` に JSON.stringify。
- メタ情報（`_appmeta!A1` に updatedAt 等）で簡易な整合性確認。
- v2（将来）: 保有/銘柄などを**表形式タブ**に展開（人が読める・元スプレッドシート風）。

### 14.3 同期方針（単一ユーザー前提）
- 自動上書きはしない。**明示操作**「Sheetsへ保存」「Sheetsから読込」をボタンで提供（v1）。
- 競合: 読込時に Sheets の updatedAt と localStorage を比較し、新しい方を採用するか確認。
- localStorage は引き続きローカルキャッシュとして併用（オフラインでも動く）。

### 14.4 セキュリティ・設定
- **OAuthクライアントIDは公開情報**（ブラウザ埋め込み前提）。リポジトリに置いてよいが、
  当面は**マスタ・設定にユーザーが入力**して `store.data.settings.google.clientId` に保持（差し込み式）。
- **承認済みJavaScript生成元**に「秘匿CFのURL」＋`http://localhost:8788` を登録（Google Cloud側・すみぽん）。
- 秘匿CF URL・許可メールはチャット/コミットに残さない運用。

### 14.5 実装状況（2026-06-01）
- **土台スキャフォールドのみ実装**（`gsync` モジュール＋マスタ・設定の「Google連携（実験的）」）。
  クライアントID未設定なら**完全に休眠**し、現行アプリ（ログイン不要・localStorage）に影響なし。
- クライアントID入手後に動作確認（ログイン→保存→別端末で読込）して有効化する。

## 15. 実装済みアーキテクチャ：通知＋Drive自動同期（2026-06-07 完成・AS-BUILT）

> §8/§10/§14 の設計を実装した結果の最終構成。以後はこちらが正。

### 15.1 データ保存：Drive自動マージ同期（Sheetsから移行）
- 正本＝**Google Drive の `securities-manager/data.json`**（`dataBundle()`=store.data+_colPrefs のJSON）。手動保存/読込は不要。
- **3-wayマージ**（`sync-merge.js` の `SyncMerge.mergeBundle(base, local, remote)`）。base=前回同期時点を localStorage `sm_sync_base` に保持。
  - 自然キー: securities=`market:ticker` / holdings=`securityId|broker|accountType` / categories=名前 / その他はid。整数ID2端末衝突を回避。削除も伝播、編集vs削除は編集優先。
  - prices はキー単位で新しい fetchedAt 優先、**meta はキー単位で新しい `updatedAt` 優先**（2026-06-13。従来は両端末に同キーがあると local 固定で別端末の更新を握り潰していた）、seq/日時はmax。
  - **列設定 `_colPrefs` は市場ごとに3-wayマージ（`colprefs` 規則・2026-06-13）**: 市場単位で内容を比較し、編集時刻 `_ts[market]` の**新しい方を採用**。`_ts` は **ユーザーが実際に列を編集した時だけ**更新（`touchColPrefs`）し、画面表示に伴う `reconcileColPrefs`/`resetColPrefs`（新列補完・初回生成）では更新しない。これにより「別端末でタブを開いただけ」の受動的な列補完が、他端末の本物の編集を上書き＝巻き戻す事故を防ぐ（旧 `single` 規則は base から変化していれば局所優先で、受動変化でも local が勝ち巻き戻していた）。`_ts` が両端末とも無い市場は従来どおり base 基準にフォールバック。
  - **`settings` は `keyedTs` 規則＝キー単位マージ（2026-08-06。旧 `singleTs`）**: 設定オブジェクトを**キー1つずつ3-way**で混ぜる。片側だけ変わったキーはその値（キーの削除も伝播）、**同じキーを両端末で変えた時だけ** `_updatedAt` の新しい方を採る。`_updatedAt` は新しい方を残す。旧 `singleTs`（オブジェクトまるごと後勝ち）は「PCで `navOrder`／スマホで別のキー」を変えただけで相手の変更を巻き戻し、**実際に画面の並び順が消えた**（スマホは `mktTopCap` の自動書き込みで settings が新しくなっていた）。`newsPrefs` も同じ理由で `keyedTs` 化。**新規登録では `single`/`singleTs` を選ばない**——使ってよいのは「全体で1つの意味を持つ塊」（`newsPool` のスナップショット・`listedMasterInfo` の取込メタ・`matrixSettings`）だけ（CLAUDE.md ルール7-2）。
  - **マスタ系の同期規則（2026-06-30）**: 従来 SCHEMA 未登録で `single`（ローカル優先・時刻無視）扱いだったマスタを正しく登録。`cfRules`（背景色ルール）/`grades`（格付け色）/`_filterPresets`（フィルタ保存）＝**records ＋ `updatedAt`**（id・grade をキーに新しい方）、`matrixBands`（マトリックスのレンジ＝順序つき配列）＝**`pairTs`**（配列は `_updatedAt` を持てないため相方 `matrixSettings._updatedAt` を編集時刻として参照）、`matrixSettings`＝**`singleTs`**、`mktRanking`（キャッシュ）＝**map（`at` の新しい方）**。
    - **`single` 由来の事故**: ①時刻が無く両端末編集で後勝ち/ローカル勝ちで黙って消える ②ロード時に「未登録(undefined)の端末がデフォルトを seed」→そのデフォルトが他端末のカスタムを上書き＝**背景色等がデフォルトに戻る**。
    - **削除はトンボストン**: `cfRules`/`_filterPresets` の削除は配列除去ではなく `deleted:true ＋ updatedAt`。これで削除が他端末へ伝播し、別端末が既定を再シードしても新しい削除が勝つ（勝手に復活しない）。表示・判定（`cfBgFor` 等）は `deleted` を除外。
    - **records 両在比較の修正**: 旧 `a && c && c > a`（両方に updatedAt がある時だけ比較）を **`c > a`** に変更。片側だけ updatedAt を持つ場合に「持つ方（＝編集された方）」が勝つ（`'' < 実時刻`）。これが seed（updatedAt 無し）に対する別端末の編集を勝たせ、デフォルト巻き戻しを防ぐ。
    - **既定idの固定化**: `defaultCfRules()` は固定id `cf_def_<col>`。ランダムidだと端末ごとに別idの既定が生まれ records マージで重複合算するため。旧ランダムid既定は `cfNormalizeDefaultIds`（ranges 一致で判定）で固定idへ寄せる（冪等）。seed 段階では updatedAt を付けず（remote の編集に負ける）、`resetCfRules` 操作時のみ updatedAt を打つ。
  - **削除伝播の安全策（2026-06-11）**: 配列キーが「存在して空（=削除の意思）」か「そもそも未提供（undefined＝情報なし）」かを区別し、**未提供側からは削除を伝播しない**。Driveファイルに配列キー（rules等）が欠落しただけで全レコードが消える事故を防ぐ。`store.load()` は rules が空なら既定ルールを再シード（空配列→`rules[0].isDefault`でのクラッシュを防止＝自己修復）。
- **Drive世代バックアップ（最大5世代・2026-06-11）**: 誤操作/不具合でのデータ消失対策。同じ `securities-manager` フォルダに `backup-YYYYMMDD-HHMMSS.json` を最大5世代保存（古いものから剪定。`data.json` 同期とは name 条件で非干渉）。作成タイミング＝**①1日1回（その日最初の同期で上書き前のDrive内容）②全データ削除/インポートの直前**。復元UI＝「バックアップ・出力」→「Driveのバックアップから復元…」。復元は `sm_sync_base` クリアで次回同期により反映。
  - **復元範囲の選択（部分復元・2026-08-27 すみぽん要望）**: 世代を選ぶと範囲選択モーダル（`restoreDriveBackup`→`execRestoreDriveBackup`）。`RESTORE_SCOPES` でトップレベルキーを6グループに分類——**①本体**（securities/holdings/transactions/acqLedger/amountHistory/amountSnapshots/analyses/priceScenarios/seq）**②マスタ**（rules/categories/investCategories/labelDefs/cfRules/grades/matrixBands/matrixSettings/discTypeDefs/ytChannels/newsTags/macroAlerts）**③設定**（settings/_colPrefs/_filterPresets/macroView/newsPrefs）**④取得キャッシュ**（prices/meta/earnings/fx/indices/techAnalysis/mktRanking/mktTopCap/macro/macroIdx/last系）**⑤ニュース・更新情報**（newsPool/newsRead/newsSeen/newsHidden/newsTrans/updates/updSeen/ytSummaries）**⑥取込関連**（listedMaster/listedMasterInfo/importMappings/importAliases/importFormats/importHistory）。チェックした範囲だけ `restoreFromBackup(fileId, scopeKeys)` がバックアップ値へ置き換え（バックアップに無いキーは削除＝当時の状態へ。load() が既定値を再シード）、未チェックは現在のまま。全選択＝従来の全体置換（未分類キー含む）。**新しいトップレベルキーを足したら RESTORE_SCOPES にも登録する**（未登録キーは部分復元で「現在のまま」＝安全側）。
- **同期基準点(`sm_sync_base`)のクリア規則**: 全データ削除・JSONインポート・バックアップ復元では base/at も消す。残すとローカルの空/置換が3-wayマージで「全削除」と誤解され他端末・Driveを巻き込むため、base={}の新規扱いにして安全側（pull/push）へ倒す。
- **同期の往復中に確定したローカル変更を巻き戻さない（2026-08-12・重要）**: `syncNow` は「①Drive読込 → ②`local = dataBundle()` スナップショット → ③マージ → ④**await でDrive書込** → ⑤`restoreBundle(merged)`」の順で動く。旧実装は⑤で `merged` をそのまま `store.data` に代入していたため、**②〜④の間（Driveの往復＝数百ms〜数秒）に確定したローカル変更が丸ごと消えていた**（read-modify-write レース）。実害＝**ニュースの「更新」で増えた記事が、少し経つと更新前の状態に戻る**（`newsRefresh` はRSS＋TDnet＋YouTubeで最大25秒かかり、自動同期25秒間隔と重なりやすい。さらに巻き戻った古い一覧が次の同期でDriveにも書かれる）。対策＝**④の後に現在のローカル(`_snapshot()`)を②のスナップショットと比較し、変わっていれば `mergeBundle(base=②, local=現在, remote=merged)` で再度3-wayしてから⑤で反映する**（同期中に変わったキーだけ現在の値が勝ち、他は `merged` のまま）。その差分はまだDriveに無いので **`_lastSnap` は「書き込んだ内容(json)」にして、次の自動同期で必ず push させる**。※`await` を挟んで `store.data` を差し替える処理を足す時は、同じ「後で現在値と再マージ」を必ず入れる。
- クライアント実装: `app.js` の **`dsync`**（Driveクライアント＋`syncNow`＋自動同期25秒/タブ非表示＋世代バックアップ）。OAuthは `gsync` と共用（スコープに `drive.file` 追加）。サインイン直後に初回同期（`afterSignIn`）。
- 設定配布: clientId/spreadsheetId はリポジトリに置かず **`/api/config`（CF env: GOOGLE_OAUTH_CLIENT_ID/GOOGLE_SHEET_ID）** から配る。`gsync.cfg()` がローカル空なら env で補完（新端末は入力不要）。
- Sheets（`_appdata`）は**保険として残置**（手動保存/読込ボタンは従来どおり）。

### 15.1.0 同期の全キー消失事故と「未提供＝情報なし」の全規則適用（2026-08-27 修正・最重要）
**事故**: タブの並び順（settings.navOrder）・株価/銘柄名/決算日キャッシュ（prices/meta/earnings）が全端末から消えた。

**発生機序**（2段階）:
1. **発生源**: `dsync.syncNow` が Drive の `data.json` 読み込み失敗（通信の一時エラー等）を `catch` で握りつぶし **`remote = {}` のまま同期を続行**していた。
2. **増幅**: 3-way マージで「local は base から未変更 → remote 側の状態（＝キーが無い）を採用」の規則が働き、**未変更キーが軒並み「remoteで削除された」と誤解釈**される。`records` 規則には 2026-06-11 の安全策（未提供＝情報なし・削除を伝播しない）があったため銘柄・保有は無事だったが、**`map`（prices/meta/earnings/techAnalysis 等）と `single`/`singleTs`/`keyedTs` フォールバック（settings 等）には同じ守りが無かった**。消えたバンドルが Drive へ書き戻され、他端末も「Driveで削除された」と追従して全端末へ伝播した。

**修正**（v20260827-1820）:
- **`syncNow`**: 既存ファイルの読み込み失敗は **throw して同期を中止**（次の自動同期25秒後にやり直し）。JSON 破損も中止してバックアップ復元を案内。「読めない＝空」とは二度と解釈しない。
- **`sync-merge.js`**: 「未提供（undefined）＝情報なし・削除を伝播しない」を **全規則に適用**。`mergeMap3way` に records と同じ given 判定を追加。single系（`mergeSingle3way`/`mergeSingleTs3way`/`mergeSingleRefTs3way`/`mergeBulkTs3way`、`keyedTs` の非オブジェクトフォールバック含む）に共通ガード `givenOnly`（片側 undefined なら提供側を採用）を追加。**トップレベルキーを意図的に丸ごと消す機能は存在しない**ため削除伝播を失っても実害はない。オブジェクトとして提供されている中でのキー欠落（例: settings.navOrder の「既定に戻す」）は従来どおりキー単位で伝播する。
- 回帰テスト（node）: remote={} で prices/meta/settings/listedMaster が保持されること、正当なキー単位削除・keyedTs マージ（8/6 修正）が壊れていないことを確認。

**教訓**: 外部読み込みの失敗を「空データ」にフォールバックして書き込み系処理を続行しない。マージ規則を新設・変更する時は「未提供＝情報なし」の区別を必ず入れる（records の安全策コメント参照）。

### 15.1.1 同期規約：records を書き換えたら必ず `updatedAt` を打つ（2026-07-21・重要）
- **鉄則**: `store.data` の **records 系レコード（securities/holdings/transactions/rules/categories/investCategories/labelDefs/amountHistory/amountSnapshots 等）を書き換えた／新規作成したら、必ず `store.touch(rec)`（＝`rec.updatedAt = _now()`）を呼ぶ**。3-wayマージは両在レコードを `updatedAt` の新しい方で採る（`c > a ? r : l`）ため、**編集したのに `updatedAt` を打たないと「古いまま」に見え、別端末の古いスナップショットに負けて巻き戻る（＝同期漏れ）**。
- **過去に漏れていた箇所（本日一括修正）**:
  - **型A＝そもそも `updatedAt` 機構が無かった種別**: `rules`/`categories`/`investCategories`/`labelDefs`/`transactions`/`amountHistory`/`amountSnapshots`。両在が常に `'' vs ''`→local維持で、**端末間で編集が伝播していなかった**（買い増しルール・カテゴリ金額・ラベル・投資カテゴリ・取引の編集）。作成・編集時に `touch` を追加。
  - **型B＝`updatedAt` はあるが打ち直していなかった箇所**: `applyTransaction`/`reverseTransaction`（holding の数量・単価・取得円、security の `buyCount`、新規ロット作成）／`setTransactionSettle`（取得円）／一括保有編集で**数量・単価を変えず取得円/評価額/売却前購入額だけ**編集した時／取得円だけの取込・貼付（`setHolding` を通らない分岐）／`applySplit`（分割後の手入力基準値・調整した取引）／マスタ改名・削除に伴う**銘柄側参照の更新**（category/ruleId/labels/investCategory）。いずれも書き換え時に `touch`。
  - **`investCategories` を SCHEMA に登録**（`['records', name]`）。従来 `single`（配列丸ごと比較・両者変更で local 優先）で片方の追加/編集が丸ごと消え得た。
- **検証**: 実ブラウザで `store` を直接操作する E2E（Playwright）で、取引後に holding/security の `updatedAt` が更新されること、及び「PCで取引→更新時刻新→スマホの古い保有に勝つ（＝巻き戻らない）」を確認。旧挙動（時刻同値でstale維持＝巻き戻り）も対照で再現。

### 15.1.1b 銘柄・保有・取引の削除はトンボストン（物理削除しない）（2026-10-02 修正・最重要）
- **事故**: 銘柄カルテで取引を登録→汎用取込→カルテに戻ると取引と保有数量が消えた（別タブ無し・Drive同期ON）。1タブ内の取込処理は取引に触らないことを Playwright で確認済み。原因は sync-merge の `records` 規則が「前回同期時点(base)にはあるのに片側に無い行＝その側で削除した」と**推定**して消すこと。取引・保有・銘柄は `filter` による物理削除だったため、古い状態のデータで同期が1回走るだけで削除扱いになった。
- **方針（すみぽん承認）**: レコードは削除しない。削除した行そのものに `deleted:true`＋`updatedAt`（削除日時）を立てて残す（トンボストン）。新しい行は作らない。同期は行ごとに `updatedAt` の新しい方を採るだけにし、base からの削除推定をやめる。
- **実装**:
  - `sync-merge.js`: 新規則 **`recordsTomb`**（`securities`/`holdings`/`transactions`）。片側にしか無い行は常に残す（追加扱い）。両在は `updatedAt` の新しい方（トンボストンも普通の行として比較＝削除日時が新しければ削除が勝ち、再登録が新しければ復活）。base は使わない。
  - `app.js` store: メモリ上の `store.data.securities/holdings/transactions` は**生存行だけ**（画面・集計の読み手は無変更）。削除済み行は `store._tomb` に退避し、`_lsJson()`（localStorage）・`dataBundle()`（同期・バックアップ）で配列に合流させる。`load()`/`restoreBundle()` で `_splitTombstones()` が再び分ける。同じ自然キー（保有＝銘柄×証券会社×口座、銘柄＝市場×コード）の生存行があるトンボストンは合流時に捨てる＝再登録で行は再利用され**行数は増えない**。取引は id キーなので削除行が残るが件数は僅少（掃除処理は不要と判断）。
  - 削除経路はすべて `store._tombstone(kind, rows)` / `store.dropHoldings(pred)` 経由: `removeSecurity`（銘柄＋保有＋取引）、`removeHolding`、`removeTransaction`、`_pruneEmptyHoldings`（空ロット掃除）、取込の洗い替え（証券会社取込・汎用取込・投信）、投信の統合。
  - サーバー側 `functions/lib/sheets.js readAppDataBundle` は `deleted:true` の行を落としてから集計（通知・資産推移に削除済みが混ざらない）。
- **検証**（Playwright・実ブラウザ）: 取引削除→配列0件・バンドル1件(deleted)／再読込・復元で同じ分離／「取引ありローカル vs base にあり・remote に無い」の旧事故シナリオで取引・保有が残る／古いリモートの取引に対して削除が勝つ／保有の再登録でトンボストンが消え行数不変。

### 15.1.1c 銘柄の「除外」フラグ（2026-10-02 追加）
- **目的**: 売却済み等で「株価・銘柄情報はもう取得しなくていいが、取引サマリーが崩れるので銘柄は削除したくない」銘柄。既存の「無効」（判定だけ止めて見続ける）とは別概念。
- **`sec.excluded = true` の挙動**: 判定しない（`_evaluate` → null）／自動取得の対象外（`fetchableSecs()`＝株価・銘柄情報・高値・決算・分割、ニュースの銘柄紐づけ、通知サーバーの `computeSignals`）／保有銘柄・分析の一覧は既定で非表示、ツールバー「除外も表示」トグル（`settings.showExcluded`・端末間同期）で表示／銘柄マスタ・カルテ検索・取引サマリー・取引履歴・分析履歴・保有はそのまま。
- **配線（ルール5）**: 編集フォーム「除外」／表の列 `excluded`（既定非表示・ソート・列フィルタ）／汎用取込 `GI_FIELDS`・汎用往復 `GENERIC_MAP`/`GENERIC_HEADER`（列名「除外」、値「除外」）／一括変更／ドロワー・カルテ・銘柄マスタにタグ表示。

### 15.1.2 取得円（acqJpy）の売却時の扱い（2026-07-21 修正・重要）
- **取得円 = 現在保有している株の取得原価（円）**。米国株は買いの**受渡金額(円)＝支払った原価**を `acqJpy` に加算して積み上げる（JP株の取得円列は `avgCost×quantity` の算出値で、その円建て版が `acqJpy`）。
- **旧バグ**: 売りで**受渡金額(円)＝受け取った代金**を `acqJpy` から減算していた。代金は原価ではないため、**利益が出た売却では `acqJpy` がマイナスになり得た**（例: ¥10,000で取得→¥15,000で全売却→`10,000−15,000=−5,000`）。全売却（`recordSellAll`）は受渡金額を渡さず、**取得円が売却ぶんを含んだまま残る**問題もあった。
- **修正後のルール（`applyTransaction`）**: 売りは「**売った数量ぶんの原価**」を按分して除く＝`acqJpy −= acqJpy × (売却数量 ÷ 売却前数量)`。**代金（売りの受渡金額）は取得円に使わない**。
  - **全売却は取得円が必ず 0**（按分×1・端数掃除で厳密に0）。**マイナスにならない**。一部売却は原価が比例で減る。
  - 逆操作（取引の削除・編集）用に、適用時に実際に増減した取得円を **`t._dAcq`** に記録（`_dq` と同じ流儀）。旧データ（`_dAcq` 無し）は従来の `settleJpy` で代替復元。
  - `setTransactionSettle`／取引フォームの受渡金額欄は**買いのみ取得円に反映**（売りは非表示・受渡金額を取得円に使わない）。
- **既存データへの注意**: 旧ロジックで「受渡金額を入れて売却」した米株は既に `acqJpy` がズレている可能性がある（利益売却ならマイナス寄り）。該当銘柄は保有直接編集フォームで取得円を入れ直す。

### 15.1.3 取得円台帳（acqLedger・2026-07-21 新機能）
- **目的**: 取得円(acqJpy)の正本を、取引履歴と独立した専用台帳で管理する。外国株式等取引報告書（PDF→ChatGPT等で表に整形）を貼り付けて蓄積し、別Excel管理を廃止する。SBI米国株はCSV取込が取得円を持つため対象外＝**取得円が取れない証券会社（moomoo等）向け**。
- **データ**: `store.data.acqLedger` = `{ id, date(約定日), type(buy|sell), ticker(US), quantity, amountJpy(受渡金額円・売りは任意), broker, accountType, updatedAt }` の配列。同期は SCHEMA `['records', al:id]`（updatedAt タイブレーク）。
- **キー**: [ティッカー×証券会社×口座種別]。`acqLedgerCompute` が日付順（同日は id 順）に再生し、**買い=受渡金額(円)を加算 / 売り=取得円×(売却数量÷その時点の台帳数量)を按分減算（全売却で0・マイナス化しない）**。取引履歴(transactions)・前回購入日・購入回数・買い増し判定には一切影響しない。
- **取込と反映は分離（勝手に上書きしない）**:
  1. **取込**（`openAcqLedgerImport`）: 貼付＋列マッピング（`AL_AUTOMAP` 自動割当・種別/証券会社/口座は固定値可）→ プレビュー → チェックした行だけ台帳へ追加。**保有はこの段階では変わらない**。ChatGPT整形用の指示文テンプレ（`AL_GPT_PROMPT`）をコピー可。
  2. **反映**（`openAcqLedgerApply`）: 台帳の計算結果と現在の保有の取得円の**差分だけを一覧表示**し、**チェックした行のみ上書き**。変更なしは非表示（件数のみ）。銘柄未登録・保有なしは「対象外」として表示。
- **重複対策（約定番号なし前提）**: 署名＝`ticker|broker|account|date|type|qty|amount` の**件数比較**（`acqLedgerDedupe`）。貼付データ内の同署名 N 件 vs 台帳内 M 件 → 先頭 M 件をスキップ予定・超過分だけ新規。**貼付単位に依存しない**（報告書1枚でも複数まとめでも過去データ全部でも同じ判定）。プレビューでスキップ予定を明示し、チェックで強制取込/除外に変更可能。
- **株数の整合性チェック**（`acqLedgerQtyCheck`）: 台帳を全再生した株数 vs 保有の株数をキーごとに比較。3か所に表示——①取込プレビュー（取込後の想定でライブ計算・不一致があれば取込実行時に confirm）②反映画面（各行に○×・**不一致行は既定でチェックOFF**）③台帳画面の「株数チェック」ボタン。不一致＝取込データの欠落/誤り or 保有側の誤りをすみぽんが判断。
- **台帳画面**（`openAcqLedger`）: 証券会社ごとの**取込済みデータの最新日付**（データ内の日付・取込日ではない＝次にどこから取り込むかの目印）＋行の追加/編集/削除（`openAcqLedgerEdit`）。取込タブ⑤にサマリー付き導線。
- **残高行と Webull 取引残高報告書CSV（2026-10-01・v20261001-0023）**: 台帳の行の種別に **`balance`（残高）** を追加。意味は「その日時点の 数量・取得額(円)」。
  - **計算**（`acqLedgerCompute`）: キーごとに**最新の残高行を起点**（`acqLedgerBaselines`）にし、**それより後に受け渡された取引だけ**を積む。残高は受渡日基準なので、取引の前後判定は `alEffDate(r) = settleDate || date`（受渡日が無い行は約定日で代用）`> 残高の基準日`。残高以前の取引・古い残高は計算に使わない（行は残し、台帳一覧で薄く表示）。残高行が無いキーは従来どおり全件再生＝**既存データの計算結果は変わらない**。
  - **受渡日 `settleDate`**（任意）を台帳行に追加（編集フォーム・報告書取込の列割当。`AL_AUTOMAP` は「受渡日/国内受渡日」→`settleDate`、「約定日/国内約定日」→`date`。ChatGPT指示文も約定日＋受渡日の2列に変更）。重複判定の署名（`acqLedgerSig`）には含めない＝受渡日なしで取込済みの行とも重複判定できる。**月末2営業日の取引**（約定は月内・受渡は翌月）は受渡日が無いと「残高に含まれる」と誤判定されるが、株数チェックが×になるので気づける（受渡日を入れれば直る。翌月の残高を入れれば自然に解消）。
  - **Webull CSV取込**（`openWbStatementImport`／`parseWebullStatementCsv`。台帳画面の「Webull 残高報告書(CSV)…」）: CSVは複数の表が縦に並ぶ形式。**「有価証券のお預り残高明細（現物口座）」の表だけ**を見出し名（銘柄コード/口座区分/数量/取得額(円)）で読み、基準日＝「報告対象期間」の末日の残高行として台帳へ入れる。**お取引明細（米ドル）は使わない**（円の金額が無く、備考の為替レート×ドル額は報告書の取得額(円)と数円〜数十円ずれる＝残高の取得額(円)を正とする）。台帳に株数が残っているのに報告書に無い Webull のキーは**数量0の残高行**を入れる（全部売却済み）。同じ基準日の残高行は上書き（取り直しても増えない）。保有は変えない（従来どおり「保有へ反映」で差分確認）。
  - **運用**: 月1回CSVを取込 → それ以降の売買だけ取引報告書（PDF→表）を取込 → 保有へ反映。翌月のCSVを入れると、その月の取引報告書ぶんは自動で計算対象外になる（消す必要なし）。
- **資産貼付用エクスポートの取得円の穴埋め（2026-10-01・v20261001-0043）**: 米国株で保有の取得円(`acqJpy`)が未設定の行は、空で出さず **取得額(ドル)=平均取得単価×数量 × 現在のドル円(`calc.fx()`)の概算**で出力する（`excelExportRow`）。**出力時だけの計算で保有には保存しない**（正しい取得円は台帳の反映／手入力で入れる）。概算にした銘柄は出力欄の下に一覧表示。ドル円が未取得の時だけ空のまま＋「価格更新してから生成し直す」案内。
- **洗い替えの取得円引き継ぎ**（`snapshotHoldingExtras`/`restoreHoldingExtras`）: 証券会社プロファイル取込・汎用取込・投信取込の replace は保有レコードを削除→再作成するため、従来は**取得円・投信評価額(evalJpy)・売却前購入額(origBuyAmount)が毎回消えていた**。削除前にキー単位で退避し、取込後に**再作成された保有の同項目が空の場合のみ復元**（取込データ自身が値を持つ場合＝SBI取得円・投信評価額はそちら優先）。
- **洗い替えの取込結果内訳**（`runBrokerImport`）: replace は保有を全削除→全再作成するため、従来の結果表示は「削除＝スコープ全件」となり**中身がどう変わったか分からなかった**。削除前に `beforeHoldings`（スコープ内保有を `securityId|broker|accountType` キーで数量・単価スナップショット）、取込後に `afterHoldings` を取り、両者を突き合わせて **全件・追加・更新・据置・削除** を集計して結果モーダルに表示。スコープ判定 `inReplaceScope` は「この証券会社×対象市場」＋（CSVに投信が含まれる場合のみ）その証券会社の投信も対象。単価は端数のため 1e-6 許容で一致判定。新規投信（コード入力待ち）・形式NG・スキップは別掲。
- **Webull 米国株の取込（2026-10-01・v20261001-0012）**: 取込タブ「① 保有を取り込む」に `webull` プロファイルを追加（`parseWebullTable`。貼付・**洗い替え**＝Webull×米国株）。入力は保有一覧の**表**（マークダウン表／Excel等のタブ区切り／CSV。`parsePasted` 共用）で、既定の列は `銘柄 | 銘柄名 | 評価額 | 約定代金 | 数量 | 平均取得価額`。**見出しの列名で位置を決める**（`WEBULL_COLMAP`。順番が変わっても可・見出し無しは既定の並び）。使うのは銘柄(ティッカー)・数量・平均取得価額のみ（平均取得価額が空なら 約定代金÷数量。銘柄名・評価額は使わない＝名称は自動取得）。ティッカー形式でない行（合計行等）は飛ばす。
  - **口座の決め方**: 表に口座の列が無いので、パーサは `account:null` を返し、`runBrokerImport` が**取込前にその証券会社で持っていた口座が1つだけならその口座**へ入れる（`keptAccount`）。無い/複数なら「特定」。洗い替えで口座が特定に変わると取得円の引き継ぎ（同一キー復元）が外れるため。表に「口座」列があればそれを優先。他社プロファイルは常に口座を返すので影響なし。
  - 取込フィールド設定（`MAPPING_FIELDS`）には載せていない（列名の別表記は `WEBULL_COLMAP` に足す）。

### 15.1.3b 上場銘柄マスタの同期（2026-07-22 修正）
- **旧バグ**: `listedMaster` の同期規則が `'single'`（両方変更なら local 優先）。別端末の base にキーが無い場合、seed の空 `[]` も「変更」扱いになり、**未取込端末の空が取込済み端末の本物のマスタに勝って引き継がれない**（さらに push で Drive も空に上書きされ得る）。discTypeDefs/ytChannels で起きたのと同じ 'single'＋シード事故型。
- **修正**: 新規則 **`bulkTs`** を追加——相方メタ `listedMasterInfo._updatedAt` の新しい方を採用し、**時刻が無い/同じ場合は「空でない側」を採用**（一括取込マスタの空＝未取込であり編集の意思ではない）。取込2経路と全消去で `_updatedAt` を stamp。**全消去は info=null でなく `{cleared:true, _updatedAt}` を残す**（消去の意思がタイムスタンプ付きで伝播し、他端末のデータで勝手に復活しない）。`listedMasterInfo` は `singleTs` に変更。

### 15.1.3c 'single'規則の棚卸し結果（2026-07-22）
上場マスタ事故（15.1.3b）を受け、SCHEMA の 'single'/'singleTs' 系を全数点検。**「シード/既定値が実データに勝ち得る」型は listedMaster が最後の残党**だった。残りは: `fx`/`lastPriceSource`/`lastPrevCloseAt`/`prevCloseVer`＝自動取得キャッシュ（負けても次の更新で自己修復・実害なし）、`settings`＝singleTs（保存箇所は `_updatedAt` を stamp。**YouTube設定保存(ytModel/ytAutoSummary)だけ stamp 漏れ→修正**）、`matrixBands/matrixSettings/_colPrefs`＝対策済み。map系（importAliases/importMappings/newsRead等）はキー単位マージでシードが実データを消す型ではない（同一キー同時編集時のみ local 優先）。

### 15.1.5 ニュース一覧の共有プール＋未読○の色分け（2026-07-23 最終形）
- **一覧の正本＝`store.data.newsPool`** `{items, at(最新取得時刻), prevAt(前回取得時刻), _updatedAt}`（SCHEMA `singleTs`・「更新」した端末の新しい方が勝つ）。**「更新」ボタン押下時のみ**ニュースサイトから取得して `newsPoolStore` で保存→Google同期＝**全端末が同じ一覧・同じ○の色**。タブを開いた時は `newsPoolCache()` でプールを表示するだけ（自動取得なし・ドロワーの `newsEnsure` も同様）。
- **○の色（2026-07-23 確定）**: 未読＝青（既定）のうち、**「更新」で入った新着だけ黄**。黄が青へ戻るのは **①次の「更新」時（新しい取得分だけが黄になる）②アプリ開き直し/リロード時** の2つ。**タブ移動→ニュースへ戻るだけでは消えない**（`_newsSeenMark`＝セッション開始時のプール取得時刻・セッション変数。`batch===at && at!==_newsSeenMark` が黄。go() では触らない）。既読は従来表示のまま（グレー○等の追加なし）。緑の区別なし。pool の prevAt は保持するが表示には未使用。
- 容量（2026-07-23 改）: プールは**最新200件・約200KB**まで。**動画のサムネ（IDから再構成）と要約desc（ytSummariesから復元）は保存せず表示時にコピーへ復元**（プール本体を直接書き換えるとスリム化が打ち消されるためコピー）。長い本文は800字に切り詰め。**quota超過時の破棄は save() の最終手段のみ**——`_freeCacheSpace`（ランキング/指数/翻訳＋分析の強め整理）で足りない時だけプールを捨てて再試行。※旧実装は `_freeCacheSpace` が真っ先にプールを捨てており、「更新→quota超過→即破棄→裏の同期がDriveの古いプールを採用→タブ復帰で新着記事が消える」事故が起きた（すみぽん実機で発生・修正済み）。
- 経緯: メモリのみ→端末ローカル保存（sm_news_cache）→**プール同期方式に置換**（すみぽん要望：全端末同一表示・端末保存は不要）。旧 `newsSeen`/sm_news_cache は廃止（load時に掃除・キーは後方互換で残置）。

### 15.1.6 バージョン管理（2026-07-22 導入）
- `app.js` 冒頭の `APP_VERSION`＝**`v{YYYYMMDD}-{HHMM}`（JST更新日時）**。コミットのたびに更新し、`index.html` の `?v=` も同じ日時に揃える（運用ルールは CLAUDE.md ルール8）。表示＝**マスタ画面ヘッダ右**。すみぽんが実機のキャッシュ鮮度を確認する手段。

### 15.1.7 ニュース翻訳の作り直し（2026-07-22 修正・2段階）
- **旧バグ（3点）**: ① `/api/translate` が length>1200 のテキストを filter で除外＝長い英語要約は永久に翻訳失敗＋バッチの件数ズレで**別記事の訳が混ざり得た** ② **GETのみ**＝見出し＋要約×15件でURLがCFの上限(16KB)を超え**リクエスト自体が失敗**（大きいバッチほど全滅） ③ 上流fetchの `cacheEverything(24h)` が**失敗レスポンスまで1日固定化**＝直っても同じ記事が失敗し続ける。
- **修正**: 除外→**先頭1500文字に切り詰め**（件数維持）／クライアントは **POST(JSON)** で送信（GETは後方互換で残置）／上流キャッシュ廃止（翻訳結果はクライアントの newsTrans にキャッシュ＆同期されるためサーバー側は不要）。
- **3段フォールバック**: clients5（複数qを1リクエスト・URL6000文字単位でチャンク分割）→ gtx 1件ずつ（3件プローブで全滅なら残りスキップ＝ソースブロック時に時間を浪費しない）→ **Workers AI（@cf/meta/m2m100-1.2b）**。**Gemini フォールバックは不採用**（2026-07-22 すみぽん判断：動画要約と回数上限を共有して枯らすリスクを避ける。Workers AI は別枠・キー不要・無料枠独立）。
- **Workers AI 段の前提**: Cloudflare Pages プロジェクトに **AIバインディング（変数名 `AI`）** の追加が必要（ダッシュボード → プロジェクト → 設定 → バインディング → Workers AI）。未設定なら自動スキップ＝原文フォールバック。POST化後も翻訳が全滅する場合、Google非公式エンドポイント（clients5/gtx）が CloudflareのIPを恒常ブロックしている可能性が高く、その保険。応答の `src`（各段の翻訳件数）で本番のどの段が生きているか診断できる。

### 15.1.8 YouTube動画：翻訳併用＋チャンネル別自動要約（2026-07-23）
- **翻訳併用**: 動画アイテムは従来 `lang` 未設定＝英語タイトルが翻訳されなかった。**要約前の英語動画（タイトルに日本語文字なし）に `lang:'en'` を付与**し、ニュースの翻訳パイプラインで見出しを翻訳。**要約が出来たら翻訳対象から外す**（要約・AI見出しが日本語のため。`generateVideoSummary` 成功時に `it.lang` をクリア、`_newsVideos` 生成時も要約済みなら付けない）。
- **チャンネル別自動要約**: `ytChannels[].summaryMode`＝`''`（マスタ設定に従う・既定）/ `'all'`（**全動画を自動要約**＝マスタ設定OFFでもこのチャンネルは裏で要約）。判定は `ytAutoForItem(it)`（channelId で照合。`/api/youtube` が channelId を返すのでアイテムに保持）。YouTubeチャンネルマスタの行に「自動要約」セレクトを追加。ペース（1パス2件・順次・TPM分散）は従来どおり。

### 15.1.4 決算日取得の抑制（2026-07-22 修正）
- **旧バグ**: `refreshEarnings` がETFにも毎回問い合わせ→決算が無いので常に空応答→「空は取得済みにしない」仕様（同時アクセス制限対策）と組み合わさり、**同じN件（ETF等）が株価更新のたびに永遠に再試行**され、更新が遅くなっていた。
- **修正**: ①**ETFを対象外**（`detailTypeOf(s) !== 'ETF'`＝手動指定＋自動判定）②データ無し/失敗の銘柄は `earnings[k].tryAt` を記録し**60分間は再試行しない**（制限からの当日回復は維持しつつ更新のたびの全件リトライを廃止。既存値は保持）③**場中スキップ**＝`earnSkipNow()` が真（日本株ザラ場9:00-16:00・米国レギュラー・各寄り30分前、月〜金）の間は決算日取得を丸ごとスキップし、場外の株価更新で取得（場中は株価を最速で見たいため）。

### 15.2 通知（買い増しサイン・メール）
- パイプライン（Cloudflare Functions・サーバー側、ツール未起動でも動く）:
  1. **データ読取** `functions/lib/sheets.js`：`readAppDataBundle(env)` = サービスアカウントで **Drive `data.json` を優先読取**（`readAppDataFromDrive`、drive.readonly）→失敗時 Sheets フォールバック（応答に `source`）。
  2. **現在値取得** `functions/lib/prices.js`：`/api/price?mode=light` を小分けで叩き最新化（高値は保存スナップショット流用）。
  3. **判定** `functions/lib/signal.js`（純判定コア＝app.js calc.evaluate と同一）＋ `functions/lib/portfolio.js`（バンドル→保有集計→`computeSignals`）。
  4. **送信** `functions/lib/notify.js`：Resend でメール。件名「【市場】M/D 購入基準価格通知」、本文＝種別/ティッカー/銘柄名/現在値(前日比)/前回から/買増ライン/(残り)/購入額。
  - エンドポイント `functions/api/notify-run.js`（`?send=1&market=JP|US`）。検証用 `sheet-check.js`/`signals-check.js`。
- **定時実行＝Cloudflare Cron Worker**（`worker/`）。cron 3本（UTC指定）:
  - `0 2,8 * * MON-FRI`（日本株 11/17時 JST 月〜金）/ `0 22 * * SUN-THU`（日本株 7時 JST 月〜金）/ `0 15,22 * * MON-FRI`（米国株 0/7時 JST 火〜土）。
  - ★**Cloudflareのcron曜日は「1=日曜…7=土曜」で 0 は無効**（標準cronと異なる）。`0-4` は invalid cron(code 10100) で弾かれ、数値 `1-5` も「日〜木」と誤解釈される。**曖昧回避のため曜日は3文字略称(MON-FRI/SUN-THU)で記述**（2026-06-07 修正・SEC-132）。`event.cron.startsWith('0 15,22')` で米国株を判定。
  - 米国株はJST火〜土（=米国の月〜金の取引。金曜引けはJST土曜配信、日月休場で送らない）。JST日曜はどのcronも発火しない。`workers_dev=false`で公開URL無効・cronのみ。
  - **デプロイ**: Worker は Pages とは別物。`.github/workflows/deploy.yml` に Worker デプロイステップ（`workingDirectory: worker` / `command: deploy`）を追加済みで、push時に Pages＋Worker を同時デプロイ（2026-06-07）。手動は `cd worker && npx wrangler deploy`。GitHub の `CLOUDFLARE_API_TOKEN` には **Account/Workersスクリプト/Edit** 権限が必要。
- 重複防止は「毎回その時点のサインを送る」シンプル方式（サインなしは送信スキップ）。高値は通知では再取得しない。

### 15.3 資産推移（日次スナップショット・2026-06-13）
- 目的: 総資産（円換算）の時系列グラフをレポートに表示。**毎朝の通知cronに相乗り**して日次で蓄積（アプリ未起動でも貯まる）。
- **保存先＝別ファイル `portfolio-history.json`**（`securities-manager` フォルダ内）。`data.json`(同期本体)とは別にすることで、アプリの3-wayマージ同期と**競合しない**。
- 書込: `notify-run` が判定後に `computeTotalsJpy(bundle)`（保有>0のJP/US合算・為替未取得の米株は除外）で当日(JST)の `{date,totalJpy,costJpy}` を `writePortfolioSnapshot`（`functions/lib/sheets.js`）で upsert（同日上書き・best-effort、失敗は応答 `snapshot.error` に記録し通知は継続）。**SAに `drive`(書込)スコープ＋フォルダを「編集者」共有**が必要。
- 読取: `GET /api/portfolio-history`。総資産は機微なため**クライアントのGoogleアクセストークンを検証**（`tokeninfo`で email/aud 取得→aud=本アプリclientId＋allowedEmails一致のみ許可）。クライアントは `gsync._token` を Authorization に付与。
- 表示: `renderReport` の従来「対応予定」注記を置換し、`loadPortfolioChart()` が `/api/portfolio-history` を取得して `detailSvgChart`（実線=総資産/破線=取得原価）で描画。**今日以降のみ蓄積**（過去遡及なし）。
- セットアップ（すみぽん）: Driveの `securities-manager` フォルダを `GOOGLE_SA_EMAIL` に**「編集者」で共有**（従来は閲覧者）。これだけで cron が日次記録を開始。

### 15.3 セキュリティ
- 内部API（notify-run/signals-check/sheet-check）と Worker手動fetch は **`NOTIFY_TRIGGER_TOKEN` 必須**（`functions/lib/auth.js` checkToken・fail-closed）。
- **外部の鍵・課金を使うAPIは本人ログイン必須**（2026-08-28 追加。`functions/lib/api-guard.js` guardApi）。
  対象7本: `ai-diagnosis` `youtube-summary`（GEMINI_API_KEY）/ `translate`（Workers AI＝従量課金）/
  `price` `news`（FINNHUB_API_KEY）/ `macro`（FRED_API_KEY）/ `estat`（E_STAT_APP_ID）。
  - 通す条件は (a) `NOTIFY_TRIGGER_TOKEN` 一致（Cron・サーバー内部呼び出し）または
    (b) 本アプリのGoogleアクセストークン（`aud = GOOGLE_OAUTH_CLIENT_ID`）かつ `ALLOWED_EMAILS` に含まれるメール。
  - `ALLOWED_EMAILS` 未設定だと「本アプリにログインできた人なら誰でも」まで緩む。**必ず設定する**。
  - `GOOGLE_OAUTH_CLIENT_ID` 未設定（ローカル wrangler で .dev.vars 無し）なら検証不能として素通し。
  - tokeninfo の結果は isolate 内で5分キャッシュ（`/api/price` は40銘柄ずつ分割で何度も呼ばれるため）。
  - **内部呼び出しにトークンを通すこと**: `lib/prices.js fetchFreshPrices(origin, secs, token)` と
    `lib/macro-alerts.js evaluateMacroAlerts(origin, bundle, token)` は `/api/price`・`/api/macro`・`/api/estat` を
    自分で叩くので、notify-run から `NOTIFY_TRIGGER_TOKEN` を渡す。渡し忘れると**定時通知が無言で壊れる**。
  - クライアント側は `app.js` の fetch ラッパ（`GUARDED_APIS`）が Authorization を自動付与する。
    保護対象APIを増やしたら**この配列にも足す**。
- 鍵を使わないAPI（info/company/disclosure/earnings/history/ranking/splits/youtube/config）は
  公開市場データ/公開設定のみのため非保護。

### 15.3.2 ログイン持続化：リフレッシュトークン方式（2026-09-01 追加）
毎朝Googleトークン（約1時間で失効）が切れてログイン画面が出る問題への対応。一般的なWebサービス同様、**初回ログイン時に長期の合鍵（refresh_token）をもらい、以後はサーバー経由で入場券（access_token）を無音再発行**する。

- **サーバー**: `functions/api/oauth.js`（POST）。`action:'exchange'`（認可コード→access+refresh）/ `action:'refresh'`（refresh→access）。`GOOGLE_OAUTH_CLIENT_ID`＋**`GOOGLE_CLIENT_SECRET`**（新規env）を使い Google の token エンドポイントへ中継。**シークレット未設定なら501**＝フロントは従来方式のまま（段階導入。設定した瞬間から有効）。id_token等は返さない。
- **フロント**（app.js gsync）:
  - `/api/config` の `oauthRefresh` フラグで方式を自動切替。
  - `signIn`: フラグONなら `initCodeClient`（ux_mode:'popup'、タップ同期で `requestCode`）→ `/api/oauth exchange`。返った refresh_token を `localStorage sm_grt` に保存（**端末固有の認証情報＝ルール7の例外**）。返らない時は既存合鍵を保持。
  - `refresh()`: ①合鍵があれば `/api/oauth refresh`（Cookie/GIS不要＝確実）→ 400なら合鍵破棄・501なら従来へフォールバック・その他障害は合鍵を残して失敗 → ②従来のGIS無音更新。
  - 許可外メール判定時は合鍵も破棄。`restoreSession` は合鍵があれば clientId 未読込・GIS読込失敗でも進む。
- **セキュリティ**: refresh_token は drive.file（アプリ作成ファイルのみ）＋本人メール限定（ALLOWED_EMAILS）の範囲でのみ有効。無効化は Google アカウントの「サードパーティアクセス」から本アプリを削除（→ refresh が400になり自動で従来方式へ戻る）。

### 15.3.1 日時の扱い（すべて日本時間・2026-08-28）
画面に出す日時・「今日」の判定は**端末のタイムゾーンに依存させない**。app.js 先頭の `JST_TZ` / `jstParts()` / `jstYmd()` を使う。
- **`new Date().getHours()` 等をそのまま表示に使わない**（端末TZ依存）。`fmtDateTime()` か `jstParts()` を通す。
- **`new Date().toISOString().slice(0,10)` を「今日」に使わない**（UTC暦日）。00:00〜09:00 JST の間だけ前日になり、
  約定日の初期値が1日ズレる／1日1回のガードが朝9時に切り替わる。`todayJst()`（=`jstYmd()`）を使う。
- **`new Date('YYYY-MM-DD')` は UTC 0時**と解釈される。時刻として表示すると JST では**必ず 09:00**になる
  （更新情報の動画が全件 09:00 になった実例）。日付だけの値は時刻を表示しない。
- `toLocale*` で時刻を出す時は `{ timeZone: JST_TZ, hourCycle: 'h23' }` を必ず付ける（`h23` が無いと深夜0時が 24:00 になる）。
- 例外（意図的にUTC/現地時刻のまま）: `todayEt()`（米国東部の暦日）、`analysis.js` の週足バケット（UTC固定）、
  価格APIの取引所TZ換算（`functions/api/price.js`）。
- サーバー側（Cloudflare Workers は TZ=UTC）は `Date.now() + 9h` で明示的にJST化している（`notify-run.js`）。

### 15.4 Cloudflare 環境変数（一覧）
- 通知（SA）: `GOOGLE_SA_EMAIL` / `GOOGLE_SA_PRIVATE_KEY` / `GOOGLE_SHEET_ID`
- メール: `RESEND_API_KEY` / `NOTIFY_EMAIL`（=Resend登録メール宛のみ可・onboarding@resend.dev）
- 保護: `NOTIFY_TRIGGER_TOKEN`（Pages env＋Cron Worker secret 同値）
- 公開設定配布: `GOOGLE_OAUTH_CLIENT_ID`（＋ GOOGLE_SHEET_ID 流用）
- ログイン持続化: `GOOGLE_CLIENT_SECRET`（OAuthクライアントのシークレット。§15.3.2。未設定なら従来方式のまま）
- 米株時価総額: `FINNHUB_API_KEY`（外国ADRはprofile2の通貨がUSD以外なら時価総額/配当を非表示）
- **鍵つきAPIの利用者制限: `ALLOWED_EMAILS`**（カンマ区切り。未設定＝アプリにログインできた人なら誰でも通る）

### 15.5 すみぽん側の前提設定（再構築時の参照）
- Google Cloud: OAuthクライアント（project 381390060466。Sheets/Drive API 有効）＋ サービスアカウント（鍵JSON・Drive/Sheets API有効）。
- Drive: `securities-manager` フォルダを**サービスアカウントのメールに閲覧者共有**（通知サーバーがdata.jsonを読むため）。
- Resend: APIキー発行→CF env。手順書 `SERVICE_ACCOUNT_SETUP.md` / `NOTIFY_RESEND_SETUP.md`。

## 16. ニュースタブ（フェーズN1・2026-07-18）

全体は5フェーズ構成（N1=基盤 / N2=銘柄紐付け・銘柄別表示 / N3=YouTube要約(Gemini) / N4=開示・決算(TDnet/EDGAR) / N5=X連携[有料・費用判断後]）。本節はN1。

### 16.1 取得（functions/api/news.js）
- `GET /api/news` → `{ items:[{title,link,source,pubDate}], at }`。無料RSSのみ・見出し＋リンク＋時刻だけ返す（本文は取得しない＝著作権配慮。クリックで元記事へ）。
- フィード: Yahoo!ニュース経済トピックス / Yahoo!ニュース経済カテゴリ（broad） / NHK経済(cat5)。リンクで重複排除・新しい順・最大120件。エッジ5分キャッシュ（cf.cacheTtl）。
- **broadフィードは `MARKET_RE`（株/金利/決算…のキーワード正規表現）に一致する見出しだけ通す**。Yahoo!経済カテゴリは車・生活・エンタメ記事が大半のため必須（全通しにするとニュースタブがノイズで埋まる）。
- Yahoo!見出し末尾の「(配信元)」は分離して source に採用（表示は「ロイター」等になる）。
- Workers に DOMParser は無いので RSS は正規表現でパース（`<item>`→title/link/pubDate）。

### 16.2 表示（app.js renderNews）
- ナビ「メイン>ニュース」。見出し一覧（未読=太字＋青ドット）＋配信元＋相対時刻、クリックで元記事を新規タブ表示。
- カテゴリはクライアント側キーワード判定 `newsCategory(title)`（判定順=特異度順: 決算→為替・金利→市況→その他）。segボタンで絞り込み。
- 記事一覧は**メモリキャッシュのみ**（`_newsCache`。RSS取得は無料なので永続化しない）。タブを開いた時に自動取得、キャッシュ5分超で裏更新。取得完了時は `currentView==='news'` を確認してから描画（別タブ上書き防止・§マーケットと同じ）。
- 一覧は `.table-wrap` に入れて枠内スクロール（`fitListTables` の対象。main.content はスクロールさせない）。

### 16.3 既読（唯一の永続データ）
- `store.data.newsRead = { link: 読了ISO }`。クリック時に記録し **45日より古いエントリは自動掃除**（同期データの肥大防止）。
- **sync-merge.js SCHEMA に `newsRead:['map',null]` 登録済み**（キー単位3-way。端末間で既読が同期される）。
- 将来のN3（YouTube要約）は「1動画=世界で1回生成」のためサーバー側共有キャッシュ方式を予定（端末単位で再生成しない）。

### 16.4 銘柄紐付け・銘柄別ニュース（フェーズN2・2026-07-18）
- **マッチング（クライアント）**: `newsSecHit(title, sec)`。銘柄ごとの照合パターンは `_newsPat`（Mapキャッシュ。storeへは保存しない）。
  - 日本語名: 会社種別除去＋略称エイリアス自動生成（トヨタ自動車→トヨタ〔先頭カタカナ語〕/ 〜グループ→〜・〜G / 〜ホールディングス→〜HD・〜）
  - 英語名: Inc/Corp等を除去して単語境界マッチ。USティッカーは3〜5文字のみ照合（A/IT等の1〜2文字は誤検知するため対象外）
  - JPコード: 4桁を数字境界で照合（後続が円/万/億/兆なら金額の一部とみなし除外）
  - **米国主要銘柄はカタカナ辞書 `NEWS_US_ALIAS`**（AAPL→アップル 等。日本語見出しは「米アップル」表記のため）。辞書外はユーザーが nameOverride で補える
- **ニュースタブ**: 各記事に一致銘柄チップ（最大3・クリックで銘柄詳細）＋「関連銘柄のみ」絞り込みトグル
- **銘柄詳細ドロワー**: 「ニュース」欄を追加（`loadSecNews`）。RSSプールの一致分＋米国株は `/api/news?symbol=` の Finnhub company-news（直近14日・キー未設定なら空で自動フォールバック）。リンク重複排除・新しい順12件
- 既読は data-link 方式 `newsReadLink(el)` に統一（タブ・ドロワー共用。newsRead に記録）

### 16.5 取得元拡充・マッチング強化・注目タグ（フェーズN2追補・2026-07-18）
- **取得元（news.js FEEDS）**: 日経マーケット（assets.wor.jp・全通し良質）／日経ビジネス（公式RDF）／東洋経済・ダイヤモンド・日経ニュース総合・Yahoo経済カテゴリ（broad=MARKET_RE絞り込み）／Yahoo経済トピックス・NHK経済（全通し）。
  - **ブルームバーグ・ロイター日本語は取得不可**（CFから403/404。本文有料）。日経本体は公式RSSが無く第三者(assets.wor.jp)再配信＝継続性リスクありのため複数ソース構成。
  - **タイトル正規化**: 「見出し｜カテゴリ｜媒体名」形式（東洋経済等）は先頭セグメントだけ採用。媒体名「東洋経済オンライン」の"経済"がMARKET_REや銘柄名に誤ヒットするのを防ぐ（重要）。Yahooの「(媒体名)」接尾辞は splitSuffix フィードのみ分離。
  - **各フィード6秒タイムアウト**（AbortController）。遅い1本で全体が止まらないように（実測20秒→6秒上限）。クライアントも25秒の保険タイムアウト＋newsBusyをfinallyで確実解除。
  - RSS1.0(RDF)/2.0/Atom対応（linkは要素値/href属性の両対応、日付は pubDate/dc:date/updated/published）。
- **マッチング強化（app.js）**: `newsSecHit` を searchNorm ベースに変更（NFKCで半角全角統一・カナ/かな吸収）。「ＮＴＴ/NTT」「９４３２/9432」等の表記ゆれを吸収。
  - 日本株通称辞書 `NEWS_JP_ALIAS`（9432→NTT、9022→JR東海、9984→ソフトバンクG/SBG 等・約60銘柄）。正式名と見出し通称が乖離する銘柄を補う。
- **注目タグ `store.data.newsTags`**（フェーズN2）: 保有登録なしの企業/人物/テーマ名。見出し一致で保有銘柄（青）とは別色（グレー破線）チップを表示・**クリックしても銘柄画面は開かない**。ニュースタブの「注目タグ」ボタンで改行区切り一括編集。「関連のみ」絞り込みは銘柄＋注目タグの両方を対象。sync SCHEMA `newsTags:['records', name]` 登録済み（同期）。

### 16.6 本文（要約）マッチング（フェーズN2追補2・2026-07-18）
- `/api/news` の各記事に `desc`（description/summary/content から抽出・HTMLタグ除去・200字上限）を追加。RSSに入るのは**記事全文でなく要約スニペット**（全文はスクレイピングになるため取得しない）。
- 本文が取れるフィード: NHK・東洋経済・ダイヤモンド・日経ビジネス・ブルームバーグ等（実測78/120件）。日経マーケット(RDF)・Yahooは本文なし＝見出しのみ。
- クライアントのマッチングを見出し＋本文の合算テキスト（`newsText(it)`）で判定するよう変更（`newsSecHit`/`newsMatchSecs`/`newsMatchTags`）。見出しに社名が無くても本文言及で拾える（例:「逆襲のファーウェイ」見出しの記事を本文の"トヨタ"で拾う）。
- 調査メモ（取得可否の実測）: ブルームバーグ**英語版**(feeds.bloomberg.com/markets|technology|economics)は200で取得可（本文付き・ただし英語）。**日本語版は不可**。株探・みんかぶは公式RSS無し（Yahoo配信も404）＝取得不可。TDnet適時開示は webapi.yanoshin.jp 経由でRSS取得可（N4候補・300件）。上場銘柄マスタはJPX公式がExcelバイナリで機械処理困難、手軽なJSON配布は未発見。

### 16.7 主要銘柄の自動タグ＋ブルームバーグ英語版（フェーズN2追補3・2026-07-18）
- **自動タグ（保有外の主要上場銘柄）**: `NEWS_MAJORS`（NEWS_JP_ALIAS＋NEWS_US_ALIAS＝コード付きの主要約120社を再利用）。見出し＋本文に一致し、かつ**保有登録なし・注目タグでも未表示**の銘柄を枠線チップ（.news-listed）で表示。**クリックで株探**（mktKabutan・新規タブ）。保有済みは青チップ・注目タグはグレーで出るので三者は排他表示。
  - 誤検知抑制: 照合語は「3文字以上」または「2文字以上かつ非ASCII（日立・東芝等）」のみ（JT/au等の短ASCIIを除外）。「JR東」のような部分一致する短縮別名は辞書から除去（JR東海がJR東日本に誤ヒットした問題を修正）。
  - 「関連のみ」フィルタの対象は保有銘柄＋注目タグのみ（自動タグは含めない＝ほぼ全記事が該当し絞り込みが無意味になるため）。

### 16.7.1 全上場銘柄マスタの自動タグ（フェーズN2追補・2026-07-20）
- 静的定数 `NEWS_MAJORS` を廃止し、**`store.data.listedMaster`（JPX上場一覧の取込データ [{code,name}]）＋ 組込辞書（NEWS_JP_ALIAS/NEWS_US_ALIAS）** を合成した照合リスト `newsMajorsList()` に置換。これで**保有外の全上場約3900社**を自動タグ対象にできる。
- **取込UI**: マスタ一覧に「上場銘柄マスタ（自動タグ用）」（`openListedMaster`）。JPX「東証上場銘柄一覧(data_j.xls)」を**ダウンロードしたファイルをそのまま選択**（`importListedFile`）できる（貼付も併存）。`parseListedRows()` が「コード/銘柄名」ヘッダを自動判定（無ければ4桁数字列＋隣接列でフォールバック）、4桁数字＋グロース新形式（`130A`等）＋ファイルの5桁0埋め（`13010`→`1301`, `130A0`→`130A`）に対応、コード重複は除外。
  - **Excel直読み**: `.xls/.xlsx` は SheetJS(xlsx) を**必要時のみ遅延読込**（`ensureXlsx`。通常ページ表示は軽いまま）→先頭シートを行配列化して同じパーサへ。`.csv` はSheetJS不要で即パース。読込は `withBusy` オーバーレイでフィードバック。
    - **SheetJSは同梱を優先**（`xlsx.full.min.js` をリポジトリに同梱＝同一オリジンから読込）。取得失敗時のみCDNへフォールバック（`_loadScriptOnce`）。本番でCDN遮断/オフラインでも取り込めるようにするため（旧: CDN直参照で取込エラーになった事象への対処）。data_j.xls はOLE2/BIFF8バイナリだがSheetJS full版がShift-JIS込みで正しく読める（実測4,430件・約180ms）。
  - **ドラッグ&ドロップ対応**: 取込モーダルにドロップゾーン（`listed-dz`）。`data_j.xls` を枠にD&D、またはクリックで選択。選択/ドロップとも `importListedFromFile(file)` に集約。
  - **取込日を保持**: ファイル内「日付」列（JPXの基準日。無ければ先頭行の8桁YYYYMMDDを探索）を `store.data.listedMasterInfo = {date,importedAt,count,fileName}` に保存。モーダル冒頭に「現在の登録: N銘柄 ・ YYYY-MM-DD 時点のデータ（取込日時）」を表示＝いつ時点の一覧か一目でわかる。`listedMasterInfo` も sync SCHEMA(`single`)登録。
  - **保存容量対策（localStorage約5MB）**: 4,430社を配列JSON(`[{code,name}]`≈152KB)で持つと満杯環境で `QuotaExceededError`（setItem failed: exceeded the quota）になる。対策として `store.data.listedMaster` は **`CODE\tNAME\n…` のコンパクト文字列**で保持（≈74KB・約半分）。読み出しは `listedMasterArr()`（パースをメモ化）、件数は `listedMasterCount()`、保存は `setListedMaster()`。旧配列形式も後方互換で読める。
  - **save() のクォータ自動回復**: `store.save()` は超過時に**再取得できるキャッシュ（市場ランキング mktRanking／参考指数 indices／ニュース翻訳 newsTrans）だけを破棄して再保存**を試みる（`_freeCacheSpace()`）。動画要約(ytSummaries)はGeminiのAPIコストがかかる再生成のため消さない。再保存も失敗したら「上場銘柄マスタを全消去 か 不要データ整理を」を促すトースト。

### 16.7.2 localStorage 容量の実測と techAnalysis の自動整理（2026-07-20）
実機計測（合計2,462KB＝上限約2.5M文字にほぼ到達）で内訳が判明し、**`techAnalysis` が1,942KB＝全体の約79%**を占めていた（推測していた mktRanking は上位外）。211件・うち**登録外（分析タブの売買代金トップ50で入れ替わった銘柄）が54件**。項目別は metrics 647KB / marks 480KB / levels 326KB / patterns 150KB / history 107KB。
- **自動整理 `store._pruneTechAnalysis()`**（`store.load()` で毎回実行。減っていれば即保存）:
  - **登録していない銘柄**の分析結果は `TECH_UNREG_DAYS`(14日) を過ぎたら破棄。さらに保持は新しい順 `TECH_UNREG_MAX`(30件) まで。**保有・登録済み銘柄の結果は消さない**（古くても保持）。
  - スコア履歴 `history` は `TECH_HISTORY_MAX`(52点＝週次1年相当) まで（従来104点）。`saveTechResult` の剪定も同じ定数を使用。
  - 容量超過時は `_freeCacheSpace()` から `_pruneTechAnalysis(true)`（登録外を当日分以外すべて破棄）へエスカレーション。
  - 実機構成を再現した実測で**約32%削減**（211→187件）＝1,942KB→約1,320KBの見込み。

### 16.7.4 保存容量パネルと techAnalysis の再肥大（2026-08-18）
症状: 銘柄追加のティッカー自動取得が「取得失敗」。実体は**取得は成功しており localStorage が上限で保存だけ失敗**していた（`autoFetchInfo` が fetch と `store.setMeta` を同じ try で囲っていたため区別できていなかった）。取得と保存を分離し、文言を「取得失敗（通信・再試行可）」「取得OK・保存失敗（容量不足の可能性）」に出し分け、通信失敗は600ms後に1回だけ自動リトライする。

**マスタ →「保存容量（ブラウザ）」（`openStorageMaster`）**: `store.data` のキー別サイズ／**localStorage 全キー**のサイズ／**techAnalysis のフィールド別内訳**を表示し、「再取得できるキャッシュを整理」「テクニカル分析の結果を消す」「ニュース一覧も消す」「同期の基準を作り直す」を実行できる。**0バイトでも必ず結果をトーストで返す**（`_freeCacheSpace()` は登録外の分析結果しか消さないため、登録銘柄ばかりの環境では何も起きず「ボタンが壊れている」ように見えた）。

実機計測（2026-08-18）: アプリ 3,088KB のうち **techAnalysis 2,358KB（76%）**、サイト全体 4,954KB＝上限約5MBの**97%**。差分の約1,865KB は **`sm_sync_base`**（＝`dataBundle()` 全体のコピー）で、**データが大きいと容量を実質2倍使う**。

1銘柄あたりの実測（AAPL・3年日足）: 分析結果本体 9.7KB（metrics 3.2 / marks 2.5 / levels 1.9 / patterns 0.7 / evidence 0.6KB）＋ **`history` 382B/点**。history は1日1点たまるので52点で**19KB**＝1銘柄の大半を占める。
- **浮動小数の丸め `techRound()`**: 保存時に小数を4桁へ丸める（`344.57000732421875`→`344.57`）。実測**20%削減**。`saveTechResult` と `rescoreFromMetrics` の両方に適用。
- **`TECH_HISTORY_MAX` 52→26**: `history` は**現状どこからも読まれていない**（書き込みと剪定のみ）。将来のスコア推移表示のため形は残すが点数を半減。
- **`techSizeWatch()`**: 分析実行後に techAnalysis が 1,200KB を超えていたらトーストで警告（自動削除はしない。消すかはユーザーが決める）。

残課題: 上記でも銘柄数が増えれば再び上限に近づく。**techAnalysis を localStorage から IndexedDB へ退避**すれば5MB制限から外れる（Google同期の対象範囲＝`dataBundle()` をどうするかの設計判断が必要）。→ **§16.7.5 で実施（2026-08-18）**

### 16.7.5 techAnalysis と同期基準の IndexedDB 退避（2026-08-18）
localStorage の5MB制限問題の恒久対応。**保存先だけ**を IndexedDB（DB `sm_idb` / ストア `kv`・上限GB級）へ移し、**メモリ（`store.data`）と Google 同期バンドル（`dataBundle()`）には従来どおり含める**＝同期・画面表示・SCHEMA は無変更（ルール7を満たす）。

**保存レイアウト**:
- `kv['techAnalysis']` … テクニカル分析結果（オブジェクトそのまま）
- `kv['syncBase']` … 同期の基準（JSON文字列）。旧 `sm_sync_base`（localStorage）は **dataBundle 全体のコピーで容量を実質2倍**使っていた（2026-08-18 実測: 本体730KB＋基準2550KB＝サイト97%）
- IndexedDB 不可の環境（`idb.ok=false`）は従来どおり localStorage に保存（後方互換）

**実装の要点（app.js）**:
- `idb` ヘルパー（get/set/del・全例外を握って ok=false へフォールバック）
- `store.save()` → `_lsJson()` が techAnalysis を除いた JSON を localStorage へ、techAnalysis は `idb.set`（fire-and-forget。失敗しても次の save で再書込）
- 起動時 `store.idbReady`（Promise）で IDB→メモリを読み込み。**旧形式（sm_data_v1 内に techAnalysis）は初回起動で自動移行**（IDBへ書いて save で localStorage から除去）
- `dsync._loadBaseRaw()` を async 化し**毎回 IDB から読む**（メモリキャッシュにしない＝2026-08-13 のクロスタブ対策を維持）。旧 `sm_sync_base` は初回同期時に IDB へ自動移行
- **★同期ゲート**: `dsync.syncNow()` は `await store.idbReady` してから `dataBundle()` を作る。**未ロード（=techAnalysis 空）のまま同期すると `mergeMap3way` が「ローカルで全削除」と誤解釈し、Drive・他端末の分析結果まで消える**（マージ実験で確認済み）。同じ理由で:
  - `store.load()` はクロスタブ再読込時にメモリの techAnalysis を退避して引き継ぐ（localStorage に無いため落ちる）
  - storage イベントハンドラは load 後に IDB から techAnalysis を読み直す（別タブの分析追加分を反映）
- 基準クリアは `dsync._clearBase()` に集約（IDB＋旧 localStorage の両方を削除）。呼び出し元: バックアップ復元・インポート・全データ削除・保存容量パネル。全データ削除は `kv['techAnalysis']` も削除
- 保存容量パネル（§16.7.4）に IndexedDB の枠を追加（techAnalysis / syncBase のサイズ表示）

### 16.7.3 同期でニュースのカテゴリ選択が勝手に変わる問題（2026-07-20）
`newsPrefs.hideCats`（表示カテゴリ）はGoogle同期対象のため、**裏の自動同期（25秒間隔）で別端末の選択状態を受け取ると、開いている画面のカテゴリが勝手に切り替わっていた**（「すべて」で見ていたら数十秒後に「動画だけ」になる）。
- 対策: セッション変数 `_newsHideCatsSession` を導入。`renderNews()` の冒頭 `newsPinCatSession()` で**画面を開いた時点の選択を固定**し、以後の表示・絞り込みは `newsHideCats()` 経由でセッション値を優先する。同期は `store.data.newsPrefs` を更新するが**開いている画面は動かさない**。
- 次回読み込み時はセッション値が空なので同期された設定から始まる＝**端末間の引き継ぎ自体は従来どおり**。自分でトグルした時は `_newsHideCatsSession` も更新。
- **ランキングタブ銘柄も自動タグ（2026-07-20）**: マーケットの**時価総額/売買代金/値上がり/値下がり**ランキングのキャッシュ（`store.data.mktRanking`）の構成銘柄も `newsMajorsList()` に合成（`_rankingEntries()`）。US=ティッカー＋日本語化名称、JP=4桁コード＋名称。**米国株はランキング取得ぶんが主要辞書(NEWS_US_ALIAS 約46社)を補完**する形で対象拡大。照合リストのキャッシュ鍵は `listedMaster件数 + ランキング署名(_rankingSig)`（ランキング更新で自動失効）。
- **社名→照合語**: `_masterCands(name)` が「株式会社」除去・ホールディングス⇔HD・グループ⇔G・先頭カタカナ略称などの別名を生成。`_splitNorms()` が別名を2系統に振り分ける。誤検知抑制のため取込マスタ/ランキング由来は**3文字以上**のみ採用。
- **部分一致のルール（2026-07-20 改訂・誤検知対策）**:
  - **漢字/英数まじりの名前** … `searchNorm`（NFKC＋小文字＋カナ→かな）した本文への**単純部分一致**。
  - **カタカナ社名** … カタカナを保持した `searchNormK` 上で**語境界つき一致**（`_kataHit`）。一致位置の**直前・直後がカタカナ/ー なら不一致**とする。これにより「スーパー」が『スーパーマーケット』に、「イオン」が『イオンビーム』に、「ソフトバンク(9434)」が『ソフトバンクグループ』に誤ヒットしなくなる（助詞が続く『アップルは』『トヨタが』は一致のまま）。
  - **カタカナ略称の生成条件**: `^([ァ-ヶー]{3,})(?=[^ァ-ヶー・])` ＝「カタカナ＋漢字/ひらがな」の形のときだけ（例 トヨタ自動車→トヨタ）。**全カタカナ名から先頭を切り出さない**（「スーパー・マイクロ・コンピューター」→「スーパー」を作っていたのが誤検知の主因だった）。
  - **日本株の4桁コード** … 本文中の `(?<![0-9])[0-9]{4}(?![0-9円万億兆株])` と完全一致。
- **マッチ**: 見出し＋本文の正規化テキストに社名別名が含まれる／または本文に**4桁コード**（前後が数字や円・株でない）が出れば該当。保有済み銘柄は自動タグから除外（青チップ側で表示）。
- **性能（3900社規模で実測）**: 照合リストの構築は初回のみで約23ms＋以降キャッシュ、1見出しの照合5〜6ms、同一見出し再照合はメモ化で約1ms（`_majorsMemo`。マスタ件数・保有件数の変化で自動失効）。
- **同期**: `listedMaster` は sync-merge.js SCHEMA に `['single']` 登録済（端末間で共有。取込は1端末で済む）。
- **ブルームバーグ英語版**: feeds.bloomberg.com の markets/economics を追加（source='Bloomberg'）。**英語見出し**（米国株・マクロ向け）。更新頻度が高いので `max`（8/6件）で件数を抑え日本語ソースを圧迫しない。日本語版は取得不可のため英語版のみ。
- **フィード件数上限 `max`**: 更新頻度の高いフィードの寄与件数を制限（一覧が特定ソースに偏るのを防ぐ）。

### 16.8 非表示（除外）機能（フェーズN2追補4・2026-07-18）
- `store.data.newsHidden`（記事リンク→非表示日時ISO）。**既読とは別**の「一覧から消す」操作。45日で自動掃除・sync SCHEMA `newsHidden:['map',null]` 登録済み（同期）。
- 各記事の右上に✕（ホバーで出現）。クリックで一覧から除外（リンク遷移はさせない）。
- ヘッダに「表示中を非表示」（現在の絞り込み結果を一括除外・confirm確認）／「非表示 N」（非表示一覧を開く）。
- 非表示一覧では各行「戻す」＋「すべて解除」で復元可（誤操作に対応）。非表示はセッションの取得プール内のもののみ表示（RSSは永続保存しないため、再取得で消えた古い記事は一覧に出ない＝実害なし）。
- 未読カウントは非表示分を除外して算出。

### 16.9 英語ニュースの日本語訳＋要約パネル（フェーズN2追補5・2026-07-18）
- **翻訳（`/api/translate`）**: Google翻訳の非公式エンドポイント(gtx)を利用。**公式APIではなく規約グレー・暫定**（壊れたらクライアントが原文=英語にフォールバック）。将来は Gemini/DeepL 等へ差し替え可能。エッジ1日キャッシュ＋8秒タイムアウト。
  - 翻訳対象＝英語フィード（Bloomberg、`lang:'en'` を付与）。見出し＋要約を翻訳し `store.data.newsTrans`（リンク→{t,d,at}）にキャッシュ＝**1記事1回だけ翻訳・端末間同期**（sync SCHEMA `newsTrans:['map',null]`・30日で掃除）。
  - `newsTranslatePending()` が未翻訳の英語記事を裏で順次翻訳→完了後に再描画（多重起動ガード・最大20件/回）。一覧は翻訳があれば日本語（「訳」バッジ）、無ければ原文（「EN」バッジ）。
- **要約パネル（`newsOpenArticle`）**: 記事クリックで**元記事へ直接飛ばず**アプリ内モーダルを表示。見出し（英語は訳＋原題）／配信元・時刻／一致銘柄チップ／**配信元の要約（英語は翻訳）**／「元記事を開く」。
  - **全文はRSSに無く取得しない**（スクレイピング回避）。表示できるのは配信元の要約まで＝パネルにその旨を明記。要約が無い記事（日経マーケット/Yahoo等）は「要約なし・元記事へ」を表示。

### 16.10 翻訳バッチ化・非表示スクロール維持・期間フィルタ（フェーズN2追補6・2026-07-18）
- **翻訳バッチ化（EN残り対策）**: `/api/translate` を複数q対応に（clients5 dict-chrome-ex＝1リクエストで全件翻訳→gtx単体フォールバック）。**見出しは1リクエストで一括翻訳**しレート制限を回避（本番でENが残る＝逐次呼びで弾かれていた対策）。本文(要約)はパネルを開いた時に遅延翻訳（上限を下げる）。
- **非表示のスクロール維持**: ✕押下時は全体再描画せず**該当行だけDOMから削除**＋ヘッダ件数のみ更新（`_newsUpdateHeaderCounts`）。一覧が上に戻らない。
- **期間フィルタ**: 全期間/24時間/3日/7日（`newsDays`・pubDateで絞り込み）。

## 17. 開示・決算（フェーズN4・2026-07-18）
N3(YouTube要約)より先に実施（すみぽん指示）。SEC(EDGAR)は英語のため日本語ラベル化。

### 17.1 取得（functions/api/disclosure.js）
- `GET /api/disclosure?recent=1[&limit]` → TDnet直近の適時開示（日本株・全社）。yanoshin webapi(JSON)。
- `GET /api/disclosure?market=JP&code=7203` → TDnet 銘柄別（company_codeは5桁=末尾0付きなので先頭4桁に正規化）。
- `GET /api/disclosure?market=US&ticker=AAPL` → SEC EDGAR 銘柄別（browse-edgar ATOM・ティッカー直指定可）。**form種別を日本語ラベル化**（10-Q→四半期報告書 等・`EDGAR_FORM_JP`）。内部者取引(3/4/5)/144/SD等の定型ノイズは除外し、決算/重要事象/年次・四半期/株主総会/登録届出のみ採用（`KEEP`）。
- 正規化アイテム: `{code, company, title, link, pubDate, form, market, kind}`。kind='earnings'(決算/業績/配当) | 'disclosure'。日付は TDnet=JST / EDGAR=日付のみ を吸収（`isoOf`）。UA・8秒タイムアウト・エッジ5分キャッシュ。

### 17.2 表示
- **銘柄詳細ドロワー**: 「開示・決算」欄を新設（`loadSecDisc`）。JP=TDnet銘柄別 / US=EDGAR銘柄別。決算=橙/開示=グレーのチップ、クリックで原本(PDF/EDGAR)。
- **ニュースタブ**: TDnet直近開示のうち**登録銘柄(JP)に一致するものだけ**を一覧に合流（`_newsDiscForHoldings`・source='適時開示'）。カテゴリ「開示」を新設（`newsCategory`は開示アイテムの `cat` を優先）。保有銘柄が開示した時に自動で一覧・「開示」絞り込みに出る。
- 銘柄マッチングはコード一致で確実（見出しの表記ゆれに依存しない）。

### 17.3 開示の改善（フェーズN4追補・2026-07-18）
- **取得範囲を拡大**: ニュースタブの開示合流を「直近全社120件のフィルタ」から**保有銘柄ごとの取得**に変更。`/api/disclosure?codes=7203,6758,...`（TDnetを銘柄別に並行取得しマージ・最大40銘柄×各5件）＋米国株は EDGAR を銘柄別に並行取得（最大12銘柄×各4件）。→ 保有銘柄の開示が漏れなく出る（従来は直近に無いと0件）。
- **銘柄タグ表示**: 開示アイテムに `code` を付与し、`newsMatchSecs` を**コード一致でも紐付け**るよう変更。開示に銘柄チップが出る（TDnet見出しは社名を含まないため必須）。
- **要約なしは直接リンク**: `newsOpenArticle` は `it.desc` が無い記事（開示・日経マーケット・Yahoo等）はパネルを出さず**一発で元記事(PDF/EDGAR)を開く**。要約があるもの（NHK/東洋経済/ダイヤ/Bloomberg）だけパネル表示。
- **翻訳の事前一括化**: 英語記事の「見出し＋本文(要約)」を1リクエストでまとめて翻訳・キャッシュ（パネルを開いた時の個別翻訳失敗を解消）。
- **一括非表示ボタンを撤去**（「表示中を非表示」は誤操作リスクが高く不要との判断）。非表示は1件ずつ✕＋「非表示」一覧から復元。

### 17.4 開示の細分類・表示設定・翻訳再試行（フェーズN4追補2・2026-07-18）
- **開示の細分類 `disclosureType`**: TDnet/EDGARの見出し・書類種別を細かく分類（決算/業績修正/配当/自己株取得/自己株処分/株式分割/株式報酬/人事/M&A・組織/重要事象(8-K)/株主総会/訂正・変更/その他開示）。一覧・ドロワーのチップに細分類ラベルを表示。
- **表示設定 `store.data.newsPrefs`**（`{hideCats, hideDiscTypes}`・sync singleTs）: ニュースタブの「表示設定」ボタンから、①「すべて」タブに出すカテゴリ、②表示する開示の種類 をチェックで選択。除外カテゴリは「すべて」でのみ隠す（個別カテゴリを押せば見える）／除外した開示種類は全カテゴリで隠す（例：自己株取得を外すと決算から自社株買いが消える）。`_newsCurrentEntries` で適用。
- **翻訳の再試行**: 未翻訳のまま（失敗）の英語記事も、`_newsTransTried`（非永続・5分ゲート）で時間をあけて再試行するよう変更（「取得済み＝翻訳済み」ではない問題を解消）。見出し済み・要約未訳の記事も対象。
- **スクロールバー操作**: 記事リンクに `draggable="false"` ＋ `-webkit-user-drag:none`（スクロールバーのドラッグがリンクのドラッグに奪われないように）。
- ドロワーのニュース欄「なし」表示を短く（長文の折返しを解消）。

### 17.5 銘柄別ニュース・開示 専用画面（フェーズN4追補3・2026-07-18）
- 詳細ドロワーのインライン「ニュース」「開示・決算」欄を**撤去**（件数が増えると下の情報を圧迫する問題の解消）。
- 代わりに詳細ドロワーのフッター（取引/保有/編集の**左**）と銘柄カルテのアクションに「📰 ニュース・開示」ボタンを追加。
- ボタンで**専用画面（wideモーダル `openSecNews`）**を開く: 左=ニュース（RSS見出し一致＋US=Finnhub）/ 右=開示（TDnet/EDGAR）の2カラム（狭い時1カラム・各内側スクロール）。
- 開示は**細分類ボタンで複数選択フィルタ**（`_secNewsCtx.typeSel`・初期＝存在する全種類・「すべて」トグル）。存在する種類のボタンだけ出す。

### 16.11 ニュース: カテゴリ複数選択トグル・市場フィルタ・専用画面固定・ドラッグスクロール（2026-07-19）
- **カテゴリを複数選択トグル化**: 設定モーダルではなくツールバーのボタンで即切替（市況/決算/開示/為替金利/その他＋すべて）。選択状態は `newsPrefs.hideCats`（非表示カテゴリ）に**永続保存＆同期**。「すべて」で全表示・全部外すと自動で全表示に戻す。旧「表示設定」モーダルはカテゴリ欄を撤去し**開示の種類のみ**に。
- **市場フィルタ**: 全市場/日本株/米国株（`newsMkt`）。関連銘柄の市場＋開示元（TDnet=JP/EDGAR=US）＋英語(Bloomberg=US)で判定。市場情報のない一般ニュースは常に表示。
- **専用画面（銘柄別ニュース・開示）を固定サイズに**: モーダルに `fixHeight`（`.modal-fixh`）＝高さ `min(78vh,820px)` 固定、内側だけスクロール。件数でウィンドウが伸縮しない。開示の分類ボタンはスクロール領域の外（固定）へ。
- **ドラッグでスクロール**: `.news-wrap`/`.sec-news-scroll` を左ドラッグでスクロール（`initNewsDragScroll`・4px超で発動しクリックは抑止）。cursor=grab/grabbing。スクロールバーが掴みにくい/中ボタンautoscrollがリンクに奪われる問題への対処。

### 16.12 開示種類もインライン化・専用画面の英語翻訳・幅も固定（2026-07-19）
- **開示の細分類もインラインのトグル化**: ツールバー別行に「開示: すべて/決算/自己株取得/…」を表示（プールに存在する種類だけ）。選択状態は `newsPrefs.hideDiscTypes` に永続保存＆同期。旧「開示の種類」設定モーダルのボタンは撤去（`openNewsPrefs` は残置・未使用）。
- **銘柄別専用画面の英語ニュースを翻訳**: Finnhub銘柄別ニュース（US）に `lang:'en'` を付与し、`_secNewsTranslate` で見出しをバッチ翻訳→再描画。Bloomberg同様に日本語表示。
- **専用画面モーダルの幅も固定**: `.modal.wide.modal-fixh` に `width: min(1000px,94vw)` を追加。グリッド中央寄せで content 幅になり「小さく開いて広がる」問題を解消（開いた瞬間から一定サイズ）。

## 18. ニュース: 銘柄フィルタ（保有銘柄フィルタ流用）＋開示グルーピング＋翻訳先行（2026-07-19）
- **銘柄フィルタ（`news` スコープ）**: 共通フィルタ機構（`fltState`/`applyColFilters`/`filterPanelHtml`/`filterBtnHtml`）に `news` スコープを追加。ニュースツールバーに「パターン選択＋詳細」を設置し、`filterableCols('news')`＝`NEWS_FILTER_KEYS`（市場/カテゴリ/投資カテゴリ/ラベル/格付/セクター/業種/ルール/種別）で絞れる。条件が有効なとき、`applyColFilters(全JP/US銘柄,'news')` を通った銘柄の記事だけ表示（一致銘柄なしの一般記事は除外）。状態は localStorage 保存・パターンは保有銘柄と共通。
- **開示のグルーピング（タグは細分類・フィルタタブは束ねる）**: `disclosureGroup`＝決算グループ(決算/業績修正/配当/月次)・自己株グループ(取得/処分)・他は個別。フィルタのトグルは `NEWS_DISC_GROUPS`（決算/自己株/…）で束ね、チップ（`disclosureTypeLabel`）は細分類のまま。`月次`種別を新設。`hideDiscTypes` はグループIDで保存。
- **専用画面の英語ニュースを先に翻訳してから描画**（英語のちらつき解消）。Finnhub(US)は `lang:'en'` 付与済み。

### 18.1 開示種別マスタ（ユーザー編集可・2026-07-19）
- 開示の分類はキーワード判定。定義を **`store.data.discTypeDefs`** にデータ化（`DEFAULT_DISC_TYPES` をシード・同期 `['single']`）。各行 `{name(タグ名=ID), group(フィルタタブのまとめ名), keywords(正規表現・| 区切り)}`。上から順に最初に一致した種別のタグが付く。
- **マスタ・設定＞開示種別マスタ**（`openDiscTypeMaster`）で種別名・まとめ・キーワードを追加/編集/削除/並べ替え・既定に戻す。保存時に正規表現を検証。編集は**タグ付けと分類（フィルタタブ）の両方に反映**。
- `disclosureType/Group/Label` はマスタ駆動に変更（`_discRe` で正規表現キャッシュ）。フィルタタブの並びは `discGroupsOrdered()`（定義順＋末尾その他開示）。onclickの種別名は `jsq()` でエスケープ（M&A・重要事象(8-K)等の記号対応）。
- 旧「表示設定」モーダル（openNewsPrefs）は撤去（カテゴリ・開示種別ともインライン化済み）。

### 18.2 銘柄フィルタの補足
- ニュースの銘柄フィルタ（詳細）は他の絞り込みと **AND**（銘柄フィルタ→市場→関連のみ の順で全適用）。銘柄フィルタが有効な時は「関連銘柄の記事のみ」に既に絞られるため、`関連のみ` を足しても結果は変わらない（＝関連のみは登録銘柄・注目タグに一致する記事に絞るトグル、銘柄フィルタはさらにその中を条件で絞る上位互換）。

### 18.3 開示種別マスタの並び替え＋銘柄フィルタ/関連トグルの独立AND化（2026-07-19）
- **開示種別マスタに並び替え（▲▼）**: 行をDOMごと上下移動（入力値保持・再入力不要）。保存はDOM順で読む（判定順＝タグ優先順位に反映）。
- **銘柄フィルタと「保有・注目のみ」を独立したAND**に変更:
  - 銘柄フィルタ（詳細）: 銘柄に紐づく記事のうち条件に合う銘柄だけ残す。**一般ニュース（銘柄一致なし）は落とさない**（`ms.length===0 || ms.some(...allow)`）。
  - 「関連のみ」→**「保有・注目のみ」に改名**: 保有銘柄・注目タグに関連しない一般ニュースを除外するトグル。
  - 両者はAND。例: フィルタ(米国株)のみ=一般107＋AAPL6=113件／＋保有・注目のみ=AAPL6件のみ。

### 18.4 ニュース銘柄フィルタに保有状況＋トグル改名（2026-07-19）
- **銘柄フィルタに「保有状況（保有/未保有）」項目を追加**（`fltSelectSpec('held')`＝`calc.totalHolding().qty>0`判定・`NEWS_FILTER_KEYS`先頭）。未保有だけ/保有だけで絞れる。→「未保有だけにしても保有株が消えない」＝保有状況の絞り込み項目自体が無かったのが原因。
- **「保有・注目のみ」→「一般ニュース除外」に改名**（挙動同じ＝保有・注目タグに無関係の一般ニュースを除外）。

### 18.5 ニュース銘柄フィルタを保有銘柄フィルタと同一列に統一（2026-07-19）
- **バグ**: ニュースの詳細フィルタは対象列が限定（NEWS_FILTER_KEYS）だったため、保有銘柄フィルタで作ったパターンをニュースで選んでも、対象外キーの条件が `fltApplyPreset` で捨てられ「名前だけ出て中身が適用されない」状態だった。
- **修正**: `filterableCols` の holdings/analysis/news を同一列セットに統一（newsは日米両市場の列を横断・キー重複はdedup）。保有銘柄フィルタのパターンがニュースでもそのまま全条件適用される。
- 「保有状況（保有/未保有）」を**全スコープ共通の仮想フィルタ列**に格上げ（holdings/analysis/secmaster以外＝news含む）。news専用に追加していた分は撤去。

### 17.6 開示リンク切れ対策（TDnet PDFの公開期間・2026-07-19）
- **原因**: TDnet(日本株)の適時開示PDF（release.tdnet.info）は公開期間が約1か月。それを過ぎると元PDFが削除され404になる（実測: 34日前=200 / 52日前=404）。
- **対策**: `discLink()` で、日本株の開示が**30日より古い**場合は直接PDFではなく**恒久的なYahoo!ファイナンスの適時開示ページ**（`finance.yahoo.co.jp/quote/{code}.T/disclosure`・200確認済み）へ切替。最近の開示はこれまで通り直接PDF。米国株(EDGAR)は恒久のため変更なし。
- 表示元ラベルも「TDnet」/「Yahoo開示」で切替、古い開示にはtooltipで「PDF公開終了」を明示。
- 制約: 期限切れの特定PDFは無料では取得不可のため、リンク先は銘柄の開示一覧ページ（404は回避されるが、その特定文書がYahooの一覧に無ければ辿れない）。

## 19. YouTube動画（フェーズN3・第1段: 一覧＋チャンネルマスタ・2026-07-19）
要約（Gemini）は次段。まず新着動画の取得・表示・チャンネル管理を実装。
- **取得（functions/api/youtube.js）**: `GET /api/youtube?channels=UC…,UC…&max=6` → YouTube公式チャンネルRSS（無料・キー不要）。{title,videoId,link,published,channel,channelId,thumb}。エッジ10分キャッシュ・8秒タイムアウト。
- **チャンネルマスタ**: `store.data.ytChannels`（既定=テスタ公式 `UCfJEDCUlzQl4-atLp6Z9DcQ`）。マスタ・設定＞YouTubeチャンネルで表示名・チャンネルID編集（URL貼付でもID抽出）。sync `['records', c=>'yt:'+c.id]`（後述の消失事故対応で `['single']` から変更）。

### 19.9 既定値シード付きマスタの消失事故と、レコード＋トンボストン化（2026-07-20）
**事象**: 登録済みのYouTubeチャンネルが消えた（別端末で開いたのが引き金）。
**原因**: `ytChannels` / `discTypeDefs` は `store.load()` で**既定値が自動シード**される（`||= structuredClone(DEFAULT_…)`）のに、同期規則が `['single']`（＝baseから変わった側を採用・両方変わったら local 優先）だった。データを持たない端末で開くと **local=再シードされた既定値** となり、base から変化した扱いになる。remote（本物の登録内容）も base から変化しているため「両方変更→local優先」が働き、**既定値が本物の登録内容を上書き**して消える。
**対策**: 行ごとに `updatedAt` を持たせ、削除は要素除去ではなく **`{deleted:true}` のトンボストン**で表現し、SCHEMA を `['records']` に変更（`cfRules`/`grades` が既に採用している方式に統一）。
- `masterRowsSave(prevArr, nextRows, keyOf)` … 保存時に `sortOrder`/`updatedAt` を付与し、画面から消えた行をトンボストン化。内容が不変なら `updatedAt` は据え置き（無意味な上書き合戦の回避）。
- `masterRowsLive(arr)` … トンボストンを除き `sortOrder` 順で取り出す。表示・判定はすべてこれ経由（`ytChannelList()` / `discDefs()`）。
- 既定に戻す操作（`discTypeResetDefault`）も `masterRowsSave` 経由＝消した行の削除が同期で伝わり、別端末の編集が復活しない。
- 既定値シードは `updatedAt` を持たないため、実編集（`updatedAt`あり）に**常に負ける**＝再シードで上書きされない。
- **検証**: 旧 `single` 方式で事故を再現（本物2件→既定1件に上書き＝消失）し、`records` 方式では3件が保持されること、更新の後勝ち・削除の伝播・トンボストン非表示を実測確認。
- **ニュース合流**: `_newsVideos()` が購読チャンネルの新着を取得し、カテゴリ「動画」でニュース一覧へ合流（▶マーク・チャンネル名を配信元表示）。カテゴリトグルに「動画」追加。
- **要約キャッシュ枠**: `store.data.ytSummaries`（videoId→{summary,at}）を用意（sync `['map']`）。要約があれば記事descに載せパネル表示。**生成（Gemini）は次段**（GEMINI_API_KEY設定後）。

### 19.1 YouTube動画のAI要約（フェーズN3・第2段・Gemini・2026-07-19）
- **要約API（functions/api/youtube-summary.js）**: `GET /api/youtube-summary?v=VIDEOID` → Gemini（`GEMINI_API_KEY`必須・モデル gemini-2.0-flash）に YouTube URL を fileData で渡し、投資関連の要点を日本語で箇条書き要約。55秒タイムアウト。Geminiのエラーは本文に載せて返す（デバッグ用）。
- **表示**: 動画クリック→`openVideoPanel`。キャッシュ（`store.data.ytSummaries[videoId]`）があれば即表示、無ければ `generateVideoSummary` で生成→キャッシュ＆同期（1動画1回）。「要約し直す」で再生成。生成中はローディング、失敗時はエラー文言＋「▶動画を開く」。
- **注意**: 要約はAI自動生成で誤りうる旨をパネルに明記。長時間動画はタイムアウト/失敗し得る（その場合は動画を開く導線）。
- ローカル(キー無し)ではAPIが no-key エラーを返す→パネルがエラー表示に切替わるところまで確認。本番はキー設定済みのため実要約を要検証。

### 19.2 動画要約のモデル設定・降格チェーン（東証振り返りと同仕様・2026-07-19）
- 参照: `C:\work\stock-slide-generator`（東証マーケット振り返りツール）の `functions/api/analyze.js` ＋ モデルセレクタ。
- **モデル選択**: マスタ・設定＞YouTubeチャンネル・要約設定にモデル選択を追加。`store.data.settings.ytModel`（空=自動）。選択肢＝YT_MODELS（gemini-3.8-flash / gemini-3.7-flash / gemini-3.6-flash / gemini-3.5-flash / gemini-3-flash-preview / gemini-3.5-flash-lite / gemini-3.1-flash-lite / gemini-2.5-flash / gemini-2.5-flash-lite）。既定は gemini-3.5-flash-lite（500回/日）。※2026-07-24にGoogleのモデル更新に伴い gemini-3.6-flash・gemini-3.5-flash-lite を追加し、既定/チェーン先頭を後継へ更新。※2026-09-04に gemini-3.8-flash / gemini-3.7-flash（各20回/日・RPDはモデル別枠）を追加し、品質優先チェーンの先頭へ。※2026-09-11: API（youtube-summary.js）が受け取るモデルを先頭6個に切っていたため、9個に増えた自動チェーンの末尾 Lite 3種へ降格できなくなっていた。上限を12個に拡大。
- **上限時の挙動（同仕様）**: `/api/youtube-summary?models=m1,m2,...` が優先順にモデルを試行。一時エラー（429/5xx/quota/rate/overload等 `isTransient`）は同モデルで1回リトライ（800ms）→次モデルへ**降格**。全滅なら「全モデルが混雑/上限のようです。少し待って…」。自動時の降格チェーン＝`YT_MODEL_CHAIN`（lite優先で無料枠に強い順）。使用モデル・降格有無はパネルに表示（`d.model`/`fellBack`）。

### 19.3 モデル固定でも上限時は降格（東証より一歩進めた挙動・2026-07-19）
- 東証ツールは「モデル固定選択時は降格しない（[選択1つ]のみ）」。本ツールは**固定選択でも上限時に他モデルへ降格**する。
- `ytModelChainForRequest()`: 自動＝`YT_QUALITY_ORDER`（品質優先の全チェーン）／固定＝選択モデルを先頭に置き、残りを品質順で降格先に。生成時は常にこのチェーンを送るので、どのモデルでも上限で自動継続。

### 19.4 動画要約の先読み＋一覧スニペット（Yahooニュース風・2026-07-19）
- **文字起こし→要約は不可（再確認）**: YouTube字幕はサーバー(CF)から取得すると空（potトークン必須・bot判定）。よって動画をGeminiに渡す方式のまま（Geminiが内部で聞き取り→要約＝これが重く遅い部分）。
- **先読み生成**: `newsAutoSummarizeVideos()`（設定 `ytAutoSummary` 既定ON）が、ニュースを開いた時に新着動画の要約を**裏で新しい順に最大3件・順次生成**→キャッシュ&再描画。開いた時には要約が出来ている＝クリック時の待ちを解消。多重起動ガード（_ytAutoBusy）＋試行済み（_ytTried）で無駄打ち防止。
- **一覧スニペット**: 動画に要約がある時、見出しの下に冒頭90字を表示（Yahooニュース風の見出し＋抜粋）。生成中は「要約を準備中…」。
- YouTube設定に自動生成ON/OFFトグルを追加。

### 19.5 動画は「AI見出し」を主見出しに＋要約完了は行単位差し替え（2026-07-19）
- **見出しの作り直し**: 要約APIが「1行目＝見出し（内容を要約したYahooニュース風・25〜45字）／本文＝箇条書き」を返すよう変更（`splitHeadline`で分離し `{headline, summary}`）。一覧は**1行目＝AI見出し（▶付き）／2行目＝動画タイトル**。パネルもタイトル＝AI見出し・下に元動画タイトル。`ytSummaries[videoId]={headline,summary,...}`。
- **タブ（カテゴリ）が勝手に戻る件の対策**: 原因は裏の自動要約が完了時に `renderNews()`（全体再描画）を呼び、その瞬間のstate（同期で書き換わっていれば古い条件）を画面に反映していたこと。→ 完了時は**全体再描画せず、その動画の行だけをDOM差し替え**（`_patchVideoItemDom`）に変更。開いている絞り込み・スクロールに一切触れない。
  - 補足: カテゴリ状態は `newsPrefs`（singleTs同期）でローカルの新しい編集が勝つ設計のため、同期自体での巻き戻りは原則起きない。念のため再描画トリガー自体を除去した。

### 19.6 TPM超過対策＋要約完了で該当行を即更新（2026-07-19）
- **TPM(1分あたりトークン)超過の是正**: 動画1本45分ぶんで約49万トークン＝無料枠TPM上限(25万/分)の約2倍を消費し、降格チェーンで各モデルが同量を食っていた（ダッシュボードで3.5/3/3.1-lite全て≒490K）。対策:
  - 動画の読込を**前半15分に短縮**（endOffset 900s。約16万トークン＝250K以内）。
  - **上限(429/quota/rate)エラーは同モデルで再試行しない**（同じ上限に当たり無駄にトークン消費）→即次モデルへ。過負荷/5xxのみ再試行。
  - 裏の自動要約を**最大2件**に減らし、生成間に3秒待ってTPMを分散。
- **要約完了で一覧の該当行を即更新**: `generateVideoSummary` が成功時に `_patchVideoItemDom` を呼び、クリック生成・裏生成どちらでも**その動画1行だけ**（見出し＝AI見出し／2行目＝動画タイトル）を差し替え。画面全体・他行・スクロールには触れない。

### 19.7 フレームレート低下で長尺解説動画をTPM内でカバー（2026-07-19）
- 解説系（もふもふ不動産・高校生でもわかる米国株 等）は音声主体で長め。15分制限だと不足。
- `videoMetadata.fps: 0.2`（5秒に1コマ）で**映像トークンを激減**させ、音声(ナレーション)は維持。→ 無料枠TPM上限(25万/分)内のまま**前半45分**まで読める（endOffset 2700s）。長尺は前半のみ。映像の細部（スライド）は粗くなるが、投資の要点はナレーションで拾える。

### 19.8 見出し・本文の不具合修正（プロンプト/思考/分割・2026-07-19）
- **`<見出し>`等の目印がそのまま出る不具合**: プロンプトで使った`<見出し>`/`<本文>`をモデルが echo していた。→ プロンプトからその形式マーカーを撤去（要素だけ出力させる）＋`splitHeadline`をラベル行（<見出し>/見出し:/本文 等）と空行を除去して最初の実文を見出しにするよう堅牢化。
- **本文が途中で切れる不具合**: gemini-2.5/3系は思考(thinking)がONで、思考が出力トークンを食い本文が打ち切られていた。→ `generationConfig.thinkingConfig.thinkingBudget:0`（思考無効）＋`maxOutputTokens:1500`。
- **モデルが選択と違う件**: キャッシュ済み要約は生成時のモデルのまま（1動画1回生成）。モデル変更前に裏の自動生成が「自動(3.5先頭)」で作った分が残っていたのが原因。→ 「要約し直す」で現在の設定モデルで再生成される（コードは既に現設定を送信）。

## 20. 決算日（前回/次回）表示（2026-07-20）
保有・登録銘柄の「前回決算日」「次回決算予定日」を取得し、一覧・詳細・カルテに表示する。

### 20.1 取得（`functions/api/earnings.js`）
`GET /api/earnings?symbols=AAPL,7203.T,...` → `{ SYM: {next,nextEstimate,exDiv,prev} }`。symbols は Yahoo 形式（日本株=コード.T / 米国株=ティッカー）。
- **次回決算日 `next`**:
  - **日本株 = Yahoo!ファイナンス日本版の個別ページ（`finance.yahoo.co.jp/quote/コード.T`）の「次回決算発表予定日」をスクレイプ**（`scheduleMessage` ブロックの `YYYY年M月D日`）。本番Cloudflareから到達可能（ファンダ取得で実績のある同一ページ）＝確実に取得できる。`nextEstimate=false`（確定の予定日）。
  - **米国株 = Nasdaq API `api.nasdaq.com/api/analyst/{sym}/earnings-date`**（本番Cloudflareから到達可）。`reportText`「report earnings on MM/DD/YYYY」/ `announcement`「Mon DD, YYYY」から予想決算日を抽出。ダメなら Yahoo米国API(crumb)にフォールバック（必要時のみ crumb 遅延取得）。
  - ※ 当初は日米とも Yahoo米国API(crumb)だったが、**本番Cloudflareからは Yahoo米国APIが弾かれ `next` が全部 null＝全銘柄が推定「ごろ」表示**になった（実測で判明）。→ 日本株=日本版ページ、米国株=Nasdaq に切替えて解消。
- **前回決算日 `prev`/`prev2`（＝実際の発表日・直近2回）**: JP=TDnet(yanoshin) の「**決算短信**」の直近2回 pubdate（訂正・業績修正・配当・月次は除外）。US=**Nasdaq `earnings-surprise` の Date Reported**（実際の発表日・1リクエスト）を優先、ダメなら SEC EDGAR（`10-Q`/`10-K`/`6-K` 各2件）にフォールバック。※EDGARは提出日、Nasdaqは発表日でNasdaqの方が正確。SECは同時アクセス制限で不安定なため副にした。
- サブリクエスト対策: 1リクエスト最大20 symbol。クライアントは8件ずつ問い合わせ（US=最大4サブリクエスト/銘柄）。

### 20.2 保存・取得タイミング
- `store.data.earnings[priceKey] = { prev, next, nextEstimate, exDiv, at }`。sync SCHEMA に `earnings: ['map', byAt]`（取得時刻の新しい方）。
- `api.refreshEarnings()` を価格更新の末尾で実行。銘柄ごとの成功日 `at` で「その日1回だけ」に抑制（高値の highsAt と同方式）。
- **再取得間隔の段階化（2026-07-27）**: 従来は決算が3ヶ月先でも**全銘柄を毎日取り直して**いた（1銘柄あたり JP=2 / US=2〜5 サブリクエスト）。`earnRefetchInterval(sec)` が次回決算までの距離で間隔を決め、`at` からの経過日がそれ未満の銘柄はスキップする。
  - 直近発表（`prev` から7日以内）＝**毎日**（発表直後は次回予定日が確定・更新されやすい）
  - 確定予定日（`confirmedNext`）あり … **14日以内=毎日 / 15〜30日=3日 / 31日以上=7日**
  - **推定のみ**（`estNext`＝前回+決算間隔の憶測）… **28日以内=毎日 / 29日以上=3日**。確定日より毎日の窓を2週間広げるのは推定日が±2週間ズレるため。遠くても7日にしないのは、推定銘柄の再取得の主目的が「予定日」ではなく **`prev`（実際の発表日）の更新確認**で、「M/D発表」ラベルの窓が7日しかなく7日間隔だと発表を取り逃すから。
  - 推定が無効化（間隔判定ミス/不定期＝いつ来るか不明）… **3日**
  - 完全未取得・取得失敗 … 毎日（実際の再試行抑制は既存の `tryAt`＝60分バックオフが担う）
  - 間隔は毎回その時点の状態から計算するため、決算が近づけば自動的に毎日へ戻る。確定予定日が取れた推定銘柄も自動で確定側のルールに移る。

### 20.3 表示ロジック（`earnInfo` / `earnLabel`）
- **決算間隔の推定**: APIは直近2回の決算日 `prev`/`prev2` を返す。`earnCadence()` が `prev2→prev` の月数から **四半期(3)/半期(6)/通期(12)** を判定（既定＝四半期3）。半期決算銘柄にも追随。
- `earnInfo`: `prev`（実績）/ `confirmedNext`（Yahoo確定の予定日＝`next && !nextEstimate`）/ `estNext`（予定日が無ければ **前回+決算間隔** を推定）。
  - **推定の無効化**: 推定日を**1ヶ月以上過ぎても発表が来ない**（＝間隔判定ミス／不定期決算）場合は `estNext=null`＝「わからない」扱い。半期銘柄等の古い推定がソート上位に残り続けるのを防ぐ。
- **銘柄名の横のラベル `earnLabel`**（**一覧の表だけ**・近い/直近のときだけ）:
  - 直近発表: 前回発表から**7日以内** → 「M/D発表」(緑)
  - 予定が近い/過ぎて間もない: 確定予定日の**1週間前〜7日後** → 「M/D予定」(琥珀)
  - 推定が近い/過ぎて間もない: 推定日(前回+決算間隔)の**2週間前〜7日後** → 「M/Dごろ」(灰) ＋ **前回決算日を併記**（`前回M/D`）
  - 「いつまで」を3分岐とも7日後に統一した経緯は §20.3.1（2026-07-29）
  - ※ 以前は推定窓が広すぎ(±45日)、7月なのに9月の推定でラベルが出ていた不具合を修正（2週間前〜当日に限定）。
- **詳細ドロワー上部・カルテ上部＝株探風の日付テキスト `earnTopHtml`**（ラベル/ピルではなくプレーンな日付。「決算 前回 2026/5/8 ／ 次回 2026/8/4（予定）」。ドロワーは格付けの右に右寄せ、カルテは「取引を記録」ボタンの左）。**上部に出すのは決算が近い or 直近発表のときだけ**（`earnLabel` が非nullのとき）＝それ以外は下の決算情報セクションで確認。
- **決算情報セクション**（ドロワーのファンダ／カルテのファンダに「前回決算 / 次回決算」行）: ここは**推定を出さない**。前回=実績日、次回=確定予定日のみ、不明は「-」。
- **列**: `earnPrev`(前回決算) / `earnNext`(次回決算) を選択可能な列として追加（MASTER_COLS/COL_RENDERERS/**sortValue**/colDefaultWidth）。既定表示には入れない（列設定で任意に出す）。
  - `earnNext` 列は**予定日が無ければ推定（前回+決算間隔）も含めた実効日 `earnEffNext`** を「YYYY/M/D 予定|ごろ (あとN日)」で表示し、**`sortValue` で実効日の近い順にソート可能**（未取得・推定無効化は `9999-99-99` で末尾）。

### 20.3.1 決算日の空白期間（2026-07-29 すみぽん決定）
**症状**: 決算予定日を過ぎるとラベルが何も出なくなり、詳細でも次回決算が `-`・前回決算は前四半期のまま。

**原因（実測で確認）**: ソース側の反映が発表に間に合わない。`/api/earnings` を叩くと、前日に発表した銘柄
（例 V=2026-07-28発表）は `next`＝過ぎた日付のまま・`prev`＝2026-04-28（前四半期）で返る。
US は Nasdaq の Date Reported（earnings-surprise）が発表から**1〜2日遅れ**、JP は Yahoo が
**発表と同時に予定日を消す**。この隙間で「予定日=過去orなし / 前回=古い」が同時に起きる。
（20260727 の再取得の段階化が原因ではない。予定日が近い/過ぎた銘柄は段階化後も毎日取得。）
そのうえで **ラベルの3分岐が全部外れて空白**になっていた: ①発表=前回決算日基準（古いので出ない）
②予定=予定日基準（消えたので出ない）③推定=「推定日の当日まで」で切れる。

**ラベルの表示期間（`earnLabel`）**: 「いつから」＝決算をまたぐかの判断に使う期間、
「いつまで」＝株価が動いた理由として決算を疑える期間。**いつまでは3分岐とも「7日後まで」で統一**する。

| 優先 | 種類 | 表示 | 期間 | 赤強調 |
| --- | --- | --- | --- | --- |
| 1 | 発表済み `earn-done` | `7/27発表` | 前回決算日の当日〜**7日後** | 当日・前営業日 |
| 2 | 予定 `earn-soon` | `7/27予定` | 予定日の**7日前〜7日後** | 前営業日・当日・翌営業日 |
| 3 | 推定 `earn-est` | `7/27ごろ` | 推定日の**14日前〜7日後**（サブに前回決算日） | なし（不確実なので） |

**方針として採らなかったもの**: 過ぎた予定日を「発表済み（見込み）」として前回決算に繰り上げる案は、
**取得できていない前回決算を推測で埋める**ことになるため却下（2026-07-29）。推定日を過ぎたら次の期へ
繰り越す案も、取得できていないのに次の予定日を出すことになるため却下。**前回決算日は取得できた値のみ**。

**列「次回決算」・上部表示（`earnEffNext`）はラベルと同じ日付・同じ区分にする**（2026-07-29 すみぽん指示）:
予定日を取得できていれば「予定」、無ければ 前回+サイクル の「ごろ」。予定日を過ぎても
**発表日をまだ取得できていない間（7日以内）はその予定日を「予定」で出す**（ラベルが `7/27予定` の時に
列が `7/27ごろ` になるズレを無くす）。発表日を取得できたら（prev ≧ 予定日）その予定日は過去なので推定「ごろ」へ。

| 状態 | ラベル | 前回決算欄 | 次回決算列 |
| --- | --- | --- | --- |
| 予定日あり(7/27)・前回未取得 | `7/27予定` | 2026/4/27 | `2026/7/27 予定` |
| 予定日が消えた・前回未取得 | `7/27ごろ` | 2026/4/27 | `2026/7/27 ごろ` |
| 前回7/27取得・次の予定日なし | `7/27発表` | 2026/7/27 | `2026/10/27 ごろ` |
| 前回7/27取得・次の予定日あり | `7/27発表` | 2026/7/27 | `2026/10/27 予定` |
| 予定日から8日経過・前回未取得 | なし | 2026/4/21 | `2026/7/21 ごろ`（31日で `-`） |

**あわせて入れた保護**:
- `earnInfo` の `confirmedNext`（＝「次回」として出す予定日）は**未来（当日含む）のものだけ**。過ぎた予定日は
  次回ではないので外し、ラベル用に生の値 `schedule` として返す（ラベル②が過ぎて7日まで使う）。
- `refreshEarnings` の保存を**マージ**に変更: `next` は新しい値が無ければ既存を残す（ソースが消しても
  ラベル②の根拠が残る）。`prev`/`prev2` は**新しい prev が既存より新しい時だけ組で入れ替える**
  （部分取得で古い値に巻き戻さない・null で消さない）。
- 列「次回決算」の推定は従来どおり**推定日から31日で無効化**（ラベルより長く残す。すみぽん判断）。

### 20.4 価格更新の進捗表示（2026-07-20 改善）
初回/日次の価格更新は重く（高値5年日足・銘柄情報・決算日・ランキング）、進捗が「1/1」等で止まって見えフリーズと紛らわしかった。`busyMsg()`（オーバーレイ表示中のみ差し替え）で**段階と件数を遷移表示**する:
「株価（・5年高値）を取得中… n/m件」（バッチ完了ごとに加算）→「5年高値を取得中… n/m件」→「銘柄情報を取得中… n/m件」→「ランキング順位を取得中…」。
※2026-08-31 以降はオーバーレイに出るのは「株価を取得中… n/m件」のみ。後続の重い段階は 20.6 のバックグラウンド進捗バーに移行。

### 20.5 決算日取得のバックグラウンド化（2026-08-27 改善）
決算日取得は件数が多いと数十秒かかり、その間 busy オーバーレイが操作をブロックしていた。取得タイミング・抑制ロジック（1日1回 / tryAt 60分バックオフ / earnRefetchInterval / earnSkipNow）は従来どおりのまま、**実行だけをバックグラウンドに変更**した。

- `refreshAll` は `refreshEarnings` を **await しない**（`refreshEarningsBg` を fire-and-forget で起動）。busy オーバーレイは決算日を待たずに閉じ、ユーザーは操作を継続できる。
- 進捗は busy オーバーレイではなく、**トップバー下端に重ねた3pxの進捗ライン＋右端下の小さな件数ラベル**（`#earn-progress`、`earnProgress(done,total)` / `earnProgressHide()`）に「決算日を取得中… n/m件」で表示。`position:absolute` でトップバーに重ねるため**表示/非表示でレイアウトが動かず**（2026-08-27 すみぽん要望）、`pointer-events:none` で操作も一切ブロックしない。
- `refreshEarningsBg` は多重起動を `_earnBgRunning` フラグで抑止。完了時、取得できた銘柄が1件以上あれば `preserveTableScroll(render)` で一覧に反映（**インライン編集中は編集内容を壊すため再描画しない**）。取得失敗は無視し、次回の株価更新で再試行。

### 20.6 株価以外の重い更新を全部バックグラウンド化（2026-08-31 すみぽん指示）
価格更新の前面（busy オーバーレイ）で待たせるのは**株価取得のみ**にし、時間のかかる更新はすべて 20.5 の決算日と同方式のバックグラウンド＋トップバー下の進捗バーに移した。従来は初回/日次（`withHighs=true`）に5年日足込みの重い取得を前面で行い、件数表示が進まず止まって見えていた。

- `refreshAll` の前面処理: 株価（BATCH=20・highs 無し）＋為替/指数＋前日終値＋米株時間外のみ。`withHighs` オプションは廃止（引数は無視）。
- バックグラウンド（`api.bgTask` の**直列キュー**で1つずつ実行。並行させない＝サブリクエスト上限と進捗バーの取り合い回避）:
  1. **5年/52週高値** `refreshHighsBg` … 銘柄単位の成功日 `highsAt !== today()` で対象選別（highsFail バックオフは従来どおり）。10件ずつ `refreshPrice`（highs=1）。完了で `lastHighsDate` を更新。
  2. **銘柄情報**（名前未取得の銘柄のみ）
  3. **決算日** `refreshEarningsBg`（従来どおり）
  4. **ランキング順位バッジ** `loadRankBadges`
- 進捗バーは汎用化: `bgProgress(label, done, total)` / `bgProgressHide()`（`earnProgress` は決算日ラベルの薄いラッパーとして残す）。件数は**バッチ完了後に加算**（取得前に進めると最後のバッチで止まって見える）。
- 各タスク完了時はインライン編集中でなければ `preserveTableScroll(render)` で反映。

### 20.7 価格取得が全滅した時は更新時刻を進めない＋ログイン成功で自動再取得（2026-08-31 バグ修正）
朝はGoogleトークンが失効しており（約1時間で失効）、起動時の自動更新（`dailyStartup`→`refreshAll`）がログイン確定前に走ると、価格API（api-guardでログイン必須）が全件401で空振りする。従来は0件でも `lastPriceUpdate` を現在時刻にしていたため「更新時刻は今なのに株価は昨日のまま」に見えた。

- `refreshAll`: 1件も価格を反映できず（`okCount===0`）取得対象があった場合は **`lastPriceUpdate` を進めず throw**（手動更新なら withBusy が「失敗しました…」表示）。`api._priceFetchFailed` フラグに記録。取得対象0件（閉場中で全銘柄スキップ）は正常＝時刻を進める。
- `dailyStartup`: 価格全滅の日は `lastInfoDate`（本日実行済み）を立てない＝次の機会に再挑戦。
- `gsync._onToken`（手動ログイン成功）: `_priceFetchFailed` が立っていれば `refreshAll` を自動で再実行＝朝イチの「ログインしたのに株価が昨日のまま」を自動回復。

## 21.4 会社概要（株探）の取得と表示（2026-07-29 追加）
銘柄カルテ・詳細ドロワーに、株探の「基本情報 → 会社情報 → 概要」を表示する。

- **API**: `functions/api/company.js` … `GET /api/company?symbols=7203.T,AAPL` → `{SYM:{summary}}`。
  JP=`kabutan.jp/stock/?code=XXXX` / US=`us.kabutan.jp/stocks/TICKER` を取得し、`概要</th>` 直後の `<td>` を
  タグ除去して返す（実測で日米とも同じ構造・400字で切る）。1銘柄=1サブリクエスト、クライアントは8件ずつ。
- **保存**: `store.data.meta[priceKey].summary` ＋ `summaryAt`（銘柄マスタ＝Google同期対象。meta は updatedAt の新しい方が勝つ）。
- **取得タイミング**（すみぽん確認 2026-07-29）:
  - 通常（日次更新）… **未取得の銘柄だけ**取りに行く。既に持っていれば0リクエスト
  - 「銘柄情報を更新（名前・セクター・PER等）」＝**洗い替え時に全銘柄を取り直す**（`refreshCompany(secs,{force:true})`）
  - 取れなかった銘柄は既存値を消さない／内容が同じなら `updatedAt` を進めない（同期の無駄な競合を避ける）
- **表示**: カルテ＝ファンダボックスの最終行に全幅（`.kt-summary`。**3行で省略**し全文は `title` でホバー表示。2026-07-31）／ドロワー＝ファンダの「概要」行。

## 21.7 目標指標からの逆算株価（参考表示・2026-08-01 追加）
「この銘柄はPER○倍まで下がったら買いたい」を数字で見るための**参考値**。**買い増し判定には一切使わない**
（判定に組み込むA案は、EPS・配当が決算で動くため見送り。2026-08-01 すみぽん決定）。

- **銘柄の項目**: `securities[].targetPer` / `targetPbr` / `targetYield`（%）。未入力は null＝その行・列は「—」。
- **算出**（`calc.targetPerPrice` / `targetPbrPrice` / `targetYieldPrice`）:
  - 目標PER … `EPS × 目標PER`
  - 目標PBR … `現在値 ÷ 現在PBR × 目標PBR`（BPS＝1株純資産は取得していないので現在値とPBRから逆算）
  - 目標利回り … `1株配当 ÷ (目標利回り ÷ 100)`。1株配当は `calc.dividendPerShare`
- **端数処理は次回購入（買い増しライン）と共通**（2026-08-01 すみぽん指示）。`floorBuyPrice(v, market)` に集約し、
  `calc.evaluate` のトリガー丸めと目標株価の両方から呼ぶ＝米株は1ドル単位（10ドル未満は0.1ドル）・日本株は円未満切捨て。
  表示書式も買い増しラインに合わせる（カルテ/ドロワー＝`m()`、表の列＝`fmtAmt`）。
- **精度の注意**: 米国株は1株配当の実額が取れる。**日本株は1株配当が取得できず**（本番実測: 8銘柄すべて null）、
  配当利回りから `利回り × 現在値` で逆算した推定値になる＝式を展開すると `現在値 × 現在利回り ÷ 目標利回り`。
  EPS・配当・PBR は決算/増配で動くので、算出株価も自動で動く（固定値ではない）。
- **本番のデータ充足率**（2026-08-01 実測・日米8銘柄ずつ）: PBR 8/8・8/8 ／ EPS 7/8・8/8 ／ 配当 日=利回り7/8・米=実額7/8（1つは無配）。
- **配線**: 銘柄編集フォーム＋保存patch ／ 表の列は**算出株価の3列のみ**（`targetPerPrice`/`targetPbrPrice`/`targetYieldPrice`。
  `MASTER_COLS`・`COL_RENDERERS`・`DEFAULT_VISIBLE`(US/JP)・`getSortVal`・`colDefaultWidth`・`CF_MONEY_KEYS`・条件付き書式の値取得）／
  取込は**目標値3つ**（`GI_FIELDS`・`GI_SEC_FIELDS`・`GI_GROUPS`・`GI_AUTOMAP`・`giParseValue`／`GENERIC_MAP`・`GENERIC_HEADER`末尾・`parseGeneric`・`genericFieldValue`）／
  一括変更（`SM_BULK_FIELDS`・`bulkValueHtml`・`bulkConvert`。空欄でクリア）／ カルテの**買い増し判定ボックス**と詳細ドロワーの判定に「目標値 / 株価」を各1行。
  **列に目標値そのものを出さない／取込に算出株価を通さない**のは、前者は入力値でフォーム・カルテで足り、後者は派生値で往復させる意味がないため（すみぽん決定）。
- **分割調整は対象外**（`applySplit`）。PER・PBR・利回りは分割で不変（価格もEPS/配当も同率で動く）。
- **Google同期**: `securities` は records なのでフィールド追加のみ、SCHEMA 変更不要。

## 21.6 銘柄カルテの表示ルール（2026-07-31 整理）
カルテは「1画面完結」が前提（CLAUDE.md ルール6）。実チャート描画後でも `main.content` がはみ出さないこと。

- **前回購入は「買い増し判定」ボックス**の基準値の直下に置く（保有状況ではなく判定の基準として読む値のため）。
- **保有ボックス**: 合計の数量・平均取得単価は口座別行と同じ `数量 @ 単価` 書式。**口座が1つなら合計行は出さない**（口座別行と同内容になるため）。
- **0株の口座は表示しない**（カルテ・詳細ドロワーとも `quantity > 1e-9` のみ）。ただし**保有の編集フォーム**（0株ロットを編集・削除するため）と**汎用エクスポート**（取込↔出力の往復で行を失わないため）は0株も対象のまま。
- **余白**: `.kt` に負マージンを入れて `main.content` の上下 padding を打ち消す。上端の空きは検索欄の下の余白（`--sp-2`＝6px）と揃える。検索欄はラベルを持たず placeholder のみ、「表示」ボタンは入力欄のすぐ右。
- **フォーム共通（`form .row`）**: 左右の列は `.field` を縦フレックスにしてラベル側を伸ばし、入力欄を下端で揃える。`select` と `input[type=date]` は Chrome が `line-height` を無視して `input` より2px高くなるため `height:40px` を明示（左右のガタつき防止）。

### 21.6.1 カルテ上部の保有サマリ（2026-08-04 追加）
株価・前日比の右に **取得額 / 評価額 / 損益率** を出す。**原通貨のみ**（米国株＝ドル、日本株＝円）。
円換算の併記は保有ボックス（米国株は「ドル / 円」の2列）に任せ、ヘッダーでは通貨を混ぜない（`.kt-pos` / `posCell`）。

## 21.8 全売却（2026-08-05 改訂）
全売却は **証券口座（証券会社×口座）単位**で行える。実体は `recordSellAll(secId, hids)`＝対象ロットごとに
現在値（未取得なら平均取得単価）で「売り」取引を記録して数量を0にする。`hids` 省略時は全口座。

- **確認は専用モーダル**（`openSellAllModal`）。売却内容（証券会社/口座・数量・売値・概算売却額と選択中合計）を表で見せ、
  **チェックボックスで口座を選べる**。既定は全口座チェック済み（1口座を指定して開いた場合はその口座のみ）。
- **入口3つ**: 保有の編集フォームの行ごと「全売却」（その口座のみ選択状態で開く）／同フォーム下部の「全売却（口座を選択）」／
  **銘柄詳細ドロワーのフッター「全売却」**（保有がある時だけ表示）。
- 一覧の「選択を全売却」（`bulkSellAll`）は従来どおり銘柄単位（複数銘柄・全口座）で、確認は `confirm`。

## 21.9 取引履歴・ランキング登録・画面の並び（2026-08-05 追加）
- **取引履歴は `txnHistoryHtml(secId)` に共通化**（編集✎・削除×つき。カルテと同じ `.kt-txn-row` 行UI）。
  **取引記録フォーム（`openTxnForm`。新規記録時のみ）**と**銘柄詳細ドロワー**の「購入・取引履歴」で共用する。
  詳細から「取引」を開いた先に履歴が無く、過去の取引を確認・修正できなかったため（2026-08-05 すみぽん指摘）。
  取引フォームから✎編集した場合は、更新後にその銘柄の取引フォーム（履歴つき）へ戻る。
- **マーケットのランキングからの登録は注意銘柄(watch)にしない**（`addRankingWatch`。ボタンは「＋登録」）。
  注意フラグは自分で警戒する銘柄に付けるもので、ランキングからの登録＝単なる銘柄追加のため（2026-08-05 すみぽん指示）。
- **マーケットの「更新」は表示中の市場の全ランキングを取り直す**（2026-09-30 すみぽん指示・v20260930-1731）。
  `loadRanking(true)`（マーケットの「更新」ボタン／マーケット表示中のトップバー「価格更新」）＝`mktAllTargets(market)` の全件
  （**米国株=種類4本／日本株=市場区分4×種類4=16本**。もう片方の市場は触らない）。表示中→同じ市場区分→残りの順に取得し、
  ボタンに「取得中… n/16」と進捗を出す。同じ銘柄が複数ランキングに出るため、5年高値（`mktFetchHighs` の memo）と
  米株の日本語名は**1銘柄1回だけ取得して使い回す**（実測: 米国4本≈15秒・日本16本≈25秒）。
  1本取得できなかった時は**前回の内容を残し**（空で上書きしない）、終了時に本数をトーストで知らせる。
  タブを開いた時の自動取得（`loadRanking(false)`）は従来どおり表示中の1本だけ・キャッシュがあれば取得しない。
- **左メニューの画面（タブ）の並びをマスタで変更可**（マスタ・設定 →「画面（タブ）の並び順」＝`openNavOrderMaster`）。
  保存は `store.data.settings.navOrder = { グループ名: [viewId,…] }`（**Google同期対象**。`settings._updatedAt` を更新）。
  `navOrderedGroups()` が `NAV_GROUPS` に適用し、`renderNav` が使う。**未知IDは無視・未登録IDは末尾**に残すので、
  画面を追加しても設定は壊れない。並べ替えはグループ内のみ（▲▼）。「既定に戻す」で `navOrder` を削除。
  **注意**: 起動時の `renderNav()` は `store.load()` より前に走る（`store.data` がまだ null）。`navOrderedGroups()` は必ず
  `store.data &&` でガードすること（ガード漏れで起動が中断し画面が真っ白になった。v20260805-2321 → 2349 で修正）。
- **詳細ドロワーのフッターは折り返す**（`.drawer-foot { flex-wrap: wrap }`）。ボタンが5個で右端が見切れていたため。
  あわせて「ニュース・開示」ボタンの表記を「ニュース」に短縮。

## 21.5 取引の既定 証券会社（2026-07-29 追加）
取引記録フォーム（`openTxnForm`）の証券会社の初期値は「実際の保有（数量が多いロット優先）→ 直近の買い」の順で決まるが、
**未保有かつ取引履歴が無い銘柄**は情報が無く `BROKERS[0]`（SBI）固定だった。市場ごとの既定をマスタで持つ。
- 保存: `store.data.settings.defaultBroker = { JP, US }`（**Googleドライブ同期の対象**。sync SCHEMA は `settings:['singleTs']` なので追加登録不要。保存時に `settings._updatedAt` を更新）
- 既定値: `DEFAULT_NEW_BROKER = { JP:'楽天', US:'Webull' }`（未設定時・BROKERS に無い値のときのフォールバック）
- UI: マスタ・設定 →「取引の既定 証券会社（未保有の銘柄）」（`openDefaultBrokerMaster`）
- 判定は**現時点の保有株数**で行う（2026-07-29 すみぽん指示）: 株数>0の口座があればその証券会社（数量が多いロット優先）、**株数が0なら常にこの既定**。過去の取引履歴・数量0の保有レコードは見ない（全部売った銘柄を買い直す時は新しく買う先が既定になる）。
- 口座種別の既定は従来どおり（保有ロット→数量0のレコード→ACCOUNTS[0]）
- 銘柄追加フォームの「初期保有」・保有フォームの「保有を追加」は従来どおり BROKERS の先頭（今回の対象外）

## 21. 資産に占める割合（比率列）（2026-07-28 追加）

保有1銘柄が資産全体のどれくらいを占めるかを、**評価額比率 / 取得額比率**の2指標で表示する。比較はすべて**円換算**で行う（米株は為替、為替未取得時は「マスタ・設定 → ドル円換算レート」で代替。分母から欠落させないため）。

### 21.1 分母の選択（4種）
`store.data.settings.ratioDenom` に保存（**Google同期対象**。sync SCHEMA は `settings: ['singleTs']` のため追加登録は不要。変更時は `settings._updatedAt` を更新する）。

| 値 | 表示名 | 分母 |
|---|---|---|
| `both`（既定） | 日米合計 | 登録済み全銘柄（US+JP）の合計 |
| `shown` | 表示中の合計 | 検索・列フィルタ適用後にその表に出ている行の合計 |
| `market` | 市場別（日/米） | **行が属する市場**の合計（日本株の行→日本株合計・米国株の行→米国株合計） |
| `manual` | 手入力額 | 手入力の金額。`ratioManualAmount` ＋ `ratioManualCcy`（`JPY`/`USD`。USDは共通レートで円換算） |

### 21.2 実装
- 描画直前に `ratioCtx = buildRatioCtx(表示中の銘柄)` をセットし、`COL_RENDERERS.ratioValue/ratioCost` がそこから分母を引く（`_render()` の先頭で日米合計を既定セット→表を持つ画面が上書き）。`shown` の母数は**ソート前・フィルタ後**の集合で確定させる（比率ソートも同じ母数で行うため）。
- 列: `ratioValue`（評価額比率）/ `ratioCost`（取得額比率）。MASTER_COLS・COL_RENDERERS・`sortValue`・`colDefaultWidth`・`cfCellValue`／`CF_NUMERIC_KEYS`（背景色ルール可）に配線。既定表示＝保有銘柄(US/JP)・買い増しサイン。**自動算出の派生値なので取込（GI/汎用往復）・一括変更・転記の配線はしない**（手入力する項目ではないため）。
- 分母の切替UIは保有銘柄一覧・買い増しサインのツールバー（`ratioToolbarHtml()`）。分析タブは列設定で出せるが切替UIは持たず、設定値に従う。
- 詳細ドロワーには「資産に占める割合」行（`評価額% / 取得額%（分母: ラベル）`）を表示。分母ラベルを併記して誤読を防ぐ。
- **銘柄カルテは評価額ベース・分母＝日米合計に固定**（`karteRatioHtml`。ツールバーの分母設定に依存しない）。取得額比率は分母（全銘柄の取得額合計）と分子の時点がそろわず「資産に占める割合」として解釈しづらいため出さない（2026-07-29 すみぽん指示）。
- 表示は小数第2位まで（例 12.34%）。セルは％テキストの背後に構成比バー（`.ratio-td .ratio-bar`）を敷く。tooltip に「分子 ÷ 分母（円）」を出す。

---

## 22. マクロ指標タブ（FRED・2026-08-13 追加）

インフレ・金利・SLOOS（FRBが全米の銀行の融資担当者に行う調査）・景気雇用・信用の指標を、
カード＋グラフ＋表で一覧する。**値・変化・過去比の事実表示に徹し、売買の推奨は出さない。**

### 22.1 データ源と取得（`functions/api/macro.js`）
- 出典は **FRED®（セントルイス連邦準備銀行）**。返却に `Source: FRED®, Federal Reserve Bank of St. Louis` を含め、画面下部にも出典を表示する（FRED の利用条件）。
- 経路は2本立て。`GET /api/macro?ids=A,B,C&start=YYYY-MM-DD` で最大30系列。
  1. `FRED_API_KEY`（Cloudflare Pages の環境変数）があれば公式API `api.stlouisfed.org/fred/series/observations`
  2. 未設定なら **`fredgraph.csv`（キー不要の公開CSV）へ自動フォールバック**。公式API側が失敗した時も CSV で1回リトライする
  → キー発行前でも動き、キーを入れると自動で公式API経路になる（コード変更不要）
- エッジキャッシュ 6時間（`cf.cacheTtl`）。FRED の更新は日次〜四半期なので十分。
- 系列IDは外部URLにそのまま乗るため `^[A-Z0-9]{2,32}$` で厳格に検証する。
- **返す観測値は間引き済み**（`THIN_MAX=320` 点／直近 `THIN_RECENT=200` 点は生のまま・それ以前を等間隔サンプリング）。
  日次系列を15年ぶん生で返すと `store.data.macro`（＝Google同期対象）が肥大するため。25系列で約105KB に収まる。
- 頻度（日次/週次/月次/四半期）は日付間隔の中央値から推定し、表示ラベルにのみ使う（判定には使わない）。

### 22.2 系列と表示変換（`MACRO_SERIES` / `MACRO_GROUPS`）
- 25系列。すべて fredgraph で実在と直近値を確認済み（2026-08-13）。
- `tf` で表示変換する: `raw` / `yoy`（約1年前の観測に対する変化率%。日付でいちばん近い過去の点を探し許容60日）/ `diff`（前期差）。
  CPI・PCE・鉱工業生産・小売売上は指数のままでは読めないので `yoy`、非農業雇用は `diff`（前月差）にする。
- `good`（`up`/`down`）＝その方向に動くと景気・金融環境にとって追い風、という向き。前回比・1年差の**色分けにのみ**使う（良し悪しの断定はしない）。
- グループ（画面のセグメント）は インフレ / 金利 / 融資動向(SLOOS) / 景気・雇用 / 信用・リスク の5つ。
  1カード＝1グラフで、`ids` が複数なら同じグラフに重ねる。**重ねるのは単位が揃う組み合わせだけ**（例: FF金利・2年債・10年債）。
- SLOOS はプラス＝「貸出基準を厳格化した」と答えた銀行が多い（純％）。0をまたぐかが意味を持つのでゼロ線を濃く引く。
- 廃番に注意: `DRTSPM`（住宅ローン基準）は2014年で系列終了のため不採用。住宅ローンは `SUBLPDHMSGNQ`（GSE適格）を使う。

### 22.3 保存と同期
- 取得結果は `store.data.macro`（系列ID→`{obs, freq, at}`）。**`sync-merge.js` の SCHEMA に `macro: ['map', byAt]` を登録済み**（系列ごとに取得時刻 `at` の新しい方。ルール7-2のキー単位マージ）。
- 表示状態（グループ・カード・期間）は `settings.macroGroup` / `macroCard` / `macroPeriod`。`settings` は `keyedTs` なのでキー単位で混ざる（ルール7）。
- 取得は「更新」ボタン＋**セッション中1回だけの自動取得**（`_macroTried`）。
  ★`_macroTried` が無いと「取得失敗→再描画→また自動取得」の**無限リトライ**になる（実装中に実際に発生）。

### 22.4 収まり（ルール6）
グラフ高さは **「暫定260pxで描く→実レイアウトを測って描き直す」を最大3回** で決める（`renderMacroChart` / `macroChartFitH`）。
一発計算にできない理由と、必ず引くもの:
- 初回描画では表（`.table-wrap`）がまだ高さ0で測れることがあり、一発計算だと必ず大きすぎる値になる（実測 338px vs 正解 182px）。
- **`main.content` 自身の下パディング（実測53px）を引く**。忘れると毎回その分ページがスクロールする。
- **`.section` の `margin-bottom`（20px）を足す**。`getBoundingClientRect` には含まれないが `scrollHeight` には効くため、落とすと約16px はみ出したままになる。
- 検証は必ず `main.content.scrollHeight - clientHeight` で行う（`document` 基準は body が `overflow:hidden` のため常に0で誤判定）。全5グループ×5期間＝25通りで はみ出し0 を確認済み。

### 22.5 ローカル開発時の制約
**ローカル wrangler（workerd）から `stlouisfed.org` へ到達できない**（接続がタイムアウトする。ホストの curl では0.2秒で200が返るので FRED 側の問題ではない）。
既知の「ローカルでは Yahoo quoteSummary がブロックされる」と同種のローカル限定制約。
そのためローカルでのUI確認は、ホスト側で取得したCSVを `/api/macro` と同じ形に整形して `store.data.macro` に流し込んで行う。

### 22.6 変化の色は「符号」ではなく「指標ごとの向き」（2026-08-13 すみぽん指摘への対応）
前回比・1年差の色は `macroDeltaCls` が系列の `good`（up/down）に沿って付ける。株価の前日比（+緑/−赤）とは違い、
**同じマイナスでも指標によって緑と赤に分かれる**（CPI −0.2＝インフレ鈍化で緑 / 非農業雇用 −87＝雇用減速で赤）。

すみぽんから「符号が同じなのに色が違うのが気になる」と指摘があり、**色のルールは変えず、反転する理由を画面で読めるように**した:
- `macroGoodMark(id)` … 指標名の横に `↓良`（下がるほど追い風）/ `↑良`（上がるほど追い風）のチップを出す。カードと表の両方。
- `macroDeltaTitle(d, id)` … 変化の数値の tooltip に「この変化は追い風/向かい風の向き」と言葉でも出す。
- 表の下に凡例1行（`色: 緑＝望ましい向きに動いた／赤＝逆向き（↓良…・↑良…）。符号は増減そのもの。`）。
  ★凡例は**1行に収める**こと。4行の説明文にしたら「景気・雇用」グループで103pxはみ出した（グラフが最小180pxで吸収できないため）。

**符号そのままの色（+緑/−赤）にしなかった理由**: 失業率 +0.3 や VIX +2.0 が緑になり誤読を招くため。
マクロ指標は「上がった＝良い」が指標ごとに逆転する。

### 22.6-b 指数の PER（PER × 株価グラフ・PER別株価表・2026-11-06 すみぽん依頼）
「日経平均の PER と株価をグラフに」「NASDAQ・S&P500 も」「取得元はどこでもよいが**加重平均の PER を算出**」
「今の EPS から逆算して **PER ごとの株価を表に**」「**手動でない方法**で」への対応。グループ **`PER`** を追加し、
1カード＝「左軸＝PER（実線）／右軸＝株価（破線）」の2軸グラフ＋「PER別株価」表にした（既存の `right` 指定をそのまま使う）。

| 系列ID | 内容 | 取得・算出 | 頻度 | 履歴 |
|---|---|---|---|---|
| `NK_PER` | 日経平均 予想PER（**加重平均・日経公表値**） | `/api/per?src=nikkei` … nikkei225jp.com の日次データ `daily2.json`（日経公表の加重平均PER=列12・指数ベース=列25 を2009年から収録。2026-11-05 の 15.80/19.07 が公表値と一致）。ダメなら日経ページ→**自前算出 `/api/nkper`**（下記）の順に落ちる | 日次 | **2009年〜**（3年分の日次を残す `thin:[920,800]`） |
| `NK_PER_IDX` | 日経平均 予想PER（指数ベース・日経公表値） | `/api/per?src=nikkeiidx`（同じファイルの列25） | 日次 | 2009年〜 |
| `SPX_PER` | S&P500 実績PER（時価総額加重） | `/api/per?src=sp500` … multpl.com の月次表（Shiller データ）。1970年以降に絞って間引き320点 | 月次 | 1970年〜 |
| `NDX_PER` | NASDAQ100 実績PER | `/api/per?src=ndx` … Yahoo quoteSummary の **QQQ**（連動ETF）`trailingPE`。本番でブロックされたら finance.yahoo.com の QQQ ページ本文「PE Ratio (TTM)」を読む。当日1点 | 日次 | 取得を始めた日から毎日積み上げ |

#### 日経平均 PER の履歴（2026-11-06「過去のデータがないと比較できない」への対応）
最初は自前算出（下記）で当日1点ずつ積み上げる設計だったが、過去3年のPERレンジが要るので **nikkei225jp.com の日次データ**を主経路にした。
`https://nikkei225jp.com/_data/_nfsDATA/data_DAY/daily2.json` が `var DAILY = [[unixMs, 日経平均, …, 列12=加重平均PER, 列13=PBR, …, 列25=指数ベースPER, …], …];`
（列番号は同サイトの描画JS `DAILY[i][(a==1)?12:25]` から確認）。ts は「その営業日の 0:00 JST」なので +9h して JST 暦日にする。休場日は `""`。
約790KB・4,200行あるのでサーバーで `thin(obs, 920, 800)`（直近800営業日≒3.3年は生のまま、それ以前を120点に間引き）。
クライアントの `macroPerMerge` も系列定義 `thin:[920,800]` で同じ上限にする（既定の320点だと3年レンジの最低・最高を取りこぼす）。
加重平均と指数ベースの両方を同じグラフ（左軸）に重ね、右軸に株価。カードの数値と PER別株価表は加重平均（`ids[0]`）。

#### 日経平均 PER の自前算出（予備。`functions/api/nkper.js`＋`macroCalcNikkeiPer`）
公表値の取得（nikkei225jp → 日経ページ）がどちらも失敗した時だけ、`calcFallback:true` の系列でこの算出に落ちる（当日1点）。
状態行に「自動取得に失敗（自前算出で代用中）」と出る。
- 日経公表の PER ページ（`indexes.nikkei.co.jp/nkave/archives/data?list=per`）は **Cloudflare のボット認証（JS チャレンジ）**が掛かり、
  サーバー（curl・Workers）からは `cf-mitigated: challenge` の 403 で取れない（2026-11-06 実測。UA偽装などの回避はしない）。
  同サイトの**静的ファイル**（`/nkave/archives/file/nikkei_stock_average_weight_jp.csv`＝構成銘柄一覧とウエート、`.../historical/*.csv`）は認証なしで取れる。
- **日経は PER を2種類公表している**（2026-11-05: 加重平均 15.80倍／指数ベース 19.07倍）。
  - 加重平均 ＝ 構成銘柄の**時価総額合計 ÷ 純利益合計**（すみぽんが言う「加重平均のPER」はこれ）
  - 指数ベース ＝ 日経平均株価 ÷ 指数ベースEPS（株価換算係数で合算した1株利益。公表の「予想EPS 2,676円」等はこちら）
- ツールが算出するのは**加重平均**: **PER = Σ時価総額_i ／ Σ(EPS_i × 発行済株式数_i)**。
  時価総額・発行済株式数・EPS(会社予想) は Yahoo!ファイナンス日本版の銘柄ページ「参考指標」（info.js の `jpRefMetric` と同じ規則。UA無しだと 500）。
  **EPS が未公表（`---`）の銘柄は 実績EPS ≒ ROE(実績)×BPS(実績)/100 で代用**（サーバー側 `epsSrc:'actual'`）。
  2026-11-05 時点で 225銘柄中19銘柄が未公表（三菱UFJ・ソフトバンクG・キーエンス・キオクシア・中外製薬・HOYA…＝時価総額の15%）。
  **実測: ツール 15.96倍 vs 日経公表 15.80倍（差1%）**。未公表銘柄を除外して按分すると 16.96（差7%）になるので代用は必須。
- 指数ベースは再現しない: 指数ウエート×益回りで計算すると 20.97（除外按分）／16.31（実績代用）で公表 19.07 と大きくずれる。
  株価換算係数の大きいソフトバンクG（指数ウエート5.7%・会社予想なし）の EPS を日経予想で補っているためで、日経予想は入手できない。
  最初の実装（v20261106-0830）はこの指数ベース方式で 20.97 を出し、すみぽんから「だいぶ違う」と指摘を受けて加重平均へ切り替えた。
- 赤字（EPS<0）は純利益マイナスのまま合算。時価総額カバー率（取れた銘柄÷全銘柄）が7割未満なら失敗扱い。
- `/api/per`・`/api/nkper` は鍵つきAPI（`guardApi`）。**app.js の `GUARDED_APIS` に登録しないと Authorization が付かず「ログインが必要です」で失敗する**（v20261106-0920 で付け忘れ、本番で発生→1005 で修正）。鍵つきAPIを増やしたら必ずここに足す。
- 225銘柄を1回の Function で取ると Cloudflare のサブリクエスト上限（無料50）を超えるため、**クライアントが 25銘柄ずつ（9回・3並列）呼んで手元で合算**する（`/api/price` の40銘柄分割と同じ）。
  ウエートCSV は Shift_JIS だが必要な列（日付・コード・ウエート）は ASCII なので latin1 で読んで正規表現で拾う（Workers の TextDecoder は Shift_JIS 非対応）。
- 算出結果は当日1点 `[[today, PER]]` を**既存データに日付で追記**（`macroPerMerge`。置き換えない）。内訳（銘柄数・実績代用の銘柄・カバー率・構成銘柄の基準日）は `store.data.macro.NK_PER.calc` に残し、カードの下の状態行に出す。
- 予備: 自動算出が失敗した時だけ「貼り付けで取込」（`macroPerPaste`。日経ページの表をコピー＆貼り付け。日付は `2026.11.04`/`2026/11/04`/`2026年11月4日` いずれも可、桁区切りカンマは外す）を出す。通常運用では手動操作なし。
- 定時通知の基準値警告（`functions/lib/macro-alerts.js`）: サーバーでは225銘柄の取得をしない。取り直せない系列は**同期データ（bundle.macro）の最新観測**で判定する（PER以外の系列もこの fallback が効く）。

#### PER別株価の表（`macroPerLevelsHtml`）
- EPS は **株価 ÷ PER** で逆算した「指数1単位あたりの利益」（日経＝予想EPS（加重平均ベース）、S&P500・QQQ＝実績EPS。表の見出しに明記）。
  ★日経の値は「日経平均÷加重平均PER」なので、日経公表の指数ベースEPS（日経平均÷指数ベースPER。2,676円等）より2割ほど大きい。表の中では一貫しているが、公表EPSとは突き合わせないこと。
- 列: 「1年前」（PER と株価の約1年前の点から。履歴が無ければ省略）／「現在」／「来期」（成長率 % を入力可。既定＝1年間のEPS伸び率、履歴が無ければ +8%。
  入力値は `macroView.perGrowth[グループ/カード]`＝`keyedTs` で同期・ルール7）。
- 行: 日経は **11〜20倍固定**（2026-11-06 すみぽん指示。現在値が外なら含むまで広げる）。S&P500 等は直近5年の範囲（＋現在値）を整数刻み（12行を超えるなら2・5刻み）。
  「現在」列に ★現在値（最新株価÷現在EPS に最も近い水準）と ☆1年安値 の印。
- 表の上に **過去3年のPERレンジ**（最低・最高とその日付・平均）を出し、レンジ内の行に薄い青の背景を付ける。日経の PER 履歴は算出を始めた日から溜まるので、当面は短い期間のレンジになる旨を併記。
- 置き場所: 系列の表と同じ段に横並び（狭い画面では縦積み）。どちらも `.macro-managed` を付け、`macroFitTable` が**両方に同じ max-height** を掛ける
  （段の高さは高い方の表で決まるので片方だけ詰めても縮まない）。グラフ最小140pxのうえで残りを表に回し、足りない分は枠内スクロール（ルール6）。
- 比較（`MACRO_COMPARE`）で指数を2つ以上重ねると右軸が起点=100 の指数化になるのは既存どおり。
- グラフは **1点だけの系列も●で描く**（算出を始めた初日のPERは線にならないため。以前は2点未満を除外していて、PERカードなのに株価しか出なかった）。2点以上でも最新点に小さな●を付ける。
- 表の枠の最小高さは 64px（`macroFitTable`。レンジ行・PER2系列の状態行の分で 88px だと数px はみ出す）。
- `good` は付けない（PER 低下＝割安化だが業績悪化でも下がる）。日経は**予想**PER・S&P500/QQQ は**実績**PER で定義が違うため、水準の直接比較はしない旨を note に明記。

### 22.7 指数・為替との「比較」（2026-08-13 追加・同日に方式を2回改訂）
S&P500・NASDAQ100・日経平均・TOPIX(1306.T)・ドル円を、いまのグラフに重ねて比較できる。
**目的は「指数が暴落・回復したタイミングで、その指標がどう動いたか／相関があるか」を見ること。**

- 指数は `MACRO_SERIES` に **`src:'idx'`** として同居させ、描画・表・ツールチップは FRED 系列と同じ経路を通す。
  取得元だけ分岐する（`/api/history`＝Yahoo）。保存は `store.data.macroIdx`（SCHEMA `['map', byAt]` 登録済み）。
- 10年日足は約2,500点あるので `macroThin()`（直近200点＋それ以前を等間隔・計320点）で間引く。5系列で約49KB。
- **選択は指標（カード）ごとに保持**する（`settings.macroCompare` のキーは `グループ/カード`）。
  「CPIには日経を重ねたいが、VIXには重ねたくない」のように見たい組み合わせは指標ごとに違うため。
  UIはニュースの開示トグルと同じ `seg seg-toggle`。「すべて」「全解除」は置かず、1つずつ選択・解除する。

#### 表示方式の変遷（同じ失敗を繰り返さないための記録）
1. **起点=100 の指数化（不採用）** … 全系列に同じ倍率を当てるため、日経が+138%動く隣で CPI（1〜3%）が
   横一線になり、指標がまったく見えない。
2. **各系列を0〜100に正規化（不採用）** … 形とタイミングは比べられるが、**元の指標の実値がグラフから読めない**。
3. **2軸（採用）** … **左軸＝指標の実値（実線）／右軸＝指数の実値（破線）**。実値を保ったまま両方の振れが見える。
   - 右軸に回すのは「比較で追加した指数」＋カードが `right:[...]` で指定した系列
     （日経66,970とTOPIX連動ETF432のように、同じ軸に置くと片方が潰れる組み合わせ）。
   - **比較の指数を2つ以上選んだ時だけ右軸を「起点=100」に切り替える**（日経66,970とS&P7,752を実値で
     同じ右軸に置くと片方が画面の4%まで潰れる）。左軸＝指標は実値のままなので「指標の値が読めない」問題は起きない。
     実値は凡例とカーソルで確認できる。
   - 凡例に**相関係数 r**（カードの1本目を基準）。頻度が違う系列（CPI月次×日経日次）は、点の少ない方の各日付に
     「その日以前で最も新しい相手の値」を当てて対にする（`macroCorr`）。共通期間10点未満なら出さない。
     r は水準どうしの相関なので、両方が上昇トレンドというだけで高く出る。因果の証拠ではない旨を tooltip に明記。

#### 軸スケールの決め方（`scaleTo` / `naturalN`）
左右で目盛り本数を揃えつつ、軸をデータへ最大限詰める。ここで2回失敗している:
- 目盛り本数を固定して `lo + step*TICKS` で上限を決めると、あと少し足りない時に刻みが1段階粗くなって軸が大きく余る
  （実測: 日経1.7万〜7.2万に対し軸0〜120,000。振れが画面の36%まで潰れた）。→ **上限は切り上げ**にする。
- 本数を揃える時に粗い側の軸を上へ伸ばすと、その軸が余る（実測: ドル円100〜162に対し軸100〜240＝span35%）。
  → 伸ばさず、**本数が targetN に収まる最小の刻みを選び直す**（`stepCands` は 1/2/2.5/5×10^n。共有の
  `niceStep` より細かい）。修正後 span 69%。
- 収まり調整で `macroLineChart` は同じ series で最大4回呼ばれる。右軸の指数化は **`s.raw` があれば再変換しない**
  ガードが必須（無いと2回目以降で指数値をさらに指数化し、凡例の実値が 66,970→396 に壊れる）。
### 22.8 更新タイミング（2026-08-13）
- 手動「更新」ボタン（いつでも可）
- **1日1回の自動取得**: マクロ指標タブを表示した時、`settings.lastMacroDate !== todayJst()` なら1回だけ取得。
  1件でも成功したらその日は済み扱い。全滅した日は次にタブを開いた時にまた試す。
  セッション中の再試行は `_macroTried` で1回に制限する（失敗時の無限リトライ防止）。
- 株価更新（`dailyStartup`）とは独立。銘柄を1件も登録していなくてもマクロだけは更新される。

### 22.9 収まりの追い込み（ルール6・2026-08-13）
「重ねる」チップ行が増えてツールバーが3段になり、「景気・雇用」（カード6枚＋表7行）で最大156pxはみ出した。
2段構えで吸収する:
1. グラフの下限を 180px → **150px**
2. それでも余る分は **表を枠内スクロール**にする（`macroFitTable`。下限110px）
   - この枠には `.macro-managed` を付け、**汎用の `fitListTables` の対象から外す**（二重管理でちらつくため）。
     `fitListTables` は「縮めた結果160px未満になるなら何もしない」ので、この画面では専用処理が要る。

全6グループ × 重ね合わせ有無＝12通りで `main.content` のはみ出し 0 を確認済み。

### 22.10 日本の指標（2026-08-13 追加）
「日本」グループ。**FRED の日本CPIは全系列が 2021-06 で更新停止**しているため、CPI だけ e-Stat から取る。

| 指標 | 取得元 | 備考 |
|---|---|---|
| 日本CPI 総合 / コア / コアコア | e-Stat `0004052037`（消費者物価指数 2025年基準） | `cdTab=3` が前年同月比(%)なので `tf:'raw'`。品目 `cdCat01` は 0001総合 / 0161生鮮食品を除く総合 / 0178生鮮食品及びエネルギーを除く総合。`cdArea=00000` 全国 |
| 日本10年国債 / 短期金利(コール) | FRED `IRLTLT01JPM156N` / `IRSTCI01JPM156N` | 月次 |
| 日本 失業率 | FRED `LRHUTTTTJPM156S` | 月次 |
| 日本 実質GDP(前年比) | FRED `JPNRGDPEXP` | 四半期・水準なので `tf:'yoy'` |
| 日本 輸出額(前年比) | FRED `XTEXVA01JPM667S` | 月次・水準なので `tf:'yoy'` |
| 円 実質実効為替レート | FRED `RBJPBIS` | 下落＝円安。輸出には追い風・輸入には逆風で一概に良し悪しが言えないため `good` を付けない＝色付けしない |

**未搭載**: 鉱工業生産（FREDは2024-03で停止／e-Statの現行基準の表が検索で出てこない）、日銀短観（e-Statに無い。日銀の時系列データサイトが本体）。

#### e-Stat 実装の注意（`functions/api/estat.js`）
- **statsDataId は推測しない**。`op=list`（表の検索）→ `op=meta`（分類コード）で本番のキーを使って実物を確認してから配線する。
- `getStatsList` に **`statsNameList=Y` を付けてはいけない**。統計表(`TABLE_INF`)ではなく統計名(`LIST_INF`)が返り、表が0件になる。
- 時間軸コード（10桁）は `YYYY + 期間種別(2) + 期(2) + 期(2)`。月次=種別`00`・四半期=種別`02`・年度=`10`。
  **年次・年度の行は月次系列に混ぜない**（`2025100000`＝2025年度が2025年1月として紛れ込み頻度が壊れる）。解釈できない種別は落とす。
- 同じ時点の値が重複したら**エラーにする**（分類の絞り込み不足を黙って合算しないため）。
- 出典表記は取得元ごとに必要。画面下部の出典は表示中の系列の取得元だけを並べる（`macroSrcNote`）。

### 22.11 「時間が経つと選択が元に戻る」の根本原因と対策（2026-08-13）
症状: マクロ指標で「日本」を開いていたのに、しばらくすると「インフレ」に戻る。
以前に報告された「タブ移動したのに時間が経つと違うタブに戻される」と**同じ根本原因**。

**原因: 複数タブ／複数ウィンドウで、古い内容を持ったままのタブが押し戻していた。**
`store.data` は**タブごとのメモリ**にあるのに、同期の基準 `sm_sync_base` は localStorage で**全タブ共有**。

1. タブAで「日本」に変更 → 同期（Drive=`jp` / base=`jp`）
2. 開きっぱなしのタブBのメモリは `infl` のまま
3. タブBが同期すると `base=jp / local(B)=infl / remote=jp` → keyedTs は「rj===bj」なので
   **「タブBが意図的に infl へ変更した」と判定**して local を採用 → `infl` が Drive に push される
4. タブAが次の同期で `infl` を取り込み、選択が元に戻る

※3-wayマージ自体は正しい。2端末シナリオ・往復中の変更（f26fc72）とも検証したが巻き戻らなかった。
  悪いのは「タブが古い内容を持ち続けること」。

**対策**: `storage` イベント（変更したタブ**以外**で発火）で `store.load()` し直し、古い内容を持ち続けないようにする。
入力中・モーダル/ドロワー表示中は再描画を見送り、データだけ取り込む（打鍵中の内容を消さないため）。
マクロに限らず、設定・タブ・列設定で起きていた同じ症状に効く。

**あわせて実施（ルール7-2 違反の是正）**:
- マクロの表示状態を `settings` から独立キー **`macroView`（`keyedTs`）** に分離。
  `settings` は Google連携・比率分母・マトリックス等が共有する1つのオブジェクトで、`_updatedAt` は
  「どれか1つでも変わった時刻」。そこへ同居させると他機能・他端末の書き込みがマクロの選択を巻き込む。
- 自動書き込みの `lastMacroDate` も `settings` から独立キー（`max`）へ。
  **自動取得・派生キャッシュを settings に入れない**（ルール7-2）。旧データからは起動時に1回だけ引っ越す。
- `macro` / `macroIdx`（約190KB）を容量逼迫時に捨てられる「再取得できるキャッシュ」に登録（`_freeCacheSpace`）。

## 23. 更新情報フィード（NEWバッジ／ダッシュボードのお知らせ・2026-08-14 追加）

「経済指標が更新された」「YouTube動画が上がった」を1本のフィードに貯め、
サイドナビの **NEWバッジ** と、ダッシュボードの **「更新情報」一覧**（企業サイトのニュースリリース風）で見せる。

### 23.1 データ
- `store.data.updates`（配列・最大80件）… `{ id, key, kind:'macro'|'video', title, sub, date, at, ... }`
  - `kind='macro'`: `seriesId` / `group` / `card`（クリックでその指標へ遷移するため）
  - `kind='video'`: `link` / `videoId`
  - 同じ `key` は上書き（同じ指標の再更新で行が増えない）。SCHEMA は `['records', r => 'upd:'+r.key]`
- `store.data.updSeen`（key→既読日時）… SCHEMA は `['map', null]`。端末をまたいで既読が揃う
- **並び順は「出来事の日付(`date`)」の降順**（指標＝観測日 / 動画＝公開日）。同日なら `at` で降順（`updCmp`）。
  ★一度「気づいた時刻(`at`)」で並べたが、まとめて取得した指標が全部同じ時刻になって順不同に見えるうえ、
  「7月分のCPI」と「3月公開の動画」が取得順で混ざり時系列にならなかった（2026-08-14 すみぽん指摘）。
  一覧の右に出す日付も `date` を優先する（`at` を出すと7月分のCPIが「13:05」と表示され時系列に見えない）。

### 23.2 裏取得のタイミング（起動時＋価格更新＋ニュース更新）
★これが無いと更新情報は「マクロ指標タブを開いた後」「ニュースで更新を押した後」にしか増えず、
**ダッシュボードに出す意味が無い**（2026-08-14 すみぽん指摘）。起動時に `updDailyCheck()` を呼び、
マクロ指標と購読YouTubeの新着を裏で確認する。

- **ニュース一覧（`newsPool`）には触らない**。「開いたら勝手に更新される」のを止めた経緯があるため
  （2026-07-23 すみぽん要望）。ここで取るのは購読YouTubeの新着だけ（`/api/youtube` を1回）。
- **起動時のほか「価格更新」「ニュース更新」を押した時にも走る**（2026-08-14 すみぽん要望）。
  外部への負荷が増えないことを確認済み:
  - YouTube は**公式RSS（APIキー不要・クォータ無し）**。さらに `/api/youtube` が Cloudflare で10分キャッシュ。
  - FRED は6時間エッジキャッシュ。押し直しても同じURLはキャッシュから返る。
  - Cloudflare Pages Functions の無料枠は10万リクエスト/日で、1回の更新で十数リクエスト。桁が違う。
- ガード: マクロは**日付**（`lastMacroDate`。月次・四半期・週次の指標が1日に何度も変わることはない）、
  動画は**10分のクールダウン**（`lastVideoCheck` は日付ではなく時刻を保存。旧データの 'YYYY-MM-DD' も
  `Date.parse` で扱えるので移行不要）。どちらも独立キー＋`max`マージ。
- ボタン起点（`manual=true`）のときは、セッション内で一度失敗していてもマクロを再挑戦する。
- ニュース更新は自前で動画を取っているので、その中で `lastVideoCheck` を更新して直後の二重取得を防ぐ。
  逆にニュース取得が失敗した場合は `lastVideoCheck` が更新されないため、末尾の `updDailyCheck(true)` が
  取りに行く（取りこぼさない）。
- **マクロと動画は並列に走らせる**。直列（await）にすると、マクロが遅い時に動画の確認が始まらない
  （実測: ローカルでFREDに繋がらず90秒以上ブロックされ動画が取れなかった）。
  終わったものから順に画面へ反映する。
- プールに無い動画でも、更新情報の記録（title/videoId/link）から `openVideoPanel` を開ける。

### 23.2.1 検知
- **経済指標**: `macroRefresh` / `macroFetchEstat` で保存する**直前**に、取得前の最終観測日と比べて
  新しい観測が入った時だけ積む（`updNoteMacro`）。**初回取得では積まない**（prevLastDate が無い＝全系列が
  一斉にNEWになるのを防ぐ）。指数・為替（`src:'idx'`）は毎日動くので対象外。
  **さらに日次の指標（米国債利回り・FF金利・期待インフレ・VIX等の7系列）も積まない**。毎営業日に値が入るので
  お知らせに出すと毎日流れて他の更新が埋もれる（2026-08-14 すみぽん指摘）。月次・四半期・週次のみ対象。
- **YouTube**: `newsRefresh` の `videoItems` から、まだフィードに無い videoId を積む（`updNoteVideos`）。

### 23.3 既読とバッジ
- ナビの `badge: 'new:macro'` / `'new:video'` は件数ではなく「NEW」を出す。
- ニュース（動画）は**そのタブを開いたら既読**（`go()` 内）。一覧の1件クリックでもその1件を既読にする。
- ダッシュボードの「すべて既読」で全消し。
- **マクロ（経済指標）だけは「開いた瞬間に既読」にしない**（2026-09-18 すみぽん指摘: タブにNEWは付くが
  中を開くとどれが更新されたのか分からない）。開いた瞬間に既読にすると、そのときの新着が一切表示に残らないため。
  マクロ指標タブを**表示している間はNEWを出したまま**にし、**タブを離れる時に既読へ移す**
  （`go()`: `if (currentView === 'macro' && view !== 'macro') updMarkSeen('macro')`）。
  タブ内の「すべて既読」ボタンで即座に消すこともできる。

### 23.3-b マクロ指標タブ内の「どれが更新されたか」（2026-09-18）
未読のマクロ更新を 系列ID→レコード に引く `macroUnseenMap()` を用意し、`renderMacro` で4か所に印を出す:
- **新着バー**（`.macro-newbar`・未読がある時だけ表示）: 「NEW 更新 n件」＋**指標名＋観測日のチップ**（`.macro-newchip`）。
  チップのクリック `macroOpenNew(seriesId)` で**その指標のグループ／カードへ切り替え、その1件だけ既読**にする。
  右端に「すべて既読」（`macroMarkNewSeen()`）。
- **グループのセグメント**・**カード**・**表の行**（`.macro-newdot` / `tr.macro-row-new`）に NEW の印。
  グループ内・カード内のどれかに未読があれば印を出すので、別グループの更新も一目で分かる。
- 収まり（ルール6）: バーは1行（約39px）。グラフ高さの自動補正（`macroChartFitH`）と `macroFitTable` が
  実測で吸収するため、窓が十分にあれば `main.content` のはみ出しは 0（実測: 1280×860 で overflow 0）。

### 23.4 クリックの遷移
- 経済指標 → `macroView` にグループ／カードを書いてから `go('macro')`＝その指標が選ばれた状態で開く。
- 動画 → `go('news')` してニュース一覧の該当行までスクロール＋ハイライトし、**その行をクリックした状態にする**
  （`el.click()`＝既読にして動画の要約パネルを開く）。一覧に出ていない場合もプールに記事があれば
  `openVideoPanel` で直接開く。
  - ★行の特定に **`CSS.escape` を使った属性セレクタは使わない**。`CSS.escape` は識別子用で、
    URL が `https\:\/\/…` にエスケープされて引用符付き属性値と一致しない（実際に見つけられなかった）。
    `[...document.querySelectorAll('.news-item')].find(a => a.dataset.link === link)` で素直に比較する。
  - 一覧に無い場合（古くてプールの保持期間外など）は**外部タブを勝手に開かない**でトーストで知らせる
    （ポップアップ扱いで塞がれるうえ、不意に別サイトが開くため）。

### 23.5 収まり（ルール6）
ダッシュボードは元々ちょうど窓いっぱい（実測: 余り5px）。12件そのまま出すと310px溢れたので:
- 見出しは `section-head`（それだけで60px）を使わず `upd-head`（約24px）にする
- 一覧の高さは `fitUpdList()` が残りスペースに合わせる（最大300px・最小84px＝約2行、超過分は枠内スクロール）。
  ★対象は **`#upd-feed-list`（ID指定）**。マクロ警告カードも `.upd-list` を使うので、クラスだけで探すと
  そちらを縮めてしまい更新情報が縮まない（実測でダッシュボードが305pxはみ出した）。
それでも窓が低い時はダッシュボード自体が少しスクロールする。**元から満杯の画面に追加している以上、
ここは「無駄な余白」ではなく実コンテンツによるスクロール**として許容する。

### 23.6 サイドナビのアイコン重複解消（2026-08-14）
`マーケット`＝`report`（レポートと同じ棒グラフ）、`マクロ指標`＝`signal`（買い増しサインと同じ折れ線）が
重複していた。**後から追加したタブ側**を変更（すみぽん指示）:
- マーケット → `podium`（ランキングの表彰台）
- マクロ指標 → `gauge`（景気の温度計）
全14タブでアイコンの重複が無いことを確認済み。

## 24. マクロ指標の基準値ライン・警告（2026-08-14 追加）

指標ごとに「基準値」と「どちらへ抜けたら警告か」を登録し、グラフの水平線・ダッシュボード・定時通知メールで知らせる。
**設定した条件を満たした事実を伝えるだけで、売買の推奨はしない**（画面・メール本文にも明記）。

### 24.1 データ
`store.data.macroAlerts` = `[{ id, seriesId, mode, cmp, value, enabled, updatedAt, deleted }]`
- `mode`: `level`（実値）/ `chg`（前期差）/ `yoy`（1年差）
- `cmp`: `gt`（上回ったら）/ `lt`（下回ったら）
- SCHEMA は `['records', r => 'ma:'+r.id]`。**削除はトンボストン**（`deleted:true`＋新しい `updatedAt`）。
  配列から消すと同期で復活する（ルール5-8）。

### 24.2 判定
`macroAlertState(a)` … **画面と同じ値（前年比などの変換後）** で判定するため `macroPoints()` を通す。
- `level`=最新値 / `chg`=最新−1つ前 / `yoy`=最新−約1年前（`macroAtBefore` で許容60日）
- データ不足なら `null` を返し「データ不足」と表示（黙って条件外にしない）

### 24.3 表示
- **グラフの水平線**: `level` の警告だけ描く（`chg`/`yoy` は「差」なので値の軸に乗らない）。
  左軸に出ている系列のもののみ、かつ軸の範囲内のときだけ（枠外に線が出るのを防ぐ）。
  成立中は赤・条件外は琥珀の破線＋「基準 ○○」ラベル。
  ★**基準値は左軸の範囲に必ず含める**（`boundsOf(list, extra)`）。データの範囲外に基準値があると線が引けず、
  期間を変えただけで設定した線が消えて見える（実測: コアPCEの基準2.0が5年表示の軸2.5〜6.0から外れて消えた）。
- **ダッシュボード**: 「マクロ警告」カード。**未設定なら何も出さない**（空枠で場所を取らない）。
  成立行はクリックでその指標へ遷移。
- **マクロ指標タブのヘッダ**に「基準値・警告（成立件数）」ボタン → 一覧・追加・有効/無効・削除のモーダル。

### 24.4 メール通知（`functions/lib/macro-alerts.js`）
定時通知（`notify-run`）に「マクロ警告」欄を追加。
- **値はその場で `/api/macro`・`/api/estat` から取り直す**。端末が同期していなくても最新で判定できる。
- 系列定義（変換規則・ラベル・単位）はサーバー側にも持つ。クライアントに無い系列IDの警告は黙って飛ばす
  （片方だけ系列が増えた時に落ちないように）。
- **サインが0件でもマクロ警告があればメールを送る**（そのための警告設定なので）。件名にも件数を足す。
- 取得失敗は best-effort（通知全体は止めない）。レスポンスに `macroAlerts:{fired,checked,skipped,error}` を返すので
  `/api/notify-run`（送信なし）で動作確認できる。

## 25. AI相場診断（Gemini・2026-08-28 追加）

買い増しサインタブの「🤖 AI相場診断」ボタン。ツール内のデータをGeminiに渡し、
「相場環境／買い候補の優先順位／見送り・注意／全体への注意」の4部構成の診断文を返す。

**構成**:
- `functions/api/ai-diagnosis.js`: POST `{data}` → Gemini `generateContent`。`GEMINI_API_KEY`（動画要約と共用）。
  実際に使うモデルは画面から送る固定1つ（下記「モデルは固定1つ」）。API 側の DEFAULT_CHAIN（3.8-flash→3.7-flash→…→flash-lite、上限(429)・混雑は下位へ降格）は models 未指定時のみ使う。
- `app.js aiDiagPayload()`: 送信データの組立。**金額（円/ドルの絶対額）・数量は送らない**（2026-08-28 すみぽん決定）。
  送るのは: 指数（現在値・前日比%）／ドル円／マクロ指標の最新値（macroPoints 変換後）／成立中のマクロ警告／
  保有構成比（市場別%・カテゴリ別%・上位10銘柄の比率%）／サイン銘柄（到達・もうすぐ 各20件まで）／
  ニュース見出し25件（本文なし）。
  サイン銘柄ごとの内訳: 格付・評価（＋analysisAsOf=分析日。古い分析はAIが割り引く）・優先順位・現在値・
  PER/PBR/配当利回り・時価総額・目標指標からの逆算株価と乖離%（targets.gapPct）・テクニカル（RSI/52週乖離/
  200日線/MACD/パターン。asof付き）・5年高値/前回購入からの下落率・残り下落率・比率%・シナリオ位置・
  決算まで日数・銘柄別関連ニュース見出し（newsSecHit で照合・3件まで）・会社概要（株探 meta.summary 120字）・分析メモ200字。
  評価項目は「株価連動か非連動か」で分ける（2026-08-28 すみぽん指示）:
  **送らない=★バリュエーション・買い時評価（buyGrade）・総合評価（overallGrade）**（分析時点の株価で買い時まで
  加味した判断のため、株価が動くと古くなり誤誘導する）。
  **送る=格付（rating）・★独自の強み（moatStars）・★リスク（riskSafetyStars）**（企業の質の評価・株価非連動）＋分析メモ。
  ★リスクは**★が多いほどリスクが低い（安全）**という向きなので、キー名を `riskSafetyStars` とし
  プロンプトでも向きを明示する（Geminiが逆に読み「★4＝リスク高」と誤警告した実績あり・2026-08-28）。
  プロンプトで「格付・★が高いから買い、の理由付けは禁止。質と割安かは分けて論じ、買い時は現在のPER等から自ら評価」と指示。
  プロンプト側で「銘柄ごとに割安/割高の見立てを必ず述べる」「事業内容・下落背景は一般知識で補足可（『一般知識では』と明示）」を指示。
- 結果は `store.data.aiDiag = {at, text, model, _updatedAt}` に保存し全端末で共有（ルール7）。
  sync-merge SCHEMA は **singleTs**（診断1回=1つのスナップショットの塊のため。newsPool と同じ扱い）。
- 無料枠の学習利用を踏まえ、プライバシー方針（金額を送らない）は API 側コメントとモーダルの注記にも明記。
- **モデルは固定1つ**（`settings.aiDiagModel`・既定 gemini-3.5-flash-lite=500回/日）。自動フォールバックはしない
  （動画要約など他機能と無料枠を分け合っており、勝手に上位モデルの枠を消費しないため。2026-08-28 すみぽん指示）。
  モーダル内のセレクタで変更でき、選択は settings 経由で全端末同期。

## 26. 時価総額補正（補正係数・補正推奨額）（2026-09-18 追加）

計画書: `CAPCOEF_PLAN.md`（すみぽんと合意した仕様の全文）。ここには実装の要点だけ書く。

### 26.1 目的と計算
- 安全性の補正ではない。**巨大企業は100倍が期待しにくいので元本を厚くする**（小型株＝倍率／大型株＝元本を働かせる）。企業の質は従来どおり格付・カテゴリで評価。
- `D` = 既存の「時価1位まで」`calc.capToTop(sec)`（同じ市場の1位の時価総額 ÷ 自分）。
- **係数** = 1 + (M−1)·log(T/D)/log(T)。D≧T→1.0、D≦1→M。**刻み（既定0.05）で切り捨て**（`ccCoefFromD`。浮動小数誤差で 1.15→1.10 に落ちないよう `floor(x/step + 1e-9)`）。
- **基本額** = `calc.buyAmount(sec)`（手入力の1回購入額 優先→カテゴリ金額）。**補正推奨額** = 基本額×係数 を丸め単位（JP 5,000円／US $50）で四捨五入（`ccAmount`）。**係数1.00は丸めず基本額のまま**。
- 適用条件（`ccEligible`）: 格付「〇以上」（`GRADE_RANK`）とカテゴリ「〇以上」（カテゴリマスタの `sortOrder`）を かつ/または。条件外・D 未取得は係数1.00。

### 26.2 設定（`store.data.settings.capCoef`・keyedTs）
`{ maxMult:2, startRatio:200, coefStep:0.05, gradeMin:'B', catMin:'準主力', join:'and', roundJpy:5000, roundUsd:50 }`（`CAPCOEF_DEFAULT`）。マスタ「時価総額補正」（`openCapCoefMaster`）で編集。カテゴリの改名・削除は `store.updateCategory`／`removeCategory` で `catMin` に追従（既定値のままでも既定カテゴリ名なら保存して追従）。

### 26.3 固定（サイクル）と履歴 `store.data.capCoefHistory`
- レコード: `{id, securityId, ord, state:'live'|'fixed', D, eligible, coef, base, amount, fixedAt, trigger:'buy'|'migrate'|'manual', txnId, cycle, reason, pending?, keepIneligible?, createdAt, updatedAt, deleted?}`。**最新レコード（`ord` 順）の state が現在の固定状態**。
- **固定中は固定時の D と条件判定（eligible）を保持**し、係数はそれ＋現在のマスタで計算する（＝マスタの M・T・刻み・丸めや基本額が変われば洗い替え、1件追加）。株価・時価総額が動いても変わらない。
- 固定する: ①変動中の銘柄で**買いを登録**（`store.addTransaction`→`capCoefOnBuy`。手入力・取込とも。**条件外でも1.00で固定**）②**導入時の移行**（履歴が無く買い取引がある銘柄。固定日＝最後の買い日。最後の買いより後に高値更新済みなら変動中。ID は決定的 `cc{secId}-0`＝別端末で同時に移行しても1件にマージ）③手動チェック。**D 未取得なら `pending` に積み、D が取れた最初の描画で固定**。
- 外す: ①**基準高値の日付 ＞ 固定日**（`calc.baseHighDate`。買い増しルールと同じ基準高値。`rule.highResetMode` の ON/OFF は見ない）②手動で外す ③**固定のきっかけの買い取引が消えた**（同サイクルの fixed をトンボストン→1つ前に戻る。取引の日付を編集したら fixedAt も追従）④**条件から外れた**（固定中で eligible だった銘柄が今は条件外→一覧の確認画面 `ccIneligiblePrompt`。外さない選択は `keepIneligible`）。条件を満たすようになっても何もしない（次のサイクルで評価）。
- **書き込みは係数か補正推奨額が変わった時だけ**。変動中＝最新1件を上書き、固定中＝1件追加。表示は常に `ccView` で都度計算。
- **整合は描画のたびに `capCoefReconcileAll`**（`_render` 冒頭）。取込・編集・同期受信・価格更新など経路を問わず①取消→②移行→③高値解除→④条件外れ検出→⑤洗い替え→⑥保留の確定→⑦変動中の上書き を行い、変化があった時だけ `store.save()`。
- 同期: sync SCHEMA `capCoefHistory: ['records', r => 'cc:'+r.id]`。`RESTORE_SCOPES` は①本体。`removeSecurity`・`resetTxnData` で一緒に消す。

### 26.4 表示
- 列 `capCoef`（補正係数。固定中は🔒、tooltip に内訳・根拠・固定状態）／`capAmount`（補正推奨額）。markets=US/JP/SIGNAL、既定表示は US/JP/SIGNAL。`sortValue`／`cfCellValue`／`CF_MONEY_KEYS`（capAmount）／`colDefaultWidth` 配線済み。
- 銘柄詳細ドロワー「時価総額補正」ボックス（`capCoefDetailHtml`: 補正推奨額の内訳・係数の根拠・**係数固定チェック**・履歴表）。カルテの評価ボックスと銘柄編集フォームにも係数・補正推奨額・固定チェック。チェック操作は `ccToggleFromUi`→`ccToggleLock`（確認ダイアログで現在値と変更後の値を表示。D 未取得なら固定不可）。
- **派生値なのでフォームの保存項目・取込（GI/汎用往復）・一括変更には通さない**（固定は履歴と連動し、外部から ON/OFF すると整合が崩れるため。すみぽん了承済み）。分割調整も不要（D は比率・基本額は分割で変わらない）。

### 26.5 取引登録画面の情報帯（2026-09-18）
`txnInfoBandHtml`: 「表示切替」と「種別」の間に 格付｜カテゴリ｜推奨額｜係数｜補正推奨額。新規の買いで係数が固定される場合は「※この買いを記録すると係数◯が固定されます」（売りを選ぶと隠す＝`.buy-only`）。

### 26.6 外国ADRの時価総額（2026-09-18 修正）
本番では Yahoo quoteSummary が 401 のため米株の時価総額は実質 Finnhub のみ。Finnhub は外国ADR（SAP/ASML=EUR、TSM=TWD）の時価総額を**本国通貨**で返すため従来は捨てていた（＝D が出ない）。`profile2.currency` の対USDレートを Yahoo chart（`{CUR}USD=X`、無ければ `USD{CUR}=X` の逆数・`fetchFxToUsd`）で取り、**時価総額だけドル換算**して返す（会社全体の値なのでADR比率に左右されない）。レートが取れなければ従来どおり null。**EPS・配当は本国の1株あたりでADR比率（TSMは1ADR=5株）に依存するため出さない**（EPSを出すと `calc.per`＝株価÷EPS が誤る。PER は比率なので Finnhub の値をそのまま使う）。

## 27. 列「ルール下落率」（2026-09-18 追加）
- 次回購入ラインの算出に**使ったルールの下落率**だけを「−20%」のように表示する列 `ruleDrop`（`ruleDropInfo(sec, ev)`）。残り下落率とは別。基準（高値から／前回から）と内訳は tooltip のみ。買増固定値は「—」（2026-09-18 すみぽん指示）。
- `calc.evaluate` の分岐（`baseSource`）とそろえる: 初回・高値更新後（`rule.highResetMode` ON のルールだけ＝適用区分「高」）・買い増しも初回基準 → 初回下落率「高値から」／買い増し → 買い増し下落率「前回から」（前回購入単価が無く高値基準なら「高値から」）／買増固定値・判定外 → 「—」。**初回ルール適用が OFF のルールは高値更新後も買い増し扱い**（evaluate がそう判定するため自動でそうなる）。
- tooltip に「基準値 → −％ → 次回購入（ルール名）」。markets=US/JP/SIGNAL、既定表示（適用区分の隣）、`sortValue`（固定値・判定外は末尾）／`cfCellValue`（表示どおり負の％）＋`CF_NUMERIC_KEYS`／`colDefaultWidth`=76。ルール由来の派生値なのでフォーム・取込・一括変更は対象外。
- **列設定の新列の挿入位置を変更**（`reconcileColPrefs`）: 保存済みの列設定に無い新列は、従来は末尾に追加していたが、`MASTER_COLS` 上で直前にある列の直後に挿入する（関連列の隣に出るように）。

## 28. 決算カレンダー（2026-09-25 追加・kessan-tool から移植）
サイドナビ「決算カレンダー」（view `ecal`）。日本株・米国株の決算発表の予定日を2か月のカレンダーで見る（スマホ幅は1か月）。日付を押すとその日の一覧。

### 28.1 取り先（`functions/api/calendar.js`。kessan-tool と同じ実装。キャッシュキーのみ `sm-cache.local`）
| 市場 | 取り先 | 呼び方 |
|---|---|---|
| 米国 | Nasdaq 決算カレンダー（非公開の窓口） | `?market=us&month=YYYY-MM`（月の平日を1日ずつ） |
| 日本 | JPX「決算発表予定日」の Excel（全部） | `?market=jp&src=jpx` |
| 日本 | 日経「決算発表スケジュール」（50件/ページ） | `?market=jp&month=YYYY-MM&hm=1`（残りは `next`） |
- JPX は 3月期・9月期の会社を翌営業日分しか載せないので日経でおぎなう。同じ会社が45日以内に JPX にあれば日経の行は捨てる。
- 結果は Cloudflare のキャッシュに6時間（一部の日が読めなかった時は置かない）。鍵を使わないので api-guard の対象外。
- 画面側はメモリだけに持つ（`ECAL`）。永続化しない。

- `?names=SYM,...`（最大12）：米国株の日本語名（Yahoo!ファイナンス日本版の og:title。日本語を含まなければ null）。銘柄ごとに30日キャッシュ（一時的な失敗は覚えない）。画面は一覧の上から200行ぶんだけ、12銘柄×同時3本で取りに行き、取れた分から描き直す（セッション中はメモリ `ECAL.ja`）。

### 28.2 このツール独自の機能
- 行の銘柄を銘柄マスタ（同じ市場の ticker）と突き合わせ、「保有」「登録」の印を付ける。銘柄名クリックで銘柄詳細（`openSecurityDetail`）。コードは株探へ。
  - 突き合わせは英数字だけで比較（BRK.B＝BRK/B）、JPX の5桁コード（72030）は4桁に。
- 絞り込み：すべて／登録銘柄／保有中＋検索欄。登録・保有中・検索中は2か月ぶん全部を一覧、「すべて」は選んだ日だけ。
- カレンダーの ★n＝その日の登録銘柄の件数。
- フィードに無い登録銘柄は、既存の決算日キャッシュ `store.data.earnings[priceKey].next`（/api/earnings）でおぎなう（前後20日以内にフィードの行があれば足さない）。行に「（予想）/（決算日）」と表示。

- 日付の選び方（2026-09-25 すみぽん指摘で改修）：状態は `ECAL.from/to`（1日なら同じ日、'' は表示中の2か月ぶん全部）。
  - クリック＝その日。同じ1日をもう一度＝全日付。Shift+クリック／なぞる＝期間。一覧見出しの「期間」入力欄（スマホ用）。←→＝1日・↑↓＝1週送り。**0件の日（今の絞り込み・検索で）は飛ばし**、同じ向きに次の決算日まで進む（2026-09-25 すみぽん指示）。表示中の2か月に無ければ1か月送って読み込み後に探す（`ECAL.jump`）。見つからなければ元の月に戻して「この先／この前に決算予定がありません」。入力中・モーダル中は無効。
  - どの絞り込み（すべて／登録銘柄／保有中）でも日付・期間・全日付が使える。全日付の時だけ「過去も表示」チェック（既定は今日以降のみ）。
- 一覧の列：`MASTER_COLS` に `ec*` キー（markets は `ECAL_US`/`ECAL_JP` のみ）を足し、保有銘柄と同じ列設定（`colPrefs` の ECAL_US/ECAL_JP スコープ・「列」ボタン＝`openColPicker`）で表示・並び・幅・列名を変える。見出しクリックで並べ替え（`listState.ECAL_*`。同じ値の中は登録銘柄→米国は時価総額順／日本はコード順）。描画・並べ替えの値は `ECAL_COL`。
- リンク：コード＝登録銘柄は右の銘柄詳細、未登録は株探。銘柄名＝株探。
- 右の銘柄詳細は「重ねるだけ」（`body.drawer-modeless`）：背景を暗くせず（overlay は pointer-events:none）後ろの一覧・カレンダーも押せる。幅900px以上は本文の右にドロワーぶん（min(480px,40vw)）の余白を空ける。閉じる・画面移動（go）でクラスを外す。表示中の行は青。

### 28.3 設定（ルール7）
- `store.data.settings.ecalMarket`（'JP'|'US'）・`ecalScope`（'all'|'mine'|'held'）。settings は keyedTs なので SCHEMA 追加は不要。

### 28.4 収まり（ルール6）
- 一覧は `.section .table-wrap` なので `fitListTables()` が枠内スクロールにする。検索欄は作り直さず（`ecalPaint` がカレンダー・一覧だけ描き直す）、打鍵・変換中のフォーカスを保つ。

## 29. 寄り付きランキング・TradingView用リスト出力（2026-11-18 追加）

### 29.1 寄り付きランキング
- 目的：始業(9:20)前に、東証の市場区分別（プライム/スタンダード/グロース）の値上がり率・値下がり率 上位10をスマホで受け取る。
- 取得元：Yahoo!ファイナンス日本版のランキング（`/stocks/ranking/up|down?market=tokyo1|tokyo2|tokyoM&term=daily`）。
  **東証はリアルタイム表示**（ページ注記と `isRealTime:true` で確認）。TradingView の有料リアルタイムは画面表示用のため取り込まない（規約）。
- 解析は `functions/lib/jp-ranking.js` に共通化（`/api/ranking` と共用）。`rankJpPage(kind, sub, page)` は2ページ目（51〜100位）と
  ページの更新日時 `updateDateTime` も返す。
- `functions/api/open-ranking.js`：100円未満（低位株）を除き上位10。足りなければ2ページ目まで。サブリクエスト最大12回。
  - `GET /api/open-ranking` … JSON（公開データのみ・認証なし。アプリ画面用）／`?preview=1` … メール本文の確認
  - `GET /api/open-ranking?send=1&token=…` … Resend でメール送信。`_appdata` を読んで ★保有 ☆登録 の印を付ける（読めなくても送る）
  - 取得エラー or 当日分でない時は60秒おきに最大3回取り直す。それでも取得エラーなら「取得失敗」メールを送る（2026-11-18 初回送信が届かず原因ログが取れなかったため、黙って止めない）。エラーなしで当日分でない＝休場日は送らない
  - 値は9:10時点の前日終値比＝寄り付き直後の騰落率。特別気配で寄っていない銘柄は載らないことがある
- 定時：worker cron `"10 0 * * MON-FRI"`（JST月〜金 9:10）→ `/api/open-ranking?send=1`。`event.cron` が `'10 0'` で始まるかで判別。
- アプリ：マーケット＞日本株＞種類「寄り付き」。表示用の一時データなのでメモリのみ（`_openRank`。store.data に置かない＝設定ではない）。
  PCは3区分横並び、1100px以下は縦積み、640px以下は1列（コード非表示）。

### 29.2 TradingView用リスト出力
- 取込/出力＞② に「TradingView用リスト出力」。TradingView の「リストをインポート」で読める .txt（カンマ区切り、`###見出し` でセクション）。
- 日本株 `TSE:7203`、米国株はティッカーのみ（取引所を持っていないため。BRK.B 等のドット表記はそのまま）。
- 先頭の固定銘柄（2026-12-24 すみぽん指定）：見出し「指数など」で一番上に出力。モーダルの「先頭に入れる銘柄」で変更でき、空欄なら出さない。
  - 既定 `TV_FIXED_DEFAULT`：`AMEX:SOXL, CFI:US100, VANTAGE:SP500, TVC:NI225, TSE:TOPIX, TSE:MOS`（グロース250）`, VANTAGE:NIKKEI225, FX:USDJPY, BITSTAMP:BTCUSD`。同名シンボルが複数の取引所にあるため取引所付きで持つ。
  - 対象・市場・格付・ETF除外の絞り込みは受けない。登録銘柄と重なる場合は先頭だけに出す。「銘柄だけコピー」にも含む。
- 並び（2026-11-18 すみぽん指定）：指数など → 保有の米 → 保有の日 → 未保有の米 → 未保有の日。
  - 保有：購入額＝列「購入額（本来）」（`calc.originalCostNative`＝取得単価×数量、売却前購入額があればそれ。原通貨）の多い順（大きい区切りの見出しから。2026-11-18 小さい順から変更）。※当初「買い増し予定額」(`calc.buyAmount`)を使い誤っていた（2026-11-18 すみぽん指摘）。区切り（既定 `100,250,400,500,600,800,1000`。カンマ区切りで変更可）ごとに見出し。区切り値ちょうどは上の段（「$1000以上」「$250〜$400未満」）。区切りは米株=ドル、日本株=×100円。取得単価未入力で0の銘柄だけ「取得単価未入力」として最後。
  - 未保有：銘柄格付（`rating`、無ければ `overallGrade`）S→D→未設定で見出し、中はコード/ティッカー昇順。
  - 銘柄格付の範囲（S〜D から選択＋未設定を含めるか）で保有・未保有とも絞り込み。
  - ETF（詳細種別 `detailTypeOf(s)==='ETF'`）は既定で除外（`excludeEtf`。チェックで含められる）。
- 「銘柄だけコピー」：見出し(###)なしの銘柄だけをカンマ区切りでコピー。リストに付けたアラートを残すため、既存リストの「シンボルを追加」に貼り付けて足す用（インポートは毎回新しいリストになるため）。
  - 見出し名にカンマを入れない（ファイルがカンマ区切りのため）。日本株は「2.5万円」、米株は「$1000」表記。
- 選択内容は `store.data.settings.tvExport`（fixed/bounds/scope/markets/ratingMin/ratingMax/noRating/excludeEtf）に保存（ルール7。settings は keyedTs なので SCHEMA 追加不要）。

### 29.3 TradingView銘柄表（分割コピー）（2026-12-25 追加）
- 目的：TradingView の自作インジケーター「銘柄別ダッシュボード」の入力欄（銘柄表 1〜6）に貼る TSV を、上限に収まる形で出す。Pine の文字列は 40,960 文字が上限で、一覧表をそのまま貼ると後ろの銘柄が切れて「銘柄未登録」になっていたとみられるため。
- 場所：取込/出力＞②「TradingView銘柄表（分割コピー）」（`openTvDash`）。
- 列：インジケーターが読む列だけ（`TVD_COLS`＝[見出し, 列キー]）。値は一覧表と同じ `COL_RENDERERS` の表示文字を使う（画面と食い違わせない）。現在値・PER・時価総額・高値安値などは TradingView 側で計算するため出さない。**見出しはインジケーターが探す名前なので、変える時は Pine 側も直す**。
- 「シナリオ分析日」「シナリオ時株価」は最新の分析1回分（2026-12-25 すみぽん指定）。インジケーターが、分析日の足の位置に点（横線ではない）と、文字表の「シナリオ分析時」の行を出す。過去の分析履歴は出さない。株価は `applySplit` で分割調整される。
- 分割：1欄 `TVD_LIMIT`＝38,000文字（余裕込み）。日本株 → 米国株、各コード順。各欄の先頭に `取込 YYYY/MM/DD HH:MM`（日本時間。インジケーターの通知リセットに使う）と見出し行を付ける。6欄を超える時は警告を出す。
- 同じコードの重複登録は1行だけ出す（2行あるとインジケーターがエラーにする）。除外銘柄は出さない。セル内の改行・タブは空白にする。
- 選択内容は `store.data.settings.tvDash`（scope/markets/memo）に保存（ルール7。settings は keyedTs なので SCHEMA 追加不要）。

## 30. 米国株 23時間取引（夜間セッション）対応（2026-12-07 追加）
2026-12-06(日) 21:00 ET から Nasdaq / NYSE Arca が夜間セッション（ET 21:00〜翌4:00、20:00〜21:00 は休止）を開始。時間外列に「夜間」を追加した。

- **セッション区分（ET）**: night 21:00-4:00 / pre 4:00-9:30 / regular 9:30-16:00 / post 16:00-20:00。`price.js` の `etSession(sec)` で判定。
- **JST 換算（`app.js` `usExtPhase()`）**: 夏 night 10:00-17:00 → pre 17:00-22:30 → regular → post 翌5:00-9:00 → 休止 9:00-10:00（冬は各+1時間）。night は JST 月〜金（ET 日曜夜〜木曜夜）。
- **`/api/price?ext=1`**: Yahoo includePrePost の直近足をセッション判定し、regular 以外なら `extPrice/extType(pre|post|night)/extAt` を返す。Finnhub キーがある時は**夜間時間帯のみ** quote を1回追加し、約定時刻 `t` が night かつ Yahoo 足より新しければ採用（`extSource:'finnhub'`）。診断用に `fh:{price,at,session}` も返す。
- **データ源の現状（2026-12-07 調査）**: Yahoo chart API は夜間の足を**未配信**（currentTradingPeriod も pre/regular/post のみ）。未配信の間は直近のアフター値が「アフター」表示のまま出る。配信開始後は改修なしで「夜間」になる。Finnhub quote が夜間約定を返すかは本番で `fh.session` を見て要確認。
- 夜間の約定は**公式の日中高値・安値・終値には影響しない**（取引所仕様）ため、現在値・前日比・トリガー判定は従来どおりレギュラー基準のまま。
