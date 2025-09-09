#!/usr/bin/env python3
# -*- coding: utf-8 -*-

from flask import Flask, render_template, jsonify, request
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
SYMBOL = 'HIMS'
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

# 历史数据缓存，用于计算MACD
historical_data_cache = []
cache_lock = threading.Lock()
last_processed_signal_time = None  # 最后处理的信号时间

# 交易相关全局变量
trading_data = {
    'current_shares': 0,  # 当前持股数量
    'cash_balance': 1000.0,  # 现金余额
    'total_cost': 0.0,    # 总成本
    'total_proceeds': 0.0, # 总收益
    'trade_history': [],   # 交易历史
    'initial_capital': 1000.0  # 初始资金
}
trading_lock = threading.Lock()
last_processed_timestamp = None  # 最后处理的时间戳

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

def execute_trade(signal_type, price, timestamp):
    """执行交易逻辑"""
    global trading_data
    
    with trading_lock:
        trade_record = {
            'timestamp': timestamp,
            'type': signal_type,
            'price': price,
            'shares': 0,
            'amount': 0.0,
            'cash_balance_after': 0.0
        }
        
        if signal_type == 'buy' and trading_data['current_shares'] == 0 and trading_data['cash_balance'] > 0:
            # 金叉买入：用全部现金买入
            shares_to_buy = int(trading_data['cash_balance'] / price)  # 计算能买多少股
            if shares_to_buy > 0:
                trade_record['shares'] = shares_to_buy
                trade_record['amount'] = price * shares_to_buy
                trading_data['current_shares'] = shares_to_buy
                trading_data['cash_balance'] -= trade_record['amount']
                trading_data['total_cost'] += trade_record['amount']
                trade_record['cash_balance_after'] = trading_data['cash_balance']
                trading_data['trade_history'].append(trade_record)
                print(f"[交易] 买入 {shares_to_buy} 股，价格 ${price:.2f}，总金额 ${trade_record['amount']:.2f}，余额 ${trading_data['cash_balance']:.2f}")
            
        elif signal_type == 'sell' and trading_data['current_shares'] > 0:
            # 死叉卖出：全部卖出
            trade_record['shares'] = trading_data['current_shares']
            trade_record['amount'] = price * trading_data['current_shares']
            trading_data['cash_balance'] += trade_record['amount']
            trading_data['total_proceeds'] += trade_record['amount']
            trade_record['cash_balance_after'] = trading_data['cash_balance']
            trading_data['current_shares'] = 0
            trading_data['trade_history'].append(trade_record)
            print(f"[交易] 卖出 {trade_record['shares']} 股，价格 ${price:.2f}，总金额 ${trade_record['amount']:.2f}，余额 ${trading_data['cash_balance']:.2f}")
    
    return trade_record

def get_trading_summary():
    """获取交易摘要"""
    global trading_data
    
    with trading_lock:
        current_value = 0.0
        if trading_data['current_shares'] > 0 and stock_data.get('data'):
            # 获取最新价格
            latest_data = list(stock_data['data'].values())[-1] if stock_data.get('data') else None
            if latest_data and latest_data.get('close'):
                current_value = trading_data['current_shares'] * latest_data['close']
        
        # 总资产 = 现金余额 + 持仓价值
        total_assets = trading_data['cash_balance'] + current_value
        total_pnl = total_assets - trading_data['initial_capital']
        total_return = (total_pnl / trading_data['initial_capital']) * 100 if trading_data['initial_capital'] > 0 else 0
        
        return {
            'current_shares': trading_data['current_shares'],
            'cash_balance': trading_data['cash_balance'],
            'total_cost': trading_data['total_cost'],
            'total_proceeds': trading_data['total_proceeds'],
            'current_value': current_value,
            'total_assets': total_assets,
            'total_pnl': total_pnl,
            'total_return': total_return,
            'initial_capital': trading_data['initial_capital'],
            'trade_count': len(trading_data['trade_history']),
            'trade_history': trading_data['trade_history'][-10:]  # 最近10笔交易
        }

