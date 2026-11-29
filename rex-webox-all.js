// Rex 模块：多源合集
// 多个源站合并为单个文件的纯播放源模块。
// TMDB 详情页播放时，9 个源按片名并行匹配，线路汇总在播放资源里供选择。
var WidgetMetadata = {
  "id": "top.ddgksf2013.rex.weboxall",
  "title": "多源合集",
  "version": "1.12.1",
  "requiredVersion": "0.0.1",
  "description": "4 个源（暴风/极速/IKUN/独播库）合并的纯播放源模块：在 TMDB 详情页按片名自动多源匹配，播放资源里汇总全部线路供选择。",
  "author": "ddgksf2013",
  "site": "https://ddgksf2013.top/webox/index.json",
  "modules": [
    {
      "id": "loadResource",
      "title": "多源合集",
      "functionName": "loadResource",
      "type": "stream",
      "cacheDuration": 0,
      "params": []
    }
  ]
};


// 集数挑选（ukonic 式）：先按集名精确对，再按标题里的集号（第N集/期、EP、区间）对位；
// 标题带集号却对不上时宁可不出，也不按序号乱取；标题全无集号时才按序号兜底。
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

function makeMacCMS(cfg) {
var BASE = cfg.base;
var TITLE = cfg.title;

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
        _bad: /[^\x00-\x7F]/.test(e.url) || e.url.indexOf(" ") >= 0 ? 1 : 0,
        url: encodeUrl(e.url),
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
  var datas = await Promise.all(queries.map(function (q) {
    return apiGet({ ac: "detail", wd: q, pg: 1 }).catch(function () { return null; });
  }));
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
    if (year && String(v.vod_year || "").trim() && String(v.vod_year).trim() !== String(year)) return;
    if (sc > bestScore) { bestScore = sc; best = v; }
  });
  return bestScore >= 40 ? best : null;
}

async function findVods(name, season, year) {
  var base = baseTitle(name);
  var queries = base !== name ? [name, base] : [name];
  var datas = await Promise.all(queries.map(function (q) {
    return apiGet({ ac: "detail", wd: q, pg: 1 }).catch(function () { return null; });
  }));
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
    if (year && String(v.vod_year || "").trim() && String(v.vod_year).trim() !== String(year)) return;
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
    return cleanRes(resourceForVod(v, epIdx, params.episodeName));
  }
  // 模式二：TMDB 详情页（只有片名/季/集上下文，按片名搜索匹配）
  var name = String(params.seriesName || params.title || "").trim();
  if (!name) return [];
  if (epIdx < 0) epIdx = 0;
  var yearM = /((?:19|20)\d{2})/.exec(String(params.year || params.releaseDate || params.airDate || ""));
  var cands = await findVods(name, Number(params.season) || 0, yearM ? yearM[1] : "");
  if (!cands.length) return [];
  var fallback = null;
  for (var ci = 0; ci < cands.length; ci++) {
    var cv = cands[ci];
    if (!String(cv.vod_play_url || "").trim()) {
      var full = await apiGet({ ac: "detail", ids: String(cv.vod_id) });
      cv = full && full.list && full.list[0];
      if (!cv) continue;
    }
    var res = resourceForVod(cv, epIdx, params.episodeName);
    if (!res.length) continue;
    var hasBad = res.some(function (r) { return r._bad; });
    cleanRes(res);
    if (!hasBad) return res;
    if (!fallback) fallback = res;
  }
  return fallback || [];
}
  return { loadResource: loadResource };
}

