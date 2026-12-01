#!/bin/sh

if [ "${ENV}" = "PROD" ]; then
    echo "Starting the application in production mode"
    # Content-Security-Policy header from CSP_MODE and the VITE_* URLs.
    node /app/csp.mjs serve-config /app/serve.json
    serve ./dist -p 4000 --single --config /app/serve.json
else
    pwd
    ls -l
    whoami
    echo $UID
    echo "Starting the application in dev mode"
    npm run dev
fi

