// 全局变量
let priceChart = null;
let macdChart = null;
let currentData = null;
let updateInterval = null;
let tradingData = null;

// DOM元素
const stockSymbolEl = document.getElementById('stockSymbol');
const lastUpdateEl = document.getElementById('lastUpdate');
const updateBtn = document.getElementById('updateBtn');
const loadingOverlay = document.getElementById('loadingOverlay');
const currentMacdEl = document.getElementById('currentMacd');
const currentSignalEl = document.getElementById('currentSignal');
const currentHistEl = document.getElementById('currentHist');
const goldenCrossListEl = document.getElementById('goldenCrossList');
const deathCrossListEl = document.getElementById('deathCrossList');

// 交易相关DOM元素
const resetTradingBtn = document.getElementById('resetTradingBtn');
const cashBalanceEl = document.getElementById('cashBalance');
const currentSharesEl = document.getElementById('currentShares');
const currentValueEl = document.getElementById('currentValue');
const totalAssetsEl = document.getElementById('totalAssets');
const totalPnlEl = document.getElementById('totalPnl');
const totalReturnEl = document.getElementById('totalReturn');
const tradeCountEl = document.getElementById('tradeCount');
const initialCapitalEl = document.getElementById('initialCapital');
const tradeHistoryListEl = document.getElementById('tradeHistoryList');

// 初始化应用
document.addEventListener('DOMContentLoaded', function() {
    initializeCharts();
    // 首次加载历史数据
    loadStockData();
    loadTradingData();
    setupEventListeners();
    // 延迟启动实时更新，让历史数据先加载完成
    setTimeout(() => {
        startAutoUpdate();
    }, 2000);
});

// 设置事件监听器
function setupEventListeners() {
    updateBtn.addEventListener('click', handleManualUpdate);
    resetTradingBtn.addEventListener('click', handleResetTrading);
    
    // 图表控制按钮
    document.querySelectorAll('.control-btn').forEach(btn => {
        btn.addEventListener('click', function() {
            if (this.dataset.range === 'today') {
                // UI 激活态
                document.querySelectorAll('.control-btn').forEach(b => b.classList.remove('active'));
                this.classList.add('active');
                // 重新拉当天数据
                loadStockData('today');
                return;
              }
        
              // 否则是切换图层（价格 / 成交量）
              document.querySelectorAll('.control-btn').forEach(b => {
                if (!b.dataset.range) b.classList.remove('active');
              });
              this.classList.add('active');
              updatePriceChart(this.dataset.chart);
            });
          });
}

