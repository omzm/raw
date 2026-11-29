// Rex 模块：暴风资源（苹果CMS 采集源）
// 由 WeBox 源包（ddgksf2013）移植，接口为源站公开的 MacCMS API。
// 播放走 loadResource 双模式：在本模块详情页按集出全部线路；
// 在 TMDB 详情页按片名自动搜索匹配，同样出全部线路供选择播放。

var WidgetMetadata = {
  "id": "top.ddgksf2013.rex.bfzy",
  "title": "暴风资源",
  "version": "1.5.3",
  "requiredVersion": "0.0.1",
  "description": "暴风资源 纯播放源：在 TMDB 详情页按片名自动匹配出源，播放资源里可选线路。",
  "author": "ddgksf2013",
  "site": "https://ddgksf2013.top/webox/index.json",
  "modules": [
    {
      "id": "loadResource",
      "title": "暴风资源",
      "functionName": "loadResource",
      "type": "stream",
      "cacheDuration": 0,
      "params": []
    }
  ]
};


// 播放地址百分号编码：源站有些地址路径里带中文/空格（如 /HD中字 /、/第01集/），
// 原样交给播放器是非法 URL 会直接加载失败；这里把非 ASCII 与空格等字符编码，
// 已合法的字符（含已有的 %XX）一律不动。
function encodeUrl(u) {
  u = String(u || "");
  var SAFE = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~:/?#[]@!$&'()*+,;=%";
  var out = "";
  for (var i = 0; i < u.length; i++) {
    var ch = u.charAt(i);
    var code = u.charCodeAt(i);
    if (code < 128 && SAFE.indexOf(ch) >= 0) { out += ch; continue; }
    if (code >= 0xD800 && code <= 0xDBFF && i + 1 < u.length) {
      var code2 = u.charCodeAt(i + 1);
      if (code2 >= 0xDC00 && code2 <= 0xDFFF) { out += encodeURIComponent(ch + u.charAt(i + 1)); i++; continue; }
    }
    out += encodeURIComponent(ch);
  }
  return out;
}

var BASE = "https://apibfzy.com/api.php/provide/vod";
var TITLE = "暴风资源";

async function apiGet(extra) {
  var r = await Widget.http.request({ url: BASE, method: "GET", params: extra, timeout: 10 });
  return r.data;
}

function stripHtml(s) {
  return String(s || "")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .trim();
}

function scoreOf(v) {
  var s = String(v.vod_score || "");
  return s && s !== "0.0" && s !== "0" ? s : undefined;
}

function parseLines(v) {
  var froms = String(v.vod_play_from || "").split("$$$");
  return String(v.vod_play_url || "").split("$$$").map(function (line, li) {
    var eps = String(line).split("#").map(function (ep, ei) {
      var i = ep.indexOf("$");
      return {
        name: i >= 0 ? ep.slice(0, i) : "第" + (ei + 1) + "集",
        url: i >= 0 ? ep.slice(i + 1) : ep
      };
    }).filter(function (e) { return !!e.url; });
    return { from: froms[li] || "线路" + (li + 1), episodes: eps };
  }).filter(function (l) { return l.episodes.length; });
}



