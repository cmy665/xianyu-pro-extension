/**
 * 闲鱼增强工作台 · 网页端安装状态检测与一键配置桥接脚本
 * 注入到 xy.mcloudsn.cn / localhost / workers.dev 页面：
 * 1. 自动写入 DOM 标记 data-xianyu-pro-ext，让网页秒级感知扩展已安装
 * 2. 响应页面 XIANYU_PRO_EXT_PING 查询当前版本与配置状态
 * 3. 响应页面 XIANYU_PRO_EXT_CONFIG 一键写入服务器地址与个人专属 Sync Token
 */
(() => {
  const EXT_VERSION = chrome.runtime.getManifest?.().version || '1.1.0';
  document.documentElement.setAttribute('data-xianyu-pro-ext', EXT_VERSION);

  function replyStatus() {
    chrome.storage.sync.get({ apiBase: '', pushToken: '' }, (cfg) => {
      window.postMessage(
        {
          type: 'XIANYU_PRO_EXT_PONG',
          version: EXT_VERSION,
          apiBase: String(cfg.apiBase || ''),
          hasToken: Boolean(cfg.pushToken && String(cfg.pushToken).trim()),
          tokenPrefix: cfg.pushToken ? String(cfg.pushToken).slice(0, 10) : '',
        },
        '*'
      );
    });
  }

  // Broadcast immediately on load
  replyStatus();

  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data || typeof event.data !== 'object') return;
    if (event.data.type === 'XIANYU_PRO_EXT_PING') {
      replyStatus();
    } else if (event.data.type === 'XIANYU_PRO_EXT_CONFIG') {
      const apiBase = String(event.data.apiBase || '').trim().replace(/\/+$/, '');
      const pushToken = String(event.data.pushToken || '').trim();
      if (!apiBase || !pushToken) return;
      chrome.storage.sync.set({ apiBase, pushToken }, () => {
        window.postMessage(
          {
            type: 'XIANYU_PRO_EXT_CONFIG_OK',
            version: EXT_VERSION,
            apiBase,
            hasToken: true,
            tokenPrefix: pushToken.slice(0, 10),
          },
          '*'
        );
      });
    }
  });
})();
