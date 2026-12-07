// Cloudflare Pages Function: 価格取得プロキシ
// GET /api/price?symbols=AAPL,7203.T,0131103C.T,USDJPY=X
//   → { "AAPL": { price, prevClose, high5y, high52w, currency, source }, ... }
//
// 優先度:
//   US株/ETF: FINNHUB_API_KEY が設定されていれば Finnhub（ほぼリアルタイム）、なければ Yahoo
//   JP株・投信: Yahoo Finance（15〜20分遅延。投信は日次基準価額）
//   為替(USDJPY=X): Yahoo
import { guardApi } from '../lib/api-guard.js';

export async function onRequestGet(context) {
  const denied = await guardApi(context);   // 鍵つきAPI: 本人のGoogleログイン or 内部トークンのみ
  if (denied) return denied;
  const url = new URL(context.request.url);
  const symbols = (url.searchParams.get('symbols') || '')
    .split(',').map(s => s.trim()).filter(Boolean);

  if (symbols.length === 0) return json({ error: 'symbols パラメータが必要です' }, 400);

  // mode=light: 指数・為替など「現在値と前日比だけ」必要な軽量取得。
  //   5年分の日足を取らず当日(range=1d)だけ取得し、Finnhub経由も避けて高速化する。
  //   range=1d なら日足は当日1本のみ→前日終値は配列の len-2 ではなく meta.chartPreviousClose
  //   （＝本当の前営業日終値）から取られる。5d だと昨日の日足が null 欠損したとき
  //   「null除外して len-2」が一昨日を前日終値と誤認し、変動幅・変動率が壊れるため 1d にする。
  const mode = url.searchParams.get('mode');
  const range = url.searchParams.get('range') || (mode === 'light' ? '1d' : null);
  // highs=1 の時だけ5年/52週高値を取得（Yahoo追加呼び出し）。通常の価格更新は price のみ＝1銘柄1呼び出しに抑え、
  // Cloudflareの「1リクエストあたりサブリクエスト上限(約50)」超過で多数銘柄が失敗する問題を防ぐ。
  const withHighs = url.searchParams.get('highs') === '1';
  // ext=1: 米株のプレ/アフター価格を取得（Yahoo includePrePost）。現在値とは別に extPrice/extType を返す。
  const ext = url.searchParams.get('ext') === '1';
  // wk=1（mode=light のみ）: 前週終値 prevWeekClose も返す（ダッシュボードの指数「前週末比」用）。
  //   light は range=1d で先週の日足を含まないため、1銘柄につき range=1mo を1回追加で取る。指数・為替の数件だけに使う。
  const wk = url.searchParams.get('wk') === '1';

  const finnhubKey = context.env && context.env.FINNHUB_API_KEY;
  const out = {};
  // 同時実行を絞る（2026-08-13）。以前は symbols を全部 Promise.all で一斉に投げていたため、
  // 1リクエスト15銘柄でも Yahoo が 429 を返し、当たった銘柄だけ現在値・高値が空になった
  // （マーケットランキングで「売買代金だけあって現在値が—」の行が出る症状）。
  // 5並列＋yahooFetch のリトライで、実測の欠損がゼロになる。
  const POOL = 5;
  let next = 0;
  const worker = async () => {
    while (next < symbols.length) {
      const sym = symbols[next++];
      try {
        out[sym] = await fetchOne(sym, finnhubKey, { mode, range, withHighs, ext, wk });
      } catch (e) {
        out[sym] = { error: String(e && e.message || e) };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(POOL, symbols.length) }, worker));
  return json(out);
}