var dbkuImpl = (function () {
var BASE = "https://www.dbku.tv";
var UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

function absUrl(href) {
  href = String(href || "");
  if (!href) return "";
  if (/^https?:\/\//i.test(href)) return href;
  if (href.startsWith("//")) return "https:" + href;
  return BASE + (href.startsWith("/") ? href : "/" + href);
}

async function fetchHtml(url) {
  checkBudget();
  var r = await Widget.http.request({ url: url, method: "GET", headers: { "User-Agent": UA, Referer: BASE + "/" }, timeout: budgetTimeout() });
  return String(r.data || "");
}

function b64decodeToString(b64) {
  var chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  var clean = String(b64).replace(/[^A-Za-z0-9+/=]/g, "");
  var bytes = [];
  for (var i = 0; i < clean.length; i += 4) {
    var a = chars.indexOf(clean[i]);
    var b = chars.indexOf(clean[i + 1]);
    var c = clean[i + 2] === "=" ? 0 : chars.indexOf(clean[i + 2]);
    var d = clean[i + 3] === "=" ? 0 : chars.indexOf(clean[i + 3]);
    var n = (a << 18) | (b << 12) | (c << 6) | d;
    bytes.push((n >> 16) & 255);
    if (clean[i + 2] !== "=") bytes.push((n >> 8) & 255);
    if (clean[i + 3] !== "=") bytes.push(n & 255);
  }
  var esc = "";
  bytes.forEach(function (x) { esc += "%" + ("0" + x.toString(16)).slice(-2); });
  try { return decodeURIComponent(esc); } catch (e) {
    return bytes.map(function (x) { return String.fromCharCode(x); }).join("");
  }
}

function parseCards($, listSel) {
  var items = [];
  $(listSel).each(function (i, li) {
    var $li = $(li);
    var a = $li.find("a.myui-vodlist__thumb").first();
    var href = a.attr("href") || $li.find("h4 a").attr("href") || "";
    var title = a.attr("title") || $li.find("h4 a").text().trim();
    if (!href || !title) return;
    var idm = /voddetail\/(\d+)\.html/.exec(href);
    var tag = $li.find("span.tag").first().text().trim();
    var ratingM = /^(\d+(\.\d+)?)/.exec(tag);
    items.push({
      id: idm ? idm[1] : href,
      type: "url",
      link: absUrl(href),
      title: title,
      coverUrl: a.attr("data-original") || "",
      subtitle: $li.find(".pic-text").first().text().trim(),
      rating: ratingM ? ratingM[1] : undefined
    });
  });
  return items;
}


async function search(params) {
  var kw = String(params.keyword || "").trim();
  if (!kw) return [];
  if ((Number(params.page) || 1) > 1) return [];
  var url = BASE + "/vodsearch/-------------.html?wd=" + encodeURIComponent(kw);
  var $ = Widget.html.load(await fetchHtml(url));
  return parseCards($, "ul.myui-vodlist__media li");
}

// 解析详情页的播放线路：[{ name, episodes: [{ name, href }] }]
function parseGroups($) {
  var tabNames = [];
  $('a[data-toggle="tab"]').each(function (i, a) { tabNames.push($(a).text().replace(/\s+/g, " ").trim()); });
  var uls = $(".tab-pane ul.myui-content__list");
  if (!uls.length) uls = $("ul.myui-content__list");
  var groups = [];
  uls.each(function (gi, ul) {
    var eps = [];
    var seen = {};
    $(ul).find("li a").each(function (ei, a) {
      var href = $(a).attr("href") || "";
      if (!/\/vodplay\//.test(href) || seen[href]) return;
      seen[href] = 1;
      eps.push({ name: $(a).text().replace(/\s+/g, " ").trim() || "第" + (ei + 1) + "集", href: href });
    });
    if (eps.length) groups.push({ name: tabNames[groups.length] || "线路" + (groups.length + 1), episodes: eps });
  });
  return groups;
}


async function resolvePlay(playUrl) {
  var html = await fetchHtml(playUrl);
  var seg = html.slice(html.indexOf("player_data"));
  var m = /"url":"([^"]+)"/.exec(seg);
  if (!m) throw new Error("未能从播放页解析出地址");
  var raw = m[1];
  if (/^https?:\/\//i.test(raw)) return raw.replace(/\\\//g, "/");
  var decoded = b64decodeToString(raw);
  try { decoded = decodeURIComponent(decoded); } catch (e) { /* 已解码 */ }
  if (!/^https?:\/\//i.test(decoded)) throw new Error("播放地址解码失败");
  return decoded;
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

// TMDB 详情页模式：从搜索结果卡片里挑标题最贴合（季数对得上）的一条
function pickBestCard(items, name, season) {
  var want = normTitle(name);
  var wantBase = normTitle(baseTitle(name));
  var effSeason = season > 0 ? season : seasonOf(name);
  var best = null;
  var bestScore = 0;
  (items || []).forEach(function (it) {
    var sc = 0;
    if (normTitle(it.title) === want && want) sc = 100;
    else if (wantBase && normTitle(baseTitle(it.title)) === wantBase) sc = 80;
    if (!sc) return;
    var vs = seasonOf(it.title);
    if (effSeason > 1) {
      if (vs !== effSeason) return;
      sc += 10;
    } else if (vs > 1) return;
    if (sc > bestScore) { bestScore = sc; best = it; }
  });
  return bestScore >= 40 ? best : null;
}

// 拉详情页，按集汇总全部线路并逐条解析出真实地址（点中的线路排第一）


async function sourcesFromDetail(detailUrl, epIdx, tapped, episodeName) {
  var $ = Widget.html.load(await fetchHtml(detailUrl));
  var title = $(".myui-content__detail h1.title").text().trim();
  var groups = parseGroups($);
  var resolved = await Promise.all(groups.map(async function (g) {
    var eps = pickEpisodes(g.episodes, epIdx, episodeName);
    var parts = await Promise.all(eps.map(async function (ep) {
      try {
        var playUrl = absUrl(ep.href);
        var media = await resolvePlay(playUrl);
        return {
          name: "独播库 · " + g.name,
          url: encodeUrl(media),
          description: (title ? title + " · " : "") + ep.name + " · " + g.name,
          _tapped: tapped && playUrl === tapped ? 0 : 1
        };
      } catch (e) { return null; }
    }));
    return parts.filter(function (x) { return !!x; });
  }));
  var out = resolved.reduce(function (acc, arr) { return acc.concat(arr); }, [])
    .sort(function (a, b) { return a._tapped - b._tapped; });
  out.forEach(function (x) { delete x._tapped; });
  if (!out.length && tapped) {
    var fallback = await resolvePlay(tapped);
    return [{ name: "独播库", url: encodeUrl(fallback) }];
  }
  return out;
}

async function loadResource(params) {
  var epIdx = Number(params.episode) > 0 ? Number(params.episode) - 1 : -1;
  var link = String(params.link || "");
  // 模式一：来自本模块自己的详情页
  if (link.startsWith("play:")) {
    var tapped = link.slice(5);
    var pm = /vodplay\/(\d+)-(\d+)-(\d+)\.html/.exec(tapped);
    if (!pm) {
      var single = await resolvePlay(tapped);
      return [{ name: "独播库", url: encodeUrl(single) }];
    }
    if (epIdx < 0) epIdx = Number(pm[3]) > 0 ? Number(pm[3]) - 1 : 0;
    return sourcesFromDetail(BASE + "/voddetail/" + pm[1] + ".html", epIdx, tapped);
  }
  // 模式二：TMDB 详情页（按片名搜索匹配）
  var name = String(params.seriesName || params.title || "").trim();
  if (!name) return [];
  if (epIdx < 0) epIdx = 0;
  var items = await search({ keyword: name, page: 1 });
  var best = pickBestCard(items, name, Number(params.season) || 0);
  if (!best) return [];
  return sourcesFromDetail(best.link, epIdx, "", params.episodeName);
}
  return { loadResource: loadResource };
})();

var ORDER = ["bfzy", "js", "ikun", "dbku"];
var IMPLS = {
  bfzy: makeMacCMS({ title: "暴风资源", base: "https://apibfzy.com/api.php/provide/vod" }),
  ikun: makeMacCMS({ title: "IKUN资源", base: "https://ikunzyapi.com/api.php/provide/vod" }),
  js: makeMacCMS({ title: "极速资源", base: "https://jszyapi.com/api.php/provide/vod" }),
  dbku: dbkuImpl
};

async function safeAsync(fn) { try { return await fn(); } catch (e) { return []; } }

function tmdbArgs(slug, params) {
  var a = { seriesName: params.seriesName, title: params.title, season: params.season, episode: params.episode, type: params.type, episodeName: params.episodeName, year: params.year, releaseDate: params.releaseDate, airDate: params.airDate };
  return a;
}

// TMDB 详情页播放：4 个源按片名并行匹配，汇总全部线路；单个源失败不影响其他源。
async function loadResource(params) {
  FAN_DEADLINE = Date.now() + 6000;
  var name = String(params.seriesName || params.title || "").trim();
  if (!name) return [];
  var parts = await Promise.all(ORDER.map(function (slug) {
    return safeAsync(function () { return IMPLS[slug].loadResource(tmdbArgs(slug, params)); });
  }));
  var out = [];
  parts.forEach(function (p) { out = out.concat(p || []); });
  return out;
}