def get_latest_stock_data():
    """获取最新的单条股票数据"""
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
            
            return loop.run_until_complete(get_latest_data_async())
        except Exception as e:
            print(f"[错误] 事件循环处理失败: {e}")
            return None
    
    async def get_latest_data_async():
        """异步获取最新数据"""
        ib = IB()
        try:
            # 使用随机客户端ID避免冲突
            client_id = CLIENT_ID + random.randint(1, 1000)
            await ib.connectAsync(TWS_HOST, TWS_PORT, clientId=client_id, readonly=True, timeout=CONNECT_TIMEOUT)
            print(f"[IB] 连接成功，获取 {SYMBOL} 最新数据...")
            
            contract = Stock(SYMBOL, EXCHANGE, CURRENCY)
            await ib.qualifyContractsAsync(contract)
            
            # 获取最新的1分钟数据
            bars = await ib.reqHistoricalDataAsync(
                contract,
                endDateTime='',
                durationStr='1 D',  # 获取1天的数据
                barSizeSetting='1 min',  # 1分钟K线
                whatToShow=WHAT,
                useRTH=USE_RTH,
                formatDate=2,
                keepUpToDate=False
            )
            
            if not bars:
                print("[错误] 无法获取最新数据")
                ib.disconnect()
                return None
                
            # 获取最新的一条数据
            latest_bar = bars[-1]
            
            # 转换为DataFrame格式
            df = util.df([latest_bar])
            df.set_index(pd.DatetimeIndex(df['date']), inplace=True)
            
            # 时区转换
            if df.index.tz is None:
                df.index = df.index.tz_localize('UTC').tz_convert(pytz.timezone(TIMEZONE))
            else:
                df.index = df.index.tz_convert(pytz.timezone(TIMEZONE))
                
            df = df[['open', 'high', 'low', 'close', 'volume']]
            
            # 使用历史数据缓存计算MACD
            global historical_data_cache
            with cache_lock:
                # 将新数据添加到缓存
                historical_data_cache.append(df.iloc[0])
                
                # 保持缓存大小合理（保留最近1000条数据）
                if len(historical_data_cache) > 1000:
                    historical_data_cache = historical_data_cache[-1000:]
                
                # 如果有足够的历史数据，计算MACD
                if len(historical_data_cache) >= 50:  # 至少需要50条数据来计算MACD
                    cache_df = pd.DataFrame(historical_data_cache)
                    cache_df.set_index(cache_df.index, inplace=True)
                    
                    # 计算MACD
                    macd, sig, hist = compute_macd(cache_df['close'])
                    
                    # 获取最新的MACD值
                    df['macd'] = macd.iloc[-1] if not macd.empty else 0.0
                    df['signal'] = sig.iloc[-1] if not sig.empty else 0.0
                    df['hist'] = hist.iloc[-1] if not hist.empty else 0.0
                    
                    # 计算金叉死叉信号（需要前一个值）
                    if len(macd) >= 2:
                        prev_macd = macd.iloc[-2]
                        prev_sig = sig.iloc[-2]
                        curr_macd = macd.iloc[-1]
                        curr_sig = sig.iloc[-1]
                        
                        df['golden_cross'] = (prev_macd < prev_sig) and (curr_macd >= curr_sig)
                        df['death_cross'] = (prev_macd > prev_sig) and (curr_macd <= curr_sig)
                    else:
                        df['golden_cross'] = False
                        df['death_cross'] = False
                else:
                    # 数据不足，使用默认值
                    df['macd'] = 0.0
                    df['signal'] = 0.0
                    df['hist'] = 0.0
                    df['golden_cross'] = False
                    df['death_cross'] = False
            
            ib.disconnect()
            
            # 转换为字典格式
            data_dict = {}
            for timestamp, row in df.to_dict('index').items():
                timestamp_str = timestamp.isoformat() if hasattr(timestamp, 'isoformat') else str(timestamp)
                clean_row = {}
                for key, value in row.items():
                    if pd.isna(value):
                        clean_row[key] = None
                    elif isinstance(value, (int, float, str, bool)):
                        clean_row[key] = value
                    else:
                        clean_row[key] = float(value) if hasattr(value, '__float__') else str(value)
                data_dict[timestamp_str] = clean_row
            
            # 处理交易信号（只处理新的信号）
            global last_processed_signal_time
            for idx, row in df.iterrows():
                # 只处理比上次处理时间更新的信号
                if last_processed_signal_time is None or idx > last_processed_signal_time:
                    if row['golden_cross']:
                        execute_trade('buy', row['close'], idx.isoformat())
                        last_processed_signal_time = idx
                        print(f"[交易信号] 金叉信号: {idx}")
                    elif row['death_cross']:
                        execute_trade('sell', row['close'], idx.isoformat())
                        last_processed_signal_time = idx
                        print(f"[交易信号] 死叉信号: {idx}")
            
            result = {
                'symbol': SYMBOL,
                'last_update': datetime.now().isoformat(),
                'data': data_dict
            }
            
            print(f"[成功] 获取到最新数据: {timestamp_str}")
            return result
            
        except Exception as e:
            print(f"[错误] 获取最新数据失败: {e}")
            if ib.isConnected():
                ib.disconnect()
            return None
    
    return run_with_event_loop()

