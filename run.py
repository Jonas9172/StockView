#!/usr/bin/env python3
# -*- coding: utf-8 -*-

"""
股票实时监控系统启动脚本
"""

import os
import sys
import subprocess

def check_dependencies():
    """检查依赖是否已安装"""
    try:
        import flask
        import ib_insync
        import pandas
        import pytz
        import matplotlib
        print("✓ 所有依赖已安装")
        return True
    except ImportError as e:
        print(f"✗ 缺少依赖: {e}")
        print("请运行: pip install -r requirements.txt")
        return False

def main():
    """主函数"""
    print("=" * 50)
    print("股票实时监控系统")
    print("=" * 50)
    
    # 检查依赖
    if not check_dependencies():
        return
    
    # 切换到backend目录
    backend_dir = os.path.join(os.path.dirname(__file__), 'backend')
    if not os.path.exists(backend_dir):
        print("✗ 找不到backend目录")
        return
    
    print(f"✓ 切换到目录: {backend_dir}")
    os.chdir(backend_dir)
    
    # 启动Flask应用
    print("✓ 启动Flask服务器...")
    print("✓ 访问地址: http://localhost:5000")
    print("✓ 按 Ctrl+C 停止服务器")
    print("⚠️  请确保TWS或IB Gateway正在运行")
    print("-" * 50)
    
    try:
        subprocess.run([sys.executable, 'app.py'], check=True)
    except KeyboardInterrupt:
        print("\n✓ 服务器已停止")
    except subprocess.CalledProcessError as e:
        print(f"✗ 启动失败: {e}")

if __name__ == '__main__':
    main()