// 初始化图表
function initializeCharts() {
    try {
      // 等待页面真正布局完成（下一帧），再进入观察阶段
      requestAnimationFrame(() => {
        initChartsInternal();
      });
    } catch (error) {
      console.error('图表初始化失败:', error);
    }
  }

  function initChartsInternal() {
    try {
      const priceCanvas = document.getElementById('priceChart');
      const macdCanvas  = document.getElementById('macdChart');
  
      if (!priceCanvas || !macdCanvas) {
        console.error('找不到 priceChart 或 macdChart 元素');
        return;
      }
  
      const ensureNonZero = (el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };
  
      // 创建图表的方法，只有容器非 0 尺寸时才会真正 new Chart
      const createPriceIfNeeded = () => {
        if (!priceChart && ensureNonZero(priceCanvas)) {
          const ctx = priceCanvas.getContext('2d');
          priceChart = new Chart(ctx, {
            type: 'line',
            data: {
              labels: [],
              datasets: [
                {
                  label: '收盘价',
                  data: [],
                  borderColor: '#3498db',
                  backgroundColor: 'rgba(52, 152, 219, 0.1)',
                  borderWidth: 2,
                  fill: true,
                  tension: 0.1,
                  pointRadius: 0,
                  pointHoverRadius: 0,
                  pointHitRadius: 10,  
                  spanGaps: true
                },
                {
                  label: '成交量',
                  data: [],
                  type: 'bar',
                  backgroundColor: 'rgba(231, 76, 60, 0.3)',
                  borderColor: '#e74c3c',
                  borderWidth: 1,
                  yAxisID: 'y1'
                }
              ]
            },
            options: {
              responsive: true,
              maintainAspectRatio: false,
              interaction: { mode: 'index', intersect: false },
              scales: {
                x: { display: true, title: { display: true, text: '时间' } },
                y: { type: 'linear', display: true, position: 'left', title: { display: true, text: '价格 ($)' } },
                y1:{ type: 'linear', display: true, position: 'right', title: { display: true, text: '成交量' }, grid: { drawOnChartArea: false } }
              },
              plugins: {
                legend: { display: true, position: 'top' },
                tooltip: {
                  mode: 'index', intersect: false,
                  callbacks: {
                    title: (ctx) => new Date(ctx[0].label).toLocaleString('zh-CN'),
                    label: (ctx) => (ctx.datasetIndex === 0)
                      ? `收盘价: $${Number(ctx.parsed.y).toFixed(2)}`
                      : `成交量: ${Number(ctx.parsed.y).toLocaleString()}`
                  }
                }
              }
            }
          });
        }
      };
  
      const createMacdIfNeeded = () => {
        if (!macdChart && ensureNonZero(macdCanvas)) {
          const ctx = macdCanvas.getContext('2d');
          macdChart = new Chart(ctx, {
            type: 'line',
            data: {
              labels: [],
              datasets: [
                {
                    label: 'MACD',
                    data: [],
                    borderColor: '#3498db',
                    backgroundColor: 'rgba(52, 152, 219, 0.1)',
                    borderWidth: 2,
                    fill: false,
                    pointRadius: 0,
                    pointHoverRadius: 0,
                    pointHitRadius: 10,
                    spanGaps: true
                },
                {
                    label: 'Signal',
                    data: [],
                    borderColor: '#e74c3c',
                    backgroundColor: 'rgba(231, 76, 60, 0.1)',
                    borderWidth: 2,
                    fill: false,
                    pointRadius: 0,
                    pointHoverRadius: 0,
                    pointHitRadius: 10,
                    spanGaps: true
                  },
                { label: 'Histogram',data: [], type: 'bar',
                  backgroundColor: (c) => (c?.parsed?.y ?? 0) >= 0 ? 'rgba(46, 204, 113, 0.6)' : 'rgba(231, 76, 60, 0.6)',
                  borderColor:     (c) => (c?.parsed?.y ?? 0) >= 0 ? '#2ecc71' : '#e74c3c',
                  borderWidth: 1
                }
              ]
            },
            options: {
              responsive: true,
              maintainAspectRatio: false,
              interaction: { mode: 'index', intersect: false },
              scales: {
                x: { display: true, title: { display: true, text: '时间' } },
                y: { display: true, title: { display: true, text: 'MACD值' } }
              },
              plugins: {
                legend: { display: true, position: 'top' },
                tooltip: {
                  mode: 'index', intersect: false,
                  callbacks: {
                    title: (ctx) => new Date(ctx[0].label).toLocaleString('zh-CN'),
                    label: (ctx) => `${ctx.dataset.label}: ${Number(ctx.parsed.y).toFixed(4)}`
                  }
                }
              }
            }
          });
        }
      };
  
      // 先尝试创建一次（若此时已有尺寸则直接成功）
      createPriceIfNeeded();
      createMacdIfNeeded();
  
      // 监听尺寸变化：创建/已创建就 resize
      const ro = new ResizeObserver(() => {
        createPriceIfNeeded();
        createMacdIfNeeded();
        if (priceChart) priceChart.resize();
        if (macdChart)  macdChart.resize();
      });
  
      ro.observe(priceCanvas.parentElement || priceCanvas);
      ro.observe(macdCanvas.parentElement  || macdCanvas);
  
      console.log('图表初始化完成（可见后）');
    } catch (error) {
      console.error('图表初始化失败:', error);
    }
  }

// 原: async function loadStockData() {
async function loadStockData(rangeMode = null) {
  showLoading(true);
  try {
    const url = rangeMode === 'today' ? '/api/stock-data?range=today' : '/api/stock-data';
    const response = await fetch(url);
    const data = await response.json();

    if (response.ok) {
      currentData = data;
      updateHeaderInfo(data);
      updateCharts(data);     // 仍然复用原来的更新逻辑
      updateSignals(data);
    } else {
      showError(data?.error || '获取数据失败');
    }
  } catch (e) {
    showError(e.message || '网络错误');
  } finally {
    showLoading(false);
  }
}

// 加载最新数据
async function loadLatestData() {
  try {
    const response = await fetch('/api/latest-data');
    const data = await response.json();

    if (response.ok) {
      // 合并到现有数据中
      if (currentData && currentData.data) {
        currentData.data = { ...currentData.data, ...data.data };
        currentData.last_update = data.last_update;
      } else {
        currentData = data;
      }
      
      updateHeaderInfo(currentData);
      updateCharts(currentData);
      updateSignals(currentData);
      
      console.log('最新数据已更新:', new Date(data.last_update).toLocaleString('zh-CN'));
    } else {
      console.error('获取最新数据失败:', data?.error);
    }
  } catch (e) {
    console.error('加载最新数据失败:', e.message);
  }
}