def get_stock_data(days=None, bar_size=None):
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
            
            # 使用传参覆盖默认
            _days = days if days is not None else DAYS
            _bar  = bar_size if bar_size is not None else BAR_SIZE

            durationStr = f'{_days} D'
            bars = await ib.reqHistoricalDataAsync(
                contract,
                endDateTime='',
                durationStr=durationStr,
                barSizeSetting=_bar,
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
            
            # 处理交易信号（只处理新的信号）
            global last_processed_timestamp
            new_signals_processed = 0
            
            for idx, row in df.iterrows():
                # 只处理比上次处理时间更新的信号
                if last_processed_timestamp is None or idx > last_processed_timestamp:
                    if row['golden_cross']:
                        execute_trade('buy', row['close'], idx.isoformat())
                        new_signals_processed += 1
                    elif row['death_cross']:
                        execute_trade('sell', row['close'], idx.isoformat())
                        new_signals_processed += 1
            
            # 更新最后处理的时间戳
            if not df.empty:
                last_processed_timestamp = df.index[-1]
            
            if new_signals_processed > 0:
                print(f"[交易] 处理了 {new_signals_processed} 个新信号")
            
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

    global stock_data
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
        range_mode = request.args.get('range')  # ← 新增
        # 当天：1 天窗口 + 1 分钟粒度
        if range_mode == 'today':
            result = get_stock_data(days=1, bar_size='1 min')
            if result:
                with data_lock:
                    stock_data = result
            return jsonify(result or {'error': '数据获取失败'}), 200 if result else 500

        # 走原来的逻辑（缓存 + 拉取）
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

@app.route('/api/latest-data')
def api_latest_data():
    """API: 获取最新单条数据"""
    try:
        result = get_latest_stock_data()
        if result:
            # 更新全局数据缓存
            with data_lock:
                if stock_data and stock_data.get('data'):
                    # 合并到现有数据中
                    stock_data['data'].update(result['data'])
                    stock_data['last_update'] = result['last_update']
                else:
                    # 如果没有现有数据，直接使用新数据
                    stock_data = result
            return jsonify(result)
        else:
            return jsonify({'error': '获取最新数据失败'}), 500
    except Exception as e:
        print(f"[API] 最新数据错误: {e}")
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

@app.route('/api/trading-data')
def api_trading_data():
    """API: 获取交易数据"""
    try:
        trading_summary = get_trading_summary()
        return jsonify(trading_summary)
    except Exception as e:
        print(f"[API] 交易数据错误: {e}")
        return jsonify({'error': str(e)}), 500

@app.route('/api/reset-trading', methods=['POST'])
def api_reset_trading():
    """API: 重置交易数据"""
    global trading_data
    try:
        with trading_lock:
            trading_data = {
                'current_shares': 0,
                'cash_balance': 1000.0,
                'total_cost': 0.0,
                'total_proceeds': 0.0,
                'trade_history': [],
                'initial_capital': 1000.0
            }
            # 设置时间戳为当前时间，这样就不会重新处理历史信号
            global last_processed_timestamp, last_processed_signal_time
            from datetime import datetime
            last_processed_timestamp = datetime.now(pytz.timezone(TIMEZONE))
            last_processed_signal_time = None
        return jsonify({'status': 'success', 'message': '交易数据已重置'})
    except Exception as e:
        print(f"[API] 重置交易数据错误: {e}")
        return jsonify({'error': str(e)}), 500

# ======= 启动应用 =======
if __name__ == '__main__':
    # 启动时先获取一次数据
    print("正在初始化股票数据...")
    result = get_stock_data()
    if result:
        stock_data = result
        print(f"初始化完成，获取到 {len(result.get('data', {}))} 条数据")
        
        # 初始化历史数据缓存
        with cache_lock:
            if result.get('data'):
                data_array = list(result['data'].values())
                historical_data_cache = data_array[-100:]  # 保留最近100条数据
                print(f"历史数据缓存已初始化，包含 {len(historical_data_cache)} 条数据")
    else:
        print("初始化失败，将在API请求时重试")
    
    # 启动后台更新线程
    update_thread = threading.Thread(target=update_data_periodically, daemon=True)
    update_thread.start()
    
    print("启动Flask服务器...")
    app.run(debug=True, host='0.0.0.0', port=5000)
