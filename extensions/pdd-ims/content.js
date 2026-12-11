(() => {
if (globalThis.__imsOrderSyncContentInstalled) return;
globalThis.__imsOrderSyncContentInstalled = true;

const IMS_ORIGINS = new Set(['https://whblf.work', 'http://127.0.0.1:5173']);
let lastSessionToken = null;

function syncImsSession() {
  if (!IMS_ORIGINS.has(location.origin)) return;
  const session = (() => {
    try { return JSON.parse(localStorage.getItem('fish-cms-session') || 'null'); }
    catch { return null; }
  })();
  const token = session?.token || '';
  if (token === lastSessionToken) return;
  lastSessionToken = token;
  chrome.runtime.sendMessage({ type: 'IMS_UPDATE_SESSION', token });
}

if (IMS_ORIGINS.has(location.origin)) {
  syncImsSession();
  window.setInterval(syncImsSession, 3000);
}

function selectedRows() {
  return [...document.querySelectorAll('tr[data-testid="beast-core-table-body-tr"]')].filter((row) => {
    const check = row.querySelector('label[data-testid="beast-core-checkbox"]');
    return check?.getAttribute('data-checked') === 'true' || Boolean(row.querySelector('input[type="checkbox"]:checked'));
  });
}

function extractPinduoduoOrders() {
  const output = [];
  for (const row of selectedRows()) {
    const cells = [...row.querySelectorAll(':scope > td')];
    const shopText = cells[5]?.innerText || '';
    const orderId = cells[8]?.querySelector('.order-sn')?.innerText?.trim() || '';
    const shopName = shopText.split('\n').map((value) => value.trim()).find(Boolean) || '';
    const shopIncome = (shopText.match(/实收\s*[:：]\s*[¥￥]?\s*([\d,.]+)/) || [])[1]?.replace(/,/g, '') || '';
    const itemBlocks = [...(cells[6]?.querySelectorAll('.sc-gipzik') || [])];
    const parsed = itemBlocks.map((block) => {
      const textParts = [...block.querySelectorAll('.content-wrapper > span')]
        .map((span) => span.innerText.trim())
        .filter((value) => value && !/^x\s*\d+$/i.test(value));
      const qtyText = [...block.querySelectorAll('.content-wrapper > span')]
        .map((span) => span.innerText.trim())
        .find((value) => /^x\s*\d+$/i.test(value));
      const productText = textParts.join(' ').replace(/\s+/g, ' ').trim();
      const quantity = Number((qtyText?.match(/\d+/) || [])[0] || 0);
      return { productText, quantity };
    }).filter((item) => item.productText && item.quantity > 0);
    if (!orderId || !parsed.length) continue;
    parsed.forEach((item, index) => output.push({
      orderId, shopName, shopIncome: index === 0 ? shopIncome : '',
      productText: item.productText, quantity: item.quantity,
    }));
  }
  return output;
}

function isSelected(row) {
  return Boolean(row.querySelector('input[type="checkbox"]:checked'))
    || row.querySelector('input[type="checkbox"]')?.getAttribute('aria-checked') === 'true'
    || Boolean(row.querySelector('.aurora-checkbox-wrapper-checked, .aurora-checkbox-checked'));
}

function getDouyinShopName() {
  const shopNameNode = document.querySelector('[class*="nav-menu_extra"] [class*="headerShopName"] [class*="userName__"]');
  return (shopNameNode?.getAttribute('title') || shopNameNode?.innerText || '').replace(/\s+/g, ' ').trim();
}

function captureVisibleDouyinOrders(output, shopName, selectedOrderIds) {
  const headerRows = [...document.querySelectorAll('tr[data-row-key]')]
    .filter((row) => row.className.includes('pair-header-row') && isSelected(row));
  if (!headerRows.length) {
    const selectedOrderRows = [...document.querySelectorAll('tr[data-row-key]')]
      .filter((row) => row.className.includes('aurora-table-row-level-0') && isSelected(row));
    for (const row of selectedOrderRows) {
      const cells = [...row.querySelectorAll(':scope > td')];
      const orderId = (cells[2]?.innerText || '').match(/\b\d{16,}\b/)?.[0]
        || row.getAttribute('data-row-key')
        || '';
      if (orderId) selectedOrderIds.add(orderId);
      const incomeCell = cells[8]?.innerText || '';
      const shopIncome = (incomeCell.match(/[¥￥]\s*([\d,]+(?:\.\d{1,2})?)/) || [])[1]?.replace(/,/g, '') || '';
      const cards = [...(cells[5]?.querySelectorAll('div[class*="productItem"], div[class*="productCard"]') || [])];
      const items = cards.map((card) => {
        const title = card.querySelector('div[class*="name__"]')?.innerText?.replace(/\s+/g, ' ').trim() || '';
        const property = card.querySelector('div[class*="desc__"]')?.innerText?.replace(/\s+/g, ' ').trim() || '';
        const productText = `${title} ${property}`.trim();
        if (title.includes('配节') || Array.from(title).length < 20) return null;
        const quantityBadge = card.querySelector('div[class*="backgroundOne"]');
        const quantityText = quantityBadge?.innerText?.trim() || '';
        const quantity = Number(quantityText.match(/^x\s*(\d+)$/i)?.[1] || 0);
        return quantity > 0 ? { productText, quantity } : null;
      }).filter(Boolean);
      if (!orderId || !items.length) continue;
      items.forEach((item, index) => addDouyinOrder(output, {
        orderId, shopName, shopIncome: index === 0 ? shopIncome : '',
        productText: item.productText, quantity: item.quantity, itemIndex: index,
      }));
    }
    return;
  }
  const headerCells = [...document.querySelectorAll('thead th')];
  const incomeColumn = headerCells.findIndex((cell) => cell.innerText.includes('商家收入金额'));
  for (const headerRow of headerRows) {
    const orderIdText = headerRow.querySelector('[class*="content__"]')?.innerText
      || headerRow.innerText;
    const orderId = orderIdText.match(/订单编号\s*([0-9]+)/)?.[1]
      || headerRow.querySelector('a[href*="order/detail?id="]')?.getAttribute('href')?.match(/[?&]id=([^&]+)/)?.[1]
      || headerRow.getAttribute('data-row-key')
      || '';
    if (orderId) selectedOrderIds.add(decodeURIComponent(orderId));
    const itemRows = [];
    for (let row = headerRow.nextElementSibling; row?.className.includes('aurora-table-row-level-1'); row = row.nextElementSibling) {
      itemRows.push(row);
    }
    const items = itemRows.flatMap((row) => {
      const cells = [...row.querySelectorAll(':scope > td')];
      const cards = [...row.querySelectorAll('div[class*="productItem"], div[class*="productCard"]')];
      return cards.map((card) => {
      const title = card.querySelector('div[class*="name__"]')?.innerText?.replace(/\s+/g, ' ').trim() || '';
      const property = card.querySelector('div[class*="desc__"]')?.innerText?.replace(/\s+/g, ' ').trim() || '';
      const productText = `${title} ${property}`.trim();
      if (title.includes('配节') || Array.from(title).length < 20) return null;
      const quantityBadge = card.querySelector('div[class*="backgroundOne"]');
      const quantityText = quantityBadge?.innerText?.trim() || '';
      const quantity = Number(quantityText.match(/^x\s*(\d+)$/i)?.[1] || 0);
      const incomeCell = cells[incomeColumn >= 0 ? incomeColumn : 5]?.innerText || '';
      const shopIncome = (incomeCell.match(/[¥￥]\s*([\d,]+(?:\.\d{1,2})?)/) || [])[1]?.replace(/,/g, '') || '';
      return { productText, quantity, shopIncome };
    }).filter((item) => item && item.quantity > 0);
    });
    if (!orderId || !items.length) continue;
    items.forEach((item, index) => addDouyinOrder(output, {
      orderId: decodeURIComponent(orderId), shopName, shopIncome: index === 0 ? item.shopIncome : '',
      productText: item.productText, quantity: item.quantity, itemIndex: index,
    }));
  }
}

function addDouyinOrder(output, order) {
  const key = `${order.orderId}|${order.itemIndex}|${order.productText}`;
  const current = output.get(key);
  if (!current || (!current.shopIncome && order.shopIncome)) output.set(key, order);
}

function douyinScrollTargets() {
  const row = document.querySelector('tr[data-row-key]');
  if (!row) return [];
  const candidates = new Set([document.scrollingElement]);
  for (let node = row.parentElement; node; node = node.parentElement) {
    if (node.scrollHeight > node.clientHeight + 32) candidates.add(node);
  }
  const depth = (node) => {
    let value = 0;
    for (let current = node; current; current = current.parentElement) value++;
    return value;
  };
  return [...candidates].filter((node) => node && node.scrollHeight > node.clientHeight + 32)
    .sort((a, b) => depth(b) - depth(a));
}

async function extractDouyinOrders() {
  const collected = new Map();
  const selectedOrderIds = new Set();
  const shopName = getDouyinShopName();
  const targets = douyinScrollTargets();
  const originalPositions = targets.map((target) => target.scrollTop);
  const waitForRender = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 100)));
  try {
    captureVisibleDouyinOrders(collected, shopName, selectedOrderIds);
    for (const target of targets) {
      const maxScroll = Math.max(0, target.scrollHeight - target.clientHeight);
      const step = Math.max(240, Math.floor(target.clientHeight * 0.75));
      for (let position = 0; position <= maxScroll; position += step) {
        target.scrollTop = position;
        await waitForRender();
        captureVisibleDouyinOrders(collected, shopName, selectedOrderIds);
      }
      target.scrollTop = maxScroll;
      await waitForRender();
      captureVisibleDouyinOrders(collected, shopName, selectedOrderIds);
    }
  } finally {
    targets.forEach((target, index) => { target.scrollTop = originalPositions[index]; });
    await waitForRender();
  }
  const summaryText = document.body?.innerText || '';
  const expectedSelectedOrderCount = Number(
    summaryText.match(/已选\s*\d+\s*条\s*[，,]\s*共选\s*(\d+)\s*个订单/)?.[1] || 0,
  ) || null;
  return {
    orders: [...collected.values()].map(({ itemIndex: _itemIndex, ...order }) => order),
    selectedOrderCount: selectedOrderIds.size,
    expectedSelectedOrderCount,
  };
}

