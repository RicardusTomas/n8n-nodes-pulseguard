# n8n-nodes-pulseguard

Official community node for [PulseGuard](https://www.pulseguard.com.br) that lets n8n workflows send **heartbeats** (business-hours Dead Man's Switch silence detection) and **report errors with saved JSON payloads** for plain-language AI diagnosis and 1-click lead replay.

[![npm version](https://img.shields.io/npm/v/n8n-nodes-pulseguard.svg)](https://www.npmjs.com/package/n8n-nodes-pulseguard)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

## Why PulseGuard?

Standard n8n Error Triggers catch runtime crashes, but they never fire when:
- A webhook disconnects or an upstream form stops sending leads (zero-error silence)
- A workflow stays inactive after an edit
- An OAuth token expires overnight (`Meta OAuthException 190`, Gmail `invalid_grant`)

PulseGuard monitors workflow silence during business hours, translates cryptic HTTP/OAuth errors into plain-language recovery steps in **6 languages** (`en`, `pt`, `es`, `fr`, `de`, `it`), and saves failed payloads in a **1-click Replay Vault**.

## Operations

- **Send Heartbeat**: resets the monitor silence timer at the end of a workflow.
- **Report Error**: sends the error message, HTTP status, language (`en`, `pt`, `es`, `fr`, `de`, `it`), and incoming JSON payload straight into the PulseGuard Replay Vault.

## Install inside self-hosted n8n (2 minutes)

1. Go to **Settings -> Community Nodes -> Install**.
2. Enter `n8n-nodes-pulseguard` and confirm.
3. Add the **PulseGuard** node to any workflow or Error Trigger workflow and paste your **Monitor Token** (`pg_...`) from [www.pulseguard.com.br](https://www.pulseguard.com.br).

## Free Reusable 7-Node Error Handler Template

This repository also includes a drop-in Error Workflow template in [`templates/pulseguard-error-handler-7-nodes.json`](templates/pulseguard-error-handler-7-nodes.json) featuring:
- **Strict allowlist & URL token scrubbing** (plus `redactorVersion` tracking so missing vs. redacted fields are never ambiguous)
- **Secret redaction** before payloads leave n8n
- **AI root-cause formatting** via PulseGuard + an automatic **raw fallback alert branch** for Slack/Discord/webhooks so an external outage never silences your alerts

## Helpful Links (Free, No Login Required)

- **Instant AI Error Diagnostic Workbench:** https://www.pulseguard.com.br
- **32 n8n & Make Troubleshooting Guides:** https://www.pulseguard.com.br/errors
- **Templates & Blueprints:** https://www.pulseguard.com.br/templates
- **npm Package:** https://www.npmjs.com/package/n8n-nodes-pulseguard

## Development & Test

```bash
npm install
npm run build
npm test
```

## License

MIT
