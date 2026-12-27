/** @format */

import { createHmac, timingSafeEqual } from 'node:crypto';
import { NodeConnectionTypes, UserError } from 'n8n-workflow';
import type {
  IDataObject,
  IHookFunctions,
  ILoadOptionsFunctions,
  INodePropertyOptions,
  INodeType,
  INodeTypeDescription,
  IWebhookFunctions,
  IWebhookResponseData,
} from 'n8n-workflow';

const base = 'https://www.rapidoform.com/be/api';
const credentials = 'rapidoFormApi';
type Context = IHookFunctions | ILoadOptionsFunctions;

async function api(
  ctx: Context,
  path: string,
  method: 'GET' | 'POST' | 'DELETE' = 'GET',
  body?: IDataObject,
) {
  const response = await ctx.helpers.httpRequestWithAuthentication.call(
    ctx,
    credentials,
    {
      url: base + path,
      method,
      body,
      json: true,
      timeout: 20000,
      disableFollowRedirect: true,
    },
  );
  if (
    response?.ErrorCode !== 'SUCCESS' ||
    !Array.isArray(response.Data) ||
    !response.Data[0]
  ) {
    throw new UserError(
      'Check your RapidoForm credentials and use the form creator’s writable owner or admin account.',
    );
  }
  return response.Data[0];
}

function formId(ctx: IHookFunctions | IWebhookFunctions) {
  const value = String(ctx.getNodeParameter('formId'));
  if (!/^[1-9]\d{0,14}$/.test(value))
    throw new UserError('Choose a valid RapidoForm form.');
  return value;
}

async function callback(ctx: IHookFunctions | IWebhookFunctions) {
  // During delivery getNodeWebhookUrl always points to the active workflow.
  // Match the actual endpoint, including n8n's separate editor test listener.
  const url =
    'getWebhookResourceUrl' in ctx
      ? ctx.getWebhookResourceUrl('default')
      : ctx.getNodeWebhookUrl('default');
  if (!url || !url.startsWith('https://'))
    throw new UserError(
      'Configure public HTTPS URLs for both the n8n editor and webhooks. Local HTTP test URLs cannot receive RapidoForm submissions.',
    );
  const { apiKey } = await ctx.getCredentials(credentials);
  if (typeof apiKey !== 'string' || !apiKey)
    throw new UserError('Set the RapidoForm API key.');
  const id = formId(ctx);
  const secret = createHmac('sha256', apiKey)
    .update(JSON.stringify(['rapidoform-n8n', id, url]))
    .digest('hex');
  return { url, id, secret };
}

interface Hook {
  _id: string;
  webhookUrl: string;
  surveyId: string;
  isWebhookOn: boolean;
  verifySSL: boolean;
  webhookSecret: string;
}
function findHook(data: { webhookInfo?: Hook[] }, id: string, url: string) {
  if (!Array.isArray(data.webhookInfo))
    throw new UserError('RapidoForm returned an incomplete webhook list.');
  const hits = data.webhookInfo.filter(
    (h) => h.surveyId === id && h.webhookUrl === url,
  );
  if (hits.length > 1)
    throw new UserError(
      'More than one webhook targets this workflow. Review the form’s webhooks before activating it again.',
    );
  if (hits.length && !/^[a-f\d]{24}$/i.test(hits[0]._id))
    throw new UserError('The webhook ID was not confirmed.');
  return hits[0] as Hook | undefined;
}
function checkHook(hook: Hook, secret: string) {
  if (!hook.isWebhookOn || !hook.verifySSL || hook.webhookSecret !== secret)
    throw new UserError(
      'An existing webhook for this URL is paused or has different security settings. Check it in RapidoForm before retrying.',
    );
}
async function list(ctx: IHookFunctions, id: string, url: string) {
  return findHook(await api(ctx, '/webhook/info/' + id), id, url);
}

async function getForms(this: ILoadOptionsFunctions) {
  const forms = new Map<string, INodePropertyOptions>();
  for (let page = 1; page <= 100; page++) {
    const { surveys, totalSurveys } = await api(this, '/surveys/' + page);
    if (!Array.isArray(surveys) || !Number.isSafeInteger(totalSurveys))
      throw new UserError('Unable to read the form list. Refresh to try again.');
    for (const row of surveys) {
      const id = String(row._id);
      forms.set(id, {
        name: (row.SurveyName || 'Untitled form') + ' (' + id + ')',
        value: id,
      });
    }
    if (forms.size === totalSurveys) return [...forms.values()];
    if (!surveys.length || totalSurveys > 1000) break;
  }
  throw new UserError(
    'The form list changed or exceeds 1,000 forms. Enter the form ID using an expression.',
  );
}

