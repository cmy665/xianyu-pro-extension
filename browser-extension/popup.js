const statusEl = document.getElementById('status');
const apiBaseEl = document.getElementById('apiBase');
const pushTokenEl = document.getElementById('pushToken');
const accountSelectEl = document.getElementById('accountSelect');
const autoStartEl = document.getElementById('autoStart');
const autoMonitorEl = document.getElementById('autoMonitor');

function setStatus(msg) {
  statusEl.textContent = msg;
}

async function loadAccounts() {
  chrome.runtime.sendMessage({ type: 'GET_ACCOUNTS' }, (res) => {
    if (res?.ok && Array.isArray(res.items)) {
      accountSelectEl.innerHTML = '<option value="0">自动按 UNB 匹配或写入首号</option>';
      for (const a of res.items) {
        const opt = document.createElement('option');
        opt.value = String(a.id);
        opt.textContent = `#${a.id} ${a.name} (${a.cookie_status})`;
        accountSelectEl.appendChild(opt);
      }
      setStatus(`✅ 已连接工作台，检测到 ${res.items.length} 个闲鱼矩阵账号`);
    } else {
      setStatus(`⚠️ 尚未连接到工作台：${res?.error || '请检查地址和令牌'}`);
    }
  });
}

chrome.storage.sync.get(
  { apiBase: 'https://fish.customvoices.net', pushToken: '', autoMonitor: false, lastSummary: '' },
  (cfg) => {
    apiBaseEl.value = cfg.apiBase;
    pushTokenEl.value = cfg.pushToken;
    autoMonitorEl.checked = Boolean(cfg.autoMonitor);
    if (cfg.lastSummary) setStatus(cfg.lastSummary);
    loadAccounts();
  }
);

document.getElementById('saveBtn').onclick = () => {
  chrome.storage.sync.set(
    { apiBase: apiBaseEl.value.trim(), pushToken: pushTokenEl.value.trim(), autoMonitor: autoMonitorEl.checked },
    () => {
      chrome.runtime.sendMessage({ type: 'UPDATE_ALARM', autoMonitor: autoMonitorEl.checked, intervalMinutes: 60 });
      loadAccounts();
    }
  );
};

autoMonitorEl.onchange = () => {
  chrome.storage.sync.set({ autoMonitor: autoMonitorEl.checked }, () => {
    chrome.runtime.sendMessage({ type: 'UPDATE_ALARM', autoMonitor: autoMonitorEl.checked, intervalMinutes: 60 });
    setStatus(autoMonitorEl.checked ? '✅ 已开启每小时本机 IP 自动雷达采集' : '已关闭后台定时采集');
  });
};

document.getElementById('syncCookieBtn').onclick = () => {
  setStatus('正在提取 goofish.com 完整 Cookie（含 HttpOnly）并推送...');
  chrome.runtime.sendMessage(
    { type: 'SYNC_COOKIE', account_id: Number(accountSelectEl.value || 0), auto_start: autoStartEl.checked },
    (res) => {
      if (res?.ok) {
        setStatus(
          `✅ 同步成功！账号 #${res.account_id}\nUNB: ${res.health?.unb || '无'} | x5sec: ${res.health?.hasX5sec ? '有' : '无'}\n${res.runnerMsg || res.health?.summary || ''}`
        );
        loadAccounts();
      } else {
        setStatus(`❌ 同步失败：${res?.error || '未知错误'}`);
      }
    }
  );
};

document.getElementById('runRadarBtn').onclick = () => {
  setStatus('正在静默采集竞品想要/浏览快照，请稍候...');
  chrome.runtime.sendMessage({ type: 'RUN_RADAR_NOW' }, (res) => {
    setStatus(res?.ok ? `✅ 采回 ${res.saved}/${res.total} 个竞品并推送至工作台！` : `❌ 采集失败：${res?.error || ''}`);
  });
};
