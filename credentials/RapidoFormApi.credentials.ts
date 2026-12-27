/** @format */

import type {
  IAuthenticateGeneric,
  ICredentialTestRequest,
  ICredentialType,
  INodeProperties,
} from 'n8n-workflow';

export class RapidoFormApi implements ICredentialType {
  name = 'rapidoFormApi';
  displayName = 'RapidoForm API';
  icon = 'file:../nodes/RapidoForm/rapidoform.svg' as const;
  documentationUrl = 'https://github.com/cinchdatasolutions/n8n-nodes-rapidoform#readme';
  properties: INodeProperties[] = [
    {
      displayName: 'Email',
      name: 'email',
      type: 'string',
      default: '',
      required: true,
    },
    {
      displayName: 'API Key',
      name: 'apiKey',
      type: 'string',
      typeOptions: { password: true },
      default: '',
      required: true,
    },
  ];
  authenticate: IAuthenticateGeneric = {
    type: 'generic',
    properties: {
      headers: {
        'X-EMAIL': '={{$credentials.email}}',
        'X-API-KEY': '={{$credentials.apiKey}}',
      },
    },
  };
  test: ICredentialTestRequest = {
    request: {
      baseURL: 'https://www.rapidoform.com/be/api',
      url: '/surveys/1',
      method: 'GET',
      disableFollowRedirect: true,
      timeout: 15000,
    },
  };
}