// Yahoo への GET（429・5xx は短いバックオフで最大2回リトライ）。
// リトライURLには連番を付ける: cf.cacheEverything を付けているため、失敗応答がエッジに
// キャッシュされて再試行が同じ失敗を引き当てるのを避ける。
async function yahooFetch(url, tag) {
  // Yahoo は「短時間に何度も叩く」と数秒間まとめて 429 を返す（本番実測: 50銘柄取得を
  // 連続2回まわすと2回目で3件が429）。待ちは秒オーダーまで伸ばし、揃って再試行して
  // また同時に弾かれないようジッタを入れる。
  const waits = [300, 900, 2000];
  for (let a = 0; ; a++) {
    // 再試行は query1 ↔ query2 を交互に使う（2026-12-02）。Yahoo の制限はホスト単位で掛かることがあり、
    // 同じホストを叩き直すだけでは全銘柄が429のまま→「株価が更新できない」になるため。
    const host = (a % 2 === 1) ? url.replace('://query1.', '://query2.') : url;
    const res = await fetch(a === 0 ? host : `${host}&_r=${a}`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; securities-manager/1.0)' },
      cf: { cacheTtl: 60, cacheEverything: true },
    });
    if (res.ok) return res;
    if (a >= waits.length || !(res.status === 429 || res.status >= 500)) throw new Error(`Yahoo ${res.status} (${tag})`);
    await new Promise(r => setTimeout(r, waits[a] + Math.floor(Math.random() * 250)));
  }
}

// シンボルの種別を判定
function symbolType(sym) {
  if (sym === 'USDJPY=X') return 'fx';
  // 投信: 8桁英数字.T（例: 0131103C.T）
  if (sym.endsWith('.T') && /^[0-9A-Z]{8}\.T$/.test(sym)) return 'fund';
  // 日本株: 4桁数字.T（例: 7203.T）
  if (sym.endsWith('.T') && /^\d{4}\.T$/.test(sym)) return 'jp';
  // 日本株（その他 .T 付き）
  if (sym.endsWith('.T')) return 'jp';
  return 'us';
}

async function fetchOne(symbol, finnhubKey, opts = {}) {
  const type = symbolType(symbol);
  // 米株のプレ/アフター取得（時間外列用）。Yahoo includePrePost で現在値＋時間外価格を返す
  if (opts.ext && type === 'us') return fetchUsExtended(symbol, finnhubKey);
  // 軽量モード: 高値不要・短期間のみ。Finnhub経由(米株3往復)を避けYahooの短期間取得に統一して高速化
  if (opts.mode === 'light') {
    const q = await fetchYahoo(symbol, type, opts.range || '1d', false);
    if (opts.wk) {
      try { const m = await fetchYahooChart(symbol, '1mo', '1d'); q.prevWeekClose = m.prevWeekClose; q.prevWeekCloseDate = m.prevWeekCloseDate; } catch (_) {}
    }
    return q;
  }
  if (type === 'us' && finnhubKey) return fetchFinnhub(symbol, finnhubKey, opts.withHighs);
  return fetchYahoo(symbol, type, opts.range, opts.withHighs);
}

// ---------- Finnhub（米株ほぼリアルタイム） ----------
// 通常(withHighs=false): Finnhub quote の1呼び出しのみ（サブリクエスト節約）。
// withHighs=true: 5年/52週高値のため Yahoo を1回だけ追加（計2呼び出し）。metric呼び出しは廃止。
async function fetchFinnhub(symbol, token, withHighs) {
  const quoteRes = await fetch(`https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(symbol)}&token=${token}`, {
    headers: { 'User-Agent': 'securities-manager/1.0' },
  });
  const q = quoteRes.ok ? await quoteRes.json().catch(() => ({})) : {};

  let high5y = null, high52w = null, high5yDate = null, high52wDate = null, prevDayPct = null, yq = null;
  let low1y = null, low3y = null, low1yDate = null, low3yDate = null, low5y = null, high10y = null, low10y = null;
  // 高値が必要な時のみ Yahoo を追加（高値は日中ほぼ不変なので毎回は取らない）。日足取得で5年高値＋前営業日比も得る。
  if (withHighs) {
    try {
      yq = await fetchYahooChart(symbol, '10y', '1d');
      high5y = yq.high5y || null; high52w = yq.high52w || null;
      high5yDate = yq.high5yDate; high52wDate = yq.high52wDate; prevDayPct = yq.prevDayPct;
      low1y = yq.low1y; low3y = yq.low3y; low1yDate = yq.low1yDate; low3yDate = yq.low3yDate;
      low5y = yq.low5y; high10y = yq.high10y; low10y = yq.low10y;
    } catch (_) { /* 失敗時は高値なし（クライアントが既存値を保持） */ }
  }

  // 価格: Finnhub が値を返さない銘柄（例: LDOS で c=0/null）は Yahoo にフォールバック（1呼び出し）
  let price = num(q.c), prevClose = num(q.pc), source = 'finnhub';
  if (price == null || price === 0) {
    if (yq && yq.price != null) { price = yq.price; prevClose = yq.prevClose ?? prevClose; source = 'yahoo(fallback)'; }
    else {
      // フォールバックは range=1mo のため high5y を入れてはいけない（1ヶ月高値で本物の5年高値を潰すと初回トリガーが過小になる）。価格・前日比のみ補完する。
      try { const y2 = await fetchYahooChart(symbol, '1mo', '1d'); if (y2.price != null) { price = y2.price; prevClose = y2.prevClose ?? prevClose; source = 'yahoo(fallback)'; if (prevDayPct == null) prevDayPct = y2.prevDayPct; } } catch (_) {}
    }
  }

  // 出来高: Finnhub quote には無いため、高値取得で Yahoo を引いた時(withHighs)だけ得られる。
  // 通常更新では null だが、クライアント側で前回値を保持するため日次の高値更新で更新される。
  return { price, prevClose, prevDayPct, high5y, high52w, high5yDate, high52wDate, low1y, low3y, low1yDate, low3yDate, low5y, high10y, low10y, currency: 'USD', source, volume: yq ? yq.volume : null, fetchedAt: new Date().toISOString() };
}

