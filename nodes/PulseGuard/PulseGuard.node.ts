interface NodeProperty {
  displayName: string;
  name: string;
  type: string;
  default: unknown;
  required?: boolean;
  description?: string;
  placeholder?: string;
  options?: Array<{ name: string; value: string; description?: string }>;
  displayOptions?: {
    show?: Record<string, unknown[]>;
  };
}

interface NodeExecutionContext {
  getInputData(): Array<{ json: Record<string, unknown> }>;
  getNodeParameter(name: string, itemIndex: number, fallback?: unknown): unknown;
}

export class PulseGuard {
  description = {
    displayName: 'PulseGuard',
    name: 'pulseGuard',
    group: ['transform'],
    version: 1,
    subtitle: '={{$parameter["operation"]}}',
    description:
      'Send heartbeats and capture errors in PulseGuard for silence detection, AI diagnostics, and 1-click replay.',
    defaults: {
      name: 'PulseGuard',
    },
    inputs: ['main'],
    outputs: ['main'],
    properties: [
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        options: [
          {
            name: 'Send Heartbeat',
            value: 'heartbeat',
            description: 'Record a healthy execution to reset the silence watchdog timer.',
          },
          {
            name: 'Report Error',
            value: 'error',
            description: 'Capture a failed execution and payload for AI diagnosis and 1-click replay.',
          },
        ],
        default: 'heartbeat',
      },
      {
        displayName: 'PulseGuard Base URL',
        name: 'baseUrl',
        type: 'string',
        default: 'https://www.pulseguard.com.br',
        required: true,
        placeholder: 'https://www.pulseguard.com.br',
        description: 'Base URL of your PulseGuard server without trailing slash.',
      },
      {
        displayName: 'Monitor Token',
        name: 'monitorToken',
        type: 'string',
        default: '',
        required: true,
        placeholder: 'pg_...',
        description: 'Unique ingest token copied from your PulseGuard monitor console.',
      },
      {
        displayName: 'Message',
        name: 'message',
        type: 'string',
        default: 'Execution completed',
        description: 'Heartbeat summary or error message to record in PulseGuard.',
      },
      {
        displayName: 'HTTP Status',
        name: 'httpStatus',
        type: 'number',
        default: 500,
        displayOptions: {
          show: {
            operation: ['error'],
          },
        },
        description: 'Optional HTTP status code returned by the failing API.',
      },
      {
        displayName: 'Language',
        name: 'lang',
        type: 'options',
        options: [
          { name: 'English', value: 'en' },
          { name: 'Portuguese (BR)', value: 'pt' },
          { name: 'Spanish', value: 'es' },
          { name: 'French', value: 'fr' },
          { name: 'German', value: 'de' },
          { name: 'Italian', value: 'it' },
        ],
        default: 'en',
        displayOptions: {
          show: {
            operation: ['error'],
          },
        },
      },
      {
        displayName: 'Include Input JSON Payload',
        name: 'includePayload',
        type: 'boolean',
        default: true,
        displayOptions: {
          show: {
            operation: ['error'],
          },
        },
        description: 'Preserve the incoming item JSON in the Replay Vault for 1-click recovery.',
      },
      {
        displayName: 'Idempotency Key',
        name: 'idempotencyKey',
        type: 'string',
        default: '',
        displayOptions: {
          show: {
            operation: ['error'],
          },
        },
        description: 'Optional key (e.g. execution ID) to deduplicate retried error reports.',
      },
      {
        displayName: 'Fail Open (Never Break Workflow)',
        name: 'failOpen',
        type: 'boolean',
        default: true,
        description:
          'When enabled, network errors, timeouts, or non-2xx responses from PulseGuard never fail your client workflow.',
      },
    ] as NodeProperty[],
  };

  async execute(this: NodeExecutionContext) {
    const items = this.getInputData();
    const results: Array<{ json: Record<string, unknown> }> = [];

    for (let i = 0; i < items.length; i++) {
      const operation = String(this.getNodeParameter('operation', i, 'heartbeat'));
      const rawBase = String(
        this.getNodeParameter('baseUrl', i, 'https://www.pulseguard.com.br')
      );
      const baseUrl = rawBase.replace(/\/+$/, '');
      const token = String(this.getNodeParameter('monitorToken', i, '')).trim();
      const message = String(this.getNodeParameter('message', i, ''));
      const failOpen = Boolean(this.getNodeParameter('failOpen', i, true));

      if (!token) {
        if (failOpen) {
          results.push({
            json: {
              ...items[i].json,
              _pulseguard: { ok: false, warning: 'PulseGuard Monitor Token is missing.' },
            },
          });
          continue;
        }
        throw new Error('PulseGuard Monitor Token is required.');
      }

      const endpoint =
        operation === 'error'
          ? `${baseUrl}/api/ingest/${encodeURIComponent(token)}/error`
          : `${baseUrl}/api/ingest/${encodeURIComponent(token)}/heartbeat`;

      const idempotencyKey =
        operation === 'error'
          ? String(this.getNodeParameter('idempotencyKey', i, '')).trim()
          : '';

      const body: Record<string, unknown> =
        operation === 'error'
          ? {
              message: message || 'Workflow execution failed',
              httpStatus: Number(this.getNodeParameter('httpStatus', i, 500)) || null,
              lang: String(this.getNodeParameter('lang', i, 'en')),
              idempotencyKey: idempotencyKey || undefined,
              payload: Boolean(this.getNodeParameter('includePayload', i, true))
                ? items[i].json
                : undefined,
            }
          : {
              message: message || 'Heartbeat received from n8n',
            };

      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(8000),
        });

        const responseData = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        if (!res.ok) {
          const msg = `PulseGuard returned HTTP ${res.status}: ${String(responseData.error ?? 'request failed')}`;
          if (failOpen) {
            results.push({
              json: {
                ...items[i].json,
                _pulseguard: { ok: false, status: res.status, warning: msg },
              },
            });
            continue;
          }
          throw new Error(msg);
        }

        results.push({ json: responseData });
      } catch (err) {
        const warning = err instanceof Error ? err.message : 'PulseGuard request failed';
        if (failOpen) {
          results.push({
            json: {
              ...items[i].json,
              _pulseguard: { ok: false, warning },
            },
          });
          continue;
        }
        throw err;
      }
    }

    return [results];
  }
}