export function formatAnswers(
  rows: IDataObject[],
  simplify: boolean,
  onlyAnswers: boolean,
): IDataObject {
  const first = rows[0];
  const metadata = onlyAnswers
    ? {}
    : { formId: String(first._id), formName: first.surveyName };
  if (!simplify)
    return {
      ...metadata,
      answers: rows.map((row) => {
        const answer = { ...row };
        delete answer._id;
        delete answer.surveyName;
        return answer;
      }),
    };
  const answers: IDataObject = {};
  for (const [i, row] of rows.entries()) {
    const label = String(row.title || 'Question ' + (i + 1));
    let key = label,
      occurrence = 1;
    while (key in answers) key = label + ' (' + ++occurrence + ')';
    answers[key] = row.response ?? null;
  }
  return onlyAnswers ? answers : { ...metadata, answers };
}

export class RapidoFormTrigger implements INodeType {
  description: INodeTypeDescription = {
    displayName: 'RapidoForm Trigger',
    name: 'rapidoFormTrigger',
    icon: { light: 'file:rapidoform.svg', dark: 'file:rapidoform.dark.svg' },
    subtitle: '={{$parameter["formId"]}}',
    group: ['trigger'],
    version: 1,
    description: 'Start a workflow when a RapidoForm submission arrives',
    defaults: { name: 'RapidoForm Trigger' },
    inputs: [],
    outputs: [NodeConnectionTypes.Main],
    credentials: [{ name: credentials, required: true }],
    webhooks: [
      {
        name: 'default',
        httpMethod: 'POST',
        responseMode: 'onReceived',
        path: 'submission',
      },
    ],
    properties: [
      {
        displayName: 'Form Name or ID',
        name: 'formId',
        type: 'options',
        typeOptions: { loadOptionsMethod: 'getForms' },
        default: '',
        required: true,
        description:
          'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
      },
      {
        displayName: 'Simplify Answers',
        name: 'simplify',
        type: 'boolean',
        default: true,
        description:
          'Whether to use question titles as keys, numbering duplicate titles',
      },
      {
        displayName: 'Additional Options',
        name: 'options',
        type: 'collection',
        placeholder: 'Add option',
        default: {},
        options: [
          {
            displayName: 'Only Answers',
            name: 'onlyAnswers',
            type: 'boolean',
            default: true,
            description: 'Whether to omit the form ID and name',
          },
        ],
      },
    ],
  };
  methods = { loadOptions: { getForms } };
  webhookMethods = {
    default: {
      async checkExists(this: IHookFunctions) {
        const { url, id, secret } = await callback(this);
        const hook = await list(this, id, url);
        if (!hook) return false;
        checkHook(hook, secret);
        return true;
      },
      async create(this: IHookFunctions) {
        const { url, id, secret } = await callback(this);
        const found = await list(this, id, url);
        const hook =
          found ??
          findHook(
            await api(this, '/webhook/signed', 'POST', {
              surveyId: id,
              webhookUrl: url,
              webhookSecret: secret,
            }),
            id,
            url,
          );
        if (!hook)
          throw new UserError(
            'Could not confirm registration. Check RapidoForm webhooks before retrying.',
          );
        checkHook(hook, secret);
        return true;
      },
      async delete(this: IHookFunctions) {
        const { url, id, secret } = await callback(this);
        const hook = await list(this, id, url);
        if (hook) {
          if (hook.webhookSecret !== secret)
            throw new UserError(
              'Webhook ownership changed. Review webhooks in RapidoForm.',
            );
          await api(this, '/webhook/' + hook._id, 'DELETE');
        }
        return true;
      },
    },
  };
  async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
    const { secret, id } = await callback(this);
    const req = this.getRequestObject() as { rawBody?: Buffer };
    const signature = this.getHeaderData()['rapidoreach-signature'];
    const reject = (code: number) => {
      this.getResponseObject().status(code).end();
      return { noWebhookResponse: true };
    };
    if (typeof signature !== 'string' || !Buffer.isBuffer(req.rawBody))
      return reject(401);
    const expected = createHmac('sha256', secret)
      .update(req.rawBody)
      .digest('base64');
    const received = Buffer.from(signature);
    if (
      received.length !== expected.length ||
      !timingSafeEqual(received, Buffer.from(expected))
    )
      return reject(401);
    const rows = this.getBodyData();
    if (
      !Array.isArray(rows) ||
      !rows.length ||
      rows.some((row) => String(row?._id) !== id)
    )
      return reject(400);
    const payload = formatAnswers(
      rows,
      !!this.getNodeParameter('simplify'),
      (this.getNodeParameter('options', {}) as IDataObject).onlyAnswers !== false,
    );
    return { workflowData: [[{ json: payload }]] };
  }
}
