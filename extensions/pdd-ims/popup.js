const apiBase = document.querySelector('#apiBase');
const statusText = document.querySelector('#statusText');
const copyImageButton = document.querySelector('#copyImage');
const failurePanel = document.querySelector('#failurePanel');
const failureList = document.querySelector('#failureList');
let currentFailureOrderIds = [];
let successfulResults = [];
chrome.storage.local.get(['apiBase']).then((config) => {
  if (config.apiBase) apiBase.value = config.apiBase;
  chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
    const host = (() => { try { return new URL(tab?.url || '').hostname; } catch { return ''; } })();
    const platform = host.endsWith('jinritemai.com')
      ? 'douyin'
      : host.endsWith('pinduoduo.com') || host.endsWith('yangkeduo.com')
        ? 'pinduoduo'
        : '';
    if (platform) document.querySelector('#platform').value = platform;
  });
  updateAuthStatus();
});
function saveApiBase() {
  const value = apiBase.value.trim();
  let base;
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error();
    base = url.origin;
  } catch {
    throw new Error('请输入有效的 IMS 地址，例如 http://127.0.0.1:5173/');
  }
  apiBase.value = base;
  return chrome.storage.local.set({ apiBase: base }).then(() => base);
}
let saveTimer;
apiBase.addEventListener('input', () => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => saveApiBase().catch(() => {}), 250);
});
apiBase.addEventListener('change', () => saveApiBase().catch((error) => { statusText.textContent = error.message; }));
apiBase.addEventListener('blur', () => saveApiBase().catch((error) => { statusText.textContent = error.message; }));
function updateAuthStatus() {
  chrome.runtime.sendMessage({ type: 'IMS_AUTH_STATUS' }, (result) => {
    const connected = Boolean(result?.connected);
    document.querySelector('#auth').textContent = connected ? 'IMS 已连接' : '尚未检测到 IMS 登录，请先登录';
    const loginButton = document.querySelector('#login');
    loginButton.textContent = connected ? '已登录，重新登录' : '打开 IMS 登录';
    loginButton.classList.toggle('login-connected', connected);
    document.querySelector('#syncControls').hidden = !connected;
  });
}
document.querySelector('#login').addEventListener('click', async () => {
  try {
    const base = await saveApiBase();
    chrome.tabs.create({ url: `${base}/` });
  } catch (error) {
    statusText.textContent = error.message;
  }
});
document.querySelector('#clearFailures').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  if (button.disabled || !currentFailureOrderIds.length) return;
  button.disabled = true;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const platform = document.querySelector('#platform').value;
    let result;
    try {
      result = await chrome.tabs.sendMessage(tab.id, {
        type: 'IMS_DESELECT_ORDERS', platform, orderIds: currentFailureOrderIds,
      });
    } catch {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
      result = await chrome.tabs.sendMessage(tab.id, {
        type: 'IMS_DESELECT_ORDERS', platform, orderIds: currentFailureOrderIds,
      });
    }
    if (!result?.ok) throw new Error(result?.error || '取消异常订单勾选失败');
    statusText.textContent = `已取消 ${result.count} 个异常订单的勾选。`;
  } catch (error) {
    statusText.textContent = error.message || '取消异常订单勾选失败';
  } finally {
    button.disabled = false;
  }
});
async function copyOrderId(orderId, button) {
  try {
    await navigator.clipboard.writeText(orderId);
  } catch {
    const temporaryInput = document.createElement('textarea');
    temporaryInput.value = orderId;
    temporaryInput.style.position = 'fixed';
    temporaryInput.style.opacity = '0';
    document.body.append(temporaryInput);
    temporaryInput.select();
    document.execCommand('copy');
    temporaryInput.remove();
  }
  button.textContent = '已复制';
  setTimeout(() => { button.textContent = '复制'; }, 1200);
}
function makeSyncTableImage(results) {
  const rows = results.flatMap((brand) => (brand.products || []).flatMap((product) => (product.skus || []).map((sku) => ({
    brand: brand.brandName, product: product.productName, sku: sku.skuName, quantity: sku.quantity,
  }))));
  const widths = [100, 150, 80, 80];
  const rowHeight = 30;
  const canvas = document.createElement('canvas');
  canvas.width = widths.reduce((sum, width) => sum + width, 0);
  canvas.height = rowHeight * (rows.length + 1);
  const context = canvas.getContext('2d');
  context.font = '14px Arial, sans-serif';
  const headers = ['品牌名', '商品名', 'sku', '数量'];
  let x = 0;
  headers.forEach((header, index) => {
    context.fillStyle = '#ff8800'; context.fillRect(x, 0, widths[index], rowHeight);
    context.strokeStyle = '#d1d5db'; context.strokeRect(x, 0, widths[index], rowHeight);
    context.fillStyle = '#fff'; context.textAlign = 'center'; context.textBaseline = 'middle'; context.fillText(header, x + widths[index] / 2, rowHeight / 2);
    x += widths[index];
  });
  rows.forEach((row, index) => {
    const y = (index + 1) * rowHeight;
    let left = 0;
    [row.brand, row.product, row.sku, String(row.quantity)].forEach((value, col) => {
      context.fillStyle = col < 2 && index % 2 ? '#f7f8fa' : '#fff'; context.fillRect(left, y, widths[col], rowHeight);
      context.strokeStyle = '#d1d5db'; context.strokeRect(left, y, widths[col], rowHeight);
      context.fillStyle = '#263238'; context.textAlign = col < 2 ? 'center' : 'right';
      context.fillText(String(value ?? ''), col < 2 ? left + widths[col] / 2 : left + widths[col] - 8, y + rowHeight / 2, widths[col] - 12);
      left += widths[col];
    });
  });
  const drawMergedColumn = (column, keyOf) => {
    let start = 0;
    while (start < rows.length) {
      let end = start + 1;
      while (end < rows.length && keyOf(rows[end]) === keyOf(rows[start])) end++;
      const x = widths.slice(0, column).reduce((sum, width) => sum + width, 0);
      const y = (start + 1) * rowHeight;
      const height = (end - start) * rowHeight;
      context.fillStyle = '#f7f8fa'; context.fillRect(x, y, widths[column], height);
      context.strokeStyle = '#d1d5db'; context.strokeRect(x, y, widths[column], height);
      context.fillStyle = '#263238'; context.textAlign = 'center'; context.textBaseline = 'middle';
      context.fillText(String(rows[start][column === 0 ? 'brand' : 'product'] ?? ''), x + widths[column] / 2, y + height / 2, widths[column] - 12);
      start = end;
    }
  };
  drawMergedColumn(0, (row) => row.brand);
  drawMergedColumn(1, (row) => `${row.brand}\u0000${row.product}`);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}
