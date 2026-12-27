/** @format */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {
  RapidoFormTrigger,
  formatAnswers,
} = require('../dist/nodes/RapidoForm/RapidoFormTrigger.node.js');
const node = new RapidoFormTrigger();
const hooks = node.webhookMethods.default;
function context() {
  const apiKey = crypto.randomUUID();
  const items = [];
  const ctx = {
    getCredentials: async () => ({ apiKey }),
    getNodeParameter: (n) => (n === 'formId' ? '42' : true),
    getNodeWebhookUrl: () => 'https://sandbox.example.test/qa',
    helpers: {
      httpRequestWithAuthentication: async (name, opts) => {
        assert.equal(name, 'rapidoFormApi');
        assert.equal(opts.disableFollowRedirect, true);
        const p = new URL(opts.url);
        assert.equal(p.origin, 'https://www.rapidoform.com');
        if (opts.method === 'POST')
          items.push({
            ...opts.body,
            _id: crypto.randomBytes(12).toString('hex'),
            verifySSL: true,
            isWebhookOn: true,
          });
        if (opts.method === 'DELETE') {
          const i = items.findIndex((h) => p.pathname.endsWith('/' + h._id));
          assert(i >= 0);
          items.splice(i, 1);
        }
        return { ErrorCode: 'SUCCESS', Data: [{ webhookInfo: items }] };
      },
    },
  };
  return { ctx, items };
}
test('pagination reads the entire catalog and identifies forms with duplicate titles', async () => {
  const { ctx } = context();
  let calls = 0;
  ctx.helpers.httpRequestWithAuthentication = async (_, opt) => {
    const page = Number(opt.url.split('/').pop());
    calls++;
    return {
      ErrorCode: 'SUCCESS',
      Data: [
        {
          surveys: Array.from({ length: page === 3 ? 1 : 10 }, (_, i) => ({
            _id: (page - 1) * 10 + i + 1,
            SurveyName: 'same',
          })),
          totalSurveys: 21,
        },
      ],
    };
  };
  const data = await node.methods.loadOptions.getForms.call(ctx);
  assert.equal(data.length, 21);
  assert.equal(calls, 3);
  assert.equal(data[20].value, '21');
});
test('one authenticated registration for repeated setup, delete only the matching hook', async () => {
  const { ctx, items } = context();
  items.push({ webhookUrl: 'https://unrelated.example.test', surveyId: '42' });
  assert.equal(await hooks.checkExists.call(ctx), false);
  assert(await hooks.create.call(ctx));
  assert(await hooks.checkExists.call(ctx));
  assert(await hooks.create.call(ctx));
  assert.equal(items.length, 2);
  assert(await hooks.delete.call(ctx));
  assert(await hooks.delete.call(ctx));
  assert.equal(items.length, 1);
});
test('never replace or remove a subscription with different signing settings', async () => {
  const { ctx, items } = context();
  await hooks.create.call(ctx);
  items[0].webhookSecret = crypto.randomUUID();
  for (const name of ['checkExists', 'create', 'delete'])
    await assert.rejects(hooks[name].call(ctx));
  assert.equal(items.length, 1);
});
test('signed payload required, preserving duplicates, lists, false and zero', async () => {
  const { ctx, items } = context();
  await hooks.create.call(ctx);
  const rows = [0, false, ['A', 'B'], ''].map((response, i) => ({
    _id: 42,
    surveyName: 'QA',
    title: i < 2 ? 'Score' : 'Pick',
    response,
  }));
  const rawBody = Buffer.from(JSON.stringify(rows, null, 2));
  const signature = crypto
    .createHmac('sha256', items[0].webhookSecret)
    .update(rawBody)
    .digest('base64');
  let status;
  ctx.getBodyData = () => rows;
  ctx.getHeaderData = () => ({ 'rapidoreach-signature': signature });
  ctx.getRequestObject = () => ({ rawBody });
  ctx.getResponseObject = () => ({
    status(n) {
      status = n;
      return { end() {} };
    },
  });
  const result = await node.webhook.call(ctx);
  assert.deepEqual(result.workflowData[0][0].json, {
    Score: 0,
    'Score (2)': false,
    Pick: ['A', 'B'],
    'Pick (2)': '',
  });
  assert.equal(formatAnswers(rows, false, false).answers.length, 4);
  assert.equal(formatAnswers(rows, true, false).formId, '42');
  ctx.getHeaderData = () => ({});
  assert.equal((await node.webhook.call(ctx)).noWebhookResponse, true);
  assert.equal(status, 401);
});
test('failure from service and invalid form are explicit', async () => {
  const { ctx } = context();
  ctx.helpers.httpRequestWithAuthentication = async () => ({
    ErrorCode: 'ERROR',
  });
  await assert.rejects(hooks.create.call(ctx), /form creator/);
  ctx.getNodeParameter = () => '';
  await assert.rejects(hooks.checkExists.call(ctx), /valid RapidoForm/);
});
test('requires HTTPS and creates a signed subscription through the dedicated route', async () => {
  const { ctx, items } = context();
  const normal = ctx.getNodeWebhookUrl;
  ctx.getNodeWebhookUrl = () => 'http://localhost:5678/webhook-test/test';
  await assert.rejects(hooks.create.call(ctx), /public HTTPS/);
  assert.equal(items.length, 0);
  ctx.getNodeWebhookUrl = normal;
  const request = ctx.helpers.httpRequestWithAuthentication;
  ctx.helpers.httpRequestWithAuthentication = async (name, opts) => {
    if (opts.method === 'POST') {
      assert.equal(new URL(opts.url).pathname, '/be/api/webhook/signed');
      assert.equal(opts.body.webhookSecret.length, 64);
    }
    return request(name, opts);
  };
  await hooks.create.call(ctx);
  assert.equal(items.length, 1);
  items[0].isWebhookOn = false;
  await assert.rejects(hooks.checkExists.call(ctx), /paused/);
  await hooks.delete.call(ctx);
  assert.equal(items.length, 0);
});
test('two simultaneous registrations found for one URL need a decision before removal', async () => {
  const { ctx, items } = context();
  await hooks.create.call(ctx);
  items.push({ ...items[0], _id: crypto.randomBytes(12).toString('hex') });
  await assert.rejects(hooks.delete.call(ctx), /More than one webhook/);
  assert.equal(items.length, 2);
});
test('manual execution verifies the URL n8n serves even when its normal URL points to the active workflow', async () => {
  const { ctx, items } = context();
  const editor = 'https://sandbox.example.test/webhook-test/submission';
  const live = 'https://sandbox.example.test/webhook/submission';
  ctx.getNodeWebhookUrl = () => editor;
  await hooks.create.call(ctx);
  const rows = [{ _id: 42, title: 'Score', response: 0 }];
  const rawBody = Buffer.from(JSON.stringify(rows));
  const signature = crypto
    .createHmac('sha256', items[0].webhookSecret)
    .update(rawBody)
    .digest('base64');
  let status;
  const inbound = {
    ...ctx,
    getNodeWebhookUrl: () => live,
    getWebhookResourceUrl: () => editor,
    getHeaderData: () => ({ 'rapidoreach-signature': signature }),
    getRequestObject: () => ({ rawBody }),
    getBodyData: () => rows,
    getResponseObject: () => ({
      status(n) {
        status = n;
        return { end() {} };
      },
    }),
  };
  const response = await node.webhook.call(inbound);
  assert.deepEqual(response.workflowData[0][0].json, { Score: 0 });
  inbound.getWebhookResourceUrl = () => live;
  assert((await node.webhook.call(inbound)).noWebhookResponse);
  assert.equal(status, 401);
});

test('optional metadata preserves repeated labels in detailed output', async () => {
  const { ctx, items } = context();
  await hooks.create.call(ctx);
  const rows = [0, false].map(response => ({
    _id: 42, surveyName: 'Example', title: 'Question', response,
  }));
  const rawBody = Buffer.from(JSON.stringify(rows));
  const signature = crypto.createHmac('sha256', items[0].webhookSecret)
    .update(rawBody).digest('base64');
  ctx.getRequestObject = () => ({ rawBody });
  ctx.getHeaderData = () => ({ 'rapidoreach-signature': signature });
  ctx.getBodyData = () => rows;
  ctx.getNodeParameter = key => ({
    formId: '42', simplify: false, options: { onlyAnswers: false },
  })[key];
  assert.deepEqual((await node.webhook.call(ctx)).workflowData[0][0].json, {
    formId: '42', formName: 'Example',
    answers: [{ title: 'Question', response: 0 }, { title: 'Question', response: false }],
  });
  assert.equal(rows[0]._id, 42);
});