// 手动更新数据
async function handleManualUpdate() {
    updateBtn.disabled = true;
    updateBtn.textContent = '更新中...';
    
    try {
        const response = await fetch('/api/update');
        const result = await response.json();
        
        if (result.status === 'success') {
            await loadStockData();
            showSuccess('数据更新成功');
        } else {
            showError(result.message || '更新失败');
        }
    } catch (error) {
        console.error('更新失败:', error);
        showError('网络错误，请重试');
    } finally {
        updateBtn.disabled = false;
        updateBtn.textContent = '手动更新';
    }
}

function updateHeaderInfo(data) {
    updateUI(data);
}

// 更新UI
function updateUI(data) {
    stockSymbolEl.textContent = data.symbol;
    lastUpdateEl.textContent = `最后更新: ${new Date(data.last_update).toLocaleString('zh-CN')}`;
    
    // 更新当前MACD值
    if (data.data) {
        const dataArray = Object.values(data.data);
        if (dataArray.length > 0) {
            const latest = dataArray[dataArray.length - 1];
            currentMacdEl.textContent = latest.macd ? latest.macd.toFixed(4) : '--';
            currentSignalEl.textContent = latest.signal ? latest.signal.toFixed(4) : '--';
            currentHistEl.textContent = latest.hist ? latest.hist.toFixed(4) : '--';
        }
    }
    
    // 更新交易信号
    updateTradingSignals(data);
}

// 更新交易信号
function updateTradingSignals(data) {
    if (!data.data) return;
    
    const dataArray = Object.entries(data.data);
    const goldenCrosses = [];
    const deathCrosses = [];
    
    dataArray.forEach(([timestamp, values]) => {
        if (values.golden_cross) {
            goldenCrosses.push({
                time: new Date(timestamp).toLocaleString('zh-CN'),
                price: values.close.toFixed(2)
            });
        }
        if (values.death_cross) {
            deathCrosses.push({
                time: new Date(timestamp).toLocaleString('zh-CN'),
                price: values.close.toFixed(2)
            });
        }
    });
    
    // 显示金叉信号
    if (goldenCrosses.length > 0) {
        goldenCrossListEl.innerHTML = goldenCrosses.slice(-5).map(signal => 
            `<div class="signal-item">
                <strong>${signal.time}</strong><br>
                价格: $${signal.price}
            </div>`
        ).join('');
    } else {
        goldenCrossListEl.innerHTML = '<p class="no-signal">暂无金叉信号</p>';
    }
    
    // 显示死叉信号
    if (deathCrosses.length > 0) {
        deathCrossListEl.innerHTML = deathCrosses.slice(-5).map(signal => 
            `<div class="signal-item">
                <strong>${signal.time}</strong><br>
                价格: $${signal.price}
            </div>`
        ).join('');
    } else {
        deathCrossListEl.innerHTML = '<p class="no-signal">暂无死叉信号</p>';
    }
}

function updateSignals(data) {
    updateTradingSignals(data);
}

// 更新图表
function updateCharts(data) {
    if (!data || !data.data) return;
  
    const dataArray = Object.entries(data.data).sort((a, b) => new Date(a[0]) - new Date(b[0]));
    if (dataArray.length === 0) return;
  
    const toNum = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
  
    const labels       = dataArray.map(([ts]) => ts);
    const prices       = dataArray.map(([, v]) => toNum(v.close));
    const volumes      = dataArray.map(([, v]) => toNum(v.volume));
    const macdValues   = dataArray.map(([, v]) => toNum(v.macd));
    const signalValues = dataArray.map(([, v]) => toNum(v.signal));
    const histValues   = dataArray.map(([, v]) => toNum(v.hist));
  
    try {
      if (priceChart) {
        priceChart.data.labels             = labels;
        priceChart.data.datasets[0].data   = prices;
        priceChart.data.datasets[1].data   = volumes;
        priceChart.update('none'); // 使用 'none' 模式，更平滑的更新
      }
  
      if (macdChart) {
        macdChart.data.labels              = labels;
        macdChart.data.datasets[0].data    = macdValues;
        macdChart.data.datasets[1].data    = signalValues;
        macdChart.data.datasets[2].data    = histValues;
        macdChart.update('none');
      }
    } catch (error) {
      console.error('图表更新失败:', error);
    }
  }
  

// 更新股价图表显示
function updatePriceChart(chartType) {
    if (!priceChart || !currentData) return;
    
    const dataArray = Object.entries(currentData.data).sort((a, b) => new Date(a[0]) - new Date(b[0]));
    
    if (chartType === 'price') {
        priceChart.data.datasets[0].data = dataArray.map(([, values]) => values.close);
        priceChart.data.datasets[0].label = '收盘价';
        priceChart.data.datasets[1].hidden = true;
    } else if (chartType === 'volume') {
        priceChart.data.datasets[0].data = dataArray.map(([, values]) => values.volume);
        priceChart.data.datasets[0].label = '成交量';
        priceChart.data.datasets[1].hidden = true;
    }
    
    priceChart.update();
}

