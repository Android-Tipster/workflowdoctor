// WorkflowDoctor - browser app, BYOK Anthropic API
// No server, no analytics, no data collection.

const $ = (id) => document.getElementById(id);
const STORAGE_KEY_APIKEY = 'workflowdoctor.apiKey';
const STORAGE_KEY_MODEL = 'workflowdoctor.model';
const STORAGE_KEY_FOCUS = 'workflowdoctor.focus';

const input = $('input');
const apiKeyInput = $('apiKey');
const modelSelect = $('model');
const focusSelect = $('focus');
const auditBtn = $('audit');
const copyBtn = $('copyReport');
const downloadBtn = $('downloadReport');
const statusEl = $('status');
const output = $('output');

let lastReport = '';

// Restore saved settings
apiKeyInput.value = localStorage.getItem(STORAGE_KEY_APIKEY) || '';
modelSelect.value = localStorage.getItem(STORAGE_KEY_MODEL) || 'claude-haiku-4-5-20251001';
focusSelect.value = localStorage.getItem(STORAGE_KEY_FOCUS) || 'full';

apiKeyInput.addEventListener('change', () => {
  localStorage.setItem(STORAGE_KEY_APIKEY, apiKeyInput.value.trim());
});
modelSelect.addEventListener('change', () => {
  localStorage.setItem(STORAGE_KEY_MODEL, modelSelect.value);
});
focusSelect.addEventListener('change', () => {
  localStorage.setItem(STORAGE_KEY_FOCUS, focusSelect.value);
});

$('clearInput').addEventListener('click', () => {
  input.value = '';
  resetOutput();
});

$('exampleN8n').addEventListener('click', () => {
  input.value = JSON.stringify(EXAMPLE_N8N, null, 2);
});

$('exampleZapier').addEventListener('click', () => {
  input.value = JSON.stringify(EXAMPLE_ZAPIER, null, 2);
});