function resourceForVod(v, epIdx) {
  var lines = parseLines(v);
  var all = [];
  lines.forEach(function (l) {
    var e = l.episodes[epIdx];
    if (!e) return;
    all.push({
      name: TITLE,
      _bad: /[^\x00-\x7F]/.test(e.url) || e.url.indexOf(" ") >= 0 ? 1 : 0,
      url: encodeUrl(e.url),
      description: (v.vod_name || "") + " · " + e.name
    });
  });
  var direct = all.filter(function (s) { return /\.(m3u8|mp4)(\?|#|$)/i.test(s.url); });
  var picked = direct.length ? direct : all;
  if (picked.length > 1) picked.forEach(function (s, i) { s.name = TITLE + " · 线路" + (i + 1); });
  return picked;
}

function normTitle(s) {
  return String(s || "").replace(/[\s·•:：\-—_【】\[\]《》()（）!！?？.。,，]/g, "").toLowerCase();
}

function baseTitle(s) {
  return String(s || "").replace(/第[一二三四五六七八九十两\d]+季/g, "").replace(/season\s*\d+/gi, "").trim();
}

var CN_NUM = { "一": 1, "二": 2, "两": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9, "十": 10 };

function seasonOf(s) {
  var m = /第([一二三四五六七八九十两\d]+)季/.exec(String(s || ""));
  if (!m) return 0;
  if (/^\d+$/.test(m[1])) return Number(m[1]);
  if (m[1].length === 2 && m[1][0] === "十") return 10 + (CN_NUM[m[1][1]] || 0);
  return CN_NUM[m[1]] || 0;
}

// TMDB 详情页模式：按片名在源站搜索，挑标题最贴合（季数对得上）的一条
async function findVod(name, season) {
  var data = await apiGet({ ac: "detail", wd: name, pg: 1 });
  var list = (data && data.list) || [];
  if (!list.length && baseTitle(name) !== name) {
    data = await apiGet({ ac: "detail", wd: baseTitle(name), pg: 1 });
    list = (data && data.list) || [];
  }
  var want = normTitle(name);
  var wantBase = normTitle(baseTitle(name));
  var effSeason = season > 0 ? season : seasonOf(name);
  var best = null;
  var bestScore = 0;
  list.forEach(function (v) {
    var sc = 0;
    if (normTitle(v.vod_name) === want && want) sc = 100;
    else if (wantBase && normTitle(baseTitle(v.vod_name)) === wantBase) sc = 80;
    if (!sc) return;
    var vs = seasonOf(v.vod_name);
    if (effSeason > 1) {
      if (vs !== effSeason) return;
      sc += 10;
    } else if (vs > 1) return;
    if (sc > bestScore) { bestScore = sc; best = v; }
  });
  return bestScore >= 40 ? best : null;
}

async function findVods(name, season) {
  var data = await apiGet({ ac: "detail", wd: name, pg: 1 });
  var list = (data && data.list) || [];
  if (!list.length && baseTitle(name) !== name) {
    data = await apiGet({ ac: "detail", wd: baseTitle(name), pg: 1 });
    list = (data && data.list) || [];
  }
  var want = normTitle(name);
  var wantBase = normTitle(baseTitle(name));
  var effSeason = season > 0 ? season : seasonOf(name);
  var scored = [];
  list.forEach(function (v) {
    var sc = 0;
    if (normTitle(v.vod_name) === want && want) sc = 100;
    else if (wantBase && normTitle(baseTitle(v.vod_name)) === wantBase) sc = 80;
    if (!sc) return;
    var vs = seasonOf(v.vod_name);
    if (effSeason > 1) {
      if (vs !== effSeason) return;
      sc += 10;
    } else if (vs > 1) return;
    if (sc >= 40) scored.push({ v: v, sc: sc });
  });
  scored.sort(function (a, b) { return b.sc - a.sc; });
  return scored.map(function (x) { return x.v; });
}

function cleanRes(res) {
  (res || []).forEach(function (r) { delete r._bad; });
  return res;
}

async function loadResource(params) {
  var epIdx = Number(params.episode) > 0 ? Number(params.episode) - 1 : -1;
  // 模式一：来自本模块自己的详情页（link/id 带 vod 编号）
  var vodId = "";
  var m = /vod:(\d+)/.exec(String(params.link || ""));
  if (m) vodId = m[1];
  if (!vodId) {
    var m2 = /^(\d+)(?:-|$)/.exec(String(params.id || ""));
    if (m2 && /vod:|-ep-/.test(String(params.link || "") + String(params.id || ""))) vodId = m2[1];
  }
  if (vodId) {
    if (epIdx < 0) {
      var m3 = /-ep-(\d+)$/.exec(String(params.id || ""));
      epIdx = m3 ? Number(m3[1]) : 0;
    }
    var data = await apiGet({ ac: "detail", ids: vodId });
    var v = data && data.list && data.list[0];
    if (!v) return [];
    return cleanRes(resourceForVod(v, epIdx));
  }
  // 模式二：TMDB 详情页（只有片名/季/集上下文，按片名搜索匹配）
  var name = String(params.seriesName || params.title || "").trim();
  if (!name) return [];
  if (epIdx < 0) epIdx = 0;
  var cands = await findVods(name, Number(params.season) || 0);
  if (!cands.length) return [];
  var fallback = null;
  for (var ci = 0; ci < cands.length; ci++) {
    var cv = cands[ci];
    if (!String(cv.vod_play_url || "").trim()) {
      var full = await apiGet({ ac: "detail", ids: String(cv.vod_id) });
      cv = full && full.list && full.list[0];
      if (!cv) continue;
    }
    var res = resourceForVod(cv, epIdx);
    if (!res.length) continue;
    var hasBad = res.some(function (r) { return r._bad; });
    cleanRes(res);
    if (!hasBad) return res;
    if (!fallback) fallback = res;
  }
  return fallback || [];
}
