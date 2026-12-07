/**
 * 闲鱼增强工作台 Chrome MV3 Bridge Service Worker
 * 1. One-click full HttpOnly cookie capture (unb, cookie2, _m_h5_tk, x5sec) via chrome.cookies API
 * 2. One-click item push to Selection Library or Competitor Radar
 * 3. Domestic-IP hourly background radar collection pushing snapshots to Local or Cloudflare D1
 */

const ALARM_NAME = 'xianyu_studio_hourly_radar';
const DEFAULT_CFG = {
  apiBase: 'https://fish.customvoices.net',
  pushToken: '',
  autoMonitor: false,
  intervalMinutes: 60,
  lastSummary: '',
};

async function getConfig() {
  return await chrome.storage.sync.get(DEFAULT_CFG);
}

async function captureFullGoofishCookieString() {
  const [goofishCookies, h5Cookies] = await Promise.all([
    chrome.cookies.getAll({ domain: 'goofish.com' }),
    chrome.cookies.getAll({ url: 'https://h5api.m.goofish.com/' }),
  ]);
  const map = new Map();
  for (const c of [...goofishCookies, ...h5Cookies]) {
    if (c && c.name) map.set(c.name, c.value);
  }
  return Array.from(map.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

async function apiRequest(path, opts = {}) {
  const cfg = await getConfig();
  const base = String(cfg.apiBase || DEFAULT_CFG.apiBase).replace(/\/+$/, '');
  const res = await fetch(`${base}${path}`, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      'X-Push-Token': cfg.pushToken || '',
      ...(opts.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

async function collectSingleItemViaSilentTab(itemId) {
  const url = `https://www.goofish.com/item?id=${encodeURIComponent(itemId)}`;
  const tab = await chrome.tabs.create({ url, active: false });
  try {
    await new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        chrome.tabs.onUpdated.removeListener(onUpd);
        clearTimeout(timer);
        resolve();
      };
      const onUpd = (id, info) => {
        if (id === tab.id && info.status === 'complete') finish();
      };
      chrome.tabs.onUpdated.addListener(onUpd);
      const timer = setTimeout(finish, 14000);
    });
    await new Promise((r) => setTimeout(r, 2200));

    const [execRes] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        const body = document.body?.innerText || '';
        const title =
          document.querySelector('h1, [class*="title"], [class*="desc"]')?.textContent?.trim() ||
          document.title.replace(/\s*[-–|].*闲鱼.*/i, '').trim();
        const priceMatch = body.match(/¥\s*(\d+(?:\.\d+)?)/);
        const wantMatch = body.match(/(\d+(?:\.\d+)?[万wW]?)\s*人?想要/);
        const browseMatch = body.match(/(\d+(?:\.\d+)?[万wW]?)\s*(?:次)?浏览/);
        const cover =
          document.querySelector('meta[property="og:image"]')?.getAttribute('content') ||
          document.querySelector('img[src*="alicdn"]')?.getAttribute('src') ||
          '';
        const isSold = /已卖出|已售出|卖出啦/.test(body);
        const isDelisted = /宝贝不存在|已下架|商品已失效/.test(body);
        return {
          title,
          price: priceMatch ? priceMatch[1] : '0',
          want_count: wantMatch ? wantMatch[1] : '0',
          browse_count: browseMatch ? browseMatch[1] : '0',
          cover,
          item_status: isDelisted ? 'delisted' : isSold ? 'sold' : 'onsale',
        };
      },
    });
    return { item_id: itemId, ...(execRes?.result || {}) };
  } finally {
    if (tab.id) chrome.tabs.remove(tab.id).catch(() => {});
  }
}

async function runExtensionRadarRound() {
  const data = await apiRequest('/api/radar/items?status=active');
  const items = (data.items || []).filter((i) => !String(i.item_id).startsWith('SAMPLE_')).slice(0, 25);
  if (items.length === 0) return { saved: 0, total: 0 };

  const collected = [];
  for (const it of items) {
    try {
      const snap = await collectSingleItemViaSilentTab(it.item_id);
      if (snap && snap.title) collected.push(snap);
    } catch {
      // skip single failure
    }
    await new Promise((r) => setTimeout(r, 1500));
  }

  if (collected.length > 0) {
    await apiRequest('/api/radar/ingest-snapshots', {
      method: 'POST',
      body: JSON.stringify({ items: collected }),
    });
  }
  const summary = `最近扩展采回 ${collected.length}/${items.length} 个商品 (${new Date().toLocaleTimeString()})`;
  await chrome.storage.sync.set({ lastSummary: summary });
  return { saved: collected.length, total: items.length };
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAME) {
    runExtensionRadarRound().catch(() => {});
  }
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    try {
      if (msg.type === 'GET_ACCOUNTS') {
        const res = await apiRequest('/api/accounts');
        sendResponse({ ok: true, items: res.items || [] });
      } else if (msg.type === 'SYNC_COOKIE') {
        const cookieStr = await captureFullGoofishCookieString();
        if (!cookieStr) throw new Error('未读取到 goofish.com Cookie，请先在浏览器打开并登录闲鱼网页版');
        const res = await apiRequest('/api/accounts/sync-cookie', {
          method: 'POST',
          body: JSON.stringify({
            account_id: msg.account_id || 0,
            cookie_str: cookieStr,
            auto_start: Boolean(msg.auto_start),
          }),
        });
        sendResponse({ ok: true, ...res });
      } else if (msg.type === 'PUSH_SELECTION') {
        const res = await apiRequest('/api/radar/selection', {
          method: 'POST',
          body: JSON.stringify({ ...msg.payload, source_platform: 'xianyu' }),
        });
        sendResponse({ ok: true, ...res });
      } else if (msg.type === 'PUSH_RADAR') {
        const res = await apiRequest('/api/radar/items/batch-add', {
          method: 'POST',
          body: JSON.stringify({ ...msg.payload, skip_collect: true }),
        });
        sendResponse({ ok: true, ...res });
      } else if (msg.type === 'RUN_RADAR_NOW') {
        const res = await runExtensionRadarRound();
        sendResponse({ ok: true, ...res });
      } else if (msg.type === 'UPDATE_ALARM') {
        await chrome.alarms.clear(ALARM_NAME);
        if (msg.autoMonitor) {
          chrome.alarms.create(ALARM_NAME, { periodInMinutes: Math.max(30, Number(msg.intervalMinutes || 60)) });
        }
        sendResponse({ ok: true });
      }
    } catch (err) {
      sendResponse({ ok: false, error: err?.message || String(err) });
    }
  })();
  return true;
});