// 开始自动更新
function startAutoUpdate() {
    // 每10秒更新一次最新数据
    updateInterval = setInterval(() => {
        loadLatestData();
        loadTradingData();
    }, 10000);
}

// 显示/隐藏加载动画
function showLoading(show) {
    if (show) {
        loadingOverlay.classList.add('show');
    } else {
        loadingOverlay.classList.remove('show');
    }
}

// 显示错误消息
function showError(message) {
    // 简单的错误提示，可以扩展为更复杂的通知系统
    alert('错误: ' + message);
}

// 显示成功消息
function showSuccess(message) {
    // 简单的成功提示，可以扩展为更复杂的通知系统
    console.log('成功: ' + message);
}

// 加载交易数据
async function loadTradingData() {
    try {
        const response = await fetch('/api/trading-data');
        const data = await response.json();
        
        if (response.ok) {
            tradingData = data;
            updateTradingUI(data);
        } else {
            console.error('获取交易数据失败:', data.error);
        }
    } catch (error) {
        console.error('加载交易数据失败:', error);
    }
}

// 更新交易UI
function updateTradingUI(data) {
    if (!data) return;
    
    // 更新投资组合信息
    cashBalanceEl.textContent = `$${data.cash_balance.toFixed(2)}`;
    currentSharesEl.textContent = `${data.current_shares} 股`;
    currentValueEl.textContent = `$${data.current_value.toFixed(2)}`;
    totalAssetsEl.textContent = `$${data.total_assets.toFixed(2)}`;
    
    // 更新交易表现
    const pnlClass = data.total_pnl >= 0 ? 'positive' : 'negative';
    totalPnlEl.textContent = `$${data.total_pnl.toFixed(2)}`;
    totalPnlEl.className = `stat-value ${pnlClass}`;
    
    const returnClass = data.total_return >= 0 ? 'positive' : 'negative';
    totalReturnEl.textContent = `${data.total_return.toFixed(2)}%`;
    totalReturnEl.className = `stat-value ${returnClass}`;
    
    tradeCountEl.textContent = data.trade_count;
    initialCapitalEl.textContent = `$${data.initial_capital.toFixed(2)}`;
    
    // 更新交易历史
    updateTradeHistory(data.trade_history);
}

// 更新交易历史
function updateTradeHistory(tradeHistory) {
    if (!tradeHistory || tradeHistory.length === 0) {
        tradeHistoryListEl.innerHTML = '<p class="no-trades">暂无交易记录</p>';
        return;
    }
    
    tradeHistoryListEl.innerHTML = tradeHistory.map(trade => {
        const tradeDate = new Date(trade.timestamp).toLocaleString('zh-CN');
        const tradeType = trade.type === 'buy' ? '买入' : '卖出';
        const typeClass = trade.type;
        
        return `
            <div class="history-item ${typeClass}">
                <div class="history-info">
                    <div class="history-type ${typeClass}">${tradeType}</div>
                    <div class="history-details">
                        ${tradeDate}<br>
                        ${trade.shares} 股 @ $${trade.price.toFixed(2)}<br>
                        余额: $${trade.cash_balance_after.toFixed(2)}
                    </div>
                </div>
                <div class="history-amount">$${trade.amount.toFixed(2)}</div>
            </div>
        `;
    }).join('');
}

// 重置交易数据
async function handleResetTrading() {
    if (!confirm('确定要重置所有交易数据吗？此操作不可撤销。')) {
        return;
    }
    
    resetTradingBtn.disabled = true;
    resetTradingBtn.textContent = '重置中...';
    
    try {
        const response = await fetch('/api/reset-trading', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            }
        });
        const result = await response.json();
        
        if (result.status === 'success') {
            await loadTradingData();
            showSuccess('交易数据已重置');
        } else {
            showError(result.message || '重置失败');
        }
    } catch (error) {
        console.error('重置交易数据失败:', error);
        console.error('错误详情:', error.message);
        console.error('错误类型:', error.name);
        
        let errorMessage = '网络错误，请重试';
        if (error.name === 'TypeError' && error.message.includes('fetch')) {
            errorMessage = '无法连接到服务器，请确保服务器正在运行';
        } else if (error.message) {
            errorMessage = `错误: ${error.message}`;
        }
        
        showError(errorMessage);
    } finally {
        resetTradingBtn.disabled = false;
        resetTradingBtn.textContent = '重置交易';
    }
}

// 页面卸载时清理
window.addEventListener('beforeunload', function() {
    if (updateInterval) {
        clearInterval(updateInterval);
    }
});
