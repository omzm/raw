// Rex 模块：1080P-360（360资源，苹果CMS 采集源）
// 接口为源站公开的 MacCMS API；纯播放源：在 TMDB 详情页按片名自动搜索匹配出源。

var WidgetMetadata = {
  "id": "omzm.rex.360zy",
  "title": "1080P-360",
  "version": "1.0.5",
  "requiredVersion": "0.0.1",
  "description": "1080P-360 纯播放源：在 TMDB 详情页按片名自动匹配出源（集号选集＋年份校验）。",
  "author": "omzm",
  "site": "",
  "modules": [
    {
      "id": "loadResource",
      "title": "播放资源",
      "functionName": "loadResource",
      "type": "stream",
      "params": []
    }
  ]
};

function epNumOf(title) {
  var s = String(title || "");
  var bare = s.trim();
  if (/^\d{1,3}$/.test(bare)) return Number(bare);
  var m = /第\s*(\d{1,4})\s*[集话期回]/.exec(s);
  if (m) return Number(m[1]);
  m = /\bEP\s*(\d{1,4})\b/i.exec(s);
  if (m) return Number(m[1]);
  return 0;
}
function epRangeOf(title) {
  var m = /(\d{1,4})\s*[-~]\s*(\d{1,4})\s*[集话期回]/.exec(String(title || ""));
  return m ? [Number(m[1]), Number(m[2])] : null;
}
function pickEpisodes(episodes, epIdx, episodeName) {
  if (!episodes || !episodes.length) return [];
  if (episodeName) {
    var key = String(episodeName).replace(/\s+/g, "");
    var named = episodes.filter(function (e) { return String(e.name || "").replace(/\s+/g, "") === key; });
    if (named.length) return named;
  }
  var want = epIdx + 1;
  var hasNum = false, matched = [];
  episodes.forEach(function (e) {
    var n = epNumOf(e.name), r = epRangeOf(e.name);
    if (n > 0) hasNum = true;
    if (n === want || (r && want >= r[0] && want <= r[1])) matched.push(e);
  });
  if (matched.length) return matched;
  if (hasNum) return [];
  return episodes[epIdx] ? [episodes[epIdx]] : [];
}


// 时间预算：合集整体 6 秒封顶——到点后不再发起新请求，手头请求的超时也随剩余预算收紧。
var FAN_DEADLINE = 0;
function checkBudget() { if (FAN_DEADLINE && Date.now() > FAN_DEADLINE) throw new Error("超出时间预算"); }
function budgetTimeout() {
  if (!FAN_DEADLINE) return 6;
  var remain = (FAN_DEADLINE - Date.now()) / 1000;
  if (remain < 3) return 3;
  return Math.min(6, Math.floor(remain));
}


var BASE = "https://360zy.com/api.php/provide/vod";
var TITLE = "1080P-360";

async function apiGet(extra) {
  checkBudget();
  var r = await Widget.http.request({ url: BASE, method: "GET", params: extra, timeout: budgetTimeout() });
  return r.data;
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


// 某条影片在指定集数下的全部线路（优先只给可直链播放的 m3u8/mp4 线路）


function resourceForVod(v, epIdx, episodeName) {
  var lines = parseLines(v);
  var all = [];
  lines.forEach(function (l) {
    pickEpisodes(l.episodes, epIdx, episodeName).forEach(function (e) {
      all.push({
        name: TITLE,
        url: e.url,
        description: (v.vod_name || "") + " · " + e.name
      });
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
async function findVod(name, season, year) {
  var base = baseTitle(name);
  var queries = base !== name ? [name, base] : [name];
  var reqs = [];
  queries.forEach(function (q) {
    reqs.push(apiGet({ ac: "detail", wd: q, pg: 1 }).catch(function () { return null; }));
    reqs.push(apiGet({ ac: "detail", wd: q, pg: 2 }).catch(function () { return null; }));
  });
  var datas = await Promise.all(reqs);
  var list = [];
  var seenVod = {};
  datas.forEach(function (d) {
    ((d && d.list) || []).forEach(function (v) {
      var k = String((v && v.vod_id) || "");
      if (k && seenVod[k]) return;
      if (k) seenVod[k] = true;
      list.push(v);
    });
  });
  var want = normTitle(name);
  var wantBase = normTitle(baseTitle(name));
  var effSeason = season > 0 ? season : seasonOf(name);
  var cands = [];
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
    if (year && String(v.vod_year || "").trim() && String(v.vod_year).trim() !== String(year)) return;
    if (sc >= 40) cands.push({ v: v, sc: sc });
  });
  if (!cands.length) return null;
  cands.sort(function (a, b) { return b.sc - a.sc; });
  // 优先选带 m3u8/mp4 直链的记录，避免命中只有分享页地址的记录出源却播不了。
  for (var ci = 0; ci < cands.length; ci++) {
    if (/\.(m3u8|mp4)([^a-z0-9]|$)/i.test(String(cands[ci].v.vod_play_url || ""))) return cands[ci].v;
  }
  return cands[0].v;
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
    return resourceForVod(v, epIdx, params.episodeName);
  }
  // 模式二：TMDB 详情页（只有片名/季/集上下文，按片名搜索匹配）
  var name = String(params.seriesName || params.title || "").trim();
  if (!name) return [];
  if (epIdx < 0) epIdx = 0;
  var yearM = /((?:19|20)\d{2})/.exec(String(params.year || params.releaseDate || params.airDate || ""));
  var found = await findVod(name, Number(params.season) || 0, yearM ? yearM[1] : "");
  if (!found) return [];
  if (String(found.vod_play_url || "").trim()) return resourceForVod(found, epIdx, params.episodeName);
  var full = await apiGet({ ac: "detail", ids: String(found.vod_id) });
  var fv = full && full.list && full.list[0];
  if (!fv) return [];
  return resourceForVod(fv, epIdx, params.episodeName);
}
