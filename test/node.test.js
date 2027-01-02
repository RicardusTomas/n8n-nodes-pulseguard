const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { after, before, beforeEach, test } = require('node:test');
const pkg = require('../package.json');
const { PulseGuard } = require('../dist/nodes/PulseGuard/PulseGuard.node.js');
const { PulseGuardApi } = require('../dist/credentials/PulseGuardApi.credentials.js');

const calls = [];
let status = 200;
let baseUrl = '';
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => (body += chunk));
  req.on('end', () => {
    calls.push({ url: req.url, body: JSON.parse(body) });
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(status === 200 ? { ok: true } : { error: 'Trial ended' }));
  });
});
before(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/`;
});
after(() => server.close());
beforeEach(() => {
  calls.length = 0;
  status = 200;
});

// Like n8n: a parameter left untouched has the default of the definition that is visible
function run(params, items = [{}], { version = 2, continueOnFail = false } = {}) {
  const node = new PulseGuard();
  const operation = params.operation ?? 'heartbeat';
  return node.execute.call({
    getInputData: () => items.map((json) => ({ json })),
    getNodeParameter: (name) => {
      const definition = node.description.properties.find(
        (p) => p.name === name && (p.displayOptions?.show?.operation ?? [operation]).includes(operation)
      );
      return params[name] ?? definition?.default;
    },
    getCredentials: async () => ({ baseUrl, monitorToken: ' pg_secret ' }),
    getNode: () => ({ typeVersion: version }),
    getWorkflow: () => ({ name: 'Current workflow' }),
    continueOnFail: () => continueOnFail,
  });
}

test('sends a heartbeat with the credential', async () => {
  assert.deepEqual(await run({}), [[{ json: { ok: true } }]]);
  assert.deepEqual(calls, [{ url: '/api/ingest/pg_secret/heartbeat', body: { message: 'Execution completed' } }]);
});

test('version 1 still uses the token saved in the node', async () => {
  await run({ baseUrl, monitorToken: 'pg_old' }, [{}], { version: 1 });
  assert.equal(calls[0].url, '/api/ingest/pg_old/heartbeat');
  await assert.rejects(run({ baseUrl }, [{}], { version: 1 }), /Token is required/);
});

test('reads the error that n8n hands over', async () => {
  const workflow = { id: '1', name: 'Leads' };
  const report = async (json) => {
    await run({ operation: 'error' }, [json]);
    const { payload, ...rest } = calls.pop().body;
    assert.deepEqual(payload, json);
    return rest;
  };
  assert.deepEqual(
    await report({ execution: { error: { message: 'Boom', httpCode: '429' }, lastNodeExecuted: 'CRM' }, workflow }),
    { message: 'Boom', httpStatus: 429, nodeName: 'CRM', workflowName: 'Leads' }
  );
  assert.deepEqual(await report({ trigger: { error: { message: 'Trigger is down' } }, workflow }), {
    message: 'Trigger is down',
    httpStatus: null,
    workflowName: 'Leads',
  });
  assert.deepEqual(await report({ lead: 'Ana', error: 'Refused' }), {
    message: 'Refused',
    httpStatus: null,
    workflowName: 'Current workflow',
  });
  assert.deepEqual(await report({ lead: 'Ana' }), {
    message: 'Workflow execution failed',
    httpStatus: null,
    workflowName: 'Current workflow',
  });
});

test('what the user typed wins over the incoming error', async () => {
  await run({ operation: 'error', message: 'Mine', httpStatus: 418, lang: 'pt', includePayload: false }, [
    { error: { message: 'Other', status: 500 } },
  ]);
  assert.deepEqual(calls[0].body, {
    message: 'Mine',
    httpStatus: 418,
    workflowName: 'Current workflow',
    lang: 'pt',
  });
});

test('a heartbeat never stops the workflow, and an unsaved lead does', async () => {
  status = 402;
  const failed = { json: { ok: false, error: 'PulseGuard returned HTTP 402: Trial ended' } };
  assert.deepEqual(await run({}), [[failed]]);
  const leads = [{ lead: 'Ana' }, { lead: 'Bia' }];
  calls.length = 0;
  await assert.rejects(run({ operation: 'error' }, leads), /HTTP 402/);
  assert.deepEqual(calls.map((c) => c.body.payload), leads);
  assert.deepEqual(await run({ operation: 'error' }, leads, { continueOnFail: true }), [[failed, failed]]);
});

test('the package has every file that n8n loads', () => {
  const files = [...pkg.n8n.nodes, ...pkg.n8n.credentials];
  for (const file of files) {
    assert.ok(fs.existsSync(path.join(__dirname, '..', file)), file);
    assert.ok(fs.existsSync(path.join(__dirname, '..', path.dirname(file), 'pulseguard.svg')), `icon of ${file}`);
  }
  const { credentials, properties } = new PulseGuard().description;
  const credential = new PulseGuardApi();
  assert.equal(credentials[0].name, credential.name);
  assert.ok(credential.properties.find((p) => p.name === 'monitorToken').typeOptions.password);
  for (const name of ['baseUrl', 'monitorToken']) {
    assert.deepEqual(properties.find((p) => p.name === name).displayOptions.show['@version'], [1]);
  }
});
