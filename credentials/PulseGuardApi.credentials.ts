export class PulseGuardApi {
  name = 'pulseGuardApi';
  displayName = 'PulseGuard API';
  documentationUrl = 'https://www.pulseguard.com.br/templates';
  icon = 'file:pulseguard.svg';

  properties = [
    {
      displayName: 'Monitor Token',
      name: 'monitorToken',
      type: 'string',
      typeOptions: { password: true },
      default: '',
      required: true,
      placeholder: 'pg_...',
      description: 'Token of one monitor, copied from the PulseGuard console. Create one credential per monitor.',
    },
    {
      displayName: 'PulseGuard URL',
      name: 'baseUrl',
      type: 'string',
      default: 'https://www.pulseguard.com.br',
      required: true,
      description: 'Change it only if you run your own PulseGuard server',
    },
  ];

  // Only checks the token: it does not count as a signal of the workflow
  test = {
    request: {
      baseURL: '={{$credentials.baseUrl.replace(/\\/+$/, "")}}',
      url: '=/api/ingest/{{encodeURIComponent($credentials.monitorToken.trim())}}',
    },
  };
}