function clickOrderCheckbox(row) {
  if (!isSelected(row)) return false;
  const checkbox = row.querySelector('input[type="checkbox"]');
  const control = checkbox || row.querySelector('.aurora-checkbox-wrapper-checked, .aurora-checkbox-checked');
  if (!control) return false;
  control.click();
  return true;
}

function deselectPinduoduoOrders(orderIds) {
  let deselected = 0;
  for (const row of document.querySelectorAll('tr[data-testid="beast-core-table-body-tr"]')) {
    const cells = [...row.querySelectorAll(':scope > td')];
    const orderId = cells[8]?.querySelector('.order-sn')?.innerText?.trim() || '';
    if (!orderIds.has(orderId)) continue;
    const label = row.querySelector('label[data-testid="beast-core-checkbox"]');
    if (label?.getAttribute('data-checked') === 'true') {
      label.click();
      deselected++;
    } else if (row.querySelector('input[type="checkbox"]:checked')) {
      row.querySelector('input[type="checkbox"]:checked').click();
      deselected++;
    }
  }
  return deselected;
}

function douyinOrderId(row) {
  if (row.className.includes('pair-header-row')) {
    const text = row.querySelector('[class*="content__"]')?.innerText || row.innerText;
    return text.match(/订单编号\s*([0-9]+)/)?.[1]
      || row.querySelector('a[href*="order/detail?id="]')?.getAttribute('href')?.match(/[?&]id=([^&]+)/)?.[1]
      || row.getAttribute('data-row-key')
      || '';
  }
  const cells = [...row.querySelectorAll(':scope > td')];
  return (cells[2]?.innerText || '').match(/\b\d{16,}\b/)?.[0]
    || row.getAttribute('data-row-key')
    || '';
}

