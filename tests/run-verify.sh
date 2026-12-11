set -e
cd /opt/northaigc/app
echo "=== restart with new cleaner ==="
pm2 restart north-api >/dev/null 2>&1
sleep 3
rm -f /opt/northaigc/backups/fix-verify/style.log /opt/northaigc/backups/fix-verify/asset-consistency.log /opt/northaigc/backups/fix-verify/variant-ab.log
echo "=== 1/3 style matrix ==="
node tests/style-verify.js > /opt/northaigc/backups/fix-verify/style.log 2>&1 || echo "style matrix failed"
echo "=== 2/3 asset consistency + skill toggle ==="
node tests/asset-consistency.js > /opt/northaigc/backups/fix-verify/asset-consistency.log 2>&1 || echo "consistency failed"
echo "=== 3/3 variant A/B ==="
node tests/variant-ab.js > /opt/northaigc/backups/fix-verify/variant-ab.log 2>&1 || echo "variant ab failed"
echo ALLRUNNER-DONE