#!/bin/bash
cd "$(dirname "$0")"

if ! command -v node &> /dev/null; then
  echo ""
  echo "Node.js is not installed."
  echo "Download it from https://nodejs.org (choose the LTS version), install it,"
  echo "then double-click this file again."
  echo ""
  read -p "Press Enter to close..."
  exit 1
fi

if [ ! -d "node_modules" ]; then
  echo "First run — installing dependencies, this takes a minute..."
  npm install
fi

echo ""
echo "Starting Skirmish server..."
echo "Your browser will open automatically once it's ready."
echo "Leave this window open while you play. Press Ctrl+C to stop it."
echo ""

( sleep 3 && (open http://localhost:3000 2>/dev/null || xdg-open http://localhost:3000 2>/dev/null) ) &
npm start