// ---------- 米株 プレ/アフター/夜間（時間外）----------
// Yahoo の includePrePost で当日分(5分足)を取得。現在値=レギュラー、extPrice=時間外の直近値。
// セッション判定は「直近の有効終値の米国東部時刻(ET)」で行う:
//   pre 4:00-9:30 / regular 9:30-16:00 / post 16:00-20:00 / night 21:00-翌4:00（2026-12-06〜 23時間取引の夜間セッション）
// レギュラー時間中の足だけは null（時間外ではない）。20:00-21:00 は休止なので来ない想定だが来たら post 扱い。
// 2026-12-07 時点で Yahoo は夜間の足を配信していない（pre/regular/post のみ）。配信が始まれば自動で night として拾う。
// Finnhub キーがあれば、夜間時間帯だけ quote を1回追加で引き、約定時刻 t が夜間セッションかつ Yahoo の直近足より新しければ採用する。
function etSession(sec) {
  const off = usEtDST(sec * 1000) ? -4 : -5;             // ET = UTC + off
  const et = new Date((sec + off * 3600) * 1000);
  const m = et.getUTCHours() * 60 + et.getUTCMinutes();
  if (m >= 240 && m < 570) return 'pre';                 // 4:00-9:30
  if (m >= 570 && m < 960) return 'regular';             // 9:30-16:00
  if (m >= 960 && m < 1260) return 'post';               // 16:00-21:00（20:00-21:00 は休止）
  return 'night';                                         // 21:00-翌4:00
}
async function fetchUsExtended(symbol, finnhubKey) {
  const u = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1d&interval=5m&includePrePost=true${bust()}`;
  const res = await yahooFetch(u, `ext ${symbol}`);
  const data = await res.json();
  const r = data && data.chart && data.chart.result && data.chart.result[0];
  if (!r) throw new Error('データなし');
  const meta = r.meta || {};
  const quote = r.indicators && r.indicators.quote && r.indicators.quote[0];
  const ts = r.timestamp || [];
  const closes = (quote && quote.close) || [];
  let li = -1;
  for (let i = closes.length - 1; i >= 0; i--) { if (typeof closes[i] === 'number') { li = i; break; } }
  let extType = null, extPrice = null, extAt = null, extSource = 'yahoo';
  if (li >= 0 && ts[li]) {
    const ses = etSession(ts[li]);
    if (ses !== 'regular') { extType = ses; extPrice = closes[li]; extAt = ts[li]; }
  }
  // 夜間時間帯は Finnhub の直近約定も確認（Yahoo が夜間未配信でも Finnhub が持っていれば拾う）
  let fh = null;
  if (finnhubKey && etSession(Math.floor(Date.now() / 1000)) === 'night') {
    try {
      const fr = await fetch(`https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(symbol)}&token=${finnhubKey}`, { headers: { 'User-Agent': 'securities-manager/1.0' } });
      const q = fr.ok ? await fr.json() : {};
      const c = num(q.c), t = num(q.t);
      if (c && t) {
        fh = { price: c, at: t, session: etSession(t) };
        if (fh.session === 'night' && (extAt == null || t > extAt)) { extType = 'night'; extPrice = c; extAt = t; extSource = 'finnhub'; }
      }
    } catch (_) { /* Finnhub 失敗時は Yahoo の値のまま */ }
  }
  return {
    price: num(meta.regularMarketPrice),       // レギュラー現在値（時間外中は当日の引け or 前日終値）
    prevClose: num(meta.chartPreviousClose ?? meta.previousClose),
    extPrice, extType,                          // 時間外価格と種別（pre/post/night）。レギュラー中は null
    extAt: extAt ? new Date(extAt * 1000).toISOString() : null, // 時間外価格の約定（足）時刻
    extSource,
    fh,                                         // 診断用: Finnhub quote の値・約定時刻・セッション（夜間時間帯のみ）
    currency: meta.currency || 'USD',
    source: 'yahoo-ext',
    fetchedAt: new Date().toISOString(),
  };
}

// ---------- Yahoo Finance ----------
// Finnhubキー無しの米株・日本株はこちら（1呼び出し）。withHighs=false の通常更新は短期間取得で軽く（高値はnull→クライアントが既存値保持）。
async function fetchYahoo(symbol, type, rangeOverride, withHighs) {
  // 高値が必要な時だけ長期間(5y/1y)。通常は短期間(1mo)で価格・前日比のみ。
  // highs=1 は10年日足（1/5/10年レンジ列用。5年高値・1/3年安値はその中の窓で算出）。
  const range = rangeOverride || (type === 'fund' ? '1y' : (withHighs ? '10y' : '1mo'));
  // 日足で取得する。週足だと chartPreviousClose が「前週終値」になり前日比が壊れるため。
  // 前日終値は日足の終値配列の最後から2番目を使う（下記 fetchYahooChart）。
  const interval = '1d';
  const q = await fetchYahooChart(symbol, range, interval);
  const wantHighs = withHighs && type !== 'fund';
  return {
    price:    q.price,
    prevClose: q.prevClose,
    prevCloseDate: q.prevCloseDate,  // 前日終値が付いた実際の引け日（休場反映）。range>=2dで取得時のみ
    prevDayPct: q.prevDayPct,   // 前営業日の値動き%（寄り付き前の前日比表示用）
    high5y:   wantHighs ? q.high5y : null,   // 通常更新では高値を返さない（クライアントが既存値を保持）
    high52w:  wantHighs ? q.high52w : null,
    high5yDate:  wantHighs ? q.high5yDate : null,   // 高値が付いた日（高値更新判定用）
    high52wDate: wantHighs ? q.high52wDate : null,
    low1y:    wantHighs ? q.low1y : null,    // 1年安値（通常更新では返さずクライアントが既存値を保持）
    low3y:    wantHighs ? q.low3y : null,    // 3年安値
    low1yDate:  wantHighs ? q.low1yDate : null,
    low3yDate:  wantHighs ? q.low3yDate : null,
    low5y:    wantHighs ? q.low5y : null,    // 5年安値（レンジ列用）
    high10y:  wantHighs ? q.high10y : null,  // 10年高値（レンジ列用）
    low10y:   wantHighs ? q.low10y : null,   // 10年安値（レンジ列用）
    currency: q.currency,
    source:   'yahoo',
    volume:   q.volume,     // 当日出来高（売買代金算出用）
    fundNav:  type === 'fund' ? q.price : null,     // 投信の場合は基準価額として扱う
    fetchedAt: new Date().toISOString(),
  };
}

async function fetchYahooChart(symbol, range, interval) {
  const u = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=${interval}${bust()}`;
  const res = await yahooFetch(u, symbol);
  const data = await res.json();
  const r = data && data.chart && data.chart.result && data.chart.result[0];
  if (!r) throw new Error('データなし');

  const meta = r.meta || {};
  const quotes = r.indicators && r.indicators.quote && r.indicators.quote[0];
  const highs = (quotes && quotes.high) || [];

  // 前日終値＝「現在値の営業日より前の、最後に存在する有効終値」。
  // 単純な len-2（null除外して最後から2番目）は、当日の日足が null（寄り付き直後）や
  // 昨日の日足が欠損していると一昨日を前日終値と誤認し、変動幅・変動率が壊れる
  // （指数^N225で実際に発生: 6/10欠損→6/09を前日終値と誤認し約-1420(-2.2%)と過大表示）。
  // そこで timestamp で「現在値の営業日」を特定し、それより前の日の最後の有効終値を選ぶ。
  const ts = r.timestamp || [];
  const closeArr = (quotes && quotes.close) || [];
  // 異常バーの除外: 上場廃止・再上場をまたぐ銘柄でYahooがダミー値を混入させることがある
  // （実測: 8303.T の廃止期間に 高値553億・出来高0 のバーが12本、meta.fiftyTwoWeekHigh まで553億に汚染）。
  // 終値の中央値から1000倍超/1000分の1未満に外れた値は実在の株価ではありえないため、そのバーの
  // 高値・安値・終値を null 化し、5年/52週高値・安値・前日終値・現在値のすべての算出から外す。
  const _sorted = closeArr.filter(x => typeof x === 'number' && x > 0).sort((a, b) => a - b);
  const med = _sorted.length ? _sorted[Math.floor(_sorted.length / 2)] : null;
  const sane = (x) => typeof x === 'number' && x > 0 && (!med || (x < med * 1000 && x > med / 1000));
  if (med && quotes) {
    for (let i = 0; i < closeArr.length; i++) {
      const vals = [quotes.high && quotes.high[i], quotes.low && quotes.low[i], closeArr[i]];
      if (vals.some(v => typeof v === 'number' && v > 0 && !sane(v))) {
        if (quotes.high) quotes.high[i] = null;
        if (quotes.low) quotes.low[i] = null;
        closeArr[i] = null;
      }
    }
  }
  const closes = closeArr.filter(c => typeof c === 'number');
  // 日付は取引所TZの暦日に正規化（UTCのままだと米株の夜間で日付がズレる）。gmtoffset(秒)を使う。
  const tzoff = (typeof meta.gmtoffset === 'number') ? meta.gmtoffset : 0;
  const dayOf = (t) => (typeof t === 'number') ? Math.floor((t + tzoff) / 86400) : null;
  const toDateTz = (t) => (typeof t === 'number') ? new Date((t + tzoff) * 1000).toISOString().slice(0, 10) : null;
  // 前日終値＝「取引所TZの“今日(暦日)”より前の、最後に存在する有効終値」。
  // 基準を regularMarketTime（＝データ最終セッション）ではなく現在の暦日にするのが要点。
  // でないと米株のプレ前・休場日に取得した時、最終バーが前営業日になり chartPreviousClose が2営業日前を
  // 指して前日終値が1日ズレる（例: Juneteenth(6/19)翌営業日に SPCX が6/17値=191.82になる事故。正は6/18=185）。
  const todayDay = Math.floor((Date.now() / 1000 + tzoff) / 86400);
  // 基準日(curDay) = 現在値(regularMarketPrice)が属するセッションの日。前日終値はその「前」の最後の終値。
  // regularMarketTime は現在値のセッション時刻を指す（場中=今日 / 寄り前・休場=直近セッション=金）ので、
  // これを基準にすると 場中→当日 vs 前日、寄り前/土日→直近セッション(金) vs その前(木) と常に正しい値動きになる。
  // ※以前は「todayへ引き上げる」補正を入れていたが、休場日・寄り付き前に 現在値==前日終値 となり前日比が
  //   全銘柄0%に潰れる副作用があった（土日/平日寄り前の両方で発生）ため撤去。場中の祝日翌営業日は
  //   regularMarketTime=当日になるので従来どおり前営業日が前日終値になる。
  let curDay = dayOf(meta.regularMarketTime);
  if (curDay == null) {
    for (let i = closeArr.length - 1; i >= 0; i--) if (typeof closeArr[i] === 'number') { curDay = dayOf(ts[i]); break; }
  }
  if (curDay == null) curDay = todayDay;
  let prevCloseArr = null, prevCloseTs = null;
  for (let i = closeArr.length - 1; i >= 0; i--) {
    if (typeof closeArr[i] !== 'number') continue;
    const d = dayOf(ts[i]);
    if (curDay == null || d == null || d < curDay) { prevCloseArr = closeArr[i]; prevCloseTs = ts[i] || null; break; }
  }
  const metaPrev = num(meta.regularMarketPreviousClose ?? meta.chartPreviousClose ?? meta.previousClose);
  const prevClose = prevCloseArr != null
    ? prevCloseArr
    : (sane(metaPrev) ? metaPrev : null); // metaの前日終値も異常値検証を通す
  const prevCloseDate = toDateTz(prevCloseTs); // 前日終値が付いた実際の引け日（休場を正しく反映）。配列から取れた時のみ
  // 前週終値＝「現在値の営業日(curDay)が属する週(月曜始まり・取引所TZ)より前の、最後の有効終値」。
  //   場中/平日=今週 vs 先週末、土日=直前の週(金) vs その前の週末。祝日で金曜休場なら木曜の終値になる。
  //   日数(1970-01-01=木)を +3 して7で割ると月曜始まりの週番号になる。range=1d では先週の足が無く null。
  const weekOf = (d) => Math.floor((d + 3) / 7);
  let prevWeekClose = null, prevWeekTs = null;
  for (let i = closeArr.length - 1; i >= 0; i--) {
    if (typeof closeArr[i] !== 'number') continue;
    const d = dayOf(ts[i]);
    if (d != null && weekOf(d) < weekOf(curDay)) { prevWeekClose = closeArr[i]; prevWeekTs = ts[i]; break; }
  }

  // 52週高値（直近52週の最大値）。高値が付いた日付も記録（高値更新判定で「前回購入後に高値更新したか」を見るため）
  const now = Date.now() / 1000;
  const yr52 = 52 * 7 * 24 * 3600;
  // 取得範囲は10年(range=10y)。5年高値は直近5年(=260週)の窓で算出し、10年高値は取得範囲全体の最大値。
  const win5y = 5 * yr52;
  let high52w = 0, high5y = 0, high10y = 0, high5yTs = null, high52wTs = null;
  highs.forEach((h, i) => {
    if (typeof h !== 'number') return;
    if (h > high10y) high10y = h;
    if (ts[i] && (now - ts[i]) < win5y && h > high5y) { high5y = h; high5yTs = ts[i] || null; }
    if (ts[i] && (now - ts[i]) < yr52 && h > high52w) { high52w = h; high52wTs = ts[i]; }
  });
  // 1年安値・3年安値（直近1年/3年の最小値）。安値が付いた日付も記録（情報表示用。判定には未使用）。
  // 5y日足を走査するので 1y=直近52週・3y=直近156週の窓で最小を取る。0/負・null は除外（無効値）。
  const lows = (quotes && quotes.low) || [];
  const win3y = 3 * yr52;
  let low1y = Infinity, low3y = Infinity, low5y = Infinity, low10y = Infinity, low1yTs = null, low3yTs = null;
  lows.forEach((l, i) => {
    if (typeof l !== 'number' || l <= 0 || !ts[i]) return;
    const age = now - ts[i];
    if (l < low10y) low10y = l;
    if (age < win5y && l < low5y) low5y = l;
    if (age < win3y && l < low3y) { low3y = l; low3yTs = ts[i]; }
    if (age < yr52 && l < low1y) { low1y = l; low1yTs = ts[i]; }
  });
  const toDate = (t) => (typeof t === 'number') ? new Date(t * 1000).toISOString().slice(0, 10) : null;

  // 現在値: regularMarketPrice が空なら終値配列の最後（当日 or 直近）で補完（取得漏れ防止）
  const price = (sane(num(meta.regularMarketPrice)) ? num(meta.regularMarketPrice) : null) ?? (closes.length ? closes[closes.length - 1] : null);
  // 前営業日の値動き%（＝前日終値の日の前日比）。寄り付き前(現在値==前日終値で0%)に「前営業日どうだったか」を表示するため。
  // = (前日終値 − その前の終値) / その前の終値。日足が3本以上ある時のみ。
  const prevDayPct = closes.length >= 3 ? (closes[closes.length - 2] - closes[closes.length - 3]) / closes[closes.length - 3] * 100 : null;
  return {
    price,
    prevClose: num(prevClose),
    prevCloseDate,
    prevDayPct,
    prevWeekClose: num(prevWeekClose),
    prevWeekCloseDate: toDateTz(prevWeekTs),
    // metaへのフォールバックも異常値検証を通す（8303.TではfiftyTwoWeekHigh自体が553億に汚染されていた）
    high5y:   high5y || (sane(num(meta.fiftyTwoWeekHigh)) ? num(meta.fiftyTwoWeekHigh) : null),
    high52w:  high52w || (sane(num(meta.fiftyTwoWeekHigh)) ? num(meta.fiftyTwoWeekHigh) : null),
    high5yDate:  toDate(high5yTs),   // 5年高値が付いた日（YYYY-MM-DD）
    high52wDate: toDate(high52wTs),  // 52週高値が付いた日
    low1y:    low1y === Infinity ? null : low1y,   // 1年安値
    low3y:    low3y === Infinity ? null : low3y,   // 3年安値
    low1yDate: toDate(low1yTs),      // 1年安値が付いた日
    low3yDate: toDate(low3yTs),      // 3年安値が付いた日
    low5y:    low5y === Infinity ? null : low5y,     // 5年安値（レンジ列用）
    high10y:  high10y || null,                       // 10年高値（レンジ列用）
    low10y:   low10y === Infinity ? null : low10y,   // 10年安値（レンジ列用）
    currency: meta.currency || null,
    // 当日出来高（売買代金=現在値×出来高）。meta.regularMarketVolume が無い場合は出来高配列の最後の有効値で補完
    volume: num(meta.regularMarketVolume) ?? (() => { const vs = (quotes && quotes.volume) || []; for (let i = vs.length - 1; i >= 0; i--) if (typeof vs[i] === 'number') return vs[i]; return null; })(),
    highs,
  };
}

