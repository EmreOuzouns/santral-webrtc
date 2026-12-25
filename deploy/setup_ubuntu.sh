#!/usr/bin/env bash
set -euo pipefail

# Santral WebRTC Ubuntu 24.04 Kurulum Betigi
echo "[1/3] Bagimliliklar kuruluyor..."
npm install
npm run install:all

echo "[2/3] Backend ve frontend derleniyor..."
npm run build

echo "[3/3] Kurulum tamamlandi."
echo "Sonraki adim: .env dosyasini doldurup systemd servisini baslatin:"
echo "  sudo cp deploy/santral-webrtc.service /etc/systemd/system/"
echo "  sudo systemctl daemon-reload && sudo systemctl enable --now santral-webrtc"
