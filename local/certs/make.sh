#!/bin/sh
# Makes one certificate that covers every stand-in, and the file that makes Node trust it.
set -e
cd /certs
[ -f ca.pem ] && exit 0
openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -subj /CN=dcp-standins -keyout key.pem -out cert.pem \
  -addext basicConstraints=critical,CA:true \
  -addext subjectAltName=DNS:api.resend.com,DNS:api.openai.com,DNS:api.zerobounce.net
openssl pkcs12 -export -inkey key.pem -in cert.pem -out server.p12 -passout pass:local-only
rm key.pem
chmod 644 server.p12 cert.pem
mv cert.pem ca.pem # last, so an interrupted run starts again
