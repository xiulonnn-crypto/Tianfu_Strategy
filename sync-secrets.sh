#!/bin/bash
# 将本地原始数据同步到 GitHub Secrets（需要已安装 gh CLI 并登录）
set -e

cd "$(dirname "$0")"

GH="${GH:-$(command -v gh || echo "$HOME/bin/gh")}"

python3 -m engines.cloud_inputs "$GH"
