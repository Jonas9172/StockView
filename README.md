# 股票实时监控系统

一个基于Flask和Interactive Brokers API的股票实时监控网页应用，可以显示股票最近5天的股价图和MACD指标，并每分钟自动更新。

## 功能特性

- 📈 **实时股价图表**: 显示最近5天的股价走势
- 📊 **MACD技术指标**: 包含MACD线、信号线和柱状图
- 🔄 **自动更新**: 每分钟自动获取最新数据
- 🎯 **交易信号**: 自动识别金叉和死叉信号
- 📱 **响应式设计**: 支持桌面和移动设备
- 🎨 **现代UI**: 美观的渐变设计和动画效果

## 项目结构

```
S/
├── backend/
│   └── app.py              # Flask后端应用
├── static/
│   ├── css/
│   │   └── style.css       # 样式文件
│   └── js/
│       └── app.js          # 前端JavaScript逻辑
├── templates/
│   └── index.html          # 主页面模板
├── requirements.txt        # Python依赖
├── s.py                   # 原始IB数据获取脚本
└── README.md              # 项目说明
```

## 安装和运行

### 1. 安装依赖

```bash
pip install -r requirements.txt
```

### 2. 配置Interactive Brokers

确保您已经：
- 安装了TWS (Trader Workstation) 或 IB Gateway
- 启用了API访问权限
- 配置了正确的端口（纸交易: 7497，实盘: 7496）

### 3. 启动应用

```bash
cd backend
python app.py
```

应用将在 `http://localhost:5000` 启动。

## 配置说明

在 `backend/app.py` 中可以修改以下配置：

```python
# IB连接配置
TWS_HOST = '127.0.0.1'      # TWS/Gateway地址
TWS_PORT = 7496             # 端口号
CLIENT_ID = 991             # 客户端ID

# 股票配置
SYMBOL = 'AAPL'             # 股票代码
EXCHANGE = 'SMART'          # 交易所
CURRENCY = 'USD'            # 货币
DAYS = 5                    # 显示天数
BAR_SIZE = '1 min'          # K线周期
```

## API接口

### GET /api/stock-data
获取当前股票数据

**响应示例:**
```json
{
  "symbol": "AAPL",
  "last_update": "2024-01-01T12:00:00",
  "data": {
    "2024-01-01T09:30:00": {
      "open": 150.0,
      "high": 151.0,
      "low": 149.5,
      "close": 150.5,
      "volume": 1000000,
      "macd": 0.1234,
      "signal": 0.0987,
      "hist": 0.0247,
      "golden_cross": false,
      "death_cross": false
    }
  }
}
```

### POST /api/update
手动触发数据更新

## 技术栈

- **后端**: Flask, ib-insync, pandas, pytz
- **前端**: HTML5, CSS3, JavaScript, Chart.js
- **数据源**: Interactive Brokers API
- **图表库**: Chart.js

## 注意事项

1. **数据权限**: 确保您的IB账户有相应的市场数据权限
2. **网络连接**: 需要稳定的网络连接来访问IB API
3. **交易时间**: 在非交易时间可能无法获取实时数据
4. **免责声明**: 本系统仅用于学习和研究目的，不构成投资建议

## 故障排除

### 连接问题
1. **确保TWS/Gateway正在运行**
   - 启动TWS (Trader Workstation) 或 IB Gateway
   - 确保API端口已启用

2. **检查API配置**
   - TWS: 文件 → 全局配置 → API → 设置
   - 启用"启用ActiveX和Socket客户端"
   - 端口号：纸交易=7497，实盘=7496


4. **常见错误解决**
   - 端口被占用：更换CLIENT_ID
   - 防火墙阻止：添加端口例外
   - 权限不足：检查API权限设置

### 数据问题
- 确认账户有市场数据权限
- 检查股票代码是否正确
- 尝试使用更粗粒度的K线周期
- 在交易时间外可能无法获取实时数据

### 模板文件错误
如果遇到"TemplateNotFound"错误：
- 确保在项目根目录运行应用
- 检查templates目录是否存在
- 使用 `python run.py` 启动应用

### 客户端ID冲突
如果遇到"clientId already in use"错误：
- 重启TWS/Gateway
- 更换CLIENT_ID

### API方法错误
如果遇到"disconnectAsync"错误：
- 确保使用最新版本的ib-insync
- 检查Python版本兼容性

## 开发说明

### 添加新功能
1. 在 `backend/app.py` 中添加新的API路由
2. 在 `static/js/app.js` 中添加前端逻辑
3. 在 `templates/index.html` 中添加UI元素
4. 在 `static/css/style.css` 中添加样式

### 自定义股票
修改 `backend/app.py` 中的 `SYMBOL` 变量即可切换不同的股票。

## 许可证

本项目仅供学习和研究使用。
