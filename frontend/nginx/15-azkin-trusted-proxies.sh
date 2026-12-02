#!/bin/sh
# Genera los includes de proxies de confianza a partir de AZKIN_TRUSTED_PROXIES (IPs o CIDRs
# separados por comas). Vacío = nginx es el borde y no se confía en cabeceras X-Forwarded-*.
set -eu

out=/etc/nginx/azkin
geo="$out/trusted-proxies-geo.conf"
realip="$out/trusted-proxies-realip.conf"
mkdir -p "$out"
: > "$geo"
: > "$realip"

for entry in $(printf '%s' "${AZKIN_TRUSTED_PROXIES:-}" | tr ',' ' '); do
  case "$entry" in
    *[!0-9A-Fa-f:./]*)
      echo "AZKIN_TRUSTED_PROXIES: '$entry' no es una IP ni un rango CIDR" >&2
      exit 1
      ;;
  esac
  echo "$entry 1;" >> "$geo"
  echo "set_real_ip_from $entry;" >> "$realip"
done

if [ -s "$realip" ]; then
  printf 'real_ip_header X-Forwarded-For;\nreal_ip_recursive on;\n' >> "$realip"
  echo "azkin: proxies de confianza: ${AZKIN_TRUSTED_PROXIES}"
fi
