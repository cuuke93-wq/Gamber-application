#!/usr/bin/env bash
# Black-box security probes against a running GAMBER stack with fresh demo data.
# Usage: scripts/security-probe.sh [api_base] [web_base]    (defaults: localhost:4000 / localhost:3000)
# Each line prints the observed result; "EXPECT" shows the secure outcome.
B=${1:-http://localhost:4000/api}; W=${2:-http://localhost:3000}
T=$(mktemp -d); J=(-H content-type:application/json -H x-requested-with:gamber)
login() { curl -s -c "$T/$1" "${J[@]}" -d "{\"identifier\":\"$2\",\"password\":\"${3:-Demo#Gamber2026}\"}" "$B/auth/login" >/dev/null; }
get() { curl -s -b "$T/$1" "$B/$2"; }
code() { curl -s -o /dev/null -w "%{http_code}" "$@"; }
py() { python3 -c "import sys,json;d=json.load(sys.stdin);print($1)"; }
login amina amina@demo.gamber.app; login wanjiru wanjiru@demo.gamber.app; login hospital hospital@demo.gamber.app; login cashier cashier@demo.gamber.app

# Seed one paid order for amina (needed for IDOR checks)
P=$(curl -s "$B/market/products?q=Basmati" | py "d['items'][0]['id']"); BIZ=$(curl -s "$B/market/products?q=Basmati" | py "d['items'][0]['business']['id']")
curl -s -b "$T/amina" "${J[@]}" -d "{\"productId\":\"$P\",\"quantity\":1}" "$B/cart" >/dev/null
REF=$(curl -s -b "$T/amina" "${J[@]}" -d "{\"businessId\":\"$BIZ\"}" "$B/orders/checkout" | py "d['paymentReference']")
curl -s -b "$T/amina" "${J[@]}" -d "{\"method\":\"sandbox\",\"pin\":\"2580\",\"idempotencyKey\":\"probe-$RANDOM-$RANDOM\"}" "$B/payments/$REF/pay" >/dev/null
curl -s -b "$T/amina" "${J[@]}" -d '{"outcome":"approve"}' "$B/payments/$REF/sandbox" >/dev/null
ORDER=$(get amina orders | py "d[0]['id']"); RCPT=$(get amina receipts | py "d[0]['receiptNumber']")
HOSP=$(curl -s "$B/market/businesses?kind=hospital" | py "d['items'][0]['id']")

echo "== A03 Injection (EXPECT 200 with empty/normal results, never 500)"
for q in "' OR 1=1--" "x%' UNION SELECT password_hash FROM users--" "'; DROP TABLE users;--"; do
  r=$(curl -s -G --data-urlencode "q=$q" "$B/market/products"); echo "  q=[$q] -> items=$(echo "$r" | py "len(d['items'])")"; done
echo "  pageSize='1;select 1' -> $(code -G --data-urlencode 'pageSize=1;select 1' "$B/market/products") (EXPECT 400)"
echo "== A07 Authentication (EXPECT 401)"
echo "  no session -> $(code "$B/auth/me")  forged cookie -> $(code -b gamber_session=AAAA "$B/auth/me")  forged bearer -> $(code -H 'authorization: Bearer x' "$B/auth/me")"
echo "== CSRF: cookie write without custom header (EXPECT 403) -> $(code -b "$T/amina" -H content-type:application/json -d '{"all":true}' "$B/notifications/read")"
echo "== A01 Vertical privilege escalation: member -> admin APIs (EXPECT 403)"
for p in admin/members admin/settings admin/revenue admin/audit-logs admin/roles admin/payments; do echo "  $p -> $(code -b "$T/amina" "$B/$p")"; done
echo "== A01 IDOR / horizontal access (EXPECT 403/404)"
echo "  other member's order -> $(code -b "$T/wanjiru" "$B/orders/$ORDER")"
echo "  other member's receipt -> $(code -b "$T/wanjiru" "$B/receipts/$RCPT")"
echo "  other member's payment -> $(code -b "$T/wanjiru" "$B/payments/$REF")"
echo "  member reads hospital reception queue -> $(code -b "$T/amina" "$B/businesses/$HOSP/queue")"
echo "  member opens hospital staff SSE stream -> $(code -m 3 -b "$T/amina" "$B/businesses/$HOSP/queue/stream")"
echo "  cashier reads another business's transactions -> $(code -b "$T/cashier" "$B/businesses/$HOSP/transactions")"
echo "== Mass assignment: owner sends status/ownerId (EXPECT unchanged)"
curl -s -b "$T/hospital" "${J[@]}" -X PATCH -d '{"status":"rejected","ownerId":"00000000-0000-0000-0000-000000000000","description":"probe"}' "$B/businesses/$HOSP" | py "'  status=%s ownerId-changed=%s' % (d.get('status'), d.get('ownerId')=='00000000-0000-0000-0000-000000000000')"
echo "== Business logic: client-supplied discount ignored (EXPECT original discount)"
curl -s -b "$T/wanjiru" "${J[@]}" -d "{\"productId\":\"$P\",\"quantity\":1,\"discountMinor\":99999,\"priceMinor\":1}" "$B/cart" | py "'  cart discount=%s of %s' % (d['groups'][0]['discountMinor'], d['groups'][0]['originalMinor'])"
echo "  negative quantity -> $(code -b "$T/wanjiru" "${J[@]}" -d "{\"productId\":\"$P\",\"quantity\":-5}" "$B/cart") (EXPECT 400)"
echo "  pay someone else's payment -> $(code -b "$T/wanjiru" "${J[@]}" -d '{"method":"sandbox","pin":"2580","idempotencyKey":"probe-xyz-123"}' "$B/payments/$REF/pay") (EXPECT 403/409)"
echo "  forged provider callback -> $(code "${J[@]}" -H 'x-gamber-signature: deadbeef' -d "{\"eventId\":\"e1\",\"reference\":\"$REF\",\"status\":\"succeeded\"}" "$B/payments/callbacks/sandbox") (EXPECT 403)"
echo "== File access (EXPECT 404/403)"
echo "  path traversal -> $(code -b "$T/amina" "$B/files/..%2F..%2Fetc%2Fpasswd")   public path traversal -> $(code --path-as-is "$B/files/public/../../../etc/passwd")"
echo "== Security headers"
echo "  API:"; curl -s -D - -o /dev/null "$B/health" | grep -iE "^(content-security-policy|x-frame-options|strict-transport-security|x-content-type-options|referrer-policy|cross-origin)" | sed 's/^/    /' | cut -c1-110
echo "  WEB:"; curl -s -D - -o /dev/null "$W/" | grep -iE "^(content-security-policy|x-frame-options|strict-transport-security|x-content-type-options|referrer-policy|permissions-policy|x-powered-by)" | sed 's/^/    /' | cut -c1-110
echo "== Session cookie flags"; curl -s -D - -o /dev/null "${J[@]}" -d '{"identifier":"amina@demo.gamber.app","password":"Demo#Gamber2026"}' "$B/auth/login" | grep -i set-cookie | sed 's/gamber_session=[^;]*/gamber_session=<redacted>/; s/^/  /'
echo "== Account enumeration"
echo "  login wrong pw (existing): $(curl -s "${J[@]}" -d '{"identifier":"amina@demo.gamber.app","password":"x"}' "$B/auth/login" | py "d['message']")"
echo "  login unknown user:        $(curl -s "${J[@]}" -d '{"identifier":"nobody@example.com","password":"x"}' "$B/auth/login" | py "d['message']")"
echo "  forgot password unknown:   $(curl -s "${J[@]}" -d '{"identifier":"nobody@example.com"}' "$B/auth/password/forgot")"
echo "  register existing email:   $(curl -s "${J[@]}" -d '{"fullName":"Xx Yy","email":"amina@demo.gamber.app","phone":"+252600000099","password":"Abcdefg123","accountType":"member","acceptTerms":true,"acceptPrivacy":true}' "$B/auth/register" | py "d['message']")"
echo "== Rate limiting: 12 rapid logins (EXPECT 429 after 10)"
printf "  "; for i in $(seq 1 12); do printf "%s " "$(code "${J[@]}" -d '{"identifier":"nobody2@example.com","password":"x"}' "$B/auth/login")"; done; echo
echo "  same, rotating X-Forwarded-For (EXPECT still 429): "; printf "  "; for i in 1 2 3; do printf "%s " "$(code -H "x-forwarded-for: 10.9.$i.1" "${J[@]}" -d '{"identifier":"nobody2@example.com","password":"x"}' "$B/auth/login")"; done; echo
rm -rf "$T"
