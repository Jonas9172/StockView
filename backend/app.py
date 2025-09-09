#!/usr/bin/env python3
# -*- coding: utf-8 -*-

from flask import Flask, render_template, jsonify
from flask_cors import CORS
import pandas as pd
import pytz
import json
from datetime import datetime, timedelta, timezone
from ib_insync import *
import threading
import time
import os
import sys
import asyncio
import random

# 添加项目根目录到Python路径
sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

# 设置Flask模板和静态文件目录
template_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'templates'))
static_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'static'))

app = Flask(__name__, template_folder=template_dir, static_folder=static_dir)
CORS(app)

# ======= 配置参数 =======
TWS_HOST = '127.0.0.1'
TWS_PORT = 7496
CLIENT_ID = 991
CONNECT_TIMEOUT = 10
SYMBOL = 'AAPL'
EXCHANGE = 'SMART'
CURRENCY = 'USD'
USE_RTH = True
DAYS = 5  # 最近5天
BAR_SIZE = '1 min'
WHAT = 'TRADES'
TIMEZONE = 'US/Eastern'

# 全局变量存储数据
stock_data = {}
ib_connection = None
data_lock = threading.Lock()

# ======= 工具函数 =======
def ema(series: pd.Series, span: int) -> pd.Series:
    """计算指数移动平均线"""
    return series.ewm(span=span, adjust=False).mean()

def compute_macd(close: pd.Series, fast=12, slow=26, signal=9):
    """计算MACD指标"""
    macd = ema(close, fast) - ema(close, slow)
    sig = ema(macd, signal)
    hist = macd - sig
    return macd, sig, hist

def get_stock_data():
    """获取股票数据"""
    global stock_data, ib_connection
    
    def run_with_event_loop():
        """在独立的事件循环中运行IB操作"""
        try:
            # 检查是否已有事件循环
            try:
                loop = asyncio.get_event_loop()
                if loop.is_running():
                    # 如果当前线程已有运行中的事件循环，创建新的
                    loop = asyncio.new_event_loop()
                    asyncio.set_event_loop(loop)
            except RuntimeError:
                # 没有事件循环，创建新的
                loop = asyncio.new_event_loop()
                asyncio.set_event_loop(loop)
            
            return loop.run_until_complete(get_data_async())
        except Exception as e:
            print(f"[错误] 事件循环处理失败: {e}")
            return None
    
    async def get_data_async():
        """异步获取数据"""
        ib = IB()
        try:
            # 使用随机客户端ID避免冲突
            client_id = CLIENT_ID + random.randint(1, 1000)
            await ib.connectAsync(TWS_HOST, TWS_PORT, clientId=client_id, readonly=True, timeout=CONNECT_TIMEOUT)
            print(f"[IB] 连接成功，获取 {SYMBOL} 数据...")
            
            contract = Stock(SYMBOL, EXCHANGE, CURRENCY)
            await ib.qualifyContractsAsync(contract)
            
            durationStr = f'{DAYS} D'
            bars = await ib.reqHistoricalDataAsync(
                contract,
                endDateTime='',
                durationStr=durationStr,
                barSizeSetting=BAR_SIZE,
                whatToShow=WHAT,
                useRTH=USE_RTH,
                formatDate=2,
                keepUpToDate=False
            )
            
            if not bars:
                print("[错误] 无法获取历史数据")
                ib.disconnect()
                return None
                
            # 转换为DataFrame
            df = util.df(bars)
            df.set_index(pd.DatetimeIndex(df['date']), inplace=True)
            
            # 时区转换
            if df.index.tz is None:
                df.index = df.index.tz_localize('UTC').tz_convert(pytz.timezone(TIMEZONE))
            else:
                df.index = df.index.tz_convert(pytz.timezone(TIMEZONE))
                
            df = df[['open', 'high', 'low', 'close', 'volume']]
            
            # 计算MACD
            df['macd'], df['signal'], df['hist'] = compute_macd(df['close'])
            
            # 计算金叉死叉信号
            cross_up = (df['macd'].shift(1) < df['signal'].shift(1)) & (df['macd'] >= df['signal'])
            cross_dn = (df['macd'].shift(1) > df['signal'].shift(1)) & (df['macd'] <= df['signal'])
            df['golden_cross'] = cross_up
            df['death_cross'] = cross_dn
            
            ib.disconnect()
            
            # 确保数据可以序列化为JSON
            data_dict = {}
            for timestamp, row in df.to_dict('index').items():
                # 转换时间戳为字符串
                timestamp_str = timestamp.isoformat() if hasattr(timestamp, 'isoformat') else str(timestamp)
                # 确保所有值都是可序列化的
                clean_row = {}
                for key, value in row.items():
                    if pd.isna(value):
                        clean_row[key] = None
                    elif isinstance(value, (int, float, str, bool)):
                        clean_row[key] = value
                    else:
                        clean_row[key] = float(value) if hasattr(value, '__float__') else str(value)
                data_dict[timestamp_str] = clean_row
            
            result = {
                'symbol': SYMBOL,
                'last_update': datetime.now().isoformat(),
                'data': data_dict
            }
            
            print(f"[成功] 获取到 {len(df)} 条数据")
            return result
            
        except Exception as e:
            print(f"[错误] 获取数据失败: {e}")
            if ib.isConnected():
                ib.disconnect()
            return None
    
    return run_with_event_loop()

def update_data_periodically():
    """定期更新数据"""
    while True:
        try:
            result = get_stock_data()
            if result:
                with data_lock:
                    stock_data = result  # 直接替换整个数据
            time.sleep(60)  # 每分钟更新一次
        except Exception as e:
            print(f"[错误] 定期更新失败: {e}")
            time.sleep(60)

# ======= Flask路由 =======
@app.route('/')
def index():
    """主页"""
    return render_template('index.html')


@app.route('/api/stock-data')
def api_stock_data():
    """API: 获取股票数据"""
    global stock_data
    
    try:
        with data_lock:
            if not stock_data:
                result = get_stock_data()
                if result:
                    stock_data = result
                else:
                    return jsonify({'error': '数据获取失败'}), 500
            
            return jsonify(stock_data)
            
    except Exception as e:
        print(f"[API] 错误: {e}")
        return jsonify({'error': str(e)}), 500

@app.route('/api/update')
def api_update():
    """API: 手动更新数据"""
    global stock_data
    result = get_stock_data()
    if result:
        with data_lock:
            stock_data = result
        return jsonify({'status': 'success', 'message': '数据更新成功'})
    else:
        return jsonify({'status': 'error', 'message': '数据更新失败'})

# ======= 启动应用 =======
if __name__ == '__main__':
    # 启动时先获取一次数据
    print("正在初始化股票数据...")
    result = get_stock_data()
    if result:
        stock_data = result
        print(f"初始化完成，获取到 {len(result.get('data', {}))} 条数据")
    else:
        print("初始化失败，将在API请求时重试")
    
    # 启动后台更新线程
    update_thread = threading.Thread(target=update_data_periodically, daemon=True)
    update_thread.start()
    
    print("启动Flask服务器...")
    app.run(debug=True, host='0.0.0.0', port=5000)
