/* HK Walker Copilot - Vanilla JS */
'use strict';
const KEY = 'hkwc.v1';
const _PC = { foodpanda: '#ec4899', KeeTa: '#facc15', Deliveroo: '#06b6d4' };
const PCOLOR = new Proxy(_PC, { get: (o, k) => { if (typeof k !== 'string') return undefined; if (o[k]) return o[k]; let h = 0; for (const c of k) h = (h * 31 + c.charCodeAt(0)) % 360; return `hsl(${h},70%,60%)`; } });
const DEFAULT_DISTRICTS = ['荃灣', '青衣', '葵涌', '旺角', '沙田'];
// 面額（單位：$0.1，避免浮點誤差）
const DENOMS = [10000, 5000, 1000, 500, 200, 100, 50, 20, 10, 5];
// 預留第 5 個分頁：伏位雷達（hidden:true = 暫不顯示，日後改 false 即可）
const TABS = [
  { id: 'nav', label: '駁腳導航', icon: 'M12 2l9 20-9-5-9 5z' },
  { id: 'earn', label: '時薪記帳', icon: 'M12 1v22M17 5H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6' },
  { id: 'cod', label: 'COD 找續', icon: 'M2 6h20v12H2zM12 9a3 3 0 100 6 3 3 0 000-6z' },
  { id: 'alarm', label: '更份鬧鐘', icon: 'M12 6v6l4 2M12 3a9 9 0 100 18 9 9 0 000-18z' },
  { id: 'radar', label: '伏位雷達', icon: 'M12 12m-2 0a2 2 0 104 0 2 2 0 10-4 0M12 3a9 9 0 019 9', hidden: true }
];

const defaults = () => ({
  tab: 'earn',
  theme: 'dark',
  districts: [...DEFAULT_DISTRICTS],
  platforms: ['foodpanda', 'KeeTa'],
  bus: { favs: [], cache: {}, cacheV: 4 },
  pick: { platform: 'foodpanda', district: DEFAULT_DISTRICTS[0], baseMap: 'dark', layers: { cool: false, cover: true, lift: false, steps: false } },
  session: null, // {id, start, platform, district, income, orders, fare}
  history: [],
  ledger: [], // [{id, type:'income'|'expense', amount, category, title, note, ts, timeStr, lat, lng, zone, platform, shiftId}]
  cod: { total: 0, platform: 'foodpanda', limits: { foodpanda: 600, KeeTa: 600 }, log: [] },
  shifts: [],
  alarmDefaults: { leaveMin: 30, bookRemind: 5 },
  weeklyGrab: { enabled: true, batch: 'b6', day: 3, time: '21:00', remindMin: 5, fired: {} }
});

let S = load();
const ui = { eta: {}, picker: null, owed: '', paid: '', field: 'owed', modal: false, navDistrict: null, showPast: false, earnMode: 'income', expCat: '九巴 / 龍運', txModal: null, txEdit: false, txDelConfirm: false };

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY));
    return sanitize(merge(defaults(), raw || {}));
  } catch (e) { return defaults(); }
}
function merge(base, extra) {
  for (const k in base) {
    if (extra[k] === undefined || extra[k] === null) continue;
    if (base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])) base[k] = merge(base[k], extra[k]);
    else base[k] = extra[k];
  }
  for (const k in extra) if (base[k] === undefined) base[k] = extra[k];
  return base;
}
function sanitize(s) {
  if (!['dark', 'light', 'system'].includes(s.theme)) s.theme = 'dark';
  if (!Array.isArray(s.history)) s.history = [];
  if (!Array.isArray(s.ledger)) s.ledger = [];
  if (s.session && !s.session.id) s.session.id = uid();
  if (!Array.isArray(s.platforms) || !s.platforms.length) s.platforms = ['foodpanda', 'KeeTa'];
  if (!s.bus || typeof s.bus !== 'object') s.bus = { favs: [], cache: {}, cacheV: 4 };
  if (!Array.isArray(s.bus.favs)) s.bus.favs = [];
  if (!s.bus.cache) s.bus.cache = {};
  if (s.bus.cacheV !== 5) { s.bus.cache = {}; s.bus.cacheV = 5; } // 路線分組更新：清除舊配對快取
  if (!s.pick.layers || typeof s.pick.layers !== 'object') s.pick.layers = { cool: false, cover: true, lift: false, steps: false };
  if (!['dark', 'liberty', 'sat'].includes(s.pick.baseMap)) s.pick.baseMap = 'dark';
  if (!s.weeklyGrab || typeof s.weeklyGrab !== 'object') s.weeklyGrab = { enabled: true, batch: 'b6', day: 3, time: '21:00', remindMin: 5, fired: {} };
  if (typeof s.weeklyGrab.day !== 'number') s.weeklyGrab.day = 3;
  if (!s.weeklyGrab.time) s.weeklyGrab.time = '21:00';
  if (!s.weeklyGrab.batch) s.weeklyGrab.batch = (s.weeklyGrab.day === 3 && s.weeklyGrab.time === '21:00') ? 'b6' : 'custom';
  if (typeof s.weeklyGrab.remindMin !== 'number') s.weeklyGrab.remindMin = 5;
  if (!s.weeklyGrab.fired || typeof s.weeklyGrab.fired !== 'object') s.weeklyGrab.fired = {};
  s.platforms.forEach(p => { if (!(s.cod.limits[p] > 0)) s.cod.limits[p] = 600; });
  if (!s.platforms.includes(s.pick.platform)) s.pick.platform = s.platforms[0];
  if (!s.platforms.includes(s.cod.platform)) s.cod.platform = s.platforms[0];
  return s;
}
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(S));
  } catch (_) {
    // 若地圖或站點快取佔滿配額，自動清理快取後重試，絕不阻塞開工／記帳
    try {
      ['hkwc.cache', 'hkwc.kmbStops.v1', 'hkwc.ctbStops.v1', 'hkwc.nlbStops.v1', 'hkwc.gmbStops.v1'].forEach(k => localStorage.removeItem(k));
      localStorage.setItem(KEY, JSON.stringify(S));
    } catch (e2) { /* 無痕模式或配額極低時仍保持記憶體狀態正常運作 */ }
  }
}

/* ---------- theme ---------- */
const _mqLight = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;
const isLightTheme = () => S.theme === 'light' || (S.theme === 'system' && !!(_mqLight && _mqLight.matches));
function applyTheme(syncMap = false) {
  const light = isLightTheme();
  document.documentElement.dataset.theme = light ? 'light' : 'dark';
  document.documentElement.classList.toggle('light-theme', light);
  if (document.body) document.body.classList.toggle('light-theme', light);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = light ? '#F4F5F7' : '#0a0a0a';
  const qb = $('#themeQuickBtn');
  if (qb) {
    qb.textContent = light ? '🌙' : '☀️';
    qb.title = light ? '切換至暗黑模式' : '切換至淺色模式';
    qb.setAttribute('aria-label', qb.title);
  }
  if (syncMap) {
    const targetBase = light ? 'liberty' : 'dark';
    if (S.pick.baseMap !== targetBase) {
      S.pick.baseMap = targetBase;
      save();
      if (ui.map) applyBaseMap();
    }
  } else if (light && S.pick.baseMap === 'dark') {
    S.pick.baseMap = 'liberty';
  } else if (!light && S.pick.baseMap === 'liberty') {
    S.pick.baseMap = 'dark';
  }
  if (ui.mapHost) { syncPitchBtn(); syncLayerBtns(); syncMapSideBtns(); }
}
if (_mqLight && _mqLight.addEventListener) {
  _mqLight.addEventListener('change', () => { if (S.theme === 'system') applyTheme(true); });
}