async function deselectDouyinOrders(orderIds) {
  const targets = douyinScrollTargets();
  const originalPositions = targets.map((target) => target.scrollTop);
  const visited = new Set();
  let deselected = 0;
  const waitForRender = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 100)));
  const scan = () => {
    for (const row of document.querySelectorAll('tr[data-row-key]')) {
      if (!isSelected(row)) continue;
      const orderId = douyinOrderId(row);
      if (!orderIds.has(orderId) || visited.has(orderId)) continue;
      if (clickOrderCheckbox(row)) {
        visited.add(orderId);
        deselected++;
      }
    }
  };
  try {
    scan();
    for (const target of targets) {
      const maxScroll = Math.max(0, target.scrollHeight - target.clientHeight);
      const step = Math.max(240, Math.floor(target.clientHeight * 0.75));
      for (let position = 0; position <= maxScroll; position += step) {
        target.scrollTop = position;
        await waitForRender();
        scan();
      }
      target.scrollTop = maxScroll;
      await waitForRender();
      scan();
    }
  } finally {
    targets.forEach((target, index) => { target.scrollTop = originalPositions[index]; });
  }
  return deselected;
}

chrome.runtime.onMessage.addListener((message, _sender, respond) => {
  if (message?.type === 'IMS_SELECTED_ORDERS') {
    if (message.platform === 'douyin') {
      extractDouyinOrders().then((result) => respond(result)).catch((error) => {
        respond({ orders: [], selectedOrderCount: 0, error: error.message || '读取抖音订单失败' });
      });
      return true;
    }
    respond({ orders: extractPinduoduoOrders() });
    return;
  }
  if (message?.type === 'IMS_DESELECT_ORDERS') {
    const orderIds = new Set((message.orderIds || []).map((id) => String(id)));
    if (message.platform === 'douyin') {
      deselectDouyinOrders(orderIds).then((count) => respond({ ok: true, count })).catch((error) => {
        respond({ ok: false, error: error.message || '取消抖音订单勾选失败' });
      });
      return true;
    }
    respond({ ok: true, count: deselectPinduoduoOrders(orderIds) });
    return;
  }
});
})();
