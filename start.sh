#!/bin/sh
cd "$(dirname "$0")"
[ -d node_modules ] || npm install || exit 1
[ -d dist ] || npm run build || exit 1
(sleep 2; (open http://localhost:5180 || xdg-open http://localhost:5180) >/dev/null 2>&1) &
exec npm start