auditBtn.addEventListener('click', runAudit);
copyBtn.addEventListener('click', () => {
  navigator.clipboard.writeText(lastReport);
  setStatus('Report copied to clipboard.', 'ok');
});
downloadBtn.addEventListener('click', () => {
  const blob = new Blob([lastReport], { type: 'text/markdown' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'workflow-audit.md';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
});

function setStatus(msg, kind) {
  statusEl.textContent = msg || '';
  statusEl.className = 'status' + (kind ? ' ' + kind : '');
}

function resetOutput() {
  output.className = 'output empty';
  output.innerHTML = '<div><div style="font-size:40px;margin-bottom:10px">&#128269;</div><div>Paste a workflow and click <strong>Audit workflow</strong>.</div></div>';
  copyBtn.disabled = true;
  downloadBtn.disabled = true;
  lastReport = '';
}

function detectPlatform(parsed) {
  if (!parsed || typeof parsed !== 'object') return 'unknown';
  if (Array.isArray(parsed.nodes) && typeof parsed.connections === 'object') return 'n8n';
  if (parsed.zap_id || parsed.zap || parsed.triggers || parsed.steps) return 'zapier';
  if (parsed.flow && parsed.flow.modules) return 'make';
  if (parsed.name && Array.isArray(parsed.nodes)) return 'n8n';
  return 'unknown';
}

function summariseWorkflow(parsed, platform) {
  const notes = [];
  if (platform === 'n8n') {
    notes.push('Platform: n8n');
    if (parsed.name) notes.push('Name: ' + parsed.name);
    if (Array.isArray(parsed.nodes)) {
      notes.push('Node count: ' + parsed.nodes.length);
      const types = parsed.nodes.map(n => n.type).filter(Boolean);
      const uniq = Array.from(new Set(types));
      notes.push('Node types: ' + uniq.slice(0, 20).join(', ') + (uniq.length > 20 ? ', ...' : ''));
    }
    const connKeys = parsed.connections ? Object.keys(parsed.connections).length : 0;
    notes.push('Connection fan-outs: ' + connKeys);
  } else if (platform === 'zapier') {
    notes.push('Platform: Zapier');
    if (Array.isArray(parsed.steps)) notes.push('Step count: ' + parsed.steps.length);
    if (parsed.title) notes.push('Title: ' + parsed.title);
  } else if (platform === 'make') {
    notes.push('Platform: Make.com');
    if (parsed.flow && Array.isArray(parsed.flow.modules)) {
      notes.push('Module count: ' + parsed.flow.modules.length);
    }
  } else {
    notes.push('Platform: unknown (treated as generic workflow JSON)');
  }
  return notes.join('\n');
}

const FOCUS_INSTRUCTIONS = {
  full: 'Perform a complete audit across reliability, security, cost, and design quality.',
  reliability: 'Focus on reliability and failure modes: silent error swallowing, missing retries, idempotency, race conditions, pagination limits, rate-limit handling, webhook deduplication.',
  security: 'Focus on security and secret handling: hardcoded credentials, tokens in logs, SSRF risk, broad OAuth scopes, unvalidated webhook origins, PII leakage.',
  cost: 'Focus on API and cost concerns: expensive loops, uncapped recursion, redundant API calls, missing caching, pagination cost, webhook storm amplification.'
};

function buildPrompt(workflowJson, platform, focus) {
  const focusLine = FOCUS_INSTRUCTIONS[focus] || FOCUS_INSTRUCTIONS.full;
  return `You are WorkflowDoctor, a senior automation engineer auditing a ${platform} workflow for a solopreneur or small team.

${focusLine}

Return your review as a markdown report with this exact structure:

# Workflow Audit: ${platform}

## Summary
One-paragraph verdict: is this workflow safe to run in production, needs edits, or has critical risk? Maximum 3 sentences.

## Findings
A numbered list of issues you found. For each, use this format:

### Finding N: Short title
**Severity:** (use one: High, Medium, Low)
**Where:** name or id of the node or step, or "workflow-level"
**What goes wrong:** one or two plain sentences.
**Fix:** specific, actionable fix. Name the exact node setting, option, or code change.

Group findings so High severity comes first, then Medium, then Low. Aim for 4 to 8 findings total. Do not invent issues to pad the list. If the workflow is actually healthy in an area, say so in the Summary and move on.

## Improvements Beyond Bugs
Two to four suggestions to make the workflow more maintainable, observable, or cheaper even if nothing is broken.

## What Looks Good
One short paragraph naming anything the workflow does well. Be honest. If nothing stands out, say so in one line.

Tone: direct, specific, no hedging, no filler. Call out exact node names or step names from the JSON.

Workflow JSON:
\`\`\`json
${workflowJson}
\`\`\`
`;
}

async function runAudit() {
  const raw = input.value.trim();
  const apiKey = apiKeyInput.value.trim();
  const model = modelSelect.value;
  const focus = focusSelect.value;

  if (!raw) {
    setStatus('Paste a workflow JSON first.', 'error');
    return;
  }
  if (!apiKey || !apiKey.startsWith('sk-ant')) {
    setStatus('Add your Anthropic API key in Settings. It starts with sk-ant.', 'error');
    return;
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    setStatus('Not valid JSON: ' + e.message, 'error');
    return;
  }

  const platform = detectPlatform(parsed);
  const summary = summariseWorkflow(parsed, platform);

  setStatus('Running ' + platform + ' audit with ' + model + '... (this can take 10 to 40 seconds)');
  auditBtn.disabled = true;
  copyBtn.disabled = true;
  downloadBtn.disabled = true;
  output.className = 'output';
  output.innerHTML = '<div class="muted"><span class="spinner"></span>Auditing ' + platform + ' workflow. ' + escapeHtml(summary).replace(/\n/g, '<br>') + '</div>';

  const prompt = buildPrompt(JSON.stringify(parsed, null, 2), platform, focus);

  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify({
        model: model,
        max_tokens: 4000,
        messages: [{ role: 'user', content: prompt }]
      })
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error('API ' + res.status + ': ' + text.slice(0, 300));
    }
    const data = await res.json();
    const report = (data.content && data.content[0] && data.content[0].text) || '';
    if (!report) throw new Error('Empty response from API.');

    lastReport = report;
    output.innerHTML = renderMarkdown(report);
    setStatus('Audit complete. ' + report.length + ' characters.', 'ok');
    copyBtn.disabled = false;
    downloadBtn.disabled = false;
  } catch (e) {
    output.innerHTML = '<div class="muted">Audit failed: ' + escapeHtml(e.message) + '</div>';
    setStatus('Error: ' + e.message, 'error');
  } finally {
    auditBtn.disabled = false;
  }
}

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

