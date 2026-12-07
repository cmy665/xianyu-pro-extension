(function () {
  const CARD_ID = 'xianyu-studio-float-card';

  function extractItemId(url) {
    const m = url.match(/[?&](?:id|itemId|item_id)=(\d{8,20})\b/) || url.match(/\/item\/(\d{8,20})\b/);
    return m ? m[1] : null;
  }

  function parseCnNum(str) {
    if (!str) return 0;
    const s = String(str).replace(/,/g, '');
    const w = s.match(/(\d+(?:\.\d+)?)\s*[万wW]/);
    if (w) return Math.round(parseFloat(w[1]) * 10000);
    const n = s.match(/(\d+)/);
    return n ? parseInt(n[1], 10) : 0;
  }

  function scrapeCurrentItem(itemId) {
    const body = document.body?.innerText || '';
    const title =
      document.querySelector('h1, [class*="title"], [class*="desc"]')?.textContent?.trim() ||
      document.title.replace(/\s*[-–|].*闲鱼.*/i, '').trim() ||
      `闲鱼商品 ${itemId}`;
    const priceMatch = body.match(/¥\s*(\d+(?:\.\d+)?)/);
    const wantMatch = body.match(/(\d+(?:\.\d+)?[万wW]?)\s*人?想要/);
    const browseMatch = body.match(/(\d+(?:\.\d+)?[万wW]?)\s*(?:次)?浏览/);
    const cover =
      document.querySelector('meta[property="og:image"]')?.getAttribute('content') ||
      document.querySelector('img[src*="alicdn"]')?.getAttribute('src') ||
      '';
    const price = priceMatch ? parseFloat(priceMatch[1]) : 0;
    const want = wantMatch ? parseCnNum(wantMatch[1]) : 0;
    const browse = browseMatch ? parseCnNum(browseMatch[1]) : 0;
    const rate = browse > 0 ? ((want / browse) * 100).toFixed(1) : '0.0';
    return { item_id: itemId, title: title.slice(0, 100), price, want_count: want, browse_count: browse, rate, cover, url: location.href };
  }

  function renderCard() {
    const itemId = extractItemId(location.href);
    const existing = document.getElementById(CARD_ID);
    if (!itemId) {
      if (existing) existing.remove();
      return;
    }
    if (existing && existing.dataset.itemId === itemId) return;
    if (existing) existing.remove();

    setTimeout(() => {
      const data = scrapeCurrentItem(itemId);
      const card = document.createElement('div');
      card.id = CARD_ID;
      card.dataset.itemId = itemId;
      card.innerHTML = `
        <div class="xy-head">
          <span>🐟 闲鱼增强工作台</span>
          <button id="xy-close" title="关闭">×</button>
        </div>
        <div class="xy-title">${data.title}</div>
        <div class="xy-grid">
          <div><small>售价</small><b>¥${data.price}</b></div>
          <div><small>想要</small><b>${data.want_count}</b></div>
          <div><small>浏览</small><b>${data.browse_count}</b></div>
          <div><small>转化</small><b>${data.rate}%</b></div>
        </div>
        <div class="xy-actions">
          <button id="xy-add-sel" class="xy-btn-amber">加入选品库</button>
          <button id="xy-add-radar" class="xy-btn-dark">加入竞品雷达</button>
        </div>
        <div id="xy-msg" class="xy-msg">ID: ${data.item_id}</div>
      `;
      document.body.appendChild(card);

      card.querySelector('#xy-close').onclick = () => card.remove();
      const setMsg = (t) => (card.querySelector('#xy-msg').textContent = t);

      card.querySelector('#xy-add-sel').onclick = () => {
        setMsg('正在推入选品库...');
        chrome.runtime.sendMessage({ type: 'PUSH_SELECTION', payload: data }, (res) => {
          setMsg(res?.ok ? `✅ 已入选品库 (AI评分 ${res.ai_score ?? '--'})` : `❌ ${res?.error || '失败'}`);
        });
      };

      card.querySelector('#xy-add-radar').onclick = () => {
        setMsg('正在加入雷达监控...');
        chrome.runtime.sendMessage({ type: 'PUSH_RADAR', payload: data }, (res) => {
          setMsg(res?.ok ? '✅ 已加入小时级想要监控雷达！' : `❌ ${res?.error || '失败'}`);
        });
      };
    }, 1500);
  }

  let lastUrl = location.href;
  renderCard();
  setInterval(() => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      renderCard();
    }
  }, 1200);
})();