// Yahoo への問い合わせURLに「分単位のキャッシュバスター」を付ける。
// ★実害があったため必須（2026-07-29）: 同じURL（特に range=1d）に対して丸1日古いレスポンスが返り続け、
//   日本株の前日比が壊れた（例: 278A.T が 現在値=10,380/前日終値=12,920＝どちらも1日前の値で -17.4% と誤表示。
//   正しくは 10,200/10,380 で -1.7%。9843.T・7011.T でも同時発生。同じ瞬間に生Yahooへ直接叩くと正常値が返る）。
// cf.cacheTtl=60 を指定しているのに解消しなかった＝エッジ/上流のどこかが古いオブジェクトを保持し続けていたため、
// URL自体を1分ごとに変える（＝キャッシュキーを変える）ことで確実に最新を取りに行く。1分粒度なので負荷は増えない。
function bust() { return `&_t=${Math.floor(Date.now() / 60000)}`; }
function num(v) { return (typeof v === 'number' && isFinite(v)) ? v : null; }
// 米国サマータイム（3月第2日曜〜11月第1日曜）判定（時間外セッション判定用）
function usEtDST(ms) {
  const d = new Date(ms), y = d.getUTCFullYear();
  const mar = new Date(Date.UTC(y, 2, 1)), start = Date.UTC(y, 2, 1 + ((7 - mar.getUTCDay()) % 7) + 7);
  const nov = new Date(Date.UTC(y, 10, 1)), end = Date.UTC(y, 10, 1 + ((7 - nov.getUTCDay()) % 7));
  return ms >= start && ms < end;
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'access-control-allow-origin': '*',
      'cache-control': 'no-store',
    },
  });
}
