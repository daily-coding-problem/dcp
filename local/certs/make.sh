#!/bin/sh
# Makes one certificate that covers every stand-in, and the files that make Java and Node trust it.
set -e
cd /certs
[ -f trust.p12 ] && exit 0
rm -f server.p12 ca.pem trust.tmp
keytool -genkeypair -alias standins -keyalg RSA -keysize 2048 -validity 3650 -dname CN=dcp-standins \
  -ext bc=ca:true -ext san=dns:api.resend.com,dns:api.openai.com,dns:api.zerobounce.net \
  -storetype PKCS12 -keystore server.p12 -storepass local-only
keytool -exportcert -rfc -alias standins -keystore server.p12 -storepass local-only -file ca.pem
keytool -importcert -noprompt -alias standins -file ca.pem -storetype PKCS12 -keystore trust.tmp -storepass local-only
chmod 644 server.p12 ca.pem trust.tmp
mv trust.tmp trust.p12 # last, so an interrupted run starts again