/* ---------- helpers ---------- */
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const r2 = n => Math.round(n * 100) / 100;
const money = n => (n < 0 ? '-' : '') + 'HK$' + Math.abs(r2(n)).toLocaleString('en-HK', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const pad = n => String(n).padStart(2, '0');
const fmtDur = ms => { ms = Math.max(0, ms); const s = Math.floor(ms / 1000); return `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s % 3600 / 60))}:${pad(s % 60)}`; };
const fmtHrs = h => r2(h).toFixed(1) + 'h';
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const pdot = p => `<span class="inline-block w-3 h-3 rounded-full align-middle" style="background:${PCOLOR[p] || '#888'}"></span>`;
function toast(msg, ms = 3500) {
  const el = document.createElement('div');
  el.className = 'pointer-events-auto toast-item rounded-2xl px-4 py-3 font-bold shadow-xl max-w-sm';
  el.textContent = msg; $('#toast').appendChild(el);
  setTimeout(() => el.remove(), ms);
}
function calc(income, orders, fare, ms) {
  const h = ms / 3600000, net = income - fare;
  return { h, net, netHr: h > 0 ? net / h : 0, ordHr: h > 0 ? orders / h : 0, perOrder: orders > 0 ? net / orders : 0 };
}

/* ---------- render core ---------- */
function render() {
  $('#nav').innerHTML = TABS.filter(t => !t.hidden).map(t => `
    <button class="navbtn ${S.tab === t.id ? 'on' : ''}" data-act="tab" data-id="${t.id}">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${t.icon}"/></svg>${t.label}
    </button>`).join('');
  const views = { nav: viewNav, earn: viewEarn, cod: viewCod, alarm: viewAlarm };
  $('#app').innerHTML = (views[S.tab] || viewEarn)();
  renderModal();
  updateLive();
  mountMap();
}

/* ================= 駁腳導航 ================= */
const API = { kmb: 'https://data.etabus.gov.hk/v1/transport/kmb', ctb: 'https://rt.data.gov.hk/v2/transport/citybus', gmb: 'https://data.etagmb.gov.hk', mtrb: 'https://rt.data.gov.hk/v1/transport/mtr/bus/getSchedule', nlb: 'https://rt.data.gov.hk/v2/transport/nlb' };
const CO = { KMB: { name: '九巴', color: '#ef4444' }, CTB: { name: '城巴', color: '#facc15' }, NLB: { name: '嶼巴', color: '#0ea5e9' }, GMB: { name: '專線小巴', color: '#22c55e' }, MTRB: { name: '港鐵巴士', color: '#a855f7' } };
const GMB_REGION = { NT: '新界', KLN: '九龍', HKI: '港島' };
const REGIONS = ['新界西', '新界東及離島', '九龍', '港島'];
/* 全港 34 個 foodpanda 官方 Walker 區域預設資料庫：
   groups = 駁腳路線（kws＝站名關鍵字自動配對 stop_id；GMB 第3項＝地區 NT/KLN/HKI 過濾；
   港鐵巴士用去程首站 -U010）；guides = 行路攻略卡（cover 綠卡／slope 紅卡／info 提示） */
const C = (title, tip, origin, dests) => ({ type: 'cover', title, tip, origin, dests: dests || [] });
const SL = (title, tip, origin, dests) => ({ type: 'slope', title, tip, origin, dests: dests || [] });
const IN = (title, tip) => ({ type: 'info', title, tip, dests: [] });
const MT = rs => ({ fixed: true, routes: rs.map(r => ['MTRB', r]) });
const AREAS = [
  /* ---- 一、新界西（7 區）---- */
  { name: '荃灣', fp: 'Tsuen wan walker', c: [22.3731, 114.117], region: '新界西', alias: [], groups: [
      { title: '荃灣站 → 荃景圍（荃威／荃灣中心）', kws: ['荃灣站'], keywords: ['荃景圍', '荃威', '荃灣中心', '千里台', '翠豐臺', '荃德'], routes: [['KMB', '39M'], ['KMB', '39A']] },
      { title: '荃灣站 → 象山邨', kws: ['荃灣站'], keywords: ['象山', '城門谷', '老圍', '二陂圳'], routes: [['KMB', '32M']] },
      { title: '如心廣場／荃灣站 → 梨木樹／石圍角', kws: ['如心廣場', '荃灣站'], keywords: ['梨木樹', '石圍角', '寧峰苑', '和宜合', '昌榮路'], routes: [['KMB', '36'], ['KMB', '36M']] },
      { title: '荃灣專線小巴', kws: ['荃灣站', '荃灣西站', '荃灣'], keywords: ['荃灣西', '麗城', '象山', '石圍角', '梨木樹', '老圍'], routes: [['GMB', '95', 'NT'], ['GMB', '84', 'NT'], ['GMB', '94', 'NT']] }],
    guides: [
      C('荃灣站 ↔ 荃灣廣場 ↔ 如心廣場 ↔ 海之戀／映日灣', '全天候有蓋天橋網全平路。', '荃灣站', ['荃灣廣場', '如心廣場', '海之戀', '映日灣']),
      IN('沙咀道／咸田街', '有打斜過馬路，注意交通。'),
      SL('荃景圍（荃威／荃灣中心）、象山邨、梨木樹邨、石圍角高座', '極斜上山黑點，務必搭九巴 39M/39A、32M、36/36M 或小巴 95/84/94 上山。', '荃灣站', ['荃景圍', '象山邨', '梨木樹邨', '石圍角邨'])] },
  { name: '葵涌', fp: 'Kwai chung walker', c: [22.3567, 114.1273], region: '新界西', alias: ['葵芳', '葵興'], groups: [
      { title: '葵芳站／光輝圍 → 石籬／石蔭／安蔭／梨木樹／寧峰苑', kws: ['葵芳站', '光輝圍'], keywords: ['石籬', '石蔭', '安蔭', '梨木樹', '寧峰苑', '大白田', '北葵涌', '石歡', '石榮', '石祥'], routes: [['KMB', '31M'], ['KMB', '235M'], ['KMB', '36']] },
      { title: '葵興站 → 葵盛西／葵盛東', kws: ['葵興站'], keywords: ['葵盛', '葵盛西', '葵盛東', '葵聯', '高盛臺'], routes: [['KMB', '37'], ['KMB', '37M']] },
      { title: '往葵涌邨', kws: ['葵芳站', '葵興站'], keywords: ['葵涌邨', '大窩口', '葵馥苑'], routes: [['KMB', '44M']] }],
    guides: [
      C('新都會廣場 ↔ 葵涌廣場 ↔ 葵芳站', '全有蓋天橋；葵興工廈區全平路。', '新都會廣場', ['葵涌廣場', '葵芳站']),
      SL('石籬邨、石蔭邨、安蔭邨、葵盛西邨、葵涌邨高座', '山坡斜路多且多樓梯，建議搭九巴 31M/235M、37/37M、44M。', '葵芳站', ['石籬邨', '石蔭邨', '安蔭邨', '葵盛西邨', '葵涌邨'])] },
  { name: '青衣', fp: 'Tsing yi walker', c: [22.358, 114.108], region: '新界西', alias: [], groups: [
      { title: '青衣站 → 長宏／長亨／青華苑', kws: ['青衣站'], keywords: ['長宏', '長亨', '亨緻', '亨業', '亨俊', '亨怡', '青華苑', '寮肚'], routes: [['KMB', '42M'], ['KMB', '248M']] },
      { title: '青衣專線小巴', kws: ['青衣站', '青衣'], keywords: ['長宏', '長亨', '青華', '美景', '長青', '青衣南'], routes: [['GMB', '407', 'NT'], ['GMB', '409', 'NT']] }],
    guides: [
      C('青衣城一期／二期 ↔ 盈翠半島、灝景灣、青衣邨、長安邨', '全有蓋天橋直達。', '青衣城', ['盈翠半島', '灝景灣', '青衣邨', '長安邨']),
      SL('長亨邨、長宏邨、青華苑', '大斜路，建議青衣站轉巴士 42M/248M 或小巴 407/409 上山。', '青衣站', ['長亨邨', '長宏邨', '青華苑']),
      IN('盈翠半島／灝景灣', '需登記身份證及轉客貨 Lift。')] },
  { name: '屯門', fp: 'Tuen mun walker', c: [22.391, 113.977], region: '新界西', alias: [], groups: [
      { title: '屯門站 → 景峰／大興／黃金海岸（港鐵巴士）', keywords: ['景峰', '大興', '黃金海岸', '富泰', '山景', '掃管笏'], ...MT(['K51', 'K52']) }],
    guides: [
      IN('區內駁腳輕鐵', '平地善用輕鐵 505 / 507 / 614。'),
      C('V City ↔ 屯門市廣場 ↔ 時代廣場', '全有蓋天橋網。', 'V City', ['屯門市廣場', '時代廣場']),
      SL('景峰花園、大興半山屋苑、山景高座', '半山斜路黑點，建議搭輕鐵或港鐵巴士 K51/K52。', '屯門站', ['景峰花園', '大興邨', '山景邨'])] },
  { name: '元朗', fp: 'Yuen long walker', c: [22.4452, 114.035], region: '新界西', alias: [], groups: [
      { title: '元朗站（港鐵巴士）', keywords: ['朗屏', '水邊圍', '屏山', '大棠', '十八鄉', '流浮山'], ...MT(['K65', 'K66', 'K68']) }],
    guides: [
      IN('大馬路輕鐵', '元朗大馬路沿線善用輕鐵駁腳。'),
      C('形點 YOHO Mall I & II ↔ 元朗站', '有蓋天橋；元朗大馬路全平地。', '形點', ['元朗站']),
      SL('朗屏／水邊圍周邊低密度村屋', '門牌分散、無 Lift，預留較多步行時間。', '元朗站', ['朗屏邨', '水邊圍邨'])] },
  { name: '天水圍', fp: 'Tin shui wai walker', c: [22.4582, 114.0033], region: '新界西', alias: [], groups: [
      { title: '天水圍（港鐵巴士）', keywords: ['天恒', '天逸', '天晴', '天富', '天悅', '嘉湖'], ...MT(['K73', 'K76']) }],
    guides: [
      IN('區內極密駁腳神器', '善用輕鐵 705 / 706 循環線及港鐵巴士 K73 / K76。'),
      C('+WOO 嘉湖、天盛商場、頌富商場', '全平地大馬路與寬闊單車徑旁行人路，幾乎無大斜路（僅個別天橋上落斜）。', '天水圍站', ['嘉湖山莊', '天盛商場', '頌富商場'])] },
  { name: '東涌', fp: 'Tung chung walker', c: [22.2891, 113.9412], region: '新界西', alias: [], groups: [
      { title: '東涌站 → 逸東邨／滿東邨／迎東邨（嶼巴）', kws: ['東涌站', '逸東'], keywords: ['逸東', '滿東', '迎東', '裕東', '昇薈', '映灣園', '藍天海岸', '北大嶼山醫院'], routes: [['NLB', '38'], ['NLB', '37M'], ['NLB', '37'], ['NLB', '37H'], ['NLB', '38X'], ['NLB', '39M'], ['NLB', '34']] }],
    guides: [
      C('東薈城名店倉 ↔ 港鐵東涌站 ↔ 映灣園／藍天海岸', '有蓋通道連接。', '東涌站', ['東薈城', '映灣園', '藍天海岸']),
      SL('滿東邨／逸東邨／迎東邨', '非斜路但步距極長（1.5–2km），強烈建議搭嶼巴 38/37M/37/37H/39M。', '東涌站', ['逸東邨', '滿東邨', '迎東邨'])] },

  /* ---- 二、新界東及離島（10 區）---- */
  { name: '沙田', fp: 'Sha tin walker', c: [22.3825, 114.188], region: '新界東及離島', alias: [], groups: [
      { title: '沙田站 → 火炭穗禾苑／周邊', kws: ['沙田站'], keywords: ['穗禾', '火炭', '駿景', '銀禧', '禾輋', '瀝源'], routes: [['KMB', '81K'], ['KMB', '88K']] }],
    guides: [
      C('新城市廣場 ↔ 連城廣場 ↔ 偉華中心／沙田中心／瀝源邨', '全冷氣天橋網，全港最舒服步兵區之一。', '新城市廣場', ['連城廣場', '偉華中心', '沙田中心', '瀝源邨']),
      SL('火炭穗禾苑（極斜）、禾輋／瀝源周邊天橋', '火炭穗禾苑極斜，必須搭九巴 81K 上山。', '沙田站', ['穗禾苑', '禾輋邨'])] },
  { name: '大圍', fp: 'Tai wai walker', c: [22.373, 114.1788], region: '新界東及離島', alias: [], groups: [
      { title: '大圍站 → 隆亨／新翠／美林／美田', kws: ['大圍站', '大圍'], keywords: ['隆亨', '新翠', '美林', '美田', '顯徑', '世界花園'], routes: [['KMB', '80K'], ['KMB', '81K'], ['KMB', '88K']] },
      { title: '大圍站駁腳小巴（往美田／半山）', kws: ['大圍站'], keywords: ['美田', '美松', '香粉寮', '銅鑼灣山'], routes: [['GMB', '63K', 'NT']] }],
    guides: [
      C('圍方 The Wai ↔ 大圍站 ↔ 金禧花園／富嘉花園', '全平地天橋連接。', '大圍站', ['圍方', '金禧花園', '富嘉花園']),
      SL('隆亨邨、新翠邨高處、美林邨／美田邨斜路', '上山斜路多，建議搭九巴 80K/81K/88K 或小巴 63K。', '大圍站', ['隆亨邨', '新翠邨', '美林邨', '美田邨'])] },
  { name: '馬鞍山', fp: 'Ma on shan walker', c: [22.4244, 114.2317], region: '新界東及離島', alias: [], groups: [
      { title: '馬鞍山 → 耀安／恒安／錦英苑', kws: ['馬鞍山', '馬鞍山市中心'], keywords: ['錦英', '耀安', '恒安', '利安', '錦龍', '富寶'], routes: [['KMB', '87K'], ['KMB', '87D'], ['KMB', '40X']] },
      { title: '馬鞍山專線小巴', kws: ['馬鞍山', '大學站'], keywords: ['錦英', '利安', '迎海', '烏溪沙', '頌安'], routes: [['GMB', '807A', 'NT'], ['GMB', '808', 'NT']] }],
    guides: [
      C('新港城中心 ↔ 馬鞍山廣場 ↔ 海柏花園', '全有蓋冷氣天橋網。', '馬鞍山站', ['新港城中心', '馬鞍山廣場', '海柏花園']),
      SL('耀安／恒安半山、錦英苑（大斜路）', '大斜路，建議搭九巴 87K/87D/40X 或小巴 807A/808。', '馬鞍山站', ['錦英苑', '耀安邨', '恒安邨'])] },
  { name: '馬料水', fp: 'Ma liu shui walker', c: [22.4196, 114.2103], region: '新界東及離島', alias: ['中大', '科學園'], groups: [
      { title: '大學站 → 科學園', kws: ['大學站'], keywords: ['科學園', '白石角', '天賦海灣', '海日灣', '雲滙'], routes: [['KMB', '272K']] }],
    guides: [
      IN('香港中文大學校巴', '中大校園極斜，務必轉乘中大校巴上山，切忌純步行。'),
      C('香港科學園（一期至三期）', '全平地有蓋連廊。', '大學站', ['香港科學園']),
      SL('香港中文大學山城', '極斜山城，切忌純步行。', '大學站', ['香港中文大學'])] },
  { name: '大埔', fp: 'Tai po walker', c: [22.445, 114.17], region: '新界東及離島', alias: [], groups: [
      { title: '大埔墟站 → 運頭塘／富亨', kws: ['大埔墟站'], keywords: ['運頭塘', '富亨', '德雅苑', '頌雅', '那打素'], routes: [['KMB', '71K'], ['KMB', '71A']] },
      { title: '大埔墟站（港鐵巴士）', keywords: ['富善', '八號花園', '半山洲', '大埔中心'], ...MT(['K12', 'K17']) }],
    guides: [
      C('大埔超級城、大埔中心一帶', '全平路。', '大埔墟站', ['大埔超級城', '大埔中心']),
      IN('大埔太和路／翠樂街', '有打斜過馬路。'),
      SL('運頭塘高處、德雅苑、半山洲', '斜路黑點，建議搭九巴 71K/71A 或港鐵巴士 K12/K17。', '大埔墟站', ['運頭塘邨', '德雅苑', '半山洲'])] },
  { name: '上水', fp: 'Sheung shui walker', c: [22.5011, 114.1277], region: '新界東及離島', alias: ['粉嶺'], groups: [
      { title: '上水站 → 天平／太平／粉嶺', kws: ['上水總站', '上水站', '上水'], keywords: ['天平', '太平', '清河', '祥龍', '粉嶺', '華明', '雍盛'], routes: [['KMB', '70K'], ['KMB', '270A'], ['KMB', '273A']] }],
    guides: [
      C('上水廣場 ↔ 龍豐廣場 ↔ 新都廣場', '全有蓋天橋網。', '上水站', ['上水廣場', '龍豐廣場', '新都廣場']),
      SL('天平邨、太平邨', '距離偏長，建議搭九巴 70K/270A/273A 節省體力。', '上水站', ['天平邨', '太平邨'])] },
  { name: '將軍澳', fp: 'Tseung kwan o walker', c: [22.3075, 114.26], region: '新界東及離島', alias: ['寶琳', '坑口', '調景嶺'], groups: [
      { title: '寶琳站 → 翠林／康盛花園', kws: ['寶琳站', '寶林'], keywords: ['翠林', '康盛', '景明', '寶琳半山'], routes: [['KMB', '95M'], ['KMB', '98A']] },
      { title: '將軍澳專線小巴', kws: ['將軍澳站', '寶琳站'], keywords: ['翠林', '康盛', '景明', '寶林'], routes: [['GMB', '15M', 'NT']] }],
    guides: [
      C('將軍澳站、坑口、調景嶺、PopCorn', '全平地有蓋天橋網。', '將軍澳站', ['PopCorn', '坑口站', '調景嶺站']),
      IN('寶邑路／唐俊街', '有打斜過馬路。'),
      SL('寶琳半山（翠林邨、康盛花園、景明苑）', '上山斜路黑點，建議搭九巴 95M/98A 或小巴 15M。', '寶琳站', ['翠林邨', '康盛花園', '景明苑'])] },
  { name: '日出康城', fp: 'Lohas park walker', c: [22.2957, 114.2699], region: '新界東及離島', alias: ['康城'], groups: [
      { title: '康城站 → 將軍澳／工業邨', kws: ['康城站', '日出康城'], keywords: ['康城', '領都', '首都', '晉海', 'MALIBU', 'MONTARA', 'MARINI', 'SEA TO SKY', '工業邨'], routes: [['KMB', '98'], ['KMB', '298E']] },
      { title: '康城站 → 峻瀅（小巴）', kws: ['康城站', '日出康城'], keywords: ['峻瀅', '石角路'], routes: [['GMB', '113', 'NT']] }],
    guides: [
      C('The LOHAS 康城商場 ↔ 港鐵站及各期平台', '無斜路，全有蓋通道直通各期平台（但屋苑範圍極大，行去各期入口遠）。', '康城站', ['The LOHAS', '峻瀅'])] },
  { name: '西貢', fp: 'Sai kung walker', c: [22.3814, 114.2705], region: '新界東及離島', alias: [], groups: [
      { title: '西貢總站 → 孟公屋／大網仔路', kws: ['西貢'], keywords: ['孟公屋', '大網仔', '白沙灣', '匡湖居', '清水灣'], routes: [['KMB', '92'], ['KMB', '99'], ['KMB', '299X']] },
      { title: '西貢專線小巴', kws: ['西貢'], keywords: ['孟公屋', '大網仔', '白沙灣', '坑口'], routes: [['GMB', '1', 'NT'], ['GMB', '1A', 'NT'], ['GMB', '101M', 'NT']] }],
    guides: [
      C('西貢市中心海傍廣場、親民街一帶', '全平路。', '西貢市中心', ['西貢海傍廣場', '親民街']),
      SL('孟公屋、大網仔路半山村屋', '半山斜路及村屋分散，建議搭九巴 92/99/299X 或小巴 1/1A/101M。', '西貢市中心', ['孟公屋', '大網仔路'])] },
  { name: '愉景灣', fp: 'Discovery bay walker', c: [22.296, 114.0155], region: '新界東及離島', alias: [], groups: [],
    guides: [
      IN('愉景灣區內巴士', '搭愉景灣區內巴士 4 / 9 號（碼頭往半山；區內巴士暫未有政府公開 ETA）。'),
      C('愉景廣場 ↔ 愉景灣碼頭', '平地為主。', '愉景灣碼頭', ['愉景廣場']),
      SL('愉景灣半山屋苑', '依山而建，多斜路及長樓梯，建議搭 4/9 號巴士。', '愉景灣碼頭', ['愉景北商場'])] },

  /* ---- 三、九龍區（10 區）---- */
  { name: '旺角', fp: 'Mongkok walker', c: [22.3193, 114.1694], region: '九龍', alias: ['油麻地', '太子'], groups: [
      { title: '旺角／油麻地 → 何文田（愛民邨／何文田邨）', kws: ['旺角', '油麻地'], keywords: ['何文田', '愛民', '俊民苑', '窩打老道山', '常盛街', '忠孝街'], routes: [['KMB', '7B'], ['KMB', '8'], ['KMB', '45']] }],
    guides: [
      C('旺角、太子、油麻地', '100% 棋盤式全平地。', '旺角站', []),
      IN('西洋菜南街／山東街', '有打斜過馬路；旺角舊式唐樓多無 Lift 需行樓梯。'),
      SL('何文田山（愛民邨、何文田邨）', '上山斜路，建議搭九巴 7B/8/45。', '旺角站', ['愛民邨', '何文田邨'])] },
  { name: '尖沙咀', fp: 'Tst walker', c: [22.297, 114.1722], region: '九龍', alias: [], groups: [
      { title: '尖沙咀碼頭 → 紅磡／何文田', kws: ['尖沙咀碼頭', '尖沙咀'], keywords: ['天文台道', '山林道', '柯士甸', '紅磡', '何文田', '愛民'], routes: [['KMB', '5'], ['KMB', '8'], ['KMB', '8A'], ['KMB', '28']] }],
    guides: [
      C('海港城、K11 MUSEA、The ONE', '全平地冷氣通道。', '尖沙咀站', ['海港城', 'K11 MUSEA', 'The ONE']),
      SL('天文台道、山林道、柯士甸山道', '斜路黑點，留意爬升。', '尖沙咀站', ['天文台道', '山林道'])] },
  { name: '土瓜灣', fp: 'To kwa wan walker', c: [22.3125, 114.1885], region: '九龍', alias: ['紅磡', '黃埔'], groups: [
      { title: '土瓜灣／紅磡 → 何文田／馬頭圍', kws: ['紅磡', '土瓜灣', '黃埔'], keywords: ['何文田山', '高山道', '樂民', '馬頭圍', '家維', '紅磡邨'], routes: [['KMB', '5C'], ['KMB', '11K'], ['KMB', '21'], ['KMB', '85X']] }],
    guides: [
      C('馬頭圍道、土瓜灣道、黃埔花園', '全平地。', '土瓜灣站', ['黃埔花園', '馬頭圍道']),
      SL('何文田山道、高山道公園周邊斜路', '斜路黑點，建議搭九巴 5C/11K/21/85X。', '土瓜灣站', ['何文田山道', '高山道公園'])] },
  { name: '九龍城', fp: 'Kowloon city walker', c: [22.3282, 114.1912], region: '九龍', alias: ['啟德'], groups: [
      { title: '九龍城／啟德 → 九龍塘半山', kws: ['九龍城', '啟德'], keywords: ['九龍塘', '喇沙利道', '界限街', '太子道西', '啟德', '晴朗', '德朗'], routes: [['KMB', '1'], ['KMB', '1A'], ['KMB', '11D'], ['KMB', '22M']] }],
    guides: [
      C('九龍城廣場、衙前圍道、啟德 AIRSIDE', '全平地。', '啟德站', ['AIRSIDE', '九龍城廣場']),
      SL('衙前圍道以北（九龍塘半山／喇沙利道斜路）', '上斜黑點，建議搭巴士。', '九龍城廣場', ['喇沙利道'])] },
  { name: '九龍灣', fp: 'Kowloon bay walker', c: [22.3233, 114.2141], region: '九龍', alias: [], groups: [
      { title: '九龍灣 → 彩福邨／彩德邨／彩盈邨', kws: ['九龍灣站', '九龍灣'], keywords: ['彩福', '彩德', '彩盈', '彩霞', '佐敦谷', '牛頭角上'], routes: [['KMB', '2X'], ['KMB', '28B'], ['KMB', '13X']] },
      { title: '九龍灣專線小巴', kws: ['九龍灣站', '九龍灣'], keywords: ['彩福', '彩德', '彩盈', '麗晶', '坪石'], routes: [['GMB', '83M', 'KLN'], ['GMB', '111', 'KLN']] }],
    guides: [
      C('德福廣場 ↔ 淘大商場 ↔ 九龍灣站', '全有蓋天橋；零碳天地／常悅道工廈全平路。', '九龍灣站', ['德福廣場', '淘大商場', '零碳天地']),
      SL('彩福邨、彩德邨、彩盈邨', '山坡極高，建議搭九巴 2X/28B/13X 或小巴 83M/111。', '九龍灣站', ['彩福邨', '彩德邨', '彩盈邨'])] },
  { name: '觀塘', fp: 'Kwun tong walker', c: [22.312, 114.226], region: '九龍', alias: [], groups: [
      { title: '觀塘站 → 安泰／安達／寶達', kws: ['觀塘站', '觀塘'], keywords: ['安達', '安泰', '寶達', '安秀道', '翠屏', '曉麗', '祥和'], routes: [['KMB', '13M'], ['KMB', '13X'], ['KMB', '213M']] }],
    guides: [
      C('APM ↔ 開源道、鴻圖道、巧明街工廈區', '全平路。', 'APM', ['開源道', '鴻圖道', '巧明街']),
      IN('鴻圖道／駿業街', '有打斜過馬路。'),
      SL('安達邨、安泰邨、寶達邨', '極多斜路及接駁天橋，務必搭九巴 13M/13X/213M。', '觀塘站', ['安達邨', '安泰邨', '寶達邨'])] },
  { name: '秀茂坪', fp: 'Sau mau ping walker', c: [22.3204, 114.2321], region: '九龍', alias: ['順天', '順利'], groups: [
      { title: '秀茂坪／順天／順利駁腳巴士', kws: ['秀茂坪', '順天', '觀塘'], keywords: ['秀茂坪', '順天', '順利', '順安', '順緻', '曉麗', '秀明道'], routes: [['KMB', '1A'], ['KMB', '11C'], ['KMB', '13D'], ['KMB', '26'], ['KMB', '27']] }],
    guides: [
      C('秀茂坪商場', '連接各座有蓋天橋與升降機塔，善用升降機避樓梯。', '秀茂坪商場', ['秀茂坪邨']),
      SL('秀茂坪邨、順天邨、順利邨', '全區山坡斜路，強烈建議搭九巴 1A/11C/13D/26/27。', '秀茂坪商場', ['順天邨', '順利邨'])] },
  { name: '藍田', fp: 'Lam tin walker', c: [22.3067, 114.2333], region: '九龍', alias: [], groups: [
      { title: '藍田站 → 廣田／德田／興田／平田', kws: ['藍田站', '藍田'], keywords: ['廣田', '德田', '興田', '平田', '康田', '康雅', '啟田', '康柏'], routes: [['KMB', '16M'], ['KMB', '216M']] },
      { title: '藍田專線小巴', kws: ['藍田站', '藍田'], keywords: ['廣田', '德田', '興田', '平田', '碧雲道'], routes: [['GMB', '63', 'KLN']] }],
    guides: [
      C('匯景廣場 ↔ 啟田商場', '有蓋自動扶手電梯及天橋，輕鬆上啟田。', '藍田站', ['匯景廣場', '啟田商場']),
      SL('廣田邨、德田邨、興田邨、平田邨', '半山屋邨多斜路，建議搭九巴 16M/216M 或小巴 63。', '藍田站', ['廣田邨', '德田邨', '興田邨', '平田邨'])] },
  { name: '油塘', fp: 'Yau tong walker', c: [22.2977, 114.2377], region: '九龍', alias: [], groups: [
      { title: '油塘 → 碧雲道／廣田／高怡', kws: ['油塘'], keywords: ['高怡', '高俊', '高翔', '碧雲道', '油麗', '油塘邨', '鯉魚門'], routes: [['KMB', '14'], ['KMB', '14B'], ['KMB', '214']] },
      { title: '油塘專線小巴', kws: ['油塘'], keywords: ['高怡', '高俊', '碧雲道', '鯉魚門'], routes: [['GMB', '24', 'KLN']] }],
    guides: [
      C('大本型 Domain 商場 ↔ 油塘站', '商場內設有多層升降機塔直達半山，必用神器！', '油塘站', ['大本型']),
      SL('高怡邨、高俊苑、碧雲道半山', '半山斜路，建議搭大本型升降機塔或九巴 14/14B/214、小巴 24。', '油塘站', ['高怡邨', '高俊苑'])] },
  { name: '荔枝角', fp: 'Lai chi kok walker', c: [22.3372, 114.1486], region: '九龍', alias: ['深水埗', '長沙灣'], groups: [
      { title: '深水埗 → 白田邨', kws: ['深水埗', '長沙灣'], keywords: ['白田', '石硤尾', '南昌街', '偉智街'], routes: [['KMB', '2D'], ['KMB', '2E']] },
      { title: '深水埗／長沙灣 → 蘇屋邨／清麗苑', kws: ['深水埗', '長沙灣', '荔枝角'], keywords: ['蘇屋', '保安道', '李鄭屋', '清麗苑', '明愛'], routes: [['KMB', '2'], ['KMB', '2A']] },
      { title: '往澤安邨（小巴）', kws: ['深水埗', '長沙灣'], keywords: ['澤安', '大窩坪', '畢架山'], routes: [['GMB', '30A', 'KLN'], ['GMB', '30B', 'KLN']] }],
    guides: [
      C('D2 Place、長沙灣廣場、深水埗市中心', '全平地。', '荔枝角站', ['D2 Place', '長沙灣廣場']),
      IN('長順街／長荔街', '有打斜過馬路。'),
      SL('白田邨、澤安邨、蘇屋邨、清麗苑', '上斜多，建議搭九巴 2D/2E、2/2A 或小巴 30A/30B。', '深水埗站', ['白田邨', '澤安邨', '蘇屋邨', '清麗苑'])] },

  /* ---- 四、香港島（7 區）---- */
  { name: '中環', fp: 'Central walker', c: [22.282, 114.158], region: '港島', alias: ['上環', '西營盤'], groups: [
      { title: '中環／金鐘 → 半山（城巴）', kws: ['中環', '金鐘'], keywords: ['羅便臣', '干德道', '堅道', '般咸道', '半山', '蘇豪', '亞畢諾', '麥當勞道', '西營盤', '正街', '東邊街'], routes: [['CTB', '12'], ['CTB', '12M'], ['CTB', '13'], ['CTB', '23'], ['CTB', '40M']] },
      { title: '中環專線小巴', kws: ['中環', '金鐘'], keywords: ['山頂', '羅便臣', '干德道', '舊山頂道', '麥當勞道', '半山'], routes: [['GMB', '1', 'HKI'], ['GMB', '2', 'HKI'], ['GMB', '3', 'HKI']] }],
    guides: [
      C('IFC ↔ 交易廣場 ↔ 置地廣場 ↔ 恒生總行', '中環全天候天橋網。', 'IFC', ['交易廣場', '置地廣場', '恒生總行']),
      IN('半山扶手梯 & 電車', '10:00 後上半山善用中環至半山自動扶手電梯；平地搭電車（叮叮）。'),
      SL('半山（羅便臣道、干德道、堅道、般咸道）、蘇豪區、西營盤正街／東邊街', '極斜地獄斜路，務必搭城巴 12/12M/13/23/40M、小巴 1/2/3 或扶手梯。', '中環站', ['羅便臣道', '堅道', '西營盤正街'])] },
  { name: '堅尼地城', fp: 'Kennedy town walker', c: [22.2816, 114.1288], region: '港島', alias: ['石塘咀', '香港大學'], groups: [
      { title: '堅尼地城／香港大學 → 薄扶林道／半山（城巴）', kws: ['堅尼地城', '香港大學', '石塘咀'], keywords: ['蒲飛路', '薄扶林', '香港大學', '般咸道', '寶翠園', '西寶城', '瑪麗醫院'], routes: [['CTB', '3A'], ['CTB', '23'], ['CTB', '40'], ['CTB', '970']] },
      { title: '堅尼地城專線小巴', kws: ['堅尼地城', '香港大學'], keywords: ['蒲飛路', '觀龍樓', '西環邨', '薄扶林', '港大'], routes: [['GMB', '12', 'HKI'], ['GMB', '13', 'HKI'], ['GMB', '54', 'HKI']] }],
    guides: [
      C('卑路乍街、爹核士街、堅尼地城海旁', '全平地；沿海善用電車（叮叮）。', '堅尼地城站', ['卑路乍街', '爹核士街']),
      SL('蒲飛路、薄扶林道、香港大學半山', '極斜，建議搭城巴 3A/23/40/970、小巴 12/13/54 或善用港大站升降機。', '堅尼地城站', ['蒲飛路', '香港大學'])] },
  { name: '灣仔／銅鑼灣', fp: 'Wan chai cwb walker', c: [22.2788, 114.178], region: '港島', alias: ['灣仔', '銅鑼灣'], groups: [
      { title: '灣仔 → 半山／司徒拔道（城巴）', kws: ['灣仔'], keywords: ['堅尼地道', '司徒拔道', '皇后大道東', '合和', '山頂'], routes: [['CTB', '6'], ['CTB', '15']] },
      { title: '銅鑼灣 → 渣甸山／跑馬地（城巴／小巴）', kws: ['銅鑼灣', '灣仔'], keywords: ['渣甸山', '山光道', '跑馬地', '睦誠道', '白建時道'], routes: [['CTB', '11'], ['GMB', '25', 'HKI'], ['GMB', '28', 'HKI']] }],
    guides: [
      C('軒尼詩道、駱克道、時代廣場、希慎廣場', '一帶全平路；沿海搭電車（叮叮）。', '銅鑼灣站', ['時代廣場', '希慎廣場']),
      SL('堅尼地道、司徒拔道、跑馬地山光道、渣甸山', '上山斜路黑點，建議搭城巴 6/15/11 或小巴 25/28。', '灣仔站', ['堅尼地道', '司徒拔道', '山光道'])] },
  { name: '天后／銅鑼灣東', fp: 'Tin hau cwb walker', c: [22.2827, 114.1918], region: '港島', alias: ['天后', '大坑', '北角'], groups: [
      { title: '天后／銅鑼灣 → 大坑勵德邨（城巴）', kws: ['天后', '銅鑼灣'], keywords: ['勵德邨', '大坑', '浣紗街', '上林', '名門'], routes: [['CTB', '25A'], ['CTB', '81']] },
      { title: '北角 → 寶馬山／百福道／丹拿山（城巴／小巴）', kws: ['北角', '天后'], keywords: ['寶馬山', '百福道', '丹拿山', '雲景道', '賽西湖', '樹仁'], routes: [['CTB', '25'], ['CTB', '27'], ['CTB', '85'], ['GMB', '49M', 'HKI']] }],
    guides: [
      C('維園周邊、電氣道、清風街', '一帶全平地。', '天后站', ['維多利亞公園', '電氣道']),
      SL('大坑勵德邨、寶馬山、百福道、丹拿山', '半山斜路，建議搭城巴 25A/81、25/27/85 或小巴 49M。', '天后站', ['勵德邨', '寶馬山', '丹拿山'])] },
  { name: '鰂魚涌／太古', fp: 'Quarry bay walker', c: [22.2865, 114.2155], region: '港島', alias: ['鰂魚涌', '太古', '北角太古'], groups: [
      { title: '鰂魚涌／太古（城巴）', kws: ['太古', '鰂魚涌'], keywords: ['康景', '柏架山', '南豐新邨', '康怡', '康山', '鰂魚涌'], routes: [['CTB', '81'], ['CTB', '82'], ['CTB', '722']] },
      { title: '鰂魚涌／太古專線小巴', kws: ['太古', '鰂魚涌'], keywords: ['康景', '康怡', '柏架山', '南豐'], routes: [['GMB', '32', 'HKI'], ['GMB', '33', 'HKI']] }],
    guides: [
      C('太古城中心 ↔ 太古坊 ↔ 康怡廣場', '全冷氣室內通道，極少斜路。', '太古城中心', ['太古坊', '康怡廣場']),
      SL('康景花園、柏架山道斜路', '上斜黑點，建議搭小巴 32/33 或城巴。', '太古站', ['康景花園', '柏架山道'])] },
  { name: '柴灣', fp: 'Chai wan walker', c: [22.2647, 114.2368], region: '港島', alias: ['小西灣'], groups: [
      { title: '柴灣／小西灣（城巴）', kws: ['柴灣', '小西灣'], keywords: ['小西灣', '藍灣', '富欣', '富景', '環翠', '柴灣道'], routes: [['CTB', '81'], ['CTB', '82'], ['CTB', '8P']] },
      { title: '往興華／峰華／環翠（小巴）', kws: ['柴灣站', '柴灣'], keywords: ['興華', '峰華', '環翠', '東區醫院', '景翠'], routes: [['GMB', '43M', 'HKI'], ['GMB', '47M', 'HKI']] }],
    guides: [
      C('新翠商場 ↔ 柴灣站', '有蓋天橋；小西灣藍灣廣場一帶全平地。', '柴灣站', ['新翠商場', '藍灣廣場']),
      SL('興華邨、峰華邨、環翠邨', '柴灣半山極斜，建議搭小巴 43M/47M 或城巴 81/82。', '柴灣站', ['興華邨', '峰華邨', '環翠邨'])] },
  { name: '香港仔', fp: 'Aberdeen walker', c: [22.248, 114.153], region: '港島', alias: ['鴨脷洲'], groups: [
      { title: '香港仔 → 華富／置富（城巴）', kws: ['香港仔'], keywords: ['華富', '置富', '華貴', '田灣', '薄扶林'], routes: [['CTB', '7'], ['CTB', '70'], ['CTB', '37A']] },
      { title: '香港仔 → 利東邨（城巴）', kws: ['香港仔'], keywords: ['利東', '漁安苑', '鴨脷洲'], routes: [['CTB', '97'], ['CTB', '98']] },
      { title: '往石排灣（小巴）', kws: ['香港仔'], keywords: ['石排灣', '漁光村', '漁暉苑'], routes: [['GMB', '4A', 'HKI'], ['GMB', '4C', 'HKI']] }],
    guides: [
      C('香港仔海傍道、海怡半島', '平地為主。', '香港仔', ['海怡半島']),
      SL('利東邨（極斜）、石排灣邨、華富邨、置富花園', '上山大斜路，建議搭城巴 7/70/37A、97/98 或小巴 4A/4C。', '香港仔', ['利東邨', '石排灣邨', '華富邨', '置富花園'])] }
];
const areaOf = n => AREAS.find(a => a.name === n || a.fp === n || a.alias.includes(n));
const customAreas = () => S.districts.filter(d => !areaOf(d));
function curArea() {
  const n = S.pick.navArea;
  if (n && (areaOf(n) || S.districts.includes(n))) return areaOf(n) ? areaOf(n).name : n;
  const a = areaOf(S.pick.district); return a ? a.name : AREAS[0].name;
}

/* ---- API helpers（統一 10000ms AbortController 超時並傳入明確字串原因）---- */
function isAbortErr(e) {
  return e === 'timeout' || e === '請求超時' || (e && (e.name === 'AbortError' || /abort|timeout|逾時|超時/i.test(String(e.message || e))));
}
function errMsg(e, fallback = '網絡連線失敗，請檢查連線') {
  if (isAbortErr(e)) return '連線逾時（10秒），請稍後重試';
  const m = typeof e === 'string' ? e : (e && e.message) ? e.message : '';
  if (!m || /Failed to fetch|NetworkError|Load failed/i.test(m)) return fallback;
  return m;
}
async function rawFetch(url, opt) {
  const { timeout = 10000, ...o } = opt || {};
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort('timeout'), Math.max(10000, timeout));
  try {
    const r = await fetch(url, { signal: controller.signal, cache: 'no-store', ...o });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r;
  } finally {
    clearTimeout(timer);
  }
}
const jfetch = (url, opt) => rawFetch(url, opt).then(r => r.json());
const jtext = (url, timeout = 10000) => rawFetch(url, { timeout }).then(r => r.text());
const jget = url => jfetch(url);
const mtrbGet = route => jfetch(API.mtrb, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ language: 'zh', routeName: route }) });
let _kmbStopsP = null;
function kmbStops() {
  return _kmbStopsP = _kmbStopsP || jget(API.kmb + '/stop').then(j => { const m = {}; j.data.forEach(s => m[s.stop] = s.name_tc); return m; }).catch(e => { _kmbStopsP = null; throw e; });
}
const _ctbNames = {};
function mkDir(o) { const f = o.stops[0].name, l = o.stops[o.stops.length - 1].name; o.dest = l; o.label = `${o.tag || ''}${f} → ${l}`; return o; }
async function loadRoute(co, route, regions) {
  const dirs = [];
  if (co === 'KMB') {
    const names = await kmbStops();
    const res = await Promise.all(['outbound', 'inbound'].map(b => jget(`${API.kmb}/route-stop/${route}/${b}/1`).then(j => [b, j.data || []]).catch(() => [b, []])));
    for (const [b, list] of res) {
      if (!list.length) continue;
      const stops = list.map(s => ({ seq: +s.seq, id: s.stop, name: names[s.stop] || s.stop })).sort((x, y) => x.seq - y.seq);
      dirs.push(mkDir({ co, route, dir: b === 'outbound' ? 'O' : 'I', svc: '1', stops }));
    }
  } else if (co === 'CTB') {
    for (const b of ['outbound', 'inbound']) {
      let list = []; try { list = (await jget(`${API.ctb}/route-stop/CTB/${route}/${b}`)).data || []; } catch (_) { }
      if (!list.length) continue;
      await Promise.all([...new Set(list.map(s => s.stop))].filter(id => !_ctbNames[id]).map(id => jget(`${API.ctb}/stop/${id}`).then(j => _ctbNames[id] = j.data.name_tc).catch(() => _ctbNames[id] = id)));
      const stops = list.map(s => ({ seq: +s.seq, id: s.stop, name: _ctbNames[s.stop] })).sort((x, y) => x.seq - y.seq);
      dirs.push(mkDir({ co, route, dir: b === 'outbound' ? 'O' : 'I', stops }));
    }
  } else if (co === 'MTRB') {
    const list = (await mtrbGet(route)).busStop || [];
    for (const ud of ['U', 'D']) {
      const ids = list.filter(s => new RegExp('-' + ud + '\\d').test(s.busStopId));
      if (!ids.length) continue;
      dirs.push({ co, route, dir: ud, dest: ud === 'U' ? '去程方向' : '回程方向', label: `${ud === 'U' ? '去程' : '回程'}（共 ${ids.length} 站；港鐵未公開站名，只顯示站號）`,
        stops: ids.map((s, i) => ({ seq: i + 1, id: s.busStopId, name: `第 ${i + 1} 站（${s.busStopId}）` })) });
    }
  } else if (co === 'NLB') {
    const all = await nlbRoutes();
    const matched = all.filter(r => String(r.routeNo).toUpperCase() === route);
    for (const r of matched) {
      try {
        const j = await jget(`${API.nlb}/stop.php?action=list&routeId=${r.routeId}`);
        const st = j.stops || [];
        if (!st.length) continue;
        dirs.push(mkDir({ co, route, routeId: String(r.routeId),
          stops: st.map((s, i) => ({ seq: i + 1, id: String(s.stopId), name: s.stopName_c || String(s.stopId), lat: +s.latitude, lng: +s.longitude })) }));
      } catch (_) { }
    }
  } else {
    // 小巴路線號全港重複：用 region 過濾（NT/KLN/HKI）
    const regs = regions && regions.length ? regions : ['NT', 'KLN', 'HKI'];
    const rr = await Promise.all(regs.map(rg => jget(`${API.gmb}/route/${rg}/${encodeURIComponent(route)}`).then(j => [rg, Array.isArray(j.data) ? j.data : ((j.data && j.data.routes) || [])]).catch(() => [rg, []])));
    for (const [rg, routes] of rr) for (const r of routes) for (const d of (r.directions || [])) {
      try {
        const j = await jget(`${API.gmb}/route-stop/${r.route_id}/${d.route_seq}`);
        const rs = (j.data && j.data.route_stops) || [];
        if (!rs.length) continue;
        dirs.push(mkDir({ co, route, tag: GMB_REGION[rg] + ' ', routeId: r.route_id, routeSeq: d.route_seq,
          stops: rs.map(s => ({ seq: s.stop_seq, id: s.stop_id, name: s.name_tc || String(s.stop_id) })) }));
      } catch (_) { }
    }
  }
  if (!dirs.length) throw new Error(`搵唔到${CO[co].name}路線 ${route}${co === 'GMB' && regions && regions.length ? '（' + regions.map(r => GMB_REGION[r]).join('／') + '）' : ''}`);
  return dirs;
}
function entryFrom(d, s) {
  return { key: `${d.co}|${d.route}|${d.dir || d.routeId + '-' + d.routeSeq}|${s.id}`, co: d.co, route: d.route, dirKey: d.dir, svc: d.svc || '1', routeId: d.routeId, routeSeq: d.routeSeq,
    stopId: s.id, stopSeq: s.seq, stopName: s.name, dest: d.dest, dirLabel: d.label };
}
async function resolvePreset(def) {
  if (def.co === 'MTRB') { // 港鐵巴士：去程首站固定為 {route}-U010
    return { key: `MTRB|${def.route}|U|${def.route}-U010`, co: 'MTRB', route: def.route, dirKey: 'U', stopId: `${def.route}-U010`, stopName: '起點站（去程首站）', dest: '去程方向', dirLabel: '去程首站' };
  }
  const dirs = await loadRoute(def.co, def.route, def.region ? [def.region] : undefined);
  let best = null;
  for (const d of dirs) d.stops.forEach((s, i) => {
    if (def.kws.some(k => s.name.includes(k))) { const pos = i / d.stops.length; if (!best || pos < best.pos) best = { d, s, pos }; }
  });
  if (!best) throw new Error(`未能自動搵到「${def.kws.join('／')}」站，請用下面「新增站點」揀站後收藏`);
  return entryFrom(best.d, best.s);
}
async function fetchEta(e) {
  const now = Date.now(); let rows = [], note = '';
  if (e.co === 'KMB' || e.co === 'CTB') {
    const url = e.co === 'KMB' ? `${API.kmb}/eta/${e.stopId}/${e.route}/${e.svc || 1}` : `${API.ctb}/eta/CTB/${e.stopId}/${e.route}`;
    const arr = ((await jget(url)).data || []).filter(x => x.route === e.route && (!e.dirKey || x.dir === e.dirKey));
    note = (arr.find(x => x.rmk_tc) || {}).rmk_tc || '';
    rows = arr.filter(x => x.eta).sort((a, b) => new Date(a.eta) - new Date(b.eta)).slice(0, 3).map(x => ({ min: Math.max(0, Math.round((new Date(x.eta) - now) / 60000)), rmk: x.rmk_tc || '' }));
  } else if (e.co === 'MTRB') {
    const st = ((await mtrbGet(e.route)).busStop || []).find(s => s.busStopId === e.stopId);
    if (!st) throw new Error('港鐵巴士暫無此站資料（可能未服務時段）');
    note = st.busStopStatusRemarkContent || '';
    rows = (st.bus || []).map(b => { let sec = +b.arrivalTimeInSecond; if (!(sec < 108000)) sec = +b.departureTimeInSecond; return { min: sec < 108000 ? Math.max(0, Math.round(sec / 60)) : null, rmk: b.busRemark || '' }; }).filter(x => x.min != null).slice(0, 3);
  } else if (e.co === 'NLB') {
    const j = await jget(`${API.nlb}/stop.php?action=estimatedArrivals&routeId=${e.routeId}&stopId=${e.stopId}&language=zh`);
    const arr = j.estimatedArrivals || [];
    rows = arr.slice(0, 3).map(x => {
      const ts = x.estimatedArrivalTime ? new Date(x.estimatedArrivalTime.replace(' ', 'T') + '+08:00').getTime() : NaN;
      return { min: isNaN(ts) ? null : Math.max(0, Math.round((ts - now) / 60000)), rmk: x.noGPS ? '原定班次' : '' };
    }).filter(x => x.min != null);
  } else {
    let arr = (await jget(`${API.gmb}/eta/route-stop/${e.routeId}/${e.routeSeq}/${e.stopSeq}`)).data;
    if (!Array.isArray(arr)) arr = (arr && arr.eta) || [];
    note = (arr.find(x => x.remarks_tc) || {}).remarks_tc || '';
    rows = arr.slice(0, 3).map(x => ({ min: typeof x.diff === 'number' ? Math.max(0, x.diff) : (x.timestamp ? Math.max(0, Math.round((new Date(x.timestamp) - now) / 60000)) : null), rmk: x.remarks_tc || '' }));
  }
  return { rows, note };
}
async function busQuery(def) {
  const k = def.key; ui.eta[k] = { loading: true }; renderBus();
  try {
    let r = def.resolved || S.bus.cache[k];
    if (!r) { r = await resolvePreset(def); S.bus.cache[k] = r; save(); }
    const x = await fetchEta(r); ui.eta[k] = { rows: x.rows, note: x.note, r, t: Date.now() };
  } catch (err) { ui.eta[k] = { err: errMsg(err, '查詢失敗，請重試') }; }
  renderBus();
}
function presetDefs(area, gi) {
  const g = area.groups[gi];
  return g.routes.map(([co, route, region]) => ({ key: `P|${area.name}|${gi}|${co}|${route}`, co, route, region, kws: g.kws, fixed: !!g.fixed }));
}
function favDefs() { return S.bus.favs.map(f => ({ key: f.key, co: f.co, route: f.route, resolved: f, fav: true })); }
function findDef(k) {
  for (const a of AREAS) for (let i = 0; i < a.groups.length; i++) { const d = presetDefs(a, i).find(x => x.key === k); if (d) return d; }
  return favDefs().find(x => x.key === k);
}

/* ---- bus UI ---- */
function etaHtml(k) {
  const s = ui.eta[k];
  if (!s) return '<div class="text-xs text-neutral-500 mt-1">未查詢，按「刷新」</div>';
  if (s.loading) return '<div class="text-sm text-amber-400 mt-1">⏳ 查詢中…（首次解析站點較慢）</div>';
  if (s.err) return `<div class="text-sm text-red-400 mt-1">❌ ${esc(s.err)}</div>`;
  const pills = s.rows.length ? s.rows.map((r, i) => `<span class="rounded-xl px-3 py-1 big ${i === 0 ? 'bg-green-500 text-black text-2xl' : 'bg-neutral-800 text-lg'}">${r.min == null ? '—' : r.min <= 0 ? '即將' : r.min + '分'}</span>`).join('') : `<span class="text-neutral-400">暫無班次${s.note ? '：' + esc(s.note) : ''}</span>`;
  const t = new Date(s.t).toLocaleTimeString('zh-HK', { hour12: false });
  return `<div class="flex flex-wrap items-center gap-2 mt-2">${pills}</div>
    <div class="text-xs text-neutral-500 mt-1">📍${esc(s.r.stopName)} · 更新 ${t}${s.rows.length && s.note ? ' · ' + esc(s.note) : ''}</div>`;
}
function busRow(def) {
  const r = def.resolved || S.bus.cache[def.key], co = CO[def.co];
  const sub = r ? `${esc(r.stopName)} → 往 ${esc(r.dest)}` : (def.fixed ? '港鐵巴士去程首站' : `站名關鍵字：${esc((def.kws || []).join('／'))}${def.region ? '（' + GMB_REGION[def.region] + '）' : ''}`);
  return `<div class="rounded-2xl bg-neutral-900 border border-neutral-800 p-3 mb-2">
    <div class="flex items-center justify-between gap-2"><div class="min-w-0"><span class="rounded-lg px-2 py-1 text-xs font-extrabold text-black" style="background:${co.color}">${co.name}</span> <b class="text-xl">${esc(def.route)}</b>
      <div class="text-sm text-neutral-400 truncate">${sub}</div></div>
      <div class="flex gap-1 shrink-0"><button class="btn btn-sm" data-act="busOne" data-k="${esc(def.key)}">🔄 刷新</button>${def.fav ? `<button class="btn btn-sm btn-ghost" data-act="busDelFav" data-k="${esc(def.key)}">✕</button>` : ''}</div></div>
    ${etaHtml(def.key)}</div>`;
}
function groupHtml(a, gi) {
  const g = a.groups[gi];
  return `<div class="mb-3 ${isHl(a, gi) ? 'hl' : ''}"><div class="flex items-center justify-between gap-2 mb-2"><div class="font-bold text-sm">${esc(g.title)}</div>
    <button class="btn btn-sm btn-primary shrink-0" data-act="busGroup" data-d="${esc(a.name)}" data-g="${gi}">🔄 全部</button></div>${presetDefs(a, gi).map(busRow).join('')}</div>`;
}
function busHtml() {
  const a = areaOf(curArea());
  let h = '';
  if (a && a.groups.length) {
    const idx = a.groups.map((g, i) => i), hl = idx.filter(i => isHl(a, i)), rest = idx.filter(i => !isHl(a, i));
    if (hl.length) {
      h += '<div class="text-xs font-bold text-amber-400 mb-2">⛰️ 斜路建議搭車 · 對應救命路線已置頂展開</div>' + hl.map(i => groupHtml(a, i)).join('');
      if (rest.length) h += `<details class="mb-3"><summary class="btn btn-sm w-full mb-2">其他路線（${rest.length} 組）</summary>${rest.map(i => groupHtml(a, i)).join('')}</details>`;
    } else h += idx.map(i => groupHtml(a, i)).join('');
  } else if (a) h += `<div class="text-sm text-neutral-400 mb-3">此區主要駁腳為嶼巴／區內巴士／輕鐵（詳見下方攻略卡），亦可於下面自行新增九巴／城巴／小巴站點。</div>`;
  else h += `<div class="text-sm text-neutral-400 mb-3">此自訂地區暫無內置站點庫，可於下面新增常用站點。</div>`;
  const fv = favDefs();
  h += `<div class="flex items-center justify-between mb-2"><div class="font-extrabold">⭐ 我的收藏站點（${fv.length}）</div>${fv.length ? '<button class="btn btn-sm" data-act="busFavAll">🔄 全部</button>' : ''}</div>`;
  h += fv.length ? fv.map(busRow).join('') : '<div class="text-sm text-neutral-400">未有收藏。於下面輸入路線號揀站，按 ⭐ 收藏。</div>';
  return h;
}
function pickerHtml() {
  const p = ui.picker; if (!p) return '';
  if (p.loading) return '<div class="text-amber-400 mt-3">⏳ 載入站點…（九巴首次需下載站名，數秒）</div>';
  if (p.err) return `<div class="text-red-400 mt-3">❌ ${esc(p.err)}</div>`;
  const sel = p.sel || 0, d = p.dirs[sel];
  return `<div class="mt-3"><div class="lbl mb-1">揀方向</div><div class="grid gap-2 mb-2">${p.dirs.map((x, i) => `<button class="chip ${i === sel ? 'on' : ''} text-left" style="border-radius:14px;padding:8px 14px" data-act="busDir" data-i="${i}">${esc(x.label)}</button>`).join('')}</div>
    <div class="lbl mb-1">揀站（查詢或收藏）</div>
    <div class="max-h-96 overflow-y-auto grid gap-2">${d.stops.map((s, i) => { const k = entryFrom(d, s).key; return `<div class="bg-neutral-900 rounded-xl p-2 flex items-center gap-2">
      <div class="flex-1 min-w-0"><div class="text-xs text-neutral-500">${s.seq}</div><div class="font-bold text-sm">${esc(s.name)}</div>${ui.eta[k] ? etaHtml(k) : ''}</div>
      <button class="btn btn-sm" data-act="busQ" data-i="${i}">查</button><button class="btn btn-sm btn-primary" data-act="busFav" data-i="${i}">⭐</button></div>`; }).join('')}</div></div>`;
}
function renderBus() {
  const b = $('#busBox'); if (b) b.innerHTML = busHtml();
  const p = $('#busPicker'); if (p) p.innerHTML = pickerHtml();
  const pin = $('#pinBus'); if (pin) pin.innerHTML = pinHtml();
}
const GUIDE_STYLE = {
  cover: ['#22c55e', 'text-green-400', '🌂 有蓋天橋捷徑（綠卡）'],
  slope: ['#ef4444', 'text-red-400', '⛰️ 斜路黑點（紅卡）'],
  info: ['#3b82f6', 'text-blue-400', 'ℹ️ 提示']
};
function guideHtml(name) {
  const a = areaOf(name);
  if (!a) return `<div class="card text-sm text-neutral-400 mb-3">「${esc(name)}」為自訂地區，暫無內置行路攻略。</div>`;
  const dir = (o, t) => `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(o + ' 香港')}&destination=${encodeURIComponent(t + ' 香港')}&travelmode=walking`;
  return a.guides.map(g => { const st = GUIDE_STYLE[g.type]; return `<div class="card mb-2" style="border-left:5px solid ${st[0]}">
    <div class="text-xs font-extrabold ${st[1]}">${st[2]}</div>
    <div class="font-bold mt-1">${esc(g.title)}</div><div class="text-sm text-neutral-300 mt-1">${esc(g.tip)}</div>
    ${g.dests.length ? `<div class="flex flex-wrap gap-2 mt-2">${g.dests.map(t => (g.type === 'slope' ? `<button class="btn btn-sm btn-danger" data-act="analyzeCard" data-o="${esc(g.origin)}" data-t="${esc(t)}">⛰️ 避斜分析→${esc(t)}</button>` : '') + `<a class="btn btn-sm" href="${dir(g.origin, t)}" target="_blank" rel="noopener">🚶 ${esc(g.origin)}→${esc(t)}</a>`).join('')}</div>` : ''}</div>`; }).join('');
}
function viewNav() {
  const cur = curArea(), a = areaOf(cur), sess = S.session;
  const cust = customAreas();
  const curRegion = a ? a.region : '自訂';
  const regions = cust.length ? [...REGIONS, '自訂'] : REGIONS;
  const inRegion = curRegion === '自訂' ? cust : AREAS.filter(x => x.region === curRegion).map(x => x.name);
  const q = k => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(cur + ' ' + k)}`;
  const links = [['🚇 港鐵站', '港鐵站'], ['🚌 巴士站/小巴站', '巴士站'], ['🍜 食肆', '餐廳'], ['🏪 便利店', '便利店'], ['🚻 公廁', '公共洗手間'], ['⚡ 充電/叉電', '充電寶租借']];
  return `
  <div id="mapSlot"></div>
  ${destSectionHtml()}
  <section class="card mb-3">
    <div class="lbl mb-1">當前狀態</div>
    ${sess ? `<div class="flex items-center justify-between"><div>${pdot(sess.platform)} <b>${esc(sess.platform)}</b> · ${esc(sess.district)}</div><div class="big text-green-400 text-xl" id="liveTime2">--</div></div>
      <div class="text-sm text-neutral-400 mt-1">開工中，動態淨時薪 <b class="text-white" id="liveNet2">--</b></div>`
      : `<div class="text-neutral-400">未開工。到「時薪記帳」按開始開工。</div>`}
  </section>
  <section class="card mb-3">
    <div class="flex items-center justify-between mb-2"><div class="lbl">foodpanda 官方 34 戰區</div>${a && a.fp ? `<span class="text-xs font-bold text-pink-400">${esc(a.fp)}</span>` : ''}</div>
    <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3">${regions.map(r => `<button class="chip justify-center px-2 text-sm ${r === curRegion ? 'on' : ''}" data-act="navRegion" data-v="${r}">${r}</button>`).join('')}</div>
    <div class="flex flex-wrap gap-2 mb-3">${inRegion.map(x => `<button class="chip ${x === cur ? 'on' : ''}" data-act="navDistrict" data-v="${esc(x)}">${esc(x)}</button>`).join('')}</div>
    <div class="lbl mb-1">或用下拉選單快速切換（全港 34 區）</div>
    <select class="inp" data-nav="area">${REGIONS.map(r => `<optgroup label="${r}">${AREAS.filter(x => x.region === r).map(x => `<option value="${esc(x.name)}" ${x.name === cur ? 'selected' : ''}>${esc(x.name)} (${esc(x.fp)})</option>`).join('')}</optgroup>`).join('')}${cust.length ? `<optgroup label="自訂">${cust.map(x => `<option value="${esc(x)}" ${x === cur ? 'selected' : ''}>${esc(x)}</option>`).join('')}</optgroup>` : ''}</select>
  </section>
  <section class="card mb-3">
    <div class="font-extrabold mb-2">🚌 實時到站 · ${esc(cur)}（最近 3 班）</div>
    <div id="busBox">${busHtml()}</div>
    <details class="mt-3"><summary class="btn w-full">➕ 新增站點（輸入路線號）</summary>
      <div class="mt-3 grid grid-cols-2 gap-2"><select id="busCo" class="inp"><option value="KMB">九巴</option><option value="CTB">城巴</option><option value="NLB">嶼巴</option><option value="GMB">專線小巴</option><option value="MTRB">港鐵巴士</option></select>
        <select id="busReg" class="inp"><option value="">小巴地區：全部</option><option value="NT">新界小巴</option><option value="KLN">九龍小巴</option><option value="HKI">港島小巴</option></select></div>
      <input id="busRoute" class="inp mt-2" placeholder="路線號 例如 42M" autocapitalize="characters">
      <button class="btn btn-primary w-full mt-2" data-act="busLoad">載入站點</button>
      <div class="text-xs text-neutral-500 mt-1">小巴路線號全港重複，請揀返正確地區。</div>
      <div id="busPicker">${pickerHtml()}</div></details>
    <div class="text-xs text-neutral-500 mt-2">資料來源：香港政府資料一線通（九巴／城巴／專線小巴／港鐵巴士）。預設站點以站名自動配對，如不準確請用「新增站點」揀站收藏。輕鐵、電車暫未提供實時資料。</div>
  </section>
  <h2 class="font-extrabold mb-2">🚶 步兵行路攻略 · ${esc(cur)}</h2>
  ${guideHtml(cur)}
  <section class="card mb-3">
    <div class="font-extrabold mb-2">📍 Google Maps 輔助搜尋 · ${esc(cur)}</div>
    <div class="grid grid-cols-2 gap-2">
      ${links.map(l => `<a class="btn" href="${q(l[1])}" target="_blank" rel="noopener">${l[0]}</a>`).join('')}
    </div>
    <button class="btn btn-primary w-full mt-3" data-act="nearMe">🧭 用我現時位置搵附近港鐵站</button>
  </section>
  <section class="card text-sm text-neutral-400">
    <b class="text-neutral-200">🛰️ 伏位雷達</b>：分頁位置已預留，日後版本推出。
  </section>`;
}

/* ================= 時薪記帳 ================= */
const EXP_CATS = [
  { id: '九巴 / 龍運', icon: '🚌' },
  { id: '港鐵', icon: '🚇' },
  { id: '專線小巴', icon: '🚐' },
  { id: 'LocoBike', icon: '🚲' },
  { id: '裝備 / 系統扣數', icon: '🎒' },
  { id: '其他', icon: '📝' }
];
const EXP_PRESETS = [
  { amt: 3.0, label: '-$3.0 LocoBike', cat: 'LocoBike', title: 'LocoBike 單程' },
  { amt: 4.9, label: '-$4.9 港鐵', cat: '港鐵', title: '港鐵短途駁腳' },
  { amt: 5.4, label: '-$5.4 九巴', cat: '九巴 / 龍運', title: '九巴駁腳' },
  { amt: 20.0, label: '-$20.0 LocoBike 日票', cat: 'LocoBike', title: 'LocoBike 日票' }
];
const CAT_ICON = cat => {
  if (cat === '外賣入單') return '💰';
  const f = EXP_CATS.find(c => c.id === cat);
  return f ? f.icon : '💸';
};
function fmtDateTime(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function zoneLabel(dist) {
  const a = areaOf(dist);
  return a && a.fp ? `${a.name} (${a.fp})` : (dist || '未指定區域');
}
function applyTxDelta(shiftId, dInc, dOrd, dFare) {
  if (!shiftId) return;
  if (S.session && S.session.id === shiftId) {
    S.session.income = Math.max(0, r2(S.session.income + dInc));
    S.session.orders = Math.max(0, S.session.orders + dOrd);
    S.session.fare = Math.max(0, r2(S.session.fare + dFare));
  } else {
    const h = S.history.find(x => x.id === shiftId);
    if (h) {
      h.income = Math.max(0, r2(h.income + dInc));
      h.orders = Math.max(0, h.orders + dOrd);
      h.fare = Math.max(0, r2(h.fare + dFare));
    }
  }
}
function ledgerSummaryHtml() {
  if (S.session) return '';
  if (!S.ledger.length) return '';
  const today = todayStr();
  const todayItems = S.ledger.filter(x => (x.timeStr || '').startsWith(today));
  const src = todayItems.length ? todayItems : S.ledger;
  const lbl = todayItems.length ? '今日即時收支淨額結算' : '累計收支淨額結算';
  const gross = r2(src.filter(x => x.type === 'income').reduce((a, x) => a + x.amount, 0));
  const exp = r2(src.filter(x => x.type === 'expense').reduce((a, x) => a + x.amount, 0));
  const net = r2(gross - exp);
  return `<section class="card mb-3">
    <div class="lbl mb-2">🧮 ${lbl}</div>
    <div class="grid grid-cols-3 gap-2 text-center">
      <div class="rounded-xl bg-neutral-900 p-2 border border-neutral-800"><div class="lbl">總單費</div><div class="big text-lg text-green-400">+${money(gross)}</div></div>
      <div class="rounded-xl bg-neutral-900 p-2 border border-neutral-800"><div class="lbl">總扣數</div><div class="big text-lg text-red-400">-${money(exp)}</div></div>
      <div class="rounded-xl bg-neutral-900 p-2 border border-neutral-800"><div class="lbl">實收淨額</div><div class="big text-lg ${net < 0 ? 'text-red-400' : 'text-green-400'}">${money(net)}</div></div>
    </div>
  </section>`;
}
function quickEntryPanelHtml() {
  const isExp = ui.earnMode === 'expense';
  return `<section class="card mb-3" style="border-color:${isExp ? '#ef4444' : '#22c55e'}">
    <div class="grid grid-cols-2 gap-2 mb-3">
      <button class="btn ${!isExp ? 'btn-primary' : ''}" data-act="setEarnMode" data-v="income">➕ 入單（收入）</button>
      <button class="btn ${isExp ? 'btn-danger' : ''}" data-act="setEarnMode" data-v="expense">➖ 扣數／加一程</button>
    </div>
    ${!isExp ? `
      <div class="lbl mb-1">入單金額（HK$）</div>
      <div class="flex gap-2 mb-2"><input id="orderAmt" class="inp" type="number" inputmode="decimal" step="0.1" placeholder="例如 32.5">
        <button class="btn btn-primary shrink-0" data-act="addOrder">＋ 加入入單</button></div>
      <div class="grid grid-cols-2 gap-2">
        <input id="orderTitle" class="inp text-sm" placeholder="選填：路線／餐廳（如 葵芳→曉葵樓）">
        <input id="orderNote" class="inp text-sm" placeholder="選填：備註（如 孖單／貼士）">
      </div>
    ` : `
      <div class="lbl mb-1">常用車費快捷鍵</div>
      <div class="grid grid-cols-2 gap-2 mb-3">${EXP_PRESETS.map((p, i) => `<button class="btn btn-sm text-red-400" data-act="expPreset" data-i="${i}">${esc(p.label)}</button>`).join('')}</div>
      <div class="lbl mb-1">類別</div>
      <div class="flex flex-wrap gap-1.5 mb-3">${EXP_CATS.map(c => `<button class="chip text-xs ${ui.expCat === c.id ? 'on' : ''}" style="min-height:44px;padding:0 10px" data-act="pickExpCat" data-v="${esc(c.id)}">${c.icon} ${esc(c.id)}</button>`).join('')}</div>
      <div class="lbl mb-1">扣數金額（HK$）</div>
      <input id="expAmt" class="inp mb-2" type="number" inputmode="decimal" step="0.1" placeholder="輸入自訂金額，例如 5.4">
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-3">
        <input id="expTitle" class="inp text-sm" placeholder="選填標題／路線（如 葵芳 → 葵涌邨曉葵樓）">
        <input id="expNote" class="inp text-sm" placeholder="選填備註（如 Registration Fee）">
      </div>
      <button class="btn btn-danger w-full text-lg" data-act="addExpense">➖ 加入扣數</button>
    `}
    <div class="text-xs text-neutral-500 mt-2">自動寫入精準時間（YYYY-MM-DD HH:mm）、當前 GPS 座標及戰區（${esc(zoneLabel(S.session ? S.session.district : S.pick.district))}）。</div>
  </section>`;
}
function viewEarn() {
  const s = S.session;
  let h = '';
  if (!s) {
    h += `<section class="card mb-3">
      <div class="lbl mb-2">平台</div>
      <div class="flex flex-wrap gap-2 mb-3">${S.platforms.map(p => `<button class="chip justify-center ${S.pick.platform === p ? 'on' : ''}" data-act="pickPlatform" data-v="${p}">${esc(p)}</button>`).join('')}</div>
      <div class="lbl mb-2">地區</div>
      <div class="flex flex-wrap gap-2 mb-3">${S.districts.map(x => `<button class="chip ${S.pick.district === x ? 'on' : ''}" data-act="pickDistrict" data-v="${esc(x)}">${esc(x)}</button>`).join('')}
        <button class="chip" data-act="addDistrict">＋自訂</button></div>
      <button id="btnStartShift" type="button" class="btn btn-primary w-full text-xl" style="min-height:64px" data-act="startShift"><span style="pointer-events:none">▶ 開始開工</span></button>
    </section>`;
    h += ledgerSummaryHtml() + quickEntryPanelHtml();
  } else {
    h += `<section class="card mb-3" style="border:2px solid ${PCOLOR[s.platform] || '#22c55e'}">
      <div class="flex justify-between items-center mb-1">
        <div class="flex items-center gap-1.5"><span class="inline-block w-2.5 h-2.5 rounded-full bg-green-400 animate-pulse"></span><b class="text-green-400">開工中</b> · ${pdot(s.platform)} <b>${esc(s.platform)}</b> · ${esc(s.district)}</div>
        <div class="lbl">開工 ${new Date(s.start).toLocaleTimeString('zh-HK', { hour: '2-digit', minute: '2-digit' })}</div>
      </div>
      <div class="big text-center text-5xl my-2 text-green-400" id="liveTime">00:00:00</div>
      <div class="text-center lbl">扣除交通／雜項後 真實平均時薪</div>
      <div class="big text-center text-4xl" id="liveNet">HK$0/hr</div>
      <div class="grid grid-cols-3 gap-2 mt-3 text-center">
        <div class="rounded-xl bg-neutral-900 p-2 border border-neutral-800"><div class="lbl">總單費</div><div class="big text-green-400" id="liveIncome">+${money(s.income)}</div></div>
        <div class="rounded-xl bg-neutral-900 p-2 border border-neutral-800"><div class="lbl">− 總扣數</div><div class="big text-red-400" id="liveFare">-${money(s.fare)}</div></div>
        <div class="rounded-xl bg-neutral-900 p-2 border border-neutral-800"><div class="lbl">＝ 實收淨額</div><div class="big" id="liveGross">${money(s.income - s.fare)}</div></div>
      </div>
      <div class="grid grid-cols-3 gap-2 mt-2 text-center">
        <div><div class="lbl">完成單數</div><div class="big" id="liveOrders">${s.orders}</div></div>
        <div><div class="lbl">單/小時</div><div class="big" id="liveOrdHr">--</div></div>
        <div><div class="lbl">平均每單淨賺</div><div class="big" id="livePer">--</div></div>
      </div>
      <details class="mt-3"><summary class="btn btn-sm w-full">⏱️ 補填／修改開工時間</summary>
        <div class="mt-2"><div class="lbl mb-1">開工日期與時間（即時重算經過時間與時薪）</div>
          <input id="editShiftStart" type="datetime-local" class="inp text-sm" data-shift-start="1" value="${toLocalInputVal(new Date(s.start))}">
        </div>
      </details>
      <button id="btnEndShift" type="button" class="btn btn-danger w-full text-lg mt-3" style="min-height:56px" data-act="endShift"><span style="pointer-events:none">${ui.confirmEndShift ? '⚠️ 再按一次確定結束開工（收工結算）' : '⏹ 結束開工（收工結算）'}</span></button>
    </section>`;
    h += quickEntryPanelHtml();
    h += `<section class="card mb-3">
      <details><summary class="btn btn-sm w-full">✏️ 手動微調本更總數</summary>
        <div class="grid grid-cols-3 gap-2 mt-3">
          <div><div class="lbl mb-1">總單費 HK$</div><input class="inp" type="number" inputmode="decimal" data-field="income" value="${s.income || ''}" placeholder="0"></div>
          <div><div class="lbl mb-1">完成單數</div><input class="inp" type="number" inputmode="numeric" data-field="orders" value="${s.orders || ''}" placeholder="0"></div>
          <div><div class="lbl mb-1">總扣數 HK$</div><input class="inp" type="number" inputmode="decimal" data-field="fare" value="${s.fare || ''}" placeholder="0"></div>
        </div>
      </details>
      <div class="grid grid-cols-1 gap-2 mt-3">
        <button type="button" class="btn btn-sm" data-act="undoOrder">－1 單</button>
      </div>
    </section>`;
  }
  h += ledgerListHtml() + statsHtml() + historyHtml();
  return h;
}
function ledgerListHtml() {
  if (!S.ledger.length) return '';
  const items = S.ledger.slice().sort((a, b) => b.ts - a.ts).slice(0, 30);
  const today = todayStr();
  return `<h2 class="font-extrabold mt-4 mb-2">🧾 過往收支紀錄（點擊檢視／編輯詳情）</h2>
    <div class="grid gap-2 mb-3">${items.map(tx => {
      const isInc = tx.type === 'income';
      const ts = tx.timeStr || fmtDateTime(tx.ts);
      const shortTime = ts.startsWith(today) ? ts.slice(11) : ts.slice(5);
      const title = tx.title || tx.category || (isInc ? '外賣入單' : '交通／雜項扣數');
      return `<button class="card w-full text-left flex items-center justify-between gap-2" style="min-height:58px;border-left:4px solid ${isInc ? '#22c55e' : '#ef4444'}" data-act="openTx" data-id="${esc(tx.id)}">
        <div class="flex items-center gap-2.5 min-w-0">
          <div class="text-xl shrink-0">${CAT_ICON(tx.category)}</div>
          <div class="min-w-0">
            <div class="font-bold text-sm truncate">${esc(title)}</div>
            <div class="text-xs text-neutral-400 truncate">${esc(shortTime)} · ${esc(tx.category)}${tx.note ? ' · ' + esc(tx.note) : ''}</div>
          </div>
        </div>
        <div class="shrink-0 text-right flex items-center gap-1.5">
          <div class="big text-lg ${isInc ? 'text-green-400' : 'text-red-400'}">${isInc ? '+' : '-'}${money(tx.amount)}</div>
          <span class="text-neutral-500 text-lg">›</span>
        </div>
      </button>`;
    }).join('')}</div>`;
}
function groupStats(keyFn) {
  const m = {};
  for (const r of S.history) {
    const k = keyFn(r); m[k] = m[k] || { income: 0, orders: 0, fare: 0, ms: 0, n: 0 };
    m[k].income += r.income; m[k].orders += r.orders; m[k].fare += r.fare; m[k].ms += r.ms; m[k].n++;
  }
  return Object.entries(m).map(([k, v]) => ({ k, ...v, ...calc(v.income, v.orders, v.fare, v.ms) })).sort((a, b) => b.netHr - a.netHr);
}
function statCard(g, color) {
  return `<div class="card" style="border-left:5px solid ${color || '#22c55e'}">
    <div class="flex justify-between items-center"><b>${esc(g.k)}</b><span class="lbl">${g.n} 更 · ${fmtHrs(g.h)}</span></div>
    <div class="big text-2xl text-green-400">${money(g.netHr)}<span class="text-sm text-neutral-400"> /小時</span></div>
    <div class="grid grid-cols-3 gap-1 text-xs text-neutral-400 mt-1"><div>${r2(g.ordHr)} 單/h</div><div>${money(g.perOrder)}/單</div><div>淨 ${money(g.net)}</div></div></div>`;
}
function statsHtml() {
  if (!S.history.length) return `<section class="card text-neutral-400 text-center mb-3">完成第一更後，這裡會顯示按地區／平台的統計對比。</section>`;
  const tot = calc(S.history.reduce((a, r) => a + r.income, 0), S.history.reduce((a, r) => a + r.orders, 0), S.history.reduce((a, r) => a + r.fare, 0), S.history.reduce((a, r) => a + r.ms, 0));
  return `<h2 class="font-extrabold mt-4 mb-2">📊 總覽</h2>
    <div class="card mb-3 grid grid-cols-2 gap-2 text-center">
      <div><div class="lbl">累計淨賺</div><div class="big text-xl">${money(tot.net)}</div></div>
      <div><div class="lbl">平均實質時薪</div><div class="big text-xl text-green-400">${money(tot.netHr)}</div></div>
      <div><div class="lbl">平均單/小時</div><div class="big text-xl">${r2(tot.ordHr)}</div></div>
      <div><div class="lbl">平均每單淨賺</div><div class="big text-xl">${money(tot.perOrder)}</div></div></div>
    <h2 class="font-extrabold mb-2">🏙️ 按地區（高至低）</h2><div class="grid gap-2 mb-3">${groupStats(r => r.district).map(g => statCard(g)).join('')}</div>
    <h2 class="font-extrabold mb-2">🛵 按平台（高至低）</h2><div class="grid gap-2 mb-3">${groupStats(r => r.platform).map(g => statCard(g, PCOLOR[g.k])).join('')}</div>`;
}
function historyHtml() {
  if (!S.history.length) return '';
  return `<h2 class="font-extrabold mt-4 mb-2">🕘 最近記錄</h2><div class="grid gap-2">${S.history.slice().reverse().slice(0, 15).map(r => {
    const c = calc(r.income, r.orders, r.fare, r.ms);
    return `<div class="card flex items-center justify-between"><div><div>${pdot(r.platform)} <b>${esc(r.platform)}</b> · ${esc(r.district)}</div>
      <div class="lbl">${new Date(r.start).toLocaleDateString('zh-HK')} · ${fmtHrs(c.h)} · ${r.orders} 單 · 車費 ${money(r.fare)}</div></div>
      <div class="text-right"><div class="big text-green-400">${money(c.netHr)}/h</div><button class="lbl underline min-h-[48px]" data-act="delHistory" data-id="${r.id}">刪除</button></div></div>`;
  }).join('')}</div>`;
}
function updateLive() {
  const s = S.session; if (!s) return;
  const ms = Math.max(0, Date.now() - s.start), c = calc(s.income, s.orders, s.fare, Math.max(ms, 1000));
  const set = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
  set('liveTime', fmtDur(ms)); set('liveTime2', fmtDur(ms));
  const hasVal = s.income > 0 || s.fare > 0;
  const netTxt = (!hasVal && ms < 60000) ? 'HK$0/hr' : money(c.netHr) + '/hr';
  set('liveNet', netTxt); set('liveNet2', netTxt);
  set('liveIncome', '+' + money(s.income));
  set('liveFare', '-' + money(s.fare));
  set('liveGross', money(c.net));
  set('liveOrders', s.orders);
  set('liveOrdHr', ms < 60000 ? (s.orders ? r2(c.ordHr) : '--') : r2(c.ordHr));
  set('livePer', s.orders ? money(c.perOrder) : '--');
  const el = document.getElementById('liveNet'); if (el) el.className = 'big text-center text-4xl ' + (c.netHr < 0 ? 'text-red-400' : '');
  const gEl = document.getElementById('liveGross'); if (gEl) gEl.className = 'big ' + (c.net < 0 ? 'text-red-400' : 'text-green-400');
}

/* ================= COD 找續 ================= */
function toTenths(str) { const n = parseFloat(str); return isNaN(n) ? 0 : Math.round(n * 10); }
function breakdown(tenths) {
  const out = []; let rest = tenths;
  for (const d of DENOMS) { const n = Math.floor(rest / d); if (n > 0) { out.push({ d: d / 10, n }); rest -= n * d; } }
  return { out, rest };
}
function viewCod() {
  const c = S.cod, limit = c.limits[c.platform] || 600;
  const pct = c.total / limit, lvl = pct >= 1 ? 2 : pct >= 0.8 ? 1 : 0;
  const col = ['border-green-600 text-green-400', 'border-amber-500 text-amber-400', 'border-red-500 text-red-400 alarm'][lvl];
  const owed = toTenths(ui.owed), paid = toTenths(ui.paid), chg = paid - owed;
  const bd = chg > 0 ? breakdown(chg) : { out: [] };
  let h = `<section class="card mb-3 border-2 ${col.split(' ').filter(x => x.startsWith('border') || x === 'alarm').join(' ')}">
    <div class="flex justify-between items-center"><div class="lbl">當更已收現金（錢包負數）</div>
      <div class="flex gap-1">${S.platforms.map(p => `<button class="chip text-xs ${c.platform === p ? 'on' : ''}" style="min-height:48px;padding:0 10px" data-act="codPlatform" data-v="${p}">${esc(p)}</button>`).join('')}</div></div>
    <div class="big text-4xl mt-1 ${col.split(' ').find(x => x.startsWith('text'))}">-${money(c.total).replace('HK$', 'HK$')}</div>
    <div class="h-3 rounded-full bg-neutral-800 mt-2 overflow-hidden"><div class="h-full ${['bg-green-500', 'bg-amber-500', 'bg-red-500'][lvl]}" style="width:${Math.min(100, pct * 100)}%"></div></div>
    <div class="flex justify-between text-xs mt-1 text-neutral-400"><span>警戒線 -${money(limit)}</span><span>${lvl === 2 ? '⚠️ 已超上限！請盡快交現金' : lvl === 1 ? '⚠️ 接近上限（' + Math.round(pct * 100) + '%）' : '剩餘 ' + money(limit - c.total)}</span></div>
    <div class="grid grid-cols-2 gap-2 mt-3"><button class="btn btn-sm" data-act="codLimit">✏️ 改上限</button><button class="btn btn-sm btn-warn" data-act="codSettle">💵 已交現金清零</button></div>
  </section>`;
  h += `<section class="card mb-3">
    <div class="grid grid-cols-2 gap-2 mb-2">
      <button class="text-left rounded-2xl p-3 border-2 ${ui.field === 'owed' ? 'border-green-500 bg-neutral-900' : 'border-neutral-700'}" data-act="codField" data-v="owed" style="min-height:48px"><div class="lbl">訂單應收</div><div class="big text-3xl">${ui.owed || '0'}</div></button>
      <button class="text-left rounded-2xl p-3 border-2 ${ui.field === 'paid' ? 'border-green-500 bg-neutral-900' : 'border-neutral-700'}" data-act="codField" data-v="paid" style="min-height:48px"><div class="lbl">客人實付</div><div class="big text-3xl">${ui.paid || '0'}</div></button>
    </div>
    <div class="grid grid-cols-5 gap-2 mb-2"><button class="btn btn-sm" data-act="codQuick" data-v="exact">剛好</button>${[50, 100, 500, 1000].map(v => `<button class="btn btn-sm ${v === 100 || v === 500 ? 'btn-primary' : ''}" data-act="codQuick" data-v="${v}">$${v}</button>`).join('')}</div>
    <div class="grid grid-cols-3 gap-2">
      ${['7', '8', '9', '4', '5', '6', '1', '2', '3', '.', '0', '⌫'].map(k => `<button class="key" data-act="codKey" data-v="${k}">${k}</button>`).join('')}
    </div>
    <button class="btn btn-sm w-full mt-2" data-act="codClear">清除</button>
  </section>`;
  const status = !owed ? '請輸入訂單應收金額' : !paid ? '請輸入客人實付金額' : chg < 0 ? `⚠️ 仲欠 ${money(-chg / 10)}` : chg === 0 ? '✅ 剛好，毋須找續' : '';
  h += `<section class="card mb-3 text-center">
    <div class="lbl">應找金額</div>
    <div class="big text-5xl ${chg < 0 ? 'text-red-400' : 'text-green-400'}">${owed && paid ? money(chg / 10) : '--'}</div>
    ${status ? `<div class="mt-1 text-neutral-300">${status}</div>` : ''}
    ${bd.out.length ? `<div class="lbl mt-3 mb-1">最少紙幣／硬幣組合</div><div class="flex flex-wrap justify-center gap-2">${bd.out.map(x => `<div class="rounded-xl bg-neutral-800 border border-neutral-600 px-3 py-2 big text-lg">${x.d >= 10 ? '💵' : '🪙'} $${x.d} × ${x.n}</div>`).join('')}</div>` : ''}
    <button class="btn btn-primary w-full mt-3 text-lg" style="min-height:60px" data-act="codConfirm" ${owed && paid >= owed ? '' : 'disabled style="opacity:.4;min-height:60px"'}>✔ 確認收款 ${owed ? '+' + money(owed / 10) : ''}</button>
  </section>`;
  if (c.log.length) h += `<h2 class="font-extrabold mb-2">🧾 今更收款（${c.log.length}）</h2><div class="grid gap-2">${c.log.slice().reverse().slice(0, 10).map(l => `
    <div class="card flex justify-between items-center"><div><b>${money(l.owed)}</b> <span class="lbl">${new Date(l.t).toLocaleTimeString('zh-HK', { hour: '2-digit', minute: '2-digit' })} · 客付 ${money(l.paid)} · 找 ${money(l.paid - l.owed)}</span></div>
    <button class="btn btn-sm btn-ghost" data-act="codUndo" data-id="${l.id}">撤銷</button></div>`).join('')}</div>`;
  return h;
}

/* ================= 更份鬧鐘 ================= */
const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
const FP_BATCHES = [
  { id: 'b1', label: '第 1 組別（首 10%）— 週三 16:00', day: 3, time: '16:00' },
  { id: 'b2', label: '第 2 組別（11%–30%）— 週三 21:00', day: 3, time: '21:00' },
  { id: 'b3', label: '第 3 組別（31%–60%）— 週四 16:00', day: 4, time: '16:00' },
  { id: 'b4', label: '第 4 組別（61%–100%）— 週四 21:00', day: 4, time: '21:00' },
  { id: 'b5', label: '第 5 組別（閒置）— 週五 16:00', day: 5, time: '16:00' },
  { id: 'b6', label: '第 6 組別（新加入・預設）— 週三 21:00', day: 3, time: '21:00' },
  { id: 'custom', label: '自訂時間（KeeTa／其他）' }
];
function nextWeeklyGrab(wg, refNow) {
  const now = new Date(refNow || Date.now());
  const [hh, mm] = (wg.time || '21:00').split(':').map(n => parseInt(n, 10) || 0);
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm, 0, 0);
  let diff = (wg.day - now.getDay() + 7) % 7;
  if (diff === 0 && target.getTime() <= now.getTime()) diff = 7;
  target.setDate(target.getDate() + diff);
  return target;
}
function toLocalInputVal(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function fmtDaysDur(ms) {
  ms = Math.max(0, ms);
  const d = Math.floor(ms / 86400000);
  return (d > 0 ? `${d} 天 ` : '') + fmtDur(ms % 86400000);
}
function shiftTimes(sh) {
  const s = new Date(`${sh.date}T${sh.start}`).getTime();
  let e = new Date(`${sh.date}T${sh.end}`).getTime();
  if (e <= s) e += 86400000;
  return { s, e };
}
function conflicts(sh) {
  const a = shiftTimes(sh);
  return S.shifts.filter(o => o.id !== sh.id).filter(o => { const b = shiftTimes(o); return a.s < b.e && b.s < a.e; });
}
function shiftDistrictOptions(sel) {
  let picked = false;
  const opt = (val, label) => {
    const isSel = !picked && val === sel;
    if (isSel) picked = true;
    return `<option value="${esc(val)}" ${isSel ? 'selected' : ''}>${esc(label)}</option>`;
  };
  const fav = `<optgroup label="⭐ 常用戰區">${S.districts.map(x => { const a = areaOf(x); return opt(x, a && a.name === x ? `${x} (${a.fp})` : x); }).join('')}</optgroup>`;
  const fpAll = REGIONS.map(r => `<optgroup label="🇭🇰 foodpanda · ${r}">${AREAS.filter(a => a.region === r).map(a => opt(a.name, `${a.name} (${a.fp})`)).join('')}</optgroup>`).join('');
  return fav + fpAll;
}
function viewAlarm() {
  const now = Date.now(), perm = 'Notification' in window ? Notification.permission : 'unsupported';
  const list = S.shifts.slice().sort((a, b) => shiftTimes(a).s - shiftTimes(b).s);
  const up = list.filter(x => shiftTimes(x).e > now), past = list.filter(x => shiftTimes(x).e <= now);
  const ad = S.alarmDefaults, wg = S.weeklyGrab;
  const nextWg = nextWeeklyGrab(wg, now);
  const nextWgTs = nextWg.getTime();
  const nextWgStr = nextWg.toLocaleString('zh-HK', { month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit' });
  let h = '';
  if (perm !== 'granted') h += `<section class="card mb-3 border-amber-500"><div class="font-bold mb-2">🔔 ${perm === 'denied' ? '通知已被封鎖，請喺瀏覽器／系統設定開啟' : perm === 'unsupported' ? '此瀏覽器不支援通知（仍會顯示畫面提示）' : '需要開啟通知權限先會提醒你'}</div>
    ${perm === 'default' ? '<button class="btn btn-warn w-full" data-act="askNotif">啟用通知</button>' : ''}</section>`;
  h += `<section class="card mb-3" style="border:2px solid ${wg.enabled ? '#f59e0b' : '#404040'}">
    <div class="flex items-center justify-between gap-2 mb-2">
      <div class="font-extrabold text-amber-400">⏰ 每週固定搶更倒數</div>
      <button class="chip text-xs ${wg.enabled ? 'on' : ''}" style="min-height:48px;padding:0 12px" data-act="toggleWeeklyGrab">${wg.enabled ? '🔔 循環提醒：開' : '🔕 已暫停'}</button>
    </div>
    <div class="lbl mb-1">foodpanda 組別（Batch）快速預設</div>
    <select class="inp text-sm mb-2" data-wg="batch">${FP_BATCHES.map(b => `<option value="${b.id}" ${wg.batch === b.id ? 'selected' : ''}>${esc(b.label)}</option>`).join('')}</select>
    <div class="text-sm text-neutral-300">逢${WEEKDAYS[wg.day]} ${esc(wg.time)} 放更（下一次：<b>${esc(nextWgStr)}</b>）</div>
    <div class="big text-center text-3xl my-2 ${wg.enabled ? 'text-amber-400' : 'text-neutral-500'}" id="weeklyCd" data-wg-ts="${nextWgTs}">${fmtDaysDur(nextWgTs - now)}</div>
    <div class="text-xs text-center text-neutral-400 mb-3">提前 ${wg.remindMin} 分鐘發送瀏覽器通知及震動提醒</div>
    <details ${wg.batch === 'custom' ? 'open' : ''}><summary class="btn btn-sm w-full">⚙️ 自訂每週搶更時間／提前提醒</summary>
      <div class="grid grid-cols-3 gap-2 mt-3">
        <div><div class="lbl">星期</div><select class="inp text-base" data-wg="day">${WEEKDAYS.map((w, i) => `<option value="${i}" ${wg.day === i ? 'selected' : ''}>${w}</option>`).join('')}</select></div>
        <div><div class="lbl">放更時間</div><input type="time" class="inp text-base" data-wg="time" value="${esc(wg.time)}"></div>
        <div><div class="lbl">提前(分)</div><input type="number" inputmode="numeric" class="inp text-base" data-wg="remindMin" value="${wg.remindMin}"></div>
      </div>
    </details>
  </section>`;
  h += `<section class="card mb-3"><div class="font-extrabold mb-2">➕ 新增更份</div>
    <div class="flex flex-wrap gap-2 mb-2">${S.platforms.map(p => `<button class="chip justify-center ${S.pick.platform === p ? 'on' : ''}" data-act="pickPlatform" data-v="${p}">${esc(p)}</button>`).join('')}</div>
    <div class="grid grid-cols-2 gap-2 mb-2">
      <div><div class="lbl">日期</div><input id="shDate" type="date" class="inp" value="${todayStr()}"></div>
      <div><div class="lbl">區域（常用＋全港 34 區）</div><select id="shDist" class="inp text-sm">${shiftDistrictOptions(S.pick.district)}</select></div>
      <div><div class="lbl">開始</div><input id="shStart" type="time" class="inp" value="18:00"></div>
      <div><div class="lbl">結束</div><input id="shEnd" type="time" class="inp" value="23:00"></div>
      <div><div class="lbl">提前幾多分鐘出門提示</div><input id="shLeave" type="number" inputmode="numeric" class="inp" value="${ad.leaveMin}"></div>
      <div><div class="lbl">搶更前幾多分鐘提醒</div><input id="shBookRem" type="number" inputmode="numeric" class="inp" value="${ad.bookRemind}"></div>
    </div>
    <div class="lbl">搶更時間（預設自動帶入下一個${WEEKDAYS[wg.day]} ${esc(wg.time)}，可自訂或清空）</div><input id="shBook" type="datetime-local" class="inp mb-3" value="${toLocalInputVal(nextWg)}">
    <button class="btn btn-primary w-full" data-act="addShift">儲存更份</button></section>`;
  h += `<h2 class="font-extrabold mb-2">📅 即將更份（${up.length}）</h2>`;
  h += up.length ? `<div class="grid gap-2 mb-3">${up.map(shiftCard).join('')}</div>` : `<div class="card text-neutral-400 text-center mb-3">暫無更份</div>`;
  if (past.length) h += `<button class="btn btn-ghost w-full mb-2" data-act="togglePast">${ui.showPast ? '隱藏' : '顯示'}已過期（${past.length}）</button>${ui.showPast ? `<div class="grid gap-2 mb-3 opacity-60">${past.map(shiftCard).join('')}</div><button class="btn btn-sm w-full" data-act="clearPast">清除全部過期</button>` : ''}`;
  h += `<p class="text-xs text-neutral-500 mt-3">⚠️ 網頁版提醒需 App 於背景運作；iOS 需先「加入主畫面」並允許通知。App 被系統完全關閉時未必能準時提醒，建議同時設定手機鬧鐘。</p>`;
  return h;
}
function shiftCard(sh) {
  const { s, e } = shiftTimes(sh), cf = conflicts(sh);
  const leaveTs = s - sh.leaveMin * 60000;
  const book = sh.bookAt ? new Date(sh.bookAt).getTime() : null;
  return `<div class="card ${cf.length ? 'border-red-500 border-2' : ''}" style="${cf.length ? '' : 'border-left:5px solid ' + PCOLOR[sh.platform]}">
    <div class="flex justify-between"><div>${pdot(sh.platform)} <b>${esc(sh.platform)}</b> · ${esc(sh.district)}</div>
      <button class="btn btn-sm btn-ghost" data-act="delShift" data-id="${sh.id}">🗑</button></div>
    <div class="big text-xl">${sh.date} ${sh.start}–${sh.end}</div>
    <div class="text-sm text-neutral-400">出門提示 ${new Date(leaveTs).toLocaleString('zh-HK', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}（提前 ${sh.leaveMin} 分）</div>
    <div class="text-sm text-green-400 big" data-cd="${s}" data-end="${e}">--</div>
    ${book ? `<div class="text-sm text-amber-400">⏰ 搶更 ${new Date(book).toLocaleString('zh-HK', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}（前 ${sh.bookRemind} 分提醒）· <span class="big" data-cd-book="${book}">--</span></div>` : ''}
    ${cf.length ? `<div class="mt-2 rounded-xl bg-red-950 border border-red-500 text-red-300 p-2 text-sm font-bold">⚠️ 撞更！與 ${cf.map(o => `${esc(o.platform)} ${o.date} ${o.start}–${o.end}`).join('、')} 重疊</div>` : ''}
  </div>`;
}
function updateCountdowns() {
  const now = Date.now();
  const wgEl = document.getElementById('weeklyCd');
  if (wgEl) {
    let ts = +wgEl.dataset.wgTs;
    if (now >= ts) {
      ts = nextWeeklyGrab(S.weeklyGrab, now + 1000).getTime();
      wgEl.dataset.wgTs = ts;
    }
    wgEl.textContent = fmtDaysDur(ts - now);
  }
  document.querySelectorAll('[data-cd]').forEach(el => {
    const s = +el.dataset.cd, e = +el.dataset.end;
    el.textContent = now >= e ? '已結束' : now >= s ? '🟢 進行中' : '距離開工 ' + fmtDur(s - now);
  });
  document.querySelectorAll('[data-cd-book]').forEach(el => {
    const b = +el.dataset.cdBook; el.textContent = now >= b ? '已開搶' : '倒數 ' + fmtDur(b - now);
  });
}
/* ---- notifications ---- */
async function notify(title, body, tag) {
  toast('🔔 ' + title + '：' + body, 8000);
  if (navigator.vibrate) navigator.vibrate([300, 150, 300, 150, 600]);
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const opts = { body, tag, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', requireInteraction: true, vibrate: [300, 150, 300] };
  try {
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
    if (reg) reg.showNotification(title, opts); else new Notification(title, opts);
  } catch (e) { try { new Notification(title, opts); } catch (_) { } }
}
function checkAlarms() {
  const now = Date.now(); let changed = false;
  // 每週固定搶更循環提醒（檢查剛過去 10 分鐘內或剛到點的那一次）
  const wg = S.weeklyGrab;
  if (wg && wg.enabled) {
    wg.fired = wg.fired || {};
    const target = nextWeeklyGrab(wg, now - 10 * 60000);
    const ts = target.getTime(), occKey = toLocalInputVal(target);
    const fireWg = (k, t, title, body) => {
      const fk = occKey + '|' + k;
      if (wg.fired[fk] || now < t) return;
      wg.fired[fk] = true; changed = true;
      if (now - t < 10 * 60000) notify(title, body, 'wg_' + fk);
    };
    if (wg.remindMin > 0) fireWg('pre', ts - wg.remindMin * 60000, `⏰ 準備搶更！仲有 ${wg.remindMin} 分鐘`, `每週${WEEKDAYS[wg.day]} ${wg.time} 放更就快開始，準備好開 App！`);
    fireWg('go', ts, `🔥 開搶更份！${WEEKDAYS[wg.day]} ${wg.time}`, '平台放更時間到，立即搶更！');
    // 清理超過 30 日的舊觸發記錄
    Object.keys(wg.fired).forEach(k => { if (k < todayStr().slice(0, 7) && Object.keys(wg.fired).length > 20) { delete wg.fired[k]; changed = true; } });
  }
  for (const sh of S.shifts) {
    sh.fired = sh.fired || {};
    const { s } = shiftTimes(sh), leaveTs = s - sh.leaveMin * 60000;
    const fire = (k, t, title, body) => {
      if (sh.fired[k] || now < t) return;
      sh.fired[k] = true; changed = true;
      if (now - t < 10 * 60000) notify(title, body, sh.id + k); // 錯過太耐就靜默略過
    };
    fire('leave', leaveTs, `🚶 出門啦！${sh.platform}`, `${sh.start} 開工（${sh.district}），而家要出門，仲有 ${sh.leaveMin} 分鐘。`);
    if (sh.bookAt) {
      const b = new Date(sh.bookAt).getTime();
      fire('book', b - sh.bookRemind * 60000, `⏰ 搶更倒數 ${sh.platform}`, `${sh.bookRemind} 分鐘後開搶 ${sh.date} ${sh.start}–${sh.end}（${sh.district}）。`);
    }
    fire('start', s, `🟢 開工時間 ${sh.platform}`, `${sh.district} 更份而家開始。`);
  }
  if (changed) save();
}

function shiftLabelOf(shiftId) {
  if (!shiftId) return '非更份紀錄';
  if (S.session && S.session.id === shiftId) return `當前更份（${S.session.platform} · ${S.session.district}）`;
  const h = S.history.find(x => x.id === shiftId);
  if (h) return `${new Date(h.start).toLocaleDateString('zh-HK')} 更份（${h.platform} · ${h.district}）`;
  return '已刪除更份';
}
function renderTxModal(tx) {
  const isInc = tx.type === 'income';
  const allCats = ['外賣入單', ...EXP_CATS.map(c => c.id)];
  const gpsTxt = (tx.lat != null && tx.lng != null)
    ? `<a class="underline text-blue-400" href="https://www.google.com/maps/search/?api=1&query=${tx.lat},${tx.lng}" target="_blank" rel="noopener">${tx.lat.toFixed(5)}, ${tx.lng.toFixed(5)} ↗</a>`
    : '<span class="text-neutral-500">未有 GPS 座標</span>';
  return `<div class="fixed inset-0 z-50 flex items-end justify-center">
    <div class="fixed inset-0 z-40 bg-black/80" data-act="closeModal" aria-label="關閉詳情遮罩"></div>
    <div class="modal-sheet relative z-50 w-full max-w-xl bg-neutral-900 border-t border-neutral-700 rounded-t-3xl p-4 max-h-[88vh] overflow-y-auto">
      <div class="flex justify-between items-center mb-3">
        <b class="text-lg">${CAT_ICON(tx.category)} ${ui.txEdit ? '編輯收支紀錄' : '紀錄詳細資料'}</b>
        <button class="btn btn-sm" data-act="closeModal">✕ 關閉</button>
      </div>
      ${!ui.txEdit ? `
        <div class="card mb-3 text-center" style="border-color:${isInc ? '#22c55e' : '#ef4444'}">
          <div class="inline-block rounded-full px-3 py-1 text-xs font-extrabold mb-2" style="background:${isInc ? 'rgba(34,197,94,.2)' : 'rgba(239,68,68,.2)'};color:${isInc ? '#4ade80' : '#f87171'}">${isInc ? '💰 收入（入單）' : '💸 扣數（交通／雜項支出）'}</div>
          <div class="big text-4xl ${isInc ? 'text-green-400' : 'text-red-400'}">${isInc ? '+' : '-'}${money(tx.amount)}</div>
          <div class="text-sm text-neutral-300 mt-1">${CAT_ICON(tx.category)} ${esc(tx.category)} · ${esc(tx.platform || 'foodpanda')}</div>
        </div>
        <div class="card mb-3 grid gap-2.5 text-sm">
          <div class="flex justify-between gap-2"><span class="lbl shrink-0">日期與時間</span><span class="big text-right">${esc(tx.timeStr || fmtDateTime(tx.ts))}</span></div>
          <div class="flex justify-between gap-2"><span class="lbl shrink-0">所屬更份</span><span class="text-right">${esc(shiftLabelOf(tx.shiftId))}</span></div>
          <div class="flex justify-between gap-2"><span class="lbl shrink-0">路線／地點</span><span class="font-bold text-right">${esc(tx.title || '—')}</span></div>
          <div class="flex justify-between gap-2"><span class="lbl shrink-0">所屬區域</span><span class="text-right">${esc(tx.zone || '—')}</span></div>
          <div class="flex justify-between gap-2"><span class="lbl shrink-0">GPS 座標</span><span class="big text-right">${gpsTxt}</span></div>
          <div class="pt-2 border-t border-neutral-800"><div class="lbl mb-1">備註內容</div><div class="text-neutral-200 whitespace-pre-wrap">${esc(tx.note || '（無備註）')}</div></div>
        </div>
        <div class="grid grid-cols-2 gap-2">
          <button class="btn btn-primary" data-act="editTx">✏️ 編輯此紀錄</button>
          <button class="btn btn-danger" data-act="delTx">${ui.txDelConfirm ? '⚠️ 再按一次確定刪除' : '🗑 刪除此紀錄'}</button>
        </div>
      ` : `
        <div class="grid gap-3 mb-4">
          <div class="grid grid-cols-2 gap-2">
            <div><div class="lbl mb-1">交易類型</div><select id="edTxType" class="inp text-base"><option value="income" ${isInc ? 'selected' : ''}>💰 收入（入單）</option><option value="expense" ${!isInc ? 'selected' : ''}>💸 扣數（支出）</option></select></div>
            <div><div class="lbl mb-1">金額（HK$）</div><input id="edTxAmt" class="inp" type="number" inputmode="decimal" step="0.1" value="${tx.amount}"></div>
          </div>
          <div><div class="lbl mb-1">類別</div><select id="edTxCat" class="inp text-base">${allCats.map(c => `<option value="${esc(c)}" ${tx.category === c ? 'selected' : ''}>${CAT_ICON(c)} ${esc(c)}</option>`).join('')}</select></div>
          <div><div class="lbl mb-1">標題／路線</div><input id="edTxTitle" class="inp text-base" value="${esc(tx.title || '')}" placeholder="例如 葵芳 → 葵涌邨曉葵樓"></div>
          <div><div class="lbl mb-1">所屬區域（Zone）</div><input id="edTxZone" class="inp text-base" value="${esc(tx.zone || '')}" placeholder="例如 葵涌 (Kwai chung walker)"></div>
          <div><div class="lbl mb-1">備註內容</div><textarea id="edTxNote" class="inp text-base py-2" rows="3" placeholder="輸入備註">${esc(tx.note || '')}</textarea></div>
        </div>
        <div class="grid grid-cols-2 gap-2">
          <button class="btn btn-primary" data-act="saveTx">💾 儲存修改</button>
          <button class="btn" data-act="cancelEditTx">取消</button>
        </div>
      `}
    </div></div>`;
}

/* ================= Modal (settings) ================= */
function renderModal() {
  const m = $('#modal');
  if (!m) return;
  if (ui.txModal) {
    const tx = S.ledger.find(x => x.id === ui.txModal);
    if (tx) { m.style.display = 'block'; m.style.pointerEvents = 'auto'; m.innerHTML = renderTxModal(tx); return; }
    ui.txModal = null; ui.txEdit = false; ui.txDelConfirm = false;
  }
  if (!ui.modal) { m.innerHTML = ''; m.style.display = 'none'; m.style.pointerEvents = 'none'; return; }
  m.style.display = 'block'; m.style.pointerEvents = 'auto';
  m.innerHTML = `<div class="fixed inset-0 z-50 flex items-end justify-center">
    <div class="fixed inset-0 z-40 bg-black/80" data-act="closeModal" aria-label="關閉設定遮罩"></div>
    <div class="modal-sheet relative z-50 w-full max-w-xl bg-neutral-900 border-t border-neutral-700 rounded-t-3xl p-4 max-h-[88vh] overflow-y-auto">
      <div class="flex justify-between items-center mb-3"><b class="text-lg">⚙️ 設定與備份</b><button class="btn btn-sm" data-act="closeModal">✕ 關閉</button></div>
      <div class="font-bold mb-2">🎨 外觀主題</div>
      <div class="grid grid-cols-3 gap-2 mb-4">
        <button class="chip justify-center px-1.5 text-sm ${S.theme === 'dark' ? 'on' : ''}" data-act="setTheme" data-v="dark">🌙 暗黑模式</button>
        <button class="chip justify-center px-1.5 text-sm ${S.theme === 'light' ? 'on' : ''}" data-act="setTheme" data-v="light">☀️ 淺色模式</button>
        <button class="chip justify-center px-1.5 text-sm ${S.theme === 'system' ? 'on' : ''}" data-act="setTheme" data-v="system">📱 跟隨系統</button>
      </div>
      <div class="font-bold mb-2">💾 資料備份（JSON）</div>
      <div class="grid grid-cols-2 gap-2 mb-4"><button class="btn btn-primary" data-act="exportData">⬇ 匯出備份</button><button class="btn" data-act="importData">⬆ 匯入備份</button></div>
      <div class="font-bold mb-2">🏙️ 地區管理</div>
      <div class="flex flex-wrap gap-2 mb-2">${S.districts.map(x => `<button class="chip" data-act="delDistrict" data-v="${esc(x)}">${esc(x)} ✕</button>`).join('')}</div>
      ${ui.addingDist
        ? `<div class="card mb-4 bg-neutral-950 border-neutral-700">
            <div class="lbl mb-1">手動輸入自訂地區</div>
            <div class="flex gap-2 mb-3"><input id="newDistInp" class="inp" placeholder="輸入地區名稱，例如 啟德"><button class="btn btn-primary shrink-0" data-act="submitAddDist">確定</button><button class="btn btn-ghost shrink-0" data-act="toggleAddDist">取消</button></div>
            <div class="lbl mb-2">🇭🇰 或快速點選 foodpanda 官方 34 戰區（點選即加入並選中）</div>
            <div class="max-h-56 overflow-y-auto pr-1">${REGIONS.map(r => `<div class="text-xs font-bold text-neutral-400 mt-2 mb-1">${r}</div><div class="flex flex-wrap gap-1.5">${AREAS.filter(a => a.region === r).map(a => { const has = S.districts.includes(a.name); return `<button class="chip text-xs ${has ? 'on' : ''}" style="min-height:40px;padding:0 10px" data-act="quickAddDist" data-v="${esc(a.name)}">${has ? '✓ ' : '＋'}${esc(a.name)}</button>`; }).join('')}</div>`).join('')}</div>
          </div>`
        : `<button class="btn w-full mb-4" data-act="toggleAddDist">＋新增地區（支援全港 34 區快選）</button>`}
      <div class="font-bold mb-2">🛵 平台與錢包負數上限（HK$）</div>
      <div class="grid gap-2 mb-2">${S.platforms.map(p => `<div class="flex items-end gap-2"><div class="flex-1"><div class="lbl">${esc(p)}</div><input class="inp" type="number" inputmode="numeric" data-limit="${esc(p)}" value="${S.cod.limits[p]}"></div><button class="btn btn-ghost" data-act="delPlatform" data-v="${esc(p)}" aria-label="刪除平台 ${esc(p)}">✕</button></div>`).join('')}</div>
      ${ui.addingPlat
        ? `<div class="card mb-4 bg-neutral-950 border-neutral-700"><div class="grid grid-cols-3 gap-2 mb-2"><input id="newPlatName" class="inp col-span-2" placeholder="平台名稱"><input id="newPlatLim" class="inp" type="number" inputmode="numeric" value="600" placeholder="上限"></div><div class="grid grid-cols-2 gap-2"><button class="btn btn-primary" data-act="submitAddPlat">確定新增</button><button class="btn btn-ghost" data-act="toggleAddPlat">取消</button></div></div>`
        : `<button class="btn w-full mb-4" data-act="toggleAddPlat">＋新增自訂平台</button>`}
      <button class="btn btn-danger w-full" data-act="resetAll">${ui.confirmReset ? '⚠️ 再按一次確定清除全部資料' : '🗑 清除全部資料'}</button>
    </div></div>`;
}

/* ================= Actions ================= */
const A = {
  tab: el => { S.tab = el.dataset.id; save(); render(); window.scrollTo(0, 0); },
  setTheme: el => {
    const v = el.dataset.v;
    if (!['dark', 'light', 'system'].includes(v)) return;
    S.theme = v; save(); applyTheme(true); renderModal();
    const lbl = { dark: '🌙 暗黑模式', light: '☀️ 淺色模式', system: '📱 跟隨系統' }[v];
    toast('外觀主題：' + lbl);
  },
  toggleTheme: () => {
    S.theme = isLightTheme() ? 'dark' : 'light';
    save(); applyTheme(true);
    if (ui.modal) renderModal();
    toast(S.theme === 'light' ? '☀️ 已切換至淺色模式' : '🌙 已切換至暗黑模式');
  },
  openSettings: () => { ui.txModal = null; ui.txEdit = false; ui.txDelConfirm = false; ui.modal = true; ui.confirmReset = false; renderModal(); },
  closeModal: () => { ui.modal = false; ui.txModal = null; ui.txEdit = false; ui.txDelConfirm = false; ui.addingDist = false; ui.addingPlat = false; ui.confirmReset = false; renderModal(); },
  pickPlatform: el => { S.pick.platform = el.dataset.v; save(); keepScrollRender(); },
  pickDistrict: el => { S.pick.district = el.dataset.v; save(); render(); },
  navDistrict: el => { S.pick.navArea = el.dataset.v; save(); render(); },
  navRegion: el => {
    const r = el.dataset.v, list = r === '自訂' ? customAreas() : AREAS.filter(x => x.region === r).map(x => x.name);
    if (list.length) { S.pick.navArea = list[0]; save(); render(); }
  },
  nearMe: () => {
    if (!navigator.geolocation) return toast('此裝置不支援定位');
    navigator.geolocation.getCurrentPosition(p => window.open(`https://www.google.com/maps/search/港鐵站/@${p.coords.latitude},${p.coords.longitude},16z`, '_blank'), () => toast('未能取得位置，請允許定位權限'), { timeout: 10000 });
  },
  addDistrict: () => { ui.modal = true; ui.addingDist = true; ui.closeAfterAddDist = true; renderModal(); setTimeout(() => { const i = $('#newDistInp'); if (i) i.focus(); }, 40); },
  toggleAddDist: () => { ui.addingDist = !ui.addingDist; ui.closeAfterAddDist = false; renderModal(); if (ui.addingDist) setTimeout(() => { const i = $('#newDistInp'); if (i) i.focus(); }, 40); },
  quickAddDist: el => {
    const n = el.dataset.v; if (!n) return;
    if (!S.districts.includes(n)) S.districts.push(n);
    S.pick.district = n; S.pick.navArea = n;
    if (ui.closeAfterAddDist) { ui.modal = false; ui.addingDist = false; ui.closeAfterAddDist = false; }
    save(); render(); toast('✅ 已選取並同步戰區：' + n);
  },
  submitAddDist: () => {
    const n = (($('#newDistInp') || {}).value || '').trim();
    if (!n) return toast('請輸入地區名稱');
    if (!S.districts.includes(n)) S.districts.push(n);
    S.pick.district = n; ui.addingDist = false;
    if (ui.closeAfterAddDist) { ui.modal = false; ui.closeAfterAddDist = false; }
    save(); render(); toast('✅ 已新增地區：' + n);
  },
  delDistrict: el => {
    if (S.districts.length <= 1) return toast('至少保留一個地區');
    const name = el.dataset.v;
    S.districts = S.districts.filter(x => x !== name);
    if (!S.districts.includes(S.pick.district)) S.pick.district = S.districts[0];
    save(); render(); toast('已移除地區：' + name);
  },
  startShift: () => {
    try {
      const sess = {
        id: uid(), start: Date.now(), platform: S.pick.platform || S.platforms[0] || 'foodpanda',
        district: S.pick.district || S.districts[0] || '荃灣', income: 0, orders: 0, fare: 0,
        startLat: ui.pos ? +ui.pos.lat.toFixed(5) : null, startLng: ui.pos ? +ui.pos.lng.toFixed(5) : null
      };
      S.session = sess;
      ui.confirmEndShift = false;
      save(); render(); updateLive();
      toast(`🟢 已開始開工（${sess.platform} · ${sess.district}）`);
      // 非同步背景獲取 GPS（3000ms 超時），絕不阻塞開工計時
      if (sess.startLat == null) {
        trySilentGps().then(p => {
          if (p && S.session && S.session.id === sess.id) {
            S.session.startLat = +p.lat.toFixed(5);
            S.session.startLng = +p.lng.toFixed(5);
            save();
          }
        }).catch(() => { });
      }
    } catch (err) { toast('❌ 開始開工失敗：' + errMsg(err)); }
  },
  setEarnMode: el => { ui.earnMode = el.dataset.v === 'expense' ? 'expense' : 'income'; keepScrollRender(); },
  pickExpCat: el => { ui.expCat = el.dataset.v; keepScrollRender(); },
  expPreset: el => {
    const p = EXP_PRESETS[+el.dataset.i]; if (!p) return;
    ui.expCat = p.cat;
    keepScrollRender();
    const a = $('#expAmt'), t = $('#expTitle');
    if (a) a.value = p.amt;
    if (t && !t.value.trim()) t.value = p.title;
  },
  addOrder: () => {
    const v = parseFloat(($('#orderAmt') || {}).value);
    if (isNaN(v) || v <= 0) return toast('請輸入該單收入金額');
    const now = Date.now(), s = S.session;
    const dist = s ? s.district : S.pick.district;
    const rec = {
      id: uid(), type: 'income', amount: r2(v), category: '外賣入單',
      title: (($('#orderTitle') || {}).value || '').trim(),
      note: (($('#orderNote') || {}).value || '').trim(),
      ts: now, timeStr: fmtDateTime(now),
      lat: ui.pos ? +ui.pos.lat.toFixed(5) : null, lng: ui.pos ? +ui.pos.lng.toFixed(5) : null,
      zone: zoneLabel(dist), platform: s ? s.platform : S.pick.platform, shiftId: s ? s.id : null
    };
    S.ledger.push(rec);
    if (s) { s.income = r2(s.income + rec.amount); s.orders++; }
    save(); render(); toast(`💰 已入單 +${money(rec.amount)}`);
    if (rec.lat == null) trySilentGps().then(p => { if (p) { rec.lat = +p.lat.toFixed(5); rec.lng = +p.lng.toFixed(5); save(); } });
  },
  addExpense: () => {
    const v = parseFloat(($('#expAmt') || {}).value);
    if (isNaN(v) || v <= 0) return toast('請輸入扣數金額');
    const now = Date.now(), s = S.session;
    const dist = s ? s.district : S.pick.district;
    const rec = {
      id: uid(), type: 'expense', amount: r2(v), category: ui.expCat || '其他',
      title: (($('#expTitle') || {}).value || '').trim(),
      note: (($('#expNote') || {}).value || '').trim(),
      ts: now, timeStr: fmtDateTime(now),
      lat: ui.pos ? +ui.pos.lat.toFixed(5) : null, lng: ui.pos ? +ui.pos.lng.toFixed(5) : null,
      zone: zoneLabel(dist), platform: s ? s.platform : S.pick.platform, shiftId: s ? s.id : null
    };
    S.ledger.push(rec);
    if (s) { s.fare = r2(s.fare + rec.amount); }
    save(); render(); toast(`💸 已扣數 -${money(rec.amount)}（${rec.category}）`);
    if (rec.lat == null) trySilentGps().then(p => { if (p) { rec.lat = +p.lat.toFixed(5); rec.lng = +p.lng.toFixed(5); save(); } });
  },
  openTx: el => { ui.modal = false; ui.txModal = el.dataset.id; ui.txEdit = false; ui.txDelConfirm = false; renderModal(); },
  editTx: () => { ui.txEdit = true; ui.txDelConfirm = false; renderModal(); },
  cancelEditTx: () => { ui.txEdit = false; renderModal(); },
  saveTx: () => {
    const tx = S.ledger.find(x => x.id === ui.txModal); if (!tx) return;
    const newType = ($('#edTxType') || {}).value === 'expense' ? 'expense' : 'income';
    const newAmt = parseFloat(($('#edTxAmt') || {}).value);
    if (isNaN(newAmt) || newAmt <= 0) return toast('請輸入正確金額');
    const oldInc = tx.type === 'income' ? tx.amount : 0, oldOrd = tx.type === 'income' ? 1 : 0, oldFare = tx.type === 'expense' ? tx.amount : 0;
    const newInc = newType === 'income' ? r2(newAmt) : 0, newOrd = newType === 'income' ? 1 : 0, newFare = newType === 'expense' ? r2(newAmt) : 0;
    applyTxDelta(tx.shiftId, newInc - oldInc, newOrd - oldOrd, newFare - oldFare);
    tx.type = newType;
    tx.amount = r2(newAmt);
    tx.category = ($('#edTxCat') || {}).value || tx.category;
    tx.title = (($('#edTxTitle') || {}).value || '').trim();
    tx.zone = (($('#edTxZone') || {}).value || '').trim() || tx.zone;
    tx.note = (($('#edTxNote') || {}).value || '').trim();
    ui.txEdit = false; save(); render(); toast('✅ 已更新紀錄並重算淨額與時薪');
  },
  delTx: () => {
    const tx = S.ledger.find(x => x.id === ui.txModal); if (!tx) return;
    if (!ui.txDelConfirm) { ui.txDelConfirm = true; renderModal(); toast('⚠️ 再按一次確定刪除此紀錄', 4000); return; }
    applyTxDelta(tx.shiftId, tx.type === 'income' ? -tx.amount : 0, tx.type === 'income' ? -1 : 0, tx.type === 'expense' ? -tx.amount : 0);
    S.ledger = S.ledger.filter(x => x.id !== tx.id);
    ui.txModal = null; ui.txEdit = false; ui.txDelConfirm = false;
    save(); render(); toast('🗑 已刪除紀錄並重算淨額與時薪');
  },
  undoOrder: () => { if (S.session && S.session.orders > 0) { S.session.orders--; save(); render(); } },
  addFare: el => { if (S.session) { S.session.fare = r2(S.session.fare + +el.dataset.v); save(); render(); } },
  endShift: () => {
    const s = S.session; if (!s) return;
    const ms = Math.max(0, Date.now() - s.start);
    if (!ui.confirmEndShift) {
      ui.confirmEndShift = true; render();
      toast(`⚠️ 再按一次紅色按鈕即收工結算（時間 ${fmtDur(ms)} · 淨額 ${money(s.income - s.fare)}）`, 5000);
      return;
    }
    S.history.push({ ...s, id: s.id || uid(), end: Date.now(), ms });
    S.session = null; ui.confirmEndShift = false; save(); render();
    toast(`✅ 已收工結算！淨賺 ${money(s.income - s.fare)}`);
  },
  delHistory: el => { if (confirm('刪除此記錄？')) { S.history = S.history.filter(r => r.id !== el.dataset.id); save(); render(); } },
  /* MAP actions */
  mapFull: () => setFs(!ui.fs),
  mapLocate: () => { if (ui.pos && ui.map) ui.map.flyTo({ center: [ui.pos.lng, ui.pos.lat], zoom: 17, duration: 600 }); else { startGps(true); toast('定位中…請允許定位權限'); } },
  mapArea: () => { const a = areaOf(curArea()); if (a && a.c && ui.map) ui.map.flyTo({ center: [a.c[1], a.c[0]], zoom: 15.5, pitch: ui.is2d ? 0 : 55, duration: 700 }); },
  mapPitch: () => {
    if (!ui.map) return;
    ui.is2d = ui.map.getPitch() > 10;
    ui.map.easeTo({ pitch: ui.is2d ? 0 : 55, bearing: ui.is2d ? 0 : ui.map.getBearing(), duration: 500 });
    syncPitchBtn();
    setMapMsg(ui.is2d ? '📐 已切換至 2D 俯視視角' : '🏔️ 已切換至 3D 立體視角（傾角 55°）');
  },
  mapBase: () => {
    const idx = BASE_MAPS.findIndex(b => b.id === S.pick.baseMap);
    const next = BASE_MAPS[(idx + 1) % BASE_MAPS.length];
    S.pick.baseMap = next.id;
    save(); applyBaseMap();
    const cur = baseInfo();
    setMapMsg('🗺️ 底圖：' + cur.name); toast('🗺️ 已切換底圖：' + cur.name);
  },
  mapLayer: el => {
    const k = el.dataset.k; S.pick.layers[k] = !S.pick.layers[k]; save();
    syncLayerVis();
    syncLayerBtns();
    if (S.pick.layers[k]) loadLayers();
  },
  mapBus: () => { if (ui.fs) setFs(false); setTimeout(() => { const b = $('#routeBox'); if (b) b.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 120); },
  destSearch: async () => {
    const q = ($('#destQ') || {}).value; if (!q || !q.trim()) return toast('請輸入目的地');
    ui.dest = { loading: true }; $('#destBox').innerHTML = destHtml();
    if (!ui.pos) ui.gpsTry = trySilentGps(); // 背景靜默嘗試獲取一次 GPS（3000ms 超時）
    try { const a = areaOf(curArea()); ui.dest = { list: await smartSearch(q.trim(), a && a.c, 8) }; }
    catch (e) { ui.dest = { err: errMsg(e, '暫時未能搜尋地址，請檢查網絡後重試') }; }
    const b = $('#destBox'); if (b) b.innerHTML = destHtml();
  },
  destPick: async el => {
    const to = ui.dest.list[+el.dataset.i]; ui.dest = null; $('#destBox').innerHTML = '';
    if (!ui.pos && ui.gpsTry) await ui.gpsTry;
    const destArea = areaForDest(to);
    analyze(posOrCenter(destArea), to);
    const h = $('#mapHost'); if (h) h.scrollIntoView({ behavior: 'smooth', block: 'start' });
  },
  analyzeCard: async el => {
    const a = areaOf(curArea()), bias = a && a.c;
    ui.route = { status: 'loading' }; renderRoute();
    try {
      const o = (await smartSearch(el.dataset.o, bias, 1))[0];
      const d = (await smartSearch(el.dataset.t, bias, 1))[0];
      if (!o || !d) throw new Error('搵唔到地點座標，請改用搜尋框');
      analyze({ ...o, name: el.dataset.o }, { ...d, name: el.dataset.t, full: d.full });
      const h = $('#mapHost'); if (h) h.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) { ui.route = { status: 'err', msg: errMsg(e, '路線分析失敗，請稍後重試') }; renderRoute(); }
  },
  routeFromGps: () => { if (ui.route && ui.route.to && ui.pos) analyze(ui.pos, ui.route.to); },
  refreshP2P: () => { if (ui.route && ui.route.status === 'done') runP2P(ui.route); },
  routeClear: () => {
    ui.route = null; ui.hl = null; ui.noBus = false; ui.p2p = null;
    clearRouteVisuals();
    renderRoute(); renderBus();
  },
  /* BUS & PLATFORM actions */
  busOne: el => { const d = findDef(el.dataset.k); if (d) busQuery(d); },
  busGroup: el => { const a = areaOf(el.dataset.d); if (a && a.groups[+el.dataset.g]) presetDefs(a, +el.dataset.g).forEach(busQuery); },
  busFavAll: () => favDefs().forEach(busQuery),
  busDelFav: el => { S.bus.favs = S.bus.favs.filter(f => f.key !== el.dataset.k); save(); renderBus(); },
  busLoad: async () => {
    const co = $('#busCo').value, route = $('#busRoute').value.trim().toUpperCase();
    if (!route) return toast('請輸入路線號');
    ui.picker = { loading: true }; renderBus();
    try { const rg = ($('#busReg') || {}).value; ui.picker = { dirs: await loadRoute(co, route, rg ? [rg] : undefined), sel: 0 }; }
    catch (e) { ui.picker = { err: errMsg(e, '網絡錯誤，請檢查連線') }; }
    renderBus();
  },
  busDir: el => { ui.picker.sel = +el.dataset.i; renderBus(); },
  busQ: el => { const d = ui.picker.dirs[ui.picker.sel || 0]; const e = entryFrom(d, d.stops[+el.dataset.i]); busQuery({ key: e.key, co: e.co, route: e.route, resolved: e }); },
  busFav: el => {
    const d = ui.picker.dirs[ui.picker.sel || 0]; const e = entryFrom(d, d.stops[+el.dataset.i]);
    if (S.bus.favs.some(f => f.key === e.key)) return toast('已收藏');
    S.bus.favs.push(e); save(); renderBus(); toast('⭐ 已收藏 ' + e.route + ' ' + e.stopName);
  },
  toggleAddPlat: () => { ui.addingPlat = !ui.addingPlat; renderModal(); if (ui.addingPlat) setTimeout(() => { const i = $('#newPlatName'); if (i) i.focus(); }, 40); },
  submitAddPlat: () => {
    const n = (($('#newPlatName') || {}).value || '').trim();
    if (!n) return toast('請輸入平台名稱');
    if (S.platforms.includes(n)) return toast('平台已存在');
    const l = parseFloat(($('#newPlatLim') || {}).value) || 600;
    S.platforms.push(n); S.cod.limits[n] = l; ui.addingPlat = false; save(); render(); toast('✅ 已新增平台：' + n);
  },
  delPlatform: el => {
    if (S.platforms.length <= 1) return toast('至少保留一個平台');
    const p = el.dataset.v;
    S.platforms = S.platforms.filter(x => x !== p); sanitize(S); save(); render(); toast('已刪除平台：' + p + '（歷史記錄保留）');
  },
  /* COD */
  codPlatform: el => { S.cod.platform = el.dataset.v; save(); render(); },
  codField: el => { ui.field = el.dataset.v; render(); },
  codKey: el => {
    const k = el.dataset.v; let v = ui[ui.field];
    if (k === '⌫') v = v.slice(0, -1);
    else if (k === '.') { if (!v.includes('.')) v = (v || '0') + '.'; }
    else { if (v.includes('.') && v.split('.')[1].length >= 1) return; if (v.length < 7) v = v === '0' ? k : v + k; }
    ui[ui.field] = v; render();
  },
  codQuick: el => {
    const v = el.dataset.v;
    if (v === 'exact') ui.paid = ui.owed; else ui.paid = String(v);
    render();
  },
  codClear: () => { ui.owed = ''; ui.paid = ''; ui.field = 'owed'; render(); },
  codConfirm: () => {
    const owed = toTenths(ui.owed) / 10, paid = toTenths(ui.paid) / 10;
    if (!owed || paid < owed) return;
    S.cod.total = r2(S.cod.total + owed);
    S.cod.log.push({ id: uid(), t: Date.now(), owed, paid, platform: S.cod.platform });
    const lim = S.cod.limits[S.cod.platform];
    ui.owed = ui.paid = ''; ui.field = 'owed'; save(); render();
    if (navigator.vibrate) navigator.vibrate(80);
    if (S.cod.total >= lim) toast('🚨 現金已超過上限！請盡快交現金', 6000);
    else if (S.cod.total >= lim * 0.8) toast('⚠️ 現金接近上限', 5000);
    else toast('✅ 已收款 ' + money(owed));
  },
  codUndo: el => { const l = S.cod.log.find(x => x.id === el.dataset.id); if (!l) return; S.cod.total = Math.max(0, r2(S.cod.total - l.owed)); S.cod.log = S.cod.log.filter(x => x !== l); save(); render(); },
  codSettle: () => { if (confirm('確認已交現金？累計將清零（保留收款記錄於本更重置）')) { S.cod.total = 0; S.cod.log = []; save(); render(); } },
  codLimit: () => {
    const p = S.cod.platform, v = parseFloat(prompt(`${p} 錢包負數上限（HK$）`, S.cod.limits[p]));
    if (v > 0) { S.cod.limits[p] = v; save(); render(); }
  },
  /* alarm */
  askNotif: async () => { if ('Notification' in window) { await Notification.requestPermission(); render(); } },
  toggleWeeklyGrab: () => {
    S.weeklyGrab.enabled = !S.weeklyGrab.enabled; save(); render();
    toast(S.weeklyGrab.enabled ? `🔔 已開啟每週${WEEKDAYS[S.weeklyGrab.day]} ${S.weeklyGrab.time} 搶更提醒` : '🔕 已暫停每週固定搶更提醒');
    if (S.weeklyGrab.enabled && 'Notification' in window && Notification.permission === 'default') toast('記得按「啟用通知」先收到系統提醒');
  },
  addShift: () => {
    const g = id => $(id).value;
    const sh = { id: uid(), platform: S.pick.platform, date: g('#shDate'), start: g('#shStart'), end: g('#shEnd'), district: g('#shDist'),
      leaveMin: Math.max(0, parseInt(g('#shLeave')) || 0), bookRemind: Math.max(0, parseInt(g('#shBookRem')) || 0), bookAt: g('#shBook') || null, fired: {} };
    if (!sh.date || !sh.start || !sh.end) return toast('請填寫日期及時間');
    S.alarmDefaults = { leaveMin: sh.leaveMin, bookRemind: sh.bookRemind };
    const cf = conflicts(sh);
    S.shifts.push(sh); save(); render();
    if (cf.length) toast(`⚠️ 撞更！與 ${cf.map(o => o.platform + ' ' + o.start + '–' + o.end).join('、')} 重疊`, 7000); else toast('✅ 已新增更份');
    if ('Notification' in window && Notification.permission === 'default') toast('記得按「啟用通知」先收到提醒');
  },
  delShift: el => { S.shifts = S.shifts.filter(x => x.id !== el.dataset.id); save(); render(); },
  togglePast: () => { ui.showPast = !ui.showPast; render(); },
  clearPast: () => { const n = Date.now(); S.shifts = S.shifts.filter(x => shiftTimes(x).e > n); save(); render(); },
  /* backup */
  exportData: () => {
    const blob = new Blob([JSON.stringify({ app: 'hk-walker-copilot', exportedAt: new Date().toISOString(), data: S }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `hk-walker-backup-${todayStr()}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000); toast('已匯出備份');
  },
  importData: () => $('#importFile').click(),
  resetAll: () => {
    if (!ui.confirmReset) { ui.confirmReset = true; renderModal(); toast('⚠️ 再按一次紅色按鈕即清除全部資料（無法復原）', 5000); return; }
    localStorage.removeItem(KEY); S = defaults(); ui.modal = false; ui.confirmReset = false; applyTheme(true); render(); toast('🗑 已清除全部資料');
  }
};
function keepScrollRender() { const y = window.scrollY; render(); window.scrollTo(0, y); }

function bindEvents() {
  const root = document.body || document;
  root.addEventListener('click', e => {
    try {
      const tgt = e.target instanceof Element ? e.target : (e.target && e.target.parentElement);
      const el = tgt && tgt.closest('[data-act]');
      if (!el || el.disabled) return;
      const f = A[el.dataset.act]; if (f) f(el);
    } catch (err) { toast('❌ 操作錯誤：' + errMsg(err)); }
  });
  root.addEventListener('input', e => {
    const t = e.target;
    if (t && t.dataset && t.dataset.field && S.session) { S.session[t.dataset.field] = parseFloat(t.value) || 0; save(); updateLive(); }
  });
  root.addEventListener('change', e => {
    const t = e.target; if (!t || !t.dataset) return;
    if (t.dataset.shiftStart && S.session && t.value) {
      const ts = new Date(t.value).getTime();
      if (!isNaN(ts) && ts <= Date.now() + 60000) {
        S.session.start = ts; save(); render(); updateLive();
        toast('✅ 已更新開工時間：' + fmtDateTime(ts));
      } else { toast('⚠️ 開工時間不能晚於現在'); }
      return;
    }
    if (t.dataset.nav === 'area') { S.pick.navArea = t.value; save(); render(); return; }
    if (t.dataset.wg) {
      const k = t.dataset.wg;
      if (k === 'batch') {
        const b = FP_BATCHES.find(x => x.id === t.value);
        S.weeklyGrab.batch = b ? b.id : 'custom';
        if (b && b.day != null && b.time) { S.weeklyGrab.day = b.day; S.weeklyGrab.time = b.time; }
        save(); render(); toast(b && b.time ? `✅ 已套用 ${b.label}` : '⚙️ 已切換至自訂搶更時間'); return;
      }
      if (k === 'day') { S.weeklyGrab.day = parseInt(t.value, 10) || 0; S.weeklyGrab.batch = 'custom'; }
      else if (k === 'time' && t.value) { S.weeklyGrab.time = t.value; S.weeklyGrab.batch = 'custom'; }
      else if (k === 'remindMin') S.weeklyGrab.remindMin = Math.max(0, parseInt(t.value, 10) || 0);
      save(); render(); toast('✅ 已更新每週固定搶更設定'); return;
    }
    if (t.dataset.limit) { const v = parseFloat(t.value); if (v > 0) { S.cod.limits[t.dataset.limit] = v; save(); toast('已更新上限'); } }
  });
  const imp = $('#importFile');
  if (imp) imp.addEventListener('change', e => {
    const f = e.target.files[0]; if (!f) return;
    const rd = new FileReader();
    rd.onload = () => {
      try {
        const j = JSON.parse(rd.result), d = j.data || j;
        if (typeof d !== 'object' || !('history' in d || 'shifts' in d || 'cod' in d)) throw 0;
        if (!confirm('匯入會覆蓋現有資料，確定？')) return;
        S = sanitize(merge(defaults(), d)); save(); ui.modal = false; applyTheme(true); render(); toast('✅ 匯入成功');
      } catch (_) { toast('❌ 檔案格式不正確'); }
      e.target.value = '';
    };
    rd.readAsText(f);
  });
}

/* ================= 3D 微導航地圖 (MapLibre GL JS 4.7.1 + 3D 地形/建築 + 4 步兵圖層 + ALS/Nominatim + Open-Meteo) ================= */
const MAPK = 'hkwc.cache'; // 地圖快取獨立存放（不計入 JSON 備份）
function cacheAll() { try { return JSON.parse(localStorage.getItem(MAPK)) || {}; } catch (_) { return {}; } }
function cacheGet(k, ttl) { const o = cacheAll()[k]; return o && Date.now() - o.t < ttl ? o.v : null; }
function cacheSet(k, v) {
  const o = cacheAll(); o[k] = { t: Date.now(), v };
  for (let i = 0; i < 4; i++) {
    const ks = Object.keys(o).sort((a, b) => o[a].t - o[b].t);
    if (ks.length > 40) ks.slice(0, ks.length - 40).forEach(x => delete o[x]);
    try { localStorage.setItem(MAPK, JSON.stringify(o)); return; }
    catch (_) { ks.slice(0, Math.ceil(ks.length / 2)).forEach(x => delete o[x]); }
  }
}
const DAY = 86400000, MAP_H = '300px';
const hv = (a, b) => { const R = 6371000, r = Math.PI / 180, dl = (b.lat - a.lat) * r, dn = (b.lng - a.lng) * r; const x = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const emptyFc = () => ({ type: 'FeatureCollection', features: [] });

/* ---- 三款免 API Key 無浮水印 3D 底圖 ---- */
const BASE_MAPS = [
  { id: 'dark', short: '3D 暗黑', name: 'OpenFreeMap 3D 暗黑版' },
  { id: 'liberty', short: '3D 明亮', name: 'OpenFreeMap 3D 明亮版' },
  { id: 'sat', short: '3D 衛星＋路名', name: 'Esri 高清 3D 衛星實境＋政府繁中路名' }
];
const baseInfo = () => BASE_MAPS.find(b => b.id === S.pick.baseMap) || BASE_MAPS[0];
function styleOf(id) {
  if (id === 'liberty') return 'https://tiles.openfreemap.org/styles/liberty';
  if (id === 'sat') return {
    version: 8,
    sources: {
      esriSat: { type: 'raster', tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'], tileSize: 256, maxzoom: 19, attribution: '© Esri' },
      hkLabel: { type: 'raster', tiles: ['https://mapapi.hkmapservice.gov.hk/gs/api/v1.0.0/xyz/label/hk/tc/WGS84/{z}/{x}/{y}.png'], tileSize: 256, maxzoom: 19, attribution: '© 香港地政總署' }
    },
    layers: [
      { id: 'esri-sat', type: 'raster', source: 'esriSat' },
      { id: 'hk-label', type: 'raster', source: 'hkLabel' }
    ]
  };
  return 'https://tiles.openfreemap.org/styles/dark';
}

/* ---- 4 種步兵實用圖層 ---- */
const LAYERS = {
  cool: { icon: '❄️', label: '冷氣', color: '#7dd3fc', desc: '冷氣商場通道' },
  cover: { icon: '🌂', label: '有蓋', color: '#39ff14', desc: '有蓋天橋／隧道' },
  lift: { icon: '🛗', label: '𨋢梯', color: '#facc15', desc: '升降機／扶手梯' },
  steps: { icon: '⛰️', label: '斜路', color: '#ef4444', desc: '樓梯／大斜路' }
};
const anyLayer = () => Object.keys(LAYERS).some(k => S.pick.layers[k]);

function buildHost() {
  const el = document.createElement('div');
  el.id = 'mapHost'; el.className = 'relative rounded-2xl overflow-hidden border border-neutral-700 mb-3'; el.style.height = MAP_H;
  const side = (act, id, txt, t) => `<button id="${id}" class="btn px-0 text-sm" data-map-side="1" style="width:48px" data-act="${act}" title="${t}" aria-label="${t}">${txt}</button>`;
  const lay = Object.entries(LAYERS).map(([k, v]) => `<button id="btnL_${k}" class="btn px-0 flex-1" style="flex-direction:column;gap:0;line-height:1.1;font-size:12px" data-act="mapLayer" data-k="${k}" title="${v.desc}"><span style="font-size:16px">${v.icon}</span>${v.label}</button>`).join('');
  el.innerHTML = `<div id="map" style="position:absolute;inset:0;z-index:0"></div>
    <div class="absolute flex gap-1" style="z-index:10;left:8px;right:64px;top:calc(8px + env(safe-area-inset-top))">${lay}</div>
    <div class="absolute flex flex-col gap-1.5" style="z-index:10;right:8px;top:calc(8px + env(safe-area-inset-top))">${side('mapFull', 'btnFull', '⛶', '展開／收合全螢幕')}${side('mapPitch', 'btnPitch', '3D', '切換 2D / 3D 視角')}${side('mapLocate', 'btnLocate', '📍', '置中目前位置')}${side('mapArea', 'btnArea', '🎯', '切換至戰區中心')}${side('mapBase', 'btnBase', '🗺️', '循環切換 3D 底圖')}</div>
    <div id="mapMsg" class="absolute text-xs font-bold rounded-lg px-2 py-1 bg-black/80 text-green-300" style="z-index:10;left:8px;top:calc(64px + env(safe-area-inset-top));display:none"></div>
    <div id="mapInfo" class="absolute" style="z-index:10;left:8px;right:64px;bottom:34px"></div>
    <div id="mapLegend" class="absolute flex flex-wrap gap-x-2 text-[11px] font-bold rounded-lg px-2 py-0.5 bg-black/75" style="z-index:10;left:8px;right:64px;bottom:6px"></div>`;
  return el;
}
function setMapMsg(t) {
  const m = $('#mapMsg'); if (!m) return;
  m.textContent = t; m.style.display = t ? 'block' : 'none';
  clearTimeout(ui.msgT); if (t) ui.msgT = setTimeout(() => { m.style.display = 'none'; }, 6000);
}
function syncMapSideBtns() {
  const light = isLightTheme();
  document.querySelectorAll('[data-map-side]').forEach(b => {
    if (b.id === 'btnPitch') return;
    b.style.background = light ? 'rgba(255,255,255,.94)' : 'rgba(23,23,23,.92)';
    b.style.color = light ? '#111827' : '#f5f5f5';
    b.style.borderColor = light ? '#d1d5db' : '#404040';
  });
}
function syncPitchBtn() {
  const b = $('#btnPitch'); if (!b || !ui.map) return;
  const is3d = ui.map.getPitch() > 10, light = isLightTheme();
  b.textContent = is3d ? '3D' : '2D';
  b.style.background = is3d ? (light ? '#16a34a' : '#22c55e') : (light ? 'rgba(255,255,255,.94)' : 'rgba(23,23,23,.92)');
  b.style.color = is3d ? (light ? '#ffffff' : '#04210f') : (light ? '#111827' : '#f5f5f5');
  b.style.borderColor = is3d ? (light ? '#15803d' : '#22c55e') : (light ? '#d1d5db' : '#404040');
}
function syncLayerBtns() {
  const light = isLightTheme();
  Object.entries(LAYERS).forEach(([k, v]) => {
    const on = S.pick.layers[k], b = $('#btnL_' + k);
    if (b) { b.style.background = on ? v.color : (light ? 'rgba(255,255,255,.94)' : 'rgba(23,23,23,.92)'); b.style.color = on ? '#111' : (light ? '#111827' : '#f5f5f5'); b.style.borderColor = on ? v.color : (light ? '#d1d5db' : '#404040'); }
  });
  const sw = { cool: '<i style="display:inline-block;width:14px;height:4px;background:#7dd3fc;vertical-align:middle"></i>', cover: '<i style="display:inline-block;width:14px;height:4px;background:#39ff14;vertical-align:middle"></i>',
    lift: '<i style="display:inline-block;width:10px;height:10px;border-radius:50%;background:#facc15;vertical-align:middle"></i>', steps: '<i style="display:inline-block;width:14px;border-top:3px dashed #ef4444;vertical-align:middle"></i>' };
  const lg = $('#mapLegend');
  if (lg) lg.innerHTML = Object.entries(LAYERS).map(([k, v]) => `<span style="color:${S.pick.layers[k] ? '#fff' : '#737373'}">${sw[k]} ${v.label}</span>`).join('') + `<span class="text-neutral-300">· ${esc(baseInfo().short)}</span>`;
}
function syncLayerVis() {
  const m = ui.map; if (!m || !ui.styleReady) return;
  ['cool', 'cover', 'steps'].forEach(k => {
    const lid = 'hkwc-l-' + k;
    if (m.getLayer(lid)) m.setLayoutProperty(lid, 'visibility', S.pick.layers[k] ? 'visible' : 'none');
  });
  syncLiftMarkers();
}
function syncWalkerGeoJson() {
  const m = ui.map; if (!m || !ui.styleReady) return;
  const fc = { cool: [], cover: [], steps: [] };
  if (ui.items) ui.items.forEach(it => {
    if (fc[it.k]) fc[it.k].push({ type: 'Feature', geometry: { type: 'LineString', coordinates: it.g.map(p => [p[1], p[0]]) }, properties: {} });
  });
  ['cool', 'cover', 'steps'].forEach(k => {
    const src = m.getSource('hkwc-s-' + k);
    if (src) src.setData({ type: 'FeatureCollection', features: fc[k] });
  });
  syncLiftMarkers();
}
function syncLiftMarkers() {
  const m = ui.map; if (!m) return;
  if (!ui.liftMarks) ui.liftMarks = new Map();
  const show = !!S.pick.layers.lift;
  if (!show) {
    ui.liftMarks.forEach(mk => mk.remove()); ui.liftMarks.clear(); return;
  }
  if (!ui.items) return;
  const b = m.getBounds();
  ui.items.forEach(it => {
    if (it.k !== 'lift') return;
    const [lat, lng] = it.g[0];
    const inView = b.contains([lng, lat]);
    const has = ui.liftMarks.has(it.id);
    if (inView && !has && ui.liftMarks.size < 80) {
      const el = document.createElement('div');
      el.style.cssText = 'width:26px;height:26px;border-radius:50%;background:#facc15;color:#111;font-weight:900;font-size:13px;display:flex;align-items:center;justify-content:center;border:2px solid #000;box-shadow:0 2px 6px rgba(0,0,0,.6);pointer-events:none';
      el.textContent = it.t === 's' ? '梯' : '𨋢';
      ui.liftMarks.set(it.id, new maplibregl.Marker({ element: el }).setLngLat([lng, lat]).addTo(m));
    } else if (!inView && has) {
      ui.liftMarks.get(it.id).remove(); ui.liftMarks.delete(it.id);
    }
  });
}
function setup3DAndLayers() {
  const m = ui.map; if (!m) return;
  ui.styleReady = true;
  // 1) AWS Terrarium 3D 地形（DEM）
  try {
    if (!m.getSource('terrainSource')) {
      m.addSource('terrainSource', {
        type: 'raster-dem',
        tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
        encoding: 'terrarium',
        tileSize: 256,
        maxzoom: 15
      });
    }
    m.setTerrain({ source: 'terrainSource', exaggeration: 1.5 });
  } catch (_) { }
  // 2) 天空大氣漸層
  try {
    const isLight = S.pick.baseMap === 'liberty';
    m.setSky({
      'sky-color': isLight ? '#60a5fa' : '#0b132b',
      'sky-horizon-blend': 0.5,
      'horizon-color': isLight ? '#dbeafe' : '#1e293b',
      'horizon-fog-blend': 0.5,
      'fog-color': isLight ? '#cbd5e1' : '#0f172a',
      'fog-ground-blend': 0.5
    });
  } catch (_) { }
  // 3) 3D 立體建築物（fill-extrusion）
  try {
    if (m.getSource('openmaptiles') && !m.getLayer('building-3d') && !m.getLayer('hkwc-3d-buildings')) {
      const firstSym = (m.getStyle().layers || []).find(l => l.type === 'symbol' && l.layout && l.layout['text-field']);
      m.addLayer({
        id: 'hkwc-3d-buildings',
        source: 'openmaptiles',
        'source-layer': 'building',
        type: 'fill-extrusion',
        minzoom: 14,
        filter: ['!=', ['get', 'hide_3d'], true],
        paint: {
          'fill-extrusion-color': ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 12], 0, '#1e293b', 40, '#273549', 120, '#334155'],
          'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 12],
          'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
          'fill-extrusion-opacity': 0.72
        }
      }, firstSym ? firstSym.id : undefined);
    }
  } catch (_) { }
  // 4) 步兵 3D 貼地線圖層（冷氣／有蓋／斜路）
  const lineSpecs = [
    ['cool', '#7dd3fc', 6, 0.85, null],
    ['cover', '#39ff14', 6, 0.75, null],
    ['steps', '#ef4444', 5, 0.9, [2, 2]]
  ];
  lineSpecs.forEach(([k, col, w, op, dash]) => {
    if (!m.getSource('hkwc-s-' + k)) m.addSource('hkwc-s-' + k, { type: 'geojson', data: emptyFc() });
    if (!m.getLayer('hkwc-l-' + k)) {
      const paint = { 'line-color': col, 'line-width': w, 'line-opacity': op };
      if (dash) paint['line-dasharray'] = dash;
      m.addLayer({ id: 'hkwc-l-' + k, type: 'line', source: 'hkwc-s-' + k, layout: { 'line-cap': 'round', 'line-join': 'round', visibility: S.pick.layers[k] ? 'visible' : 'none' }, paint });
    }
  });
  // 5) 目的地避斜路線圖層（緊貼 3D 地形）
  if (!m.getSource('hkwc-route-src')) m.addSource('hkwc-route-src', { type: 'geojson', data: emptyFc() });
  if (!m.getLayer('hkwc-route-casing')) m.addLayer({ id: 'hkwc-route-casing', type: 'line', source: 'hkwc-route-src', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#000000', 'line-width': 11, 'line-opacity': 0.55 } });
  if (!m.getLayer('hkwc-route-line')) m.addLayer({ id: 'hkwc-route-line', type: 'line', source: 'hkwc-route-src', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['coalesce', ['get', 'color'], '#22c55e'], 'line-width': 7, 'line-opacity': 0.95 } });
  syncWalkerGeoJson();
  if (ui.route && ui.route.status === 'done') drawRoute(false);
  syncPitchBtn(); syncLayerBtns();
}
function applyBaseMap() {
  if (!ui.map) return;
  ui.styleReady = false;
  ui.map.setStyle(styleOf(S.pick.baseMap));
  syncLayerBtns();
}
function mountMap() {
  const slot = $('#mapSlot');
  if (!slot) { // 離開駁腳導航：停 GPS 省電
    if (ui.watch != null) { navigator.geolocation.clearWatch(ui.watch); ui.watch = null; ui.gpsResume = true; }
    return;
  }
  if (!ui.mapHost) ui.mapHost = buildHost();
  slot.appendChild(ui.mapHost);
  if (!ui.map) initMap(); else {
    ui.map.resize();
    const cur = curArea();
    if (ui.mapArea !== cur) { ui.mapArea = cur; const a = areaOf(cur); if (a && a.c) ui.map.flyTo({ center: [a.c[1], a.c[0]], zoom: 15.5, duration: 700 }); }
  }
  if (ui.gpsResume) { ui.gpsResume = false; startGps(false); }
  syncPitchBtn(); syncLayerBtns(); syncMapSideBtns(); updateMapInfo();
}
function initMap() {
  if (typeof maplibregl === 'undefined') { $('#map').innerHTML = '<div class="p-4 text-neutral-400 text-sm">3D 地圖元件未載入（首次使用需連線下載 MapLibre GL JS）。</div>'; return; }
  const cur = curArea(), a = areaOf(cur); ui.mapArea = cur;
  const center = a && a.c ? [a.c[1], a.c[0]] : [114.1694, 22.3193];
  ui.items = ui.items || new Map();
  ui.styleReady = false;
  const m = ui.map = new maplibregl.Map({
    container: 'map',
    style: styleOf(S.pick.baseMap),
    center,
    zoom: 15.5,
    pitch: 55,
    bearing: 0,
    maxPitch: 75,
    antialias: true,
    attributionControl: { compact: true }
  });
  m.on('style.load', setup3DAndLayers);
  m.on('pitchend', syncPitchBtn);
  let tm; m.on('moveend', () => { syncLiftMarkers(); clearTimeout(tm); if (anyLayer()) tm = setTimeout(loadLayers, 800); });
  if (anyLayer()) setTimeout(loadLayers, 500);
}
function setFs(v) {
  const h = ui.mapHost; if (!h) return; ui.fs = v;
  if (v) { Object.assign(h.style, { position: 'fixed', inset: '0', height: '100%', zIndex: 45, borderRadius: '0' }); h.classList.remove('mb-3'); document.body.style.overflow = 'hidden'; }
  else { Object.assign(h.style, { position: 'relative', inset: 'auto', height: MAP_H, zIndex: 'auto', borderRadius: '' }); h.classList.add('mb-3'); document.body.style.overflow = ''; }
  const b = $('#btnFull'); if (b) b.textContent = v ? '✕' : '⛶';
  setTimeout(() => { if (ui.map) ui.map.resize(); }, 60);
}

/* ---- GPS（MapLibre 3D 定位藍點）---- */
function syncGpsMarker() {
  if (!ui.map || !ui.pos) return;
  const ll = [ui.pos.lng, ui.pos.lat];
  if (!ui.me) {
    const dot = document.createElement('div');
    dot.style.cssText = 'width:18px;height:18px;border-radius:50%;background:#3b82f6;border:3px solid #fff;box-shadow:0 0 0 8px rgba(59,130,246,.32);pointer-events:none';
    ui.me = new maplibregl.Marker({ element: dot }).setLngLat(ll).addTo(ui.map);
  } else { ui.me.setLngLat(ll); }
}
function trySilentGps() {
  if (ui.pos || !navigator.geolocation) return Promise.resolve(ui.pos || null);
  return new Promise(resolve => {
    navigator.geolocation.getCurrentPosition(p => {
      ui.pos = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy, name: '我的位置' };
      syncGpsMarker();
      resolve(ui.pos);
    }, () => resolve(null), { enableHighAccuracy: true, maximumAge: 15000, timeout: 3000 });
  });
}
function startGps(center) {
  if (!navigator.geolocation) return toast('此裝置不支援定位');
  if (center) ui.centerOnFix = true;
  if (ui.watch != null) return;
  ui.watch = navigator.geolocation.watchPosition(p => {
    ui.pos = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy, name: '我的位置' };
    if (!ui.map) return;
    syncGpsMarker();
    if (ui.centerOnFix) { ui.centerOnFix = false; ui.map.flyTo({ center: [ui.pos.lng, ui.pos.lat], zoom: 17, duration: 600 }); }
    if (ui.route && ui.route.status === 'done' && !ui.routeGpsShown) { ui.routeGpsShown = true; renderRoute(); }
  }, err => { ui.watch = null; toast('未能取得定位：' + (err.code === 1 ? '請允許定位權限' : err.message)); }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
}

/* ---- 空間數據：香港政府 CSDI 三維行人道路網 WFS 優先 → Overpass API 無縫後備 ---- */
const CSDI_PED = 'https://portal.csdi.gov.hk/server/services/common/landsd_rcd_1637222018065_52265/MapServer/WFSServer';
const OVERPASS = ['https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass-api.de/api/interpreter'];

async function csdiPedFetch(s, w, n, e) {
  const url = `${CSDI_PED}?service=WFS&version=2.0.0&request=GetFeature&typeNames=csdi:PedestrianRoute&outputFormat=GEOJSON&srsName=EPSG:4326&count=3000&bbox=${s},${w},${n},${e},urn:ogc:def:crs:EPSG::4326`;
  const j = await jfetch(url, { timeout: 10000 });
  const out = [];
  for (const f of (j.features || [])) {
    const p = f.properties || {}, g = f.geometry; if (!g) continue;
    const ft = +p.FeatureType, loc = +p.Location, wp = +p.WeatherProof, grad = Math.abs(+p.Gradient || 0);
    let k = null, t = null;
    if (ft === 10) { k = 'lift'; t = 'e'; }
    else if (ft === 8 || ft === 9) { k = 'lift'; t = 's'; }
    else if (ft === 12 || grad >= 0.08) { k = 'steps'; }
    else if (loc === 2) { k = 'cool'; }
    else if (ft === 2 || ft === 3 || ft === 4 || wp === 1) { k = 'cover'; }
    if (!k) continue;
    const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
    lines.forEach((ln, idx) => {
      const pts = ln.map(c => [+c[1].toFixed(5), +c[0].toFixed(5)]);
      if (!pts.length) return;
      out.push({ id: `cs${p.OBJECTID || f.id}_${idx}`, k, t, g: k === 'lift' ? [pts[Math.floor(pts.length / 2)]] : pts });
    });
  }
  return out;
}
function classifyOsm(el) {
  const t = el.tags || {}, id = el.type[0] + el.id;
  if (el.type === 'node') return t.highway === 'elevator' ? { id, k: 'lift', t: 'e', g: [[el.lat, el.lon]] } : null;
  const pts = (el.geometry || []).map(p => [+p.lat.toFixed(5), +p.lon.toFixed(5)]);
  if (!pts.length) return null;
  const mid = [pts[Math.floor(pts.length / 2)]];
  if (t.highway === 'elevator') return { id, k: 'lift', t: 'e', g: mid };
  if (t.highway === 'steps') return t.conveying && t.conveying !== 'no' ? { id, k: 'lift', t: 's', g: mid } : { id, k: 'steps', g: pts };
  const m = String(t.incline || '').match(/(-?\d+(?:\.\d+)?)\s*(%|°)?/);
  if (m) { let v = Math.abs(+m[1]); if (m[2] === '°') v = Math.tan(v * Math.PI / 180) * 100; if (v >= 8) return { id, k: 'steps', g: pts }; }
  if (t.indoor === 'yes' || t.highway === 'corridor') return { id, k: 'cool', g: pts };
  if (t.covered === 'yes' || (t.bridge && t.bridge !== 'no') || (t.tunnel && t.tunnel !== 'no')) return { id, k: 'cover', g: pts };
  return null;
}
async function overpassFetch(s, w, n, e) {
  const bb = `(${s},${w},${n},${e})`;
  const q = `[out:json][timeout:10];(way["highway"="footway"]["covered"="yes"]${bb};way["highway"="footway"]["bridge"="yes"]${bb};way["highway"="footway"]["tunnel"="yes"]${bb};way["highway"="pedestrian"]["covered"="yes"]${bb};way["highway"="pedestrian"]["bridge"="yes"]${bb};way["highway"="footway"]["indoor"="yes"]${bb};way["highway"="corridor"]${bb};way["highway"="steps"]${bb};node["highway"="elevator"]${bb};way["highway"="elevator"]${bb};);out geom;`;
  let lastErr;
  for (const ep of OVERPASS) {
    try {
      const j = await jfetch(ep, { method: 'POST', timeout: 15000, headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(q) });
      if (!Array.isArray(j.elements)) throw new Error('Overpass 格式錯誤');
      return j.elements.map(classifyOsm).filter(Boolean);
    } catch (err) { lastErr = err; }
  }
  throw lastErr;
}
async function fetchLayerData(s, w, n, e) {
  try {
    const d = await csdiPedFetch(s, w, n, e);
    if (d.length) return { data: d, src: '政府 CSDI 三維路網' };
  } catch (_) { /* CORS／逾時 → 無縫切換 Overpass */ }
  return { data: await overpassFetch(s, w, n, e), src: 'OSM Overpass' };
}
async function loadLayers() {
  const m = ui.map; if (!m || !anyLayer()) return;
  if (m.getZoom() < 14.5) return setMapMsg('請放大地圖至街道級別（≥14.5）');
  const b = m.getBounds(), f = v => Math.floor(v * 100) / 100, c = v => Math.ceil(v * 100) / 100;
  const s = f(b.getSouth()), w = f(b.getWest()), n = c(b.getNorth()), e = c(b.getEast());
  if (n - s > 0.06 || e - w > 0.08) return setMapMsg('範圍太大，請放大地圖');
  const key = `ly42|${s}|${w}|${n}|${e}`;
  if (ui.layBusy === key) return; ui.layBusy = key;
  try {
    let data = cacheGet(key, 14 * DAY), src = '快取';
    if (!data) {
      setMapMsg('⏳ 載入步兵圖層…');
      try { ({ data, src } = await fetchLayerData(s, w, n, e)); cacheSet(key, data); }
      catch (_) { return setMapMsg('❌ 圖層資料載入失敗，稍後再試'); }
    }
    ui.items = ui.items || new Map();
    data.forEach(it => { if (!ui.items.has(it.id)) ui.items.set(it.id, it); });
    syncWalkerGeoJson();
    const cnt = {}; ui.items.forEach(it => cnt[it.k] = (cnt[it.k] || 0) + 1);
    setMapMsg(`${src}：` + Object.keys(LAYERS).map(k => `${LAYERS[k].icon}${cnt[k] || 0}`).join(' '));
    if (ui.route && ui.route.status === 'done') renderRoute();
  } finally { ui.layBusy = null; }
}

/* ---- 目的地搜尋：政府 ALS 優先 → catch 無縫 Fallback 至 OpenStreetMap Nominatim ＋ 地政總署 GeoInfo ---- */
const ALS_URLS = ['https://www.als.ogcio.gov.hk/lookup', 'https://www.als.gov.hk/lookup'];
function hk80ToWgs84(e, n) {
  const E0 = 836694.05, N0 = 819069.8, l0 = 114.17855555555556 * Math.PI / 180, p0 = 22.312133333333334 * Math.PI / 180;
  const a = 6378388, f = 1 / 297, e2 = 2 * f - f * f;
  const M = p => a * ((1 - e2 / 4 - 3 * e2 * e2 / 64) * p - (3 * e2 / 8 + 3 * e2 * e2 / 32) * Math.sin(2 * p) + 15 * e2 * e2 / 256 * Math.sin(4 * p));
  const Mp = M(p0) + n - N0; let fp = Mp / (a * (1 - e2 / 4 - 3 * e2 * e2 / 64));
  for (let i = 0; i < 5; i++) fp += (Mp - M(fp)) / (a * (1 - e2) / Math.pow(1 - e2 * Math.sin(fp) ** 2, 1.5));
  const sp = Math.sin(fp), cp = Math.cos(fp), tp = Math.tan(fp);
  const nu = a / Math.sqrt(1 - e2 * sp * sp), rho = a * (1 - e2) / Math.pow(1 - e2 * sp * sp, 1.5), psi = nu / rho, x = (e - E0) / nu;
  const lat = (fp - tp / rho * (x * (e - E0) / 2 - Math.pow(e - E0, 3) / (24 * nu * nu) * (-4 * psi * psi + 9 * psi * (1 - tp * tp) + 12 * tp * tp))) * 180 / Math.PI;
  const lng = (l0 + (x - x * x * x / 6 * (psi + 2 * tp * tp)) / cp) * 180 / Math.PI;
  return { lat: +(lat - 5.5 / 3600).toFixed(5), lng: +(lng + 8.8 / 3600).toFixed(5) };
}
function alsParse(j) {
  const out = [], seen = new Set();
  for (const s of (j.SuggestedAddress || [])) {
    const p = (s.Address || {}).PremisesAddress; if (!p) continue;
    const g = p.GeospatialInformation || {}, lat = parseFloat(g.Latitude), lng = parseFloat(g.Longitude);
    if (isNaN(lat) || isNaN(lng)) continue;
    const c = p.ChiPremisesAddress || {}, e = p.EngPremisesAddress || {}, st = c.ChiStreet || {};
    const est = (c.ChiEstate || {}).EstateName || '', bn = c.BuildingName || '';
    const blk = c.ChiBlock ? `${c.ChiBlock.BlockNo || ''}${c.ChiBlock.BlockDescriptor || ''}` : '';
    const name = [est, blk, bn && bn !== est ? bn : ''].filter(Boolean).join(' ') || st.StreetName || '地址';
    const full = [c.Region, (c.ChiDistrict || {}).DcDistrict, st.LocationName, st.StreetName ? st.StreetName + (st.BuildingNoFrom ? st.BuildingNoFrom + '號' : '') : '', est, blk, bn].filter(Boolean).join('');
    const eb = e.EngBlock ? `${e.EngBlock.BlockDescriptor || ''} ${e.EngBlock.BlockNo || ''}`.trim() : '', es = e.EngStreet || {};
    const en = [eb, e.BuildingName, (e.EngEstate || {}).EstateName, es.StreetName ? (es.BuildingNoFrom ? es.BuildingNoFrom + ' ' : '') + es.StreetName : '', (e.EngDistrict || {}).DcDistrict].filter(Boolean).join(', ');
    const k = name + lat + lng; if (seen.has(k)) continue; seen.add(k);
    out.push({ lat, lng, name, full, en, src: 'ALS', score: (s.ValidationInformation || {}).Score || 0 });
  }
  return out.sort((a, b) => b.score - a.score);
}
const hkPrefix = q => /^香港[\s　]/.test(q) ? q : '香港 ' + q;
async function alsSearch(q, n) {
  const qHk = hkPrefix(q.trim());
  const key = `als2|${qHk}|${n}`, hit = cacheGet(key, 30 * DAY); if (hit) return hit;
  const tasks = ALS_URLS.map(base => jfetch(`${base}?q=${encodeURIComponent(qHk)}&n=${n || 8}`, { timeout: 10000, headers: { Accept: 'application/json' } }).then(j => {
    const r = alsParse(j); if (!r.length) throw new Error('empty'); return r;
  }));
  const r = await Promise.any(tasks);
  cacheSet(key, r); return r;
}
async function landsdSearch(q, limit) {
  const qHk = hkPrefix(q.trim());
  const key = `ld2|${qHk}|${limit || 8}`, hit = cacheGet(key, 30 * DAY); if (hit) return hit;
  const arr = await jfetch(`https://www.map.gov.hk/gs/api/v1.0.0/locationSearch?q=${encodeURIComponent(qHk)}`, { timeout: 10000 });
  if (!Array.isArray(arr)) return [];
  const out = [], seen = new Set();
  for (const x of arr) {
    if (typeof x.x !== 'number' || typeof x.y !== 'number') continue;
    const { lat, lng } = hk80ToWgs84(x.x, x.y);
    const name = x.nameZH || x.addressZH || x.nameEN || q;
    const k = name + lat + lng; if (seen.has(k)) continue; seen.add(k);
    out.push({ lat, lng, name, full: [x.districtZH, x.addressZH, x.nameZH].filter(Boolean).join(' '), en: [x.nameEN, x.addressEN, x.districtEN].filter(Boolean).join(', '), src: '地政總署' });
    if (out.length >= (limit || 8)) break;
  }
  if (out.length) cacheSet(key, out);
  return out;
}
async function nominatimSearch(q, bias, limit) {
  const qHk = hkPrefix(q.trim());
  const key = `nom2|${qHk}|${limit || 8}`, hit = cacheGet(key, 30 * DAY); if (hit) return hit;
  const parse = arr => (Array.isArray(arr) ? arr : []).map(x => ({ lat: +x.lat, lng: +x.lon, name: x.name || (x.display_name || '').split(',')[0], full: x.display_name || '', en: '', src: 'OSM' }))
    .filter(x => x.lat >= 22.13 && x.lat <= 22.58 && x.lng >= 113.81 && x.lng <= 114.46);
  let res = [];
  try {
    const u1 = `https://nominatim.openstreetmap.org/search?format=json&countrycodes=hk&limit=${limit || 8}&accept-language=zh-HK&q=${encodeURIComponent(qHk)}`;
    res = parse(await jfetch(u1, { timeout: 10000 }));
  } catch (_) { }
  if (!res.length) {
    try {
      const u2 = `https://nominatim.openstreetmap.org/search?format=json&countrycodes=hk,cn&viewbox=113.81,22.57,114.45,22.14&bounded=1&limit=${limit || 8}&accept-language=zh-HK&q=${encodeURIComponent(qHk)}`;
      res = parse(await jfetch(u2, { timeout: 10000 }));
    } catch (_) { }
  }
  if (res.length) cacheSet(key, res);
  return res;
}
async function smartSearch(q, bias, limit) {
  const n = limit || 8;
  try {
    const r = await alsSearch(q, n);
    if (r.length) return r.slice(0, n);
  } catch (_) { /* 無縫進入 Fallback */ }
  const [ldRes, nomRes] = await Promise.allSettled([landsdSearch(q, n), nominatimSearch(q, bias, n)]);
  const out = [], seen = new Set();
  const push = list => (list || []).forEach(x => {
    if (x.lat < 22.13 || x.lat > 22.58 || x.lng < 113.81 || x.lng > 114.46) return;
    const k = `${x.name}|${x.lat.toFixed(4)}|${x.lng.toFixed(4)}`;
    if (!seen.has(k)) { seen.add(k); out.push(x); }
  });
  if (ldRes.status === 'fulfilled') push(ldRes.value);
  if (nomRes.status === 'fulfilled') push(nomRes.value);
  return out.slice(0, n);
}
function destHtml() {
  const d = ui.dest; if (!d) return '';
  if (d.loading) return '<div class="text-amber-400 mt-2">⏳ 搜尋中…</div>';
  if (d.err) return `<div class="text-red-400 mt-2">❌ ${esc(d.err)}</div>`;
  if (!d.list.length) return '<div class="text-neutral-400 mt-2">搵唔到結果，試試加上屋苑／街道名</div>';
  return `<div class="grid gap-2 mt-2">${d.list.map((x, i) => `<button class="btn text-left justify-start" style="height:auto;padding:8px 12px;flex-direction:column;align-items:flex-start" data-act="destPick" data-i="${i}"><b>${x.src === 'OSM' ? '🗺️ ' : '🏛️ '}${esc(x.name)}</b><span class="text-xs text-neutral-400 font-normal">${esc((x.full || '').slice(0, 60))}</span>${x.en ? `<span class="text-xs text-neutral-500 font-normal">${esc(x.en.slice(0, 70))}</span>` : ''}<span class="text-[10px] text-neutral-500 font-normal">${x.lat.toFixed(5)}, ${x.lng.toFixed(5)} · ${esc(x.src === 'ALS' ? '政府地址搜尋 ALS' : x.src === '地政總署' ? '政府地政總署地址' : 'OpenStreetMap')}</span></button>`).join('')}</div>`;
}
function destSectionHtml() {
  return `<section class="card mb-3"><div class="font-extrabold mb-2">🎯 目的地避斜判斷</div>
    <div class="flex gap-2"><input id="destQ" class="inp" placeholder="屋苑座數／公屋大廈，例如 盈翠半島 1座"><button class="btn btn-primary shrink-0" data-act="destSearch">搜尋</button></div>
    <div id="destBox">${destHtml()}</div>
    <div class="text-xs text-neutral-500 mt-2">地址：政府 ALS 優先，逾時或無結果自動無縫切換地政總署／OpenStreetMap。起點預設 GPS（未定位則戰區中心）；亦可撳下面紅卡「避斜分析」。海拔：Open-Meteo。</div></section>
    <div id="routeBox">${routeHtml()}</div>`;
}

/* ---- 路線 + 海拔分析（MapLibre 3D GeoJSON + Marker）---- */
function samplePts(line, n) {
  const cum = [0]; for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + hv({ lat: line[i - 1][0], lng: line[i - 1][1] }, { lat: line[i][0], lng: line[i][1] }));
  const tot = cum[cum.length - 1], out = []; let j = 0;
  for (let i = 0; i < n; i++) { const t = tot * i / (n - 1); while (j < cum.length - 1 && cum[j] < t) j++; out.push(line[j]); }
  return out;
}
async function elevations(pts) {
  const j = await jfetch(`https://api.open-meteo.com/v1/elevation?latitude=${pts.map(p => p[0].toFixed(5)).join(',')}&longitude=${pts.map(p => p[1].toFixed(5)).join(',')}`, { timeout: 10000 });
  if (!Array.isArray(j.elevation) || j.elevation.length !== pts.length) throw new Error('no elevation');
  return j.elevation;
}
/* 按目的地實際經緯度及地址判斷所屬戰區 */
function areaForDest(to) {
  const txt = `${to.name || ''} ${to.full || ''}`;
  let byText = null, nearest = null;
  for (const a of AREAS) {
    if (!a.c) continue;
    const d = hv(to, { lat: a.c[0], lng: a.c[1] });
    if (!nearest || d < nearest.d) nearest = { a, d };
    const names = [a.name, ...(a.alias || [])];
    if (d <= 5000 && names.some(n => n.length >= 2 && txt.includes(n))) {
      if (!byText || d < byText.d) byText = { a, d };
    }
  }
  const pick = byText || nearest;
  return pick && pick.d <= 8000 ? pick.a : null;
}
function matchGroups(a, to) {
  const hay = `${to.name || ''} ${to.full || ''} ${to.en || ''}`.toUpperCase();
  const matched = [];
  a.groups.forEach((g, i) => {
    const kws = g.keywords || [];
    if (kws.some(kw => hay.includes(kw.toUpperCase()))) matched.push(i);
  });
  return matched;
}
/* ---- 全港主要港鐵站座標表（短途極速駁腳判斷：起點 450m 內＋目的地 500m 內）---- */
const MTR_STATIONS = [
  // 荃灣線
  ['荃灣站',22.3736,114.1178],['大窩口站',22.3708,114.1251],['葵興站',22.3632,114.1312],['葵芳站',22.3569,114.1279],['荔景站',22.3484,114.1261],
  ['美孚站',22.3375,114.1376],['荔枝角站',22.3372,114.1483],['長沙灣站',22.3354,114.1563],['深水埗站',22.3308,114.1622],['太子站',22.3245,114.1683],
  ['旺角站',22.3193,114.1694],['油麻地站',22.3129,114.1707],['佐敦站',22.3049,114.1717],['尖沙咀站',22.2976,114.1722],['金鐘站',22.2790,114.1655],['中環站',22.2819,114.1581],
  // 觀塘線
  ['黃埔站',22.3050,114.1897],['何文田站',22.3092,114.1828],['石硤尾站',22.3319,114.1686],['九龍塘站',22.3369,114.1761],['樂富站',22.3380,114.1872],
  ['黃大仙站',22.3418,114.1939],['鑽石山站',22.3401,114.2016],['彩虹站',22.3349,114.2089],['九龍灣站',22.3235,114.2141],['牛頭角站',22.3155,114.2190],
  ['觀塘站',22.3122,114.2264],['藍田站',22.3067,114.2330],['油塘站',22.2977,114.2377],['調景嶺站',22.3043,114.2525],
  // 港島線＋南港島線
  ['堅尼地城站',22.2812,114.1288],['香港大學站',22.2841,114.1355],['西營盤站',22.2858,114.1426],['上環站',22.2865,114.1516],['灣仔站',22.2776,114.1731],
  ['銅鑼灣站',22.2802,114.1851],['天后站',22.2827,114.1918],['炮台山站',22.2879,114.1937],['北角站',22.2910,114.2007],['鰂魚涌站',22.2880,114.2096],
  ['太古站',22.2846,114.2166],['西灣河站',22.2821,114.2221],['筲箕灣站',22.2789,114.2286],['杏花邨站',22.2768,114.2397],['柴灣站',22.2647,114.2371],
  ['海洋公園站',22.2485,114.1743],['黃竹坑站',22.2481,114.1681],['利東站',22.2422,114.1561],['海怡半島站',22.2426,114.1489],
  // 將軍澳線
  ['將軍澳站',22.3075,114.2600],['坑口站',22.3156,114.2645],['寶琳站',22.3226,114.2582],['康城站',22.2957,114.2699],
  // 東涌線
  ['香港站',22.2849,114.1583],['九龍站',22.3049,114.1615],['奧運站',22.3178,114.1602],['南昌站',22.3267,114.1534],['青衣站',22.3585,114.1072],
  ['欣澳站',22.3318,114.0289],['東涌站',22.2891,113.9412],
  // 東鐵線
  ['會展站',22.2817,114.1753],['紅磡站',22.3029,114.1816],['旺角東站',22.3223,114.1728],['大圍站',22.3730,114.1788],['沙田站',22.3825,114.1874],
  ['火炭站',22.3953,114.1983],['大學站',22.4133,114.2102],['大埔墟站',22.4446,114.1705],['太和站',22.4511,114.1611],['粉嶺站',22.4922,114.1387],['上水站',22.5011,114.1277],
  // 屯馬線
  ['屯門站',22.3953,113.9731],['兆康站',22.4119,113.9788],['天水圍站',22.4481,114.0044],['朗屏站',22.4478,114.0254],['元朗站',22.4461,114.0352],
  ['錦上路站',22.4348,114.0634],['荃灣西站',22.3686,114.1097],['柯士甸站',22.3049,114.1664],['尖東站',22.2955,114.1753],['土瓜灣站',22.3173,114.1875],
  ['宋皇臺站',22.3257,114.1897],['啟德站',22.3304,114.1994],['顯徑站',22.3646,114.1710],['車公廟站',22.3749,114.1862],['沙田圍站',22.3772,114.1950],
  ['第一城站',22.3827,114.2036],['石門站',22.3879,114.2084],['大水坑站',22.4088,114.2230],['恒安站',22.4178,114.2259],['馬鞍山站',22.4248,114.2317],['烏溪沙站',22.4290,114.2439]
];
function findMtrHop(from, to) {
  let o = null, d = null;
  for (const [name, lat, lng] of MTR_STATIONS) {
    const d1 = hv(from, { lat, lng }), d2 = hv(to, { lat, lng });
    if (d1 <= 450 && (!o || d1 < o.d)) o = { name, lat, lng, d: Math.round(d1) };
    if (d2 <= 500 && (!d || d2 < d.d)) d = { name, lat, lng, d: Math.round(d2) };
  }
  if (!o || !d || o.name === d.name) return null;
  const dist = hv(o, d);
  const rideMin = dist > 3500 ? Math.max(4, Math.round(dist / 900) + 1) : Math.max(2, Math.round(dist / 550) + 1);
  return { orig: o, dest: d, rideMin, w1: Math.max(1, Math.round(o.d / 75)), w2: Math.max(1, Math.round(d.d / 75)) };
}
function mtrHopHtml(r) {
  const m = r && r.mtrHop;
  if (!m) return '';
  return `<div class="rounded-2xl p-3 mt-2 mb-2 border-2 border-cyan-500/80 bg-neutral-900">
    <div class="font-extrabold text-cyan-400 text-base">🚇 港鐵極速駁腳：【${esc(m.orig.name)}】→【${esc(m.dest.name)}】</div>
    <div class="text-sm font-bold mt-1">僅約 ${m.rideMin} 分鐘車程，免等紅綠燈／冷氣直達</div>
    <div class="text-xs text-neutral-400 mt-1">🚶 步行約 ${m.w1} 分鐘（${m.orig.d} 米）到${esc(m.orig.name)} → 🏁 ${esc(m.dest.name)}出站步行約 ${m.w2} 分鐘（${m.dest.d} 米）即達</div>
  </div>`;
}

/* ---- 五大營運商點對點中途站配對＋最近上車站實時 ETA（KMB / CTB / NLB / MTRB / GMB）---- */
const STOP_TTL = 7 * DAY;
function lsGet(k, ttl) { try { const o = JSON.parse(localStorage.getItem(k)); return o && Date.now() - o.t < ttl ? o.v : null; } catch (_) { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify({ t: Date.now(), v })); } catch (_) { } }
async function pool(arr, n, fn) {
  const out = [], q = [...arr];
  await Promise.all(Array.from({ length: Math.min(n, arr.length) }, async () => {
    while (q.length) { const x = q.shift(); try { const r = await fn(x); if (r !== undefined) out.push(r); } catch (_) { } }
  }));
  return out;
}
async function kmbAllStops() {
  if (ui._kmbAll) return ui._kmbAll;
  let arr = lsGet('hkwc.kmbStops.v1', STOP_TTL);
  if (!arr) {
    const j = await jfetch(API.kmb + '/stop', { timeout: 10000 });
    arr = (j.data || []).map(s => [s.stop, s.name_tc, +(+s.lat).toFixed(5), +(+s.long).toFixed(5)]);
    if (arr.length) lsSet('hkwc.kmbStops.v1', arr);
  }
  return ui._kmbAll = arr.map(([id, name, lat, lng]) => ({ id, name, lat, lng }));
}
async function nlbRoutes() {
  if (ui._nlbRoutes) return ui._nlbRoutes;
  let arr = lsGet('hkwc.nlbRoutes.v1', STOP_TTL);
  if (!arr) {
    const j = await jfetch(API.nlb + '/route.php?action=list', { timeout: 10000 });
    arr = (j.routes || []).map(r => ({ routeId: r.routeId, routeNo: r.routeNo, routeName_c: r.routeName_c }));
    if (arr.length) lsSet('hkwc.nlbRoutes.v1', arr);
  }
  return ui._nlbRoutes = arr;
}
function nearRoutesOf(co, from, to) {
  const set = new Map();
  for (const a of AREAS) {
    if (!a.c) continue;
    const d1 = hv(from, { lat: a.c[0], lng: a.c[1] }), d2 = hv(to, { lat: a.c[0], lng: a.c[1] });
    if (d1 > 4500 && d2 > 4500) continue;
    for (const g of a.groups) for (const rt of g.routes) {
      if (rt[0] === co) set.set(`${rt[1]}|${rt[2] || ''}`, { route: rt[1], region: rt[2] });
    }
  }
  return [...set.values()];
}
async function findKmbP2P(from, to) {
  const stops = await kmbAllStops();
  const os = stops.map(s => ({ ...s, d: hv(from, s) })).filter(s => s.d <= 400).sort((a, b) => a.d - b.d).slice(0, 20);
  const ds = stops.map(s => ({ ...s, d: hv(to, s) })).filter(s => s.d <= 450).sort((a, b) => a.d - b.d).slice(0, 20);
  if (!os.length || !ds.length) return [];
  const getE = async s => ({ s, data: (await jfetch(`${API.kmb}/stop-eta/${s.id}`, { timeout: 10000 })).data || [] });
  const [oe, de] = await Promise.all([pool(os, 6, getE), pool(ds, 6, getE)]);
  const oByStop = new Map(), dMap = new Map(), now = Date.now();
  for (const { s, data } of oe) for (const x of data) {
    if (!x.route || x.seq == null) continue;
    const k = `${x.route}|${x.dir}|${x.service_type}`, sk = `${k}|${s.id}`;
    if (!oByStop.has(sk)) oByStop.set(sk, { k, s, seq: +x.seq, route: x.route, dest: x.dest_tc || '', etas: [] });
    if (x.eta) oByStop.get(sk).etas.push(Math.max(0, Math.round((new Date(x.eta) - now) / 60000)));
  }
  const oMap = new Map();
  for (const rec of oByStop.values()) {
    const prev = oMap.get(rec.k);
    if (!prev || rec.s.d < prev.s.d) oMap.set(rec.k, rec);
  }
  for (const { s, data } of de) for (const x of data) {
    if (!x.route || x.seq == null) continue;
    const k = `${x.route}|${x.dir}|${x.service_type}`;
    const prev = dMap.get(k);
    if (!prev || s.d < prev.s.d) dMap.set(k, { s, seq: +x.seq });
  }
  const out = [];
  for (const [k, o] of oMap) {
    const d = dMap.get(k);
    if (d && o.seq < d.seq) {
      out.push({ co: 'KMB', route: o.route, dest: o.dest, board: o.s.name, bd: Math.round(o.s.d), alight: d.s.name, ad: Math.round(d.s.d), stops: d.seq - o.seq, etas: [...new Set(o.etas)].sort((a, b) => a - b).slice(0, 3) });
    }
  }
  return out;
}
async function findNlbP2P(from, to) {
  if (from.lng > 114.04 && to.lng > 114.04) return []; // 僅大嶼山／東涌範圍查詢
  const prio = ['37', '37M', '37H', '38', '38X', '39M', '34'];
  const all = await nlbRoutes();
  const cands = all.filter(r => prio.includes(String(r.routeNo).toUpperCase()));
  let stopCache = lsGet('hkwc.nlbStops.v1', STOP_TTL) || {};
  let dirty = false;
  const routeStops = await pool(cands, 5, async r => {
    let st = stopCache[r.routeId];
    if (!st) {
      const j = await jfetch(`${API.nlb}/stop.php?action=list&routeId=${r.routeId}`, { timeout: 10000 });
      st = (j.stops || []).map(s => [String(s.stopId), s.stopName_c, +(+s.latitude).toFixed(5), +(+s.longitude).toFixed(5)]);
      if (st.length) { stopCache[r.routeId] = st; dirty = true; }
    }
    return { r, stops: (st || []).map(([id, name, lat, lng], idx) => ({ id, name, lat, lng, seq: idx + 1 })) };
  });
  if (dirty) lsSet('hkwc.nlbStops.v1', stopCache);
  const hits = [];
  for (const { r, stops } of routeStops) {
    let bestO = null, bestD = null;
    for (const s of stops) {
      const d1 = hv(from, s); if (d1 <= 400 && (!bestO || d1 < bestO.d)) bestO = { ...s, d: d1 };
    }
    if (!bestO) continue;
    for (const s of stops) {
      if (s.seq <= bestO.seq) continue;
      const d2 = hv(to, s); if (d2 <= 450 && (!bestD || d2 < bestD.d)) bestD = { ...s, d: d2 };
    }
    if (bestD) hits.push({ r, bestO, bestD });
  }
  const now = Date.now();
  return pool(hits.slice(0, 6), 4, async ({ r, bestO, bestD }) => {
    let etas = [];
    try {
      const j = await jfetch(`${API.nlb}/stop.php?action=estimatedArrivals&routeId=${r.routeId}&stopId=${bestO.id}&language=zh`, { timeout: 10000 });
      etas = (j.estimatedArrivals || []).slice(0, 3).map(x => {
        const ts = x.estimatedArrivalTime ? new Date(x.estimatedArrivalTime.replace(' ', 'T') + '+08:00').getTime() : NaN;
        return isNaN(ts) ? null : Math.max(0, Math.round((ts - now) / 60000));
      }).filter(v => v != null);
    } catch (_) { }
    const dest = (r.routeName_c || '').split('>').pop().trim() || bestD.name;
    return { co: 'NLB', route: r.routeNo, dest, board: bestO.name, bd: Math.round(bestO.d), alight: bestD.name, ad: Math.round(bestD.d), stops: bestD.seq - bestO.seq, etas };
  });
}
async function findCtbP2P(from, to) {
  const cands = nearRoutesOf('CTB', from, to).slice(0, 14);
  if (!cands.length) return [];
  let stopCache = lsGet('hkwc.ctbStops.v1', STOP_TTL) || {}, dirty = false;
  const getStop = async id => {
    if (stopCache[id]) { const [name, lat, lng] = stopCache[id]; return { id, name, lat, lng }; }
    const j = await jfetch(`${API.ctb}/stop/${id}`, { timeout: 10000 });
    const d = j.data; if (!d) return null;
    stopCache[id] = [d.name_tc || id, +(+d.lat).toFixed(5), +(+d.long).toFixed(5)]; dirty = true;
    return { id, name: stopCache[id][0], lat: stopCache[id][1], lng: stopCache[id][2] };
  };
  const pairs = [];
  await pool(cands, 4, async ({ route }) => {
    for (const dir of ['outbound', 'inbound']) {
      let list = [];
      try { list = (await jfetch(`${API.ctb}/route-stop/CTB/${route}/${dir}`, { timeout: 10000 })).data || []; } catch (_) { }
      if (!list.length) continue;
      const stObjs = (await pool(list, 6, async s => { const o = await getStop(s.stop); return o ? { ...o, seq: +s.seq } : null; })).filter(Boolean).sort((a, b) => a.seq - b.seq);
      let bestO = null, bestD = null;
      for (const s of stObjs) { const d1 = hv(from, s); if (d1 <= 400 && (!bestO || d1 < bestO.d)) bestO = { ...s, d: d1 }; }
      if (!bestO) continue;
      for (const s of stObjs) { if (s.seq <= bestO.seq) continue; const d2 = hv(to, s); if (d2 <= 450 && (!bestD || d2 < bestD.d)) bestD = { ...s, d: d2 }; }
      if (bestD) pairs.push({ route, dirKey: dir === 'outbound' ? 'O' : 'I', dest: stObjs[stObjs.length - 1].name, bestO, bestD });
    }
  });
  if (dirty) lsSet('hkwc.ctbStops.v1', stopCache);
  const now = Date.now();
  return pool(pairs.slice(0, 6), 4, async p => {
    let etas = [];
    try {
      const arr = ((await jfetch(`${API.ctb}/eta/CTB/${p.bestO.id}/${p.route}`, { timeout: 10000 })).data || []).filter(x => x.route === p.route && x.dir === p.dirKey && x.eta);
      etas = arr.sort((a, b) => new Date(a.eta) - new Date(b.eta)).slice(0, 3).map(x => Math.max(0, Math.round((new Date(x.eta) - now) / 60000)));
    } catch (_) { }
    return { co: 'CTB', route: p.route, dest: p.dest, board: p.bestO.name, bd: Math.round(p.bestO.d), alight: p.bestD.name, ad: Math.round(p.bestD.d), stops: p.bestD.seq - p.bestO.seq, etas };
  });
}
async function findGmbP2P(from, to) {
  const cands = nearRoutesOf('GMB', from, to).slice(0, 8);
  if (!cands.length) return [];
  let stopCache = lsGet('hkwc.gmbStops.v1', STOP_TTL) || {}, dirty = false;
  const getCoord = async id => {
    if (stopCache[id]) return stopCache[id];
    const j = await jfetch(`${API.gmb}/stop/${id}`, { timeout: 10000 });
    const c = j.data && j.data.coordinates && j.data.coordinates.wgs84;
    if (!c) return null;
    stopCache[id] = [+(+c.latitude).toFixed(5), +(+c.longitude).toFixed(5)]; dirty = true;
    return stopCache[id];
  };
  const hits = [];
  await pool(cands, 3, async ({ route, region }) => {
    const rg = region || (from.lat < 22.295 ? 'HKI' : 'NT');
    let routes = [];
    try { const j = await jfetch(`${API.gmb}/route/${rg}/${encodeURIComponent(route)}`, { timeout: 10000 }); routes = Array.isArray(j.data) ? j.data : ((j.data && j.data.routes) || []); } catch (_) { }
    for (const r of routes.slice(0, 1)) for (const d of (r.directions || [])) {
      let rs = [];
      try { rs = ((await jfetch(`${API.gmb}/route-stop/${r.route_id}/${d.route_seq}`, { timeout: 10000 })).data || {}).route_stops || []; } catch (_) { }
      if (!rs.length) continue;
      const stObjs = (await pool(rs, 6, async s => { const ll = await getCoord(s.stop_id); return ll ? { id: s.stop_id, seq: s.stop_seq, name: s.name_tc || String(s.stop_id), lat: ll[0], lng: ll[1] } : null; })).filter(Boolean).sort((a, b) => a.seq - b.seq);
      let bestO = null, bestD = null;
      for (const s of stObjs) { const d1 = hv(from, s); if (d1 <= 400 && (!bestO || d1 < bestO.d)) bestO = { ...s, d: d1 }; }
      if (!bestO) continue;
      for (const s of stObjs) { if (s.seq <= bestO.seq) continue; const d2 = hv(to, s); if (d2 <= 450 && (!bestD || d2 < bestD.d)) bestD = { ...s, d: d2 }; }
      if (bestD) hits.push({ route, routeId: r.route_id, routeSeq: d.route_seq, dest: stObjs[stObjs.length - 1].name, bestO, bestD });
    }
  });
  if (dirty) lsSet('hkwc.gmbStops.v1', stopCache);
  const now = Date.now();
  return pool(hits.slice(0, 4), 3, async h => {
    let etas = [];
    try {
      let arr = (await jfetch(`${API.gmb}/eta/route-stop/${h.routeId}/${h.routeSeq}/${h.bestO.seq}`, { timeout: 10000 })).data;
      if (!Array.isArray(arr)) arr = (arr && arr.eta) || [];
      etas = arr.slice(0, 3).map(x => typeof x.diff === 'number' ? Math.max(0, x.diff) : (x.timestamp ? Math.max(0, Math.round((new Date(x.timestamp) - now) / 60000)) : null)).filter(v => v != null);
    } catch (_) { }
    return { co: 'GMB', route: h.route, dest: h.dest, board: h.bestO.name, bd: Math.round(h.bestO.d), alight: h.bestD.name, ad: Math.round(h.bestD.d), stops: h.bestD.seq - h.bestO.seq, etas };
  });
}
async function runP2P(res) {
  const token = ui.p2p = { status: 'loading', routeRef: res };
  renderRoute();
  try {
    const tasks = [findKmbP2P(res.from, res.to), findNlbP2P(res.from, res.to), findCtbP2P(res.from, res.to), findGmbP2P(res.from, res.to)];
    const settled = await Promise.allSettled(tasks);
    if (ui.p2p !== token) return;
    const all = settled.flatMap(x => x.status === 'fulfilled' ? x.value : []);
    // 優先排序：有實時班次 > 總行程時間最短（步去上車＋等車＋乘車＋落車步行）
    all.sort((a, b) => {
      const ha = a.etas.length ? 0 : 1, hb = b.etas.length ? 0 : 1;
      if (ha !== hb) return ha - hb;
      const ta = a.bd / 75 + (a.etas[0] ?? 20) + a.stops * 1.5 + a.ad / 75;
      const tb = b.bd / 75 + (b.etas[0] ?? 20) + b.stops * 1.5 + b.ad / 75;
      return ta - tb;
    });
    const dedup = [], seen = new Set();
    for (const x of all) {
      const k = `${x.co}|${x.route}`;
      if (!seen.has(k)) { seen.add(k); dedup.push(x); }
      if (dedup.length >= 4) break;
    }
    ui.p2p = { status: 'done', list: dedup, t: Date.now() };
    if (!dedup.length && !ui.hl) highlightBus(res.from, res.to, areaOf(res.destArea));
    renderRoute(); renderBus();
  } catch (_) {
    if (ui.p2p !== token) return;
    ui.p2p = { status: 'done', list: [], t: Date.now() };
    if (!ui.hl) highlightBus(res.from, res.to, areaOf(res.destArea));
    renderRoute(); renderBus();
  }
}
function p2pHtml() {
  const p = ui.p2p;
  if (!p) return '';
  if (p.status === 'loading') return '<div class="rounded-xl p-3 mt-2 mb-2 bg-neutral-900 border border-neutral-700 text-sm text-amber-400">⏳ 正在搜尋起點 400m → 目的地 450m 直達巴士／小巴及中途站實時到站…</div>';
  if (!p.list || !p.list.length) {
    return `<div class="rounded-xl p-2 mt-2 mb-2 text-xs text-neutral-400 bg-neutral-900 border border-neutral-800">ℹ️ 兩點 400m/450m 內暫無直達巴士中途站配對，已回退顯示該區精選救命路線，建議點下方開啟 Google Maps 搭車路線。</div>`;
  }
  const upd = new Date(p.t).toLocaleTimeString('zh-HK', { hour12: false });
  return `<div class="mt-2 mb-2"><div class="flex items-center justify-between mb-2"><div class="text-xs font-extrabold text-amber-400">🚌 點對點直達中途站推薦（更新 ${upd}）</div><button class="btn btn-sm" style="min-height:40px;padding:0 10px" data-act="refreshP2P">🔄 刷新</button></div>
    ${p.list.map(x => {
      const co = CO[x.co] || { name: x.co, color: '#888' };
      const w1 = Math.max(1, Math.round(x.bd / 75)), w2 = Math.max(1, Math.round(x.ad / 75));
      const etaTxt = x.etas.length ? x.etas.map((m, i) => `<span class="rounded-lg px-2 py-0.5 big ${i === 0 ? 'bg-green-500 text-black' : 'bg-neutral-800'}">${m <= 0 ? '即將' : m + ' 分'}</span>`).join(' ') : '<span class="text-neutral-400">暫無實時班次</span>';
      return `<div class="rounded-2xl bg-neutral-900 border border-neutral-700 p-3 mb-2 text-sm">
        <div class="text-neutral-300">🚶 步行約 <b>${w1} 分鐘</b>（${x.bd} 米）到【<b>${esc(x.board)}</b>】</div>
        <div class="my-1.5 flex flex-wrap items-center gap-1.5">🚌 乘搭 <span class="rounded-lg px-2 py-0.5 text-xs font-extrabold text-black" style="background:${co.color}">${co.name}</span> <b class="text-lg">${esc(x.route)}</b><span class="text-xs text-neutral-400">（往 ${esc(x.dest)}）</span></div>
        <div class="flex flex-wrap items-center gap-1.5 mb-1.5 text-xs text-neutral-400">實時到站：${etaTxt}</div>
        <div class="text-neutral-300">🏁 於【<b>${esc(x.alight)}</b>】下車（${x.stops} 站），再步行約 <b>${w2} 分鐘</b>（${x.ad} 米）即達</div>
      </div>`;
    }).join('')}</div>`;
}

async function analyze(from, to) {
  const my = ui.route = { status: 'loading', from, to }; ui.p2p = null; renderRoute();
  try {
    let line, dist, fallback = false;
    try {
      const j = await jfetch(`https://routing.openstreetmap.de/routed-foot/route/v1/foot/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`, { timeout: 10000 });
      const r = j.routes[0]; line = r.geometry.coordinates.map(c => [c[1], c[0]]); dist = r.distance;
    } catch (_) { fallback = true; line = [[from.lat, from.lng], [to.lat, to.lng]]; dist = hv(from, to) * 1.25; }
    let el = null; try { el = await elevations(samplePts(line, 24)); } catch (_) { }
    if (ui.route !== my) return;
    const destArea = areaForDest(to);
    const res = { status: 'done', from, to, line, dist, fallback, hasEl: !!el, destArea: destArea ? destArea.name : null, longWalk: dist >= 900 };
    if (el) {
      res.rise = el[el.length - 1] - el[0]; res.ascent = 0;
      for (let i = 1; i < el.length; i++) if (el[i] > el[i - 1]) res.ascent += el[i] - el[i - 1];
      res.slope = dist > 0 ? res.rise / dist * 100 : 0;
      res.steep = res.rise >= 25 || (dist >= 100 && res.slope >= 6);
    }
    res.suggestBus = !!(res.steep || res.longWalk);
    if (res.suggestBus) res.mtrHop = findMtrHop(from, to);
    ui.route = res;
    ui.hl = null; ui.noBus = false;
    let switched = false;
    if (destArea && S.pick.navArea !== destArea.name) {
      S.pick.navArea = destArea.name; ui.mapArea = destArea.name; save(); switched = true;
      toast(`📍 目的地屬於「${destArea.name}」戰區，已自動切換`);
    }
    if (res.steep) highlightBus(from, to, destArea);
    if (switched) render();
    drawRoute(true); renderRoute(); renderBus();
    if (res.suggestBus) runP2P(res);
  } catch (e) { ui.route = { status: 'err', msg: errMsg(e, '路線分析失敗，請重試') }; renderRoute(); }
}
function highlightBus(from, to, destArea) {
  const targetArea = destArea || areaForDest(to);
  let chosen = null, groups = [];
  // 1) 優先喺目的地所屬戰區用 keywords 精準匹配
  if (targetArea && targetArea.groups.length) {
    groups = matchGroups(targetArea, to);
    if (groups.length) chosen = targetArea;
  }
  // 2) 若無關鍵字吻合，檢查目的地 3.5 公里內鄰近戰區（跨區邊界屋苑如梨木樹／寧峰苑）
  if (!chosen) {
    const near = AREAS.filter(a => a.c && a.groups.length && hv(to, { lat: a.c[0], lng: a.c[1] }) <= 3500)
      .sort((a, b) => hv(to, { lat: a.c[0], lng: a.c[1] }) - hv(to, { lat: b.c[0], lng: b.c[1] }));
    for (const a of near) {
      const m = matchGroups(a, to);
      if (m.length) { chosen = a; groups = m; break; }
    }
  }
  // 3) 若均無特定關鍵字吻合，才回退目的地所屬戰區所有路線
  if (!chosen) {
    if (targetArea && targetArea.groups.length) { chosen = targetArea; groups = targetArea.groups.map((_, i) => i); }
    else { ui.noBus = true; return; }
  }
  ui.hl = { area: chosen.name, groups };
  if (S.pick.navArea !== chosen.name) { S.pick.navArea = chosen.name; ui.mapArea = chosen.name; save(); }
  groups.forEach(gi => presetDefs(chosen, gi).forEach(busQuery));
}
const isHl = (a, gi) => !!(ui.hl && ui.hl.area === a.name && ui.hl.groups.includes(gi));
function pinHtml() {
  if (!ui.hl) return '';
  const a = areaOf(ui.hl.area); if (!a) return '';
  return ui.hl.groups.map(gi => `<div class="hl mb-2"><div class="font-bold text-sm mb-2">${esc(a.groups[gi].title)}</div>${presetDefs(a, gi).map(busRow).join('')}</div>`).join('');
}
function clearRouteVisuals() {
  const m = ui.map;
  if (m && ui.styleReady && m.getSource('hkwc-route-src')) m.getSource('hkwc-route-src').setData(emptyFc());
  if (ui.routeMarks) { ui.routeMarks.forEach(mk => mk.remove()); ui.routeMarks = []; }
}
function mkPin(bg, txt) {
  const el = document.createElement('div');
  el.style.cssText = `width:24px;height:24px;border-radius:50%;background:${bg};color:#fff;font-weight:900;font-size:12px;display:flex;align-items:center;justify-content:center;border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.6);pointer-events:none`;
  el.textContent = txt; return el;
}
function drawRoute(fit = true) {
  const m = ui.map, r = ui.route; if (!m) return;
  clearRouteVisuals();
  if (!r || r.status !== 'done') return;
  const col = r.steep ? '#ef4444' : r.longWalk ? '#f97316' : !r.hasEl ? '#60a5fa' : '#22c55e';
  const coords = r.line.map(p => [p[1], p[0]]);
  if (ui.styleReady && m.getSource('hkwc-route-src')) {
    m.getSource('hkwc-route-src').setData({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'LineString', coordinates: coords }, properties: { color: col } }] });
    if (m.getLayer('hkwc-route-line')) m.setPaintProperty('hkwc-route-line', 'line-dasharray', r.fallback ? [1.5, 2] : [1, 0]);
  }
  ui.routeMarks = [
    new maplibregl.Marker({ element: mkPin('#22c55e', '起') }).setLngLat([r.from.lng, r.from.lat]).addTo(m),
    new maplibregl.Marker({ element: mkPin('#ef4444', '終') }).setLngLat([r.to.lng, r.to.lat]).addTo(m)
  ];
  if (fit) {
    const b = new maplibregl.LngLatBounds();
    coords.forEach(c => b.extend(c));
    m.fitBounds(b, { padding: 60, maxZoom: 17.5, pitch: ui.is2d ? 0 : 55, duration: 700 });
  }
}
function coverShare(r) {
  if (!ui.items || !ui.items.size) return null;
  if (r._n === ui.items.size) return r._cov;
  const vs = []; ui.items.forEach(it => { if (it.k === 'cover' || it.k === 'cool') it.g.forEach(p => vs.push(p)); });
  r._n = ui.items.size;
  if (!vs.length) return r._cov = 0;
  let hit = 0;
  for (const p of r.line) {
    for (const v of vs) { if (Math.abs(v[0] - p[0]) < .00025 && Math.abs(v[1] - p[1]) < .00025) { hit++; break; } }
  }
  return r._cov = Math.round(hit / r.line.length * 100);
}
function routeHtml() {
  const r = ui.route;
  if (!r) return '';
  if (r.status === 'loading') return '<section class="card mb-3 text-amber-400">⏳ 計算步行路線及海拔…</section>';
  if (r.status === 'err') return `<section class="card mb-3 text-red-400">❌ ${esc(r.msg || '分析失敗')}</section>`;
  const mins = Math.max(1, Math.round(r.dist / 75)), d = Math.round(r.dist);
  const gmWalk = `https://www.google.com/maps/dir/?api=1&origin=${r.from.lat},${r.from.lng}&destination=${r.to.lat},${r.to.lng}&travelmode=walking&dir_action=navigate`;
  const gmTransit = `https://www.google.com/maps/dir/?api=1&origin=${r.from.lat},${r.from.lng}&destination=${r.to.lat},${r.to.lng}&travelmode=transit`;
  const cs = coverShare(r);
  const csTxt = cs == null ? '<div class="text-xs text-neutral-500 mt-1">開啟 🌂／❄️ 圖層可顯示沿途有蓋／冷氣通道比例</div>' : `<div class="text-sm text-green-300 mt-1">🌂❄️ 沿途約 ${cs}% 路段靠近有蓋天橋／冷氣通道</div>`;
  const fallbackPin = (!ui.p2p || (ui.p2p.status === 'done' && !ui.p2p.list.length)) && ui.hl
    ? `<div class="mt-2 mb-2 rounded-xl p-2 text-sm font-bold rescue-banner">🚌 該區精選救命路線（${esc(ui.hl.area)}）— 已置頂並自動刷新實時到站</div><div id="pinBus">${pinHtml()}</div>` : '';
  let head;
  if (r.steep) {
    head = `<div class="font-extrabold text-red-400 text-lg">⛰️ 斜路警告${r.longWalk ? ' · 長途負重' : ''}</div>
      <div class="big text-2xl">預計上斜爬升 ${Math.round(r.rise)} 米（建議搭車駁腳）</div>
      <div class="text-sm text-neutral-300 mt-1">步行 ${d} 米（約 ${mins} 分鐘）· 平均坡度 ${r.slope.toFixed(1)}% · 沿途累計上升約 ${Math.round(r.ascent)} 米</div>
      ${mtrHopHtml(r)}${p2pHtml()}${fallbackPin}`;
  } else if (r.longWalk) {
    head = `<div class="font-extrabold text-lg" style="color:#f97316">🚌 長途負重建議搭車駁腳（步行 ${mins} 分鐘）</div>
      <div class="big text-2xl">${(d / 1000).toFixed(2)} 公里 · 步行約 ${mins} 分鐘</div>
      <div class="text-sm text-neutral-300 mt-1">${r.hasEl ? `屬平路（海拔${r.rise >= 0 ? '升幅' : '落差'} ${Math.abs(Math.round(r.rise))} 米），但距離 ≥ 900 米負重步距長` : '距離 ≥ 900 米，負重步行耗時較長'}</div>
      ${mtrHopHtml(r)}${p2pHtml()}${fallbackPin}`;
  } else if (!r.hasEl) {
    head = `<div class="font-extrabold text-blue-400">ℹ️ 未能取得海拔資料</div><div class="text-sm text-neutral-300">步行約 ${d} 米（${mins} 分鐘），無法判斷斜度，請自行留意。</div>${csTxt}`;
  } else {
    head = `<div class="font-extrabold text-green-400 text-lg">🟢 平路／輕鬆步行</div><div class="big text-2xl">${d} 米 · 約 ${mins} 分鐘</div>
      <div class="text-sm text-neutral-300 mt-1">海拔${r.rise >= 0 ? '升幅' : '落差'} ${Math.abs(Math.round(r.rise))} 米 · 平均坡度 ${r.slope.toFixed(1)}%</div>${csTxt}`;
  }
  const gpsWarn = r.from && r.from.isEstimate ? `<div class="rounded-xl p-2 mb-2 text-xs font-bold border border-amber-500/70" style="background:rgba(245,158,11,.15);color:#fbbf24">⚠️ 尚未開啟 GPS，目前以戰區中心估算距離，建議先按地圖右側 📍 定位</div>` : '';
  const borderCol = r.steep ? '#ef4444' : r.longWalk ? '#f97316' : !r.hasEl ? '#3b82f6' : '#22c55e';
  return `<section class="card mb-3" style="border:2px solid ${borderCol}">
    ${gpsWarn}
    <div class="text-xs text-neutral-400 mb-1">${esc(r.from.name || '起點')} → ${esc(r.to.name || '目的地')}${r.destArea ? `（所屬戰區：${esc(r.destArea)}）` : ''}${r.fallback ? '（路由服務暫不可用，顯示直線估算）' : ''}</div>
    ${head}
    <div class="grid grid-cols-1 gap-2 mt-3">
      ${r.suggestBus ? `<a class="btn btn-warn" href="${gmTransit}" target="_blank" rel="noopener">🗺️ 開啟 Google Maps 搭車路線（公共交通）</a>` : ''}
      <a class="btn btn-primary" href="${gmWalk}" target="_blank" rel="noopener">🧭 Google Maps 語音步行導航</a>
      ${ui.pos ? '<button class="btn" data-act="routeFromGps">📍 以我現時位置為起點重新分析</button>' : ''}
      <button class="btn btn-ghost" data-act="routeClear">✕ 清除路線</button></div></section>`;
}
function renderRoute() {
  const b = $('#routeBox'); if (b) b.innerHTML = routeHtml();
  updateMapInfo();
}
function updateMapInfo() {
  const el = $('#mapInfo'); if (!el) return;
  const r = ui.route;
  if (!r) { el.innerHTML = ''; return; }
  const box = (bg, txt) => `<div class="rounded-xl px-3 py-2 text-sm font-bold" style="background:${bg};color:#fff">${txt}</div>`;
  const mins = r.dist ? Math.max(1, Math.round(r.dist / 75)) : 0;
  if (r.status === 'loading') el.innerHTML = box('rgba(0,0,0,.85)', '⏳ 分析路線…');
  else if (r.status === 'err') el.innerHTML = box('#7f1d1d', '❌ ' + esc(r.msg || '失敗'));
  else if (r.steep) el.innerHTML = box('#991b1b', `⛰️ 預計上斜爬升 ${Math.round(r.rise)} 米，建議搭車 <button class="underline" data-act="mapBus">🚌 睇中途站ETA</button>`);
  else if (r.longWalk) el.innerHTML = box('#c2410c', `🚌 長途負重（步行 ${mins} 分鐘），建議搭車 <button class="underline" data-act="mapBus">🚌 睇中途站ETA</button>`);
  else if (!r.hasEl) el.innerHTML = box('#1e3a8a', `步行約 ${Math.round(r.dist)} 米（無海拔資料）`);
  else el.innerHTML = box('#166534', `🟢 平路 · 步行 ${Math.round(r.dist)} 米 · 約 ${mins} 分鐘`);
}
function posOrCenter(destArea) {
  if (ui.pos) return ui.pos;
  const a = (destArea && destArea.c) ? destArea : areaOf(curArea());
  return a && a.c ? { lat: a.c[0], lng: a.c[1], name: '戰區中心 · ' + a.name, isEstimate: true } : { lat: 22.3193, lng: 114.1694, name: '旺角', isEstimate: true };
}
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  if (e.target.id === 'destQ') A.destSearch();
  else if (e.target.id === 'newDistInp') A.submitAddDist();
  else if (e.target.id === 'newPlatName' || e.target.id === 'newPlatLim') A.submitAddPlat();
});

/* ---------- boot ---------- */
const APP_CACHE_VER = 'hkwc-v6-5';
function bootApp() {
  if (ui._booted) return;
  ui._booted = true;
  bindEvents();
  applyTheme(false);
  render();
  setInterval(() => { updateLive(); updateCountdowns(); }, 1000);
  setInterval(checkAlarms, 10000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { checkAlarms(); updateLive(); } });
  checkAlarms();
  // 自動清理所有舊版 Cache Storage，避免手機 Brave 殘留舊版 JS
  if ('caches' in window) {
    caches.keys().then(ks => Promise.all(ks.filter(k => k !== APP_CACHE_VER).map(k => caches.delete(k)))).catch(() => { });
  }
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').then(reg => reg.update().catch(() => { })).catch(() => { });
  }
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootApp);
else bootApp();
