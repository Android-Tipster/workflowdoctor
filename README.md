# WorkflowDoctor

Audit your n8n, Zapier, and Make.com workflows with Claude. Paste the JSON, get a markdown report back covering failure modes, idempotency gaps, security risks, cost blind spots, and specific fixes.

**Live:** https://workflowdoctor.surge.sh

## What it is

A single-page static web app. No server, no tracking, no database. You paste a workflow JSON, the app calls Anthropic's Messages API directly from your browser with your API key, and Claude returns a prioritised audit report.

## Why it exists

Every other "workflow validator" in the n8n ecosystem validates data INSIDE a workflow at runtime. None of them audit the workflow DESIGN itself. That gap is the one this tool fills.

If you are building flows for clients, WorkflowDoctor is the second pair of eyes that catches:

- Silent error swallowing in IF and Switch branches
- Missing retries on flaky third-party APIs
- Missing idempotency when the same payload runs twice
- Tokens and credentials leaking into logs
- Pagination loops that blow out your API quota
- Webhook deduplication gaps

## How to use it

1. Open https://workflowdoctor.surge.sh
2. Click Settings and paste your Anthropic API key (sk-ant-...)
3. Paste your workflow JSON (export from n8n or Zapier)
4. Pick Full audit or a focused review (reliability, security, cost)
5. Click Audit workflow
6. Download or copy the markdown report

Your API key is stored in browser localStorage only. The workflow JSON is sent to Anthropic's API for the review; it is not sent anywhere else.

## Supported inputs

| Platform | How to export |
|----------|---------------|
| n8n | Open a workflow, click the menu, Download |
| Zapier | Zap settings, Export as JSON (beta) |
| Make.com | Scenario, Export blueprint |
| Any | Paste any workflow JSON, the auditor adapts |

## Running locally

```
git clone https://github.com/Android-Tipster/workflowdoctor.git
cd workflowdoctor
python -m http.server 8080
# Open http://localhost:8080
```

No build step. Just HTML, CSS, and vanilla JS.

## Privacy

- Your API key lives only in your browser's localStorage
- The workflow JSON is sent to `api.anthropic.com/v1/messages` over HTTPS
- No analytics, no cookies, no server-side logging
- The GitHub repository and surge.sh host the static files only

## License

MIT. Fork it, improve it, sell it, whatever helps.

## Roadmap

- [ ] Add a sharable report link (client-side encoded in URL)
- [ ] Add comparison mode: audit two versions of the same workflow and diff the findings
- [ ] Add a "fix it for me" mode that outputs a patched workflow JSON
- [ ] Paid hosted tier with a managed API key for users who want zero setup
