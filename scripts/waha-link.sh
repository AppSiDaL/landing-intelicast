#!/usr/bin/env bash
# Link a phone to a WAHA session by scanning a QR.
#
#   ./scripts/waha-link.sh rsm
#
# Reads WAHA_URL and WAHA_API_KEY from .env.local, starts the session, and
# keeps scripts/.qr-<session>.png (opened in Preview) refreshed until the
# phone is linked (status WORKING). Scan it from:
#   WhatsApp → Ajustes → Dispositivos vinculados → Vincular un dispositivo
set -euo pipefail

SESSION="${1:?uso: $0 <sesion>   (ej. rsm)}"
cd "$(dirname "$0")/.."
set -a; . ./.env.local; set +a
: "${WAHA_URL:?falta WAHA_URL en .env.local}" "${WAHA_API_KEY:?falta WAHA_API_KEY en .env.local}"

api() { curl -fsS -m 20 -H "X-Api-Key: $WAHA_API_KEY" "$@"; }
status() { api "$WAHA_URL/api/sessions/$SESSION" | python3 -I -c 'import json,sys; s=json.load(sys.stdin); print(s.get("status"), (s.get("me") or {}).get("id") or "")'; }

read -r STATUS ME <<<"$(status)"
if [[ "$STATUS" == WORKING ]]; then
  echo "La sesión '$SESSION' ya está vinculada a $ME"; exit 0
fi

echo "Iniciando sesión '$SESSION' (estado actual: $STATUS)…"
api -X POST "$WAHA_URL/api/sessions/$SESSION/start" -o /dev/null

QR="scripts/.qr-$SESSION.png"
trap 'rm -f "$QR"' EXIT
opened=""
for _ in $(seq 1 60); do
  read -r STATUS ME <<<"$(status)"
  case "$STATUS" in
    WORKING) echo "✅ Vinculado: '$SESSION' → $ME"; exit 0 ;;
    FAILED)  echo "❌ La sesión falló. Reinténtalo: $0 $SESSION"; exit 1 ;;
    SCAN_QR_CODE)
      if api "$WAHA_URL/api/$SESSION/auth/qr?format=image" -H "Accept: image/png" -o "$QR"; then
        [[ -z "$opened" ]] && { open "$QR" 2>/dev/null || true; opened=1; }
        echo "QR actualizado en $QR: escanéalo ya (se renueva cada ~20 s)"
      fi ;;
    *) echo "Estado: $STATUS…" ;;
  esac
  sleep 15
done
echo "Se acabó el tiempo sin vincular. Vuelve a correr: $0 $SESSION"; exit 1