copyImageButton.addEventListener('click', async () => {
  try {
    const blob = await makeSyncTableImage(successfulResults);
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    statusText.textContent = '明细图片已复制。';
  } catch (error) { statusText.textContent = `复制图片失败：${error.message || '请重试'}`; }
});
document.querySelector('#sync').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  if (button.disabled) return;
  button.disabled = true;
  try {
    statusText.textContent = '';
    copyImageButton.hidden = true;
    successfulResults = [];
    failurePanel.hidden = true;
    failureList.replaceChildren();
    currentFailureOrderIds = [];
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    let result;
    const platform = document.querySelector('#platform').value;
    try {
      try {
        result = await chrome.tabs.sendMessage(tab.id, { type: 'IMS_SELECTED_ORDERS', platform });
      } catch {
        await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
        result = await chrome.tabs.sendMessage(tab.id, { type: 'IMS_SELECTED_ORDERS', platform });
      }
    } catch {
      statusText.textContent = platform === 'douyin' ? '无法读取抖音页面，请刷新打单页后重试。' : '无法读取拼多多页面，请刷新打单页后重试。';
      return;
    }
    if (result?.error) { statusText.textContent = result.error; return; }
    const orders = result?.orders || [];
    if (platform === 'douyin') {
      const selectedOrderCount = Number(result?.selectedOrderCount || 0);
      const expectedSelectedOrderCount = Number(result?.expectedSelectedOrderCount || 0);
      if (expectedSelectedOrderCount && selectedOrderCount < expectedSelectedOrderCount) {
        statusText.textContent = `页面显示已勾选 ${expectedSelectedOrderCount} 个订单，但只识别到 ${selectedOrderCount} 个。为避免漏单，本次未同步；请稍等页面加载完成后重试。`;
        return;
      }
      if (!selectedOrderCount) { statusText.textContent = '没有识别到已勾选的订单，请确认勾选状态后重试。'; return; }
      if (!orders.length) { statusText.textContent = `已识别 ${selectedOrderCount} 个勾选订单，但没有提取到符合规则的鱼竿商品，本次未同步。`; return; }
      const excludedCount = Math.max(0, selectedOrderCount - new Set(orders.map((order) => order.orderId)).size);
      const confirmText = excludedCount
        ? `已勾选 ${selectedOrderCount} 个订单，提取到 ${orders.length} 条有效鱼竿商品记录；${excludedCount} 个订单没有符合规则的商品（可能是赠品或配节），这些订单不会出库。确认同步？`
        : `已勾选 ${selectedOrderCount} 个订单，提取到 ${orders.length} 条有效鱼竿商品记录，确认同步？`;
      if (!confirm(confirmText)) return;
    } else {
      if (!orders.length) { statusText.textContent = '没有读取到已勾选的有效订单。'; return; }
      if (!confirm(`将同步 ${orders.length} 条商品出库记录，确认继续？`)) return;
    }
    await saveApiBase();
    statusText.textContent = '正在同步…';
    await new Promise((resolve) => {
      chrome.runtime.sendMessage({ type: 'IMS_SYNC', payload: { platform, orders } }, (response) => {
        if (response?.ok) {
          successfulResults = Array.isArray(response.data?.summary) ? response.data.summary : [];
          const skuCount = successfulResults.reduce((count, brand) => count + (brand.products || []).reduce((productCount, product) => productCount + (product.skus || []).length, 0), 0);
          statusText.textContent = skuCount
            ? `同步成功：${skuCount} 种 SKU。`
            : '同步成功，但服务端未返回 IMS 商品汇总；请更新后端后重新同步以生成明细图片。';
          copyImageButton.hidden = successfulResults.length === 0;
          resolve();
          return;
        }
        if (response?.failures?.length) {
          statusText.textContent = '存在未匹配或库存不足订单，本次未扣减库存。';
          currentFailureOrderIds = [...new Set(response.failures.map(({ orderId }) => String(orderId || '')).filter(Boolean))];
          for (const failure of response.failures) {
            const row = document.createElement('div');
            row.className = 'failure-row';
            const orderId = String(failure.orderId || '-');
            const order = document.createElement('span');
            order.className = 'failure-order';
            order.textContent = orderId;
            const copy = document.createElement('button');
            copy.className = 'copy-order';
            copy.type = 'button';
            copy.textContent = '复制';
            copy.setAttribute('aria-label', `复制订单号 ${orderId}`);
            copy.addEventListener('click', () => copyOrderId(orderId, copy));
            const reason = document.createElement('span');
            reason.className = 'failure-reason';
            reason.textContent = failure.reason || '未匹配或库存不足';
            row.append(order, copy, reason);
            failureList.append(row);
          }
          failurePanel.hidden = false;
          resolve();
          return;
        }
        statusText.textContent = response?.error || '同步失败';
        if (!response?.ok && /登录已过期|请先.*登录/.test(response?.error || '')) updateAuthStatus();
        resolve();
      });
    });
  } catch (error) {
    statusText.textContent = error.message || '同步失败';
  } finally {
    button.disabled = false;
  }
});