// Very small markdown renderer. Not a full spec, just what the prompt produces.
function renderMarkdown(md) {
  const lines = md.split('\n');
  let html = '';
  let inCode = false;
  let codeLang = '';
  let codeBuf = [];
  let inList = null; // 'ul' or 'ol'

  const flushList = () => {
    if (inList) { html += '</' + inList + '>'; inList = null; }
  };

  for (const raw of lines) {
    if (raw.startsWith('```')) {
      if (inCode) {
        html += '<pre><code>' + escapeHtml(codeBuf.join('\n')) + '</code></pre>';
        inCode = false; codeBuf = []; codeLang = '';
      } else {
        flushList();
        inCode = true;
        codeLang = raw.slice(3).trim();
      }
      continue;
    }
    if (inCode) { codeBuf.push(raw); continue; }

    if (/^\s*$/.test(raw)) { flushList(); html += ''; continue; }

    if (raw.startsWith('### ')) { flushList(); html += '<h3>' + applyInline(raw.slice(4)) + '</h3>'; continue; }
    if (raw.startsWith('## ')) { flushList(); html += '<h2>' + applyInline(raw.slice(3)) + '</h2>'; continue; }
    if (raw.startsWith('# ')) { flushList(); html += '<h1>' + applyInline(raw.slice(2)) + '</h1>'; continue; }

    const olMatch = raw.match(/^\s*(\d+)\.\s+(.*)$/);
    const ulMatch = raw.match(/^\s*[-*]\s+(.*)$/);
    if (olMatch) {
      if (inList !== 'ol') { flushList(); html += '<ol>'; inList = 'ol'; }
      html += '<li>' + applyInline(olMatch[2]) + '</li>';
      continue;
    }
    if (ulMatch) {
      if (inList !== 'ul') { flushList(); html += '<ul>'; inList = 'ul'; }
      html += '<li>' + applyInline(ulMatch[1]) + '</li>';
      continue;
    }

    flushList();
    html += '<p>' + applyInline(raw) + '</p>';
  }
  if (inCode) { html += '<pre><code>' + escapeHtml(codeBuf.join('\n')) + '</code></pre>'; }
  flushList();
  return html;
}

function applyInline(text) {
  let t = escapeHtml(text);
  t = t.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  t = t.replace(/`([^`]+)`/g, '<code>$1</code>');
  // Severity colouring
  t = t.replace(/Severity:(?:\s|&nbsp;)*<strong>?(High|Medium|Low)<\/strong>?/gi, (_m, sev) => {
    const cls = sev.toLowerCase() === 'high' ? 'severity-high' : (sev.toLowerCase() === 'medium' ? 'severity-med' : 'severity-low');
    return 'Severity: <span class="' + cls + '">' + sev + '</span>';
  });
  return t;
}

// Example fixtures
const EXAMPLE_N8N = {
  "name": "New Stripe Lead to Slack and Google Sheets",
  "nodes": [
    { "id": "1", "name": "Stripe Trigger", "type": "n8n-nodes-base.stripeTrigger", "parameters": { "events": ["customer.created"] } },
    { "id": "2", "name": "Set Data", "type": "n8n-nodes-base.set", "parameters": { "values": { "string": [{ "name": "email", "value": "={{$json.data.object.email}}" }] } } },
    { "id": "3", "name": "Google Sheets Append", "type": "n8n-nodes-base.googleSheets", "parameters": { "operation": "append", "sheetId": "1AbCxxxxx", "range": "A:C" } },
    { "id": "4", "name": "Slack Send", "type": "n8n-nodes-base.slack", "parameters": { "channel": "#leads", "text": "={{$json.email}} just paid" } },
    { "id": "5", "name": "IF", "type": "n8n-nodes-base.if", "parameters": { "conditions": { "string": [{ "value1": "={{$json.email}}", "operation": "contains", "value2": "@gmail.com" }] } } }
  ],
  "connections": {
    "Stripe Trigger": { "main": [[{ "node": "Set Data", "type": "main", "index": 0 }]] },
    "Set Data": { "main": [[{ "node": "Google Sheets Append", "type": "main", "index": 0 }]] },
    "Google Sheets Append": { "main": [[{ "node": "IF", "type": "main", "index": 0 }]] },
    "IF": { "main": [[{ "node": "Slack Send", "type": "main", "index": 0 }], []] }
  }
};

const EXAMPLE_ZAPIER = {
  "title": "Typeform to HubSpot + follow-up email",
  "triggers": [{ "app": "typeform", "event": "new_entry", "form_id": "abc123" }],
  "steps": [
    { "app": "formatter", "action": "text.trim", "input": "{{trigger.email}}" },
    { "app": "hubspot", "action": "create_or_update_contact", "email": "{{step1}}", "lifecycle": "lead" },
    { "app": "gmail", "action": "send_email", "to": "{{step1}}", "subject": "Thanks for signing up", "body_plain": "Hi, thanks for your interest." },
    { "app": "paths", "type": "filter", "only_continue_if": "domain != gmail.com" }
  ]
};
