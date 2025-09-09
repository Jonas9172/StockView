// 全局变量
let priceChart = null;
let macdChart = null;
let currentData = null;
let updateInterval = null;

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

// 初始化应用
document.addEventListener('DOMContentLoaded', function() {
    initializeCharts();
    loadStockData();
    setupEventListeners();
    startAutoUpdate();
});

// 设置事件监听器
function setupEventListeners() {
    updateBtn.addEventListener('click', handleManualUpdate);
    
    // 图表控制按钮
    document.querySelectorAll('.control-btn').forEach(btn => {
        btn.addEventListener('click', function() {
            document.querySelectorAll('.control-btn').forEach(b => b.classList.remove('active'));
            this.classList.add('active');
            updatePriceChart(this.dataset.chart);
        });
    });
}

// 初始化图表
function initializeCharts() {
    try {
        // 等待DOM完全加载
        setTimeout(() => {
            initChartsInternal();
        }, 100);
    } catch (error) {
        console.error('图表初始化失败:', error);
    }
}

function initChartsInternal() {
    try {
        // 股价图表
        const priceCanvas = document.getElementById('priceChart');
        if (!priceCanvas) {
            console.error('找不到priceChart元素');
            return;
        }
        
        const priceCtx = priceCanvas.getContext('2d');
        priceChart = new Chart(priceCtx, {
        type: 'line',
        data: {
            labels: [],
            datasets: [{
                label: '收盘价',
                data: [],
                borderColor: '#3498db',
                backgroundColor: 'rgba(52, 152, 219, 0.1)',
                borderWidth: 2,
                fill: true,
                tension: 0.1
            }, {
                label: '成交量',
                data: [],
                type: 'bar',
                backgroundColor: 'rgba(231, 76, 60, 0.3)',
                borderColor: '#e74c3c',
                borderWidth: 1,
                yAxisID: 'y1'
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: {
                mode: 'index',
                intersect: false,
            },
            scales: {
                x: {
                    display: true,
                    title: {
                        display: true,
                        text: '时间'
                    }
                },
                y: {
                    type: 'linear',
                    display: true,
                    position: 'left',
                    title: {
                        display: true,
                        text: '价格 ($)'
                    }
                },
                y1: {
                    type: 'linear',
                    display: true,
                    position: 'right',
                    title: {
                        display: true,
                        text: '成交量'
                    },
                    grid: {
                        drawOnChartArea: false,
                    },
                }
            },
            plugins: {
                legend: {
                    display: true,
                    position: 'top'
                },
                tooltip: {
                    mode: 'index',
                    intersect: false,
                    callbacks: {
                        title: function(context) {
                            return new Date(context[0].label).toLocaleString('zh-CN');
                        },
                        label: function(context) {
                            if (context.datasetIndex === 0) {
                                return `收盘价: $${context.parsed.y.toFixed(2)}`;
                            } else {
                                return `成交量: ${context.parsed.y.toLocaleString()}`;
                            }
                        }
                    }
                }
            }
        }
    });

    // MACD图表
    const macdCtx = document.getElementById('macdChart').getContext('2d');
    macdChart = new Chart(macdCtx, {
        type: 'line',
        data: {
            labels: [],
            datasets: [{
                label: 'MACD',
                data: [],
                borderColor: '#3498db',
                backgroundColor: 'rgba(52, 152, 219, 0.1)',
                borderWidth: 2,
                fill: false
            }, {
                label: 'Signal',
                data: [],
                borderColor: '#e74c3c',
                backgroundColor: 'rgba(231, 76, 60, 0.1)',
                borderWidth: 2,
                fill: false
            }, {
                label: 'Histogram',
                data: [],
                type: 'bar',
                backgroundColor: function(context) {
                    if (!context.parsed || context.parsed.y === undefined) {
                        return 'rgba(128, 128, 128, 0.6)';
                    }
                    const value = context.parsed.y;
                    return value >= 0 ? 'rgba(46, 204, 113, 0.6)' : 'rgba(231, 76, 60, 0.6)';
                },
                borderColor: function(context) {
                    if (!context.parsed || context.parsed.y === undefined) {
                        return '#808080';
                    }
                    const value = context.parsed.y;
                    return value >= 0 ? '#2ecc71' : '#e74c3c';
                },
                borderWidth: 1
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: {
                mode: 'index',
                intersect: false,
            },
            scales: {
                x: {
                    display: true,
                    title: {
                        display: true,
                        text: '时间'
                    }
                },
                y: {
                    display: true,
                    title: {
                        display: true,
                        text: 'MACD值'
                    }
                }
            },
            plugins: {
                legend: {
                    display: true,
                    position: 'top'
                },
                tooltip: {
                    mode: 'index',
                    intersect: false,
                    callbacks: {
                        title: function(context) {
                            return new Date(context[0].label).toLocaleString('zh-CN');
                        },
                        label: function(context) {
                            return `${context.dataset.label}: ${context.parsed.y.toFixed(4)}`;
                        }
                    }
                }
            }
        }
    });
    
    console.log('图表初始化完成');
    } catch (error) {
        console.error('图表初始化失败:', error);
    }
}

// 加载股票数据
async function loadStockData() {
    showLoading(true);
    try {
        const response = await fetch('/api/stock-data');
        const data = await response.json();
        
        if (data && data.data) {
            currentData = data;
            updateUI(data);
            updateCharts(data);
        } else {
            showError('无法获取股票数据');
        }
    } catch (error) {
        console.error('加载数据失败:', error);
        showError('网络错误，请检查连接');
    } finally {
        showLoading(false);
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

// 更新图表
function updateCharts(data) {
    if (!data || !data.data) {
        return;
    }
    
    const dataArray = Object.entries(data.data).sort((a, b) => new Date(a[0]) - new Date(b[0]));
    
    if (dataArray.length === 0) {
        return;
    }
    
    const labels = dataArray.map(([timestamp]) => timestamp);
    const prices = dataArray.map(([, values]) => values.close || 0);
    const volumes = dataArray.map(([, values]) => values.volume || 0);
    const macdValues = dataArray.map(([, values]) => values.macd || 0);
    const signalValues = dataArray.map(([, values]) => values.signal || 0);
    const histValues = dataArray.map(([, values]) => values.hist || 0);
    
    try {
        // 更新股价图表
        if (priceChart) {
            priceChart.data.labels = labels;
            priceChart.data.datasets[0].data = prices;
            priceChart.data.datasets[1].data = volumes;
            priceChart.update('active');
        }
        
        // 更新MACD图表
        if (macdChart) {
            macdChart.data.labels = labels;
            macdChart.data.datasets[0].data = macdValues;
            macdChart.data.datasets[1].data = signalValues;
            macdChart.data.datasets[2].data = histValues;
            macdChart.update('active');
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
    // 每分钟更新一次
    updateInterval = setInterval(loadStockData, 60000);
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

// 页面卸载时清理
window.addEventListener('beforeunload', function() {
    if (updateInterval) {
        clearInterval(updateInterval);
    }
});
