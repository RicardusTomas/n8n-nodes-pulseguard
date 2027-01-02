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
  getCredentials(name: string, itemIndex: number): Promise<Record<string, unknown>>;
  getNode(): { typeVersion: number };
  getWorkflow(): { name?: string };
  continueOnFail(): boolean;
}

interface ErrorDetails {
  message?: string;
  httpStatus?: number;
  nodeName?: string;
  workflowName?: string;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;
const text = (value: unknown, max: number) =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined;

/**
 * Finds the error in what n8n hands over: the Error Trigger sends { execution: { error, lastNodeExecuted }, workflow },
 * or { trigger: { error }, workflow } when the trigger itself failed, and the error output of a node adds "error".
 */
function readError(json: Record<string, unknown>): ErrorDetails {
  const execution = isObject(json.execution) ? json.execution : {};
  const trigger = isObject(json.trigger) ? json.trigger : {};
  const workflow = isObject(json.workflow) ? json.workflow : {};
  const error = execution.error ?? trigger.error ?? json.error;
  const details = isObject(error) ? error : {};
  const node = isObject(details.node) ? details.node : {};
  const status = Number(details.httpCode ?? details.statusCode ?? details.status);
  return {
    message: text(isObject(error) ? details.message : error, 8000),
    httpStatus: status >= 100 && status <= 599 ? Math.trunc(status) : undefined,
    nodeName: text(execution.lastNodeExecuted ?? node.name, 160),
    workflowName: text(workflow.name, 200),
  };
}

export class PulseGuard {
  description = {
    displayName: 'PulseGuard',
    name: 'pulseGuard',
    icon: 'file:pulseguard.svg',
    group: ['transform'],
    // Version 1 keeps the token in the node, as in the workflows already in use. Version 2 uses a credential.
    version: [1, 2],
    defaultVersion: 2,
    subtitle: '={{$parameter["operation"]}}',
    description:
      'Send heartbeats and capture errors in PulseGuard for silence detection, AI diagnostics, and 1-click replay.',
    defaults: {
      name: 'PulseGuard',
    },
    inputs: ['main'],
    outputs: ['main'],
    credentials: [
      { name: 'pulseGuardApi', required: true, displayOptions: { show: { '@version': [2] } } },
    ],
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
        displayOptions: { show: { '@version': [1] } },
        description: 'Base URL of your PulseGuard server without trailing slash.',
      },
      {
        displayName: 'Monitor Token',
        name: 'monitorToken',
        type: 'string',
        default: '',
        required: true,
        placeholder: 'pg_...',
        displayOptions: { show: { '@version': [1] } },
        description: 'Unique ingest token copied from your PulseGuard monitor console.',
      },
      {
        displayName: 'Message',
        name: 'message',
        type: 'string',
        default: 'Execution completed',
        displayOptions: { show: { operation: ['heartbeat'] } },
        description: 'Short note saved with the heartbeat.',
      },
      {
        displayName: 'Message',
        name: 'message',
        type: 'string',
        default: '',
        placeholder: 'Taken from the incoming error',
        displayOptions: { show: { operation: ['error'] } },
        description: 'Leave empty to use the message of the error that arrives from n8n.',
      },
      {
        displayName: 'HTTP Status',
        name: 'httpStatus',
        type: 'number',
        default: 0,
        displayOptions: {
          show: {
            operation: ['error'],
          },
        },
        description: 'Leave 0 to use the status of the incoming error, if it has one.',
      },
      {
        displayName: 'Language',
        name: 'lang',
        type: 'options',
        options: [
          { name: 'Same as Monitor', value: 'monitor' },
          { name: 'English', value: 'en' },
          { name: 'Portuguese (BR)', value: 'pt' },
          { name: 'Spanish', value: 'es' },
          { name: 'French', value: 'fr' },
          { name: 'German', value: 'de' },
          { name: 'Italian', value: 'it' },
        ],
        default: 'monitor',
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
    ] as NodeProperty[],
  };

  async execute(this: NodeExecutionContext) {
    const items = this.getInputData();
    const results: Array<{ json: Record<string, unknown> }> = [];
    let unsavedError = '';

    for (let i = 0; i < items.length; i++) {
      const { json } = items[i];
      const operation = String(this.getNodeParameter('operation', i, 'heartbeat'));
      const settings =
        this.getNode().typeVersion >= 2
          ? await this.getCredentials('pulseGuardApi', i)
          : {
              baseUrl: this.getNodeParameter('baseUrl', i, 'https://www.pulseguard.com.br'),
              monitorToken: this.getNodeParameter('monitorToken', i, ''),
            };
      const baseUrl = String(settings.baseUrl ?? '').trim().replace(/\/+$/, '');
      const token = String(settings.monitorToken ?? '').trim();
      const message = String(this.getNodeParameter('message', i, '')).trim();

      if (!token) {
        throw new Error('PulseGuard Monitor Token is required.');
      }

      const endpoint = `${baseUrl}/api/ingest/${encodeURIComponent(token)}/${operation}`;

      let body: Record<string, unknown>;
      if (operation === 'error') {
        const found = readError(json);
        const lang = String(this.getNodeParameter('lang', i, 'monitor'));
        body = {
          message: message || found.message || 'Workflow execution failed',
          httpStatus: Number(this.getNodeParameter('httpStatus', i, 0)) || found.httpStatus || null,
          nodeName: found.nodeName,
          workflowName: found.workflowName ?? text(this.getWorkflow().name, 200),
          lang: lang === 'monitor' ? undefined : lang,
          payload: this.getNodeParameter('includePayload', i, true) ? json : undefined,
        };
      } else {
        body = { message: message || 'Heartbeat received from n8n' };
      }

      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
          // An error report waits for the AI diagnosis. A heartbeat must not hold the workflow.
          signal: AbortSignal.timeout(operation === 'error' ? 30_000 : 10_000),
        });
        const responseData = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        if (!res.ok) {
          throw new Error(
            `PulseGuard returned HTTP ${res.status}: ${String(responseData.error ?? 'request failed')}`
          );
        }
        results.push({ json: responseData });
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err);
        results.push({ json: { ok: false, error } });
        if (operation === 'error') unsavedError = error;
      }
    }

    // Monitoring must never stop the workflow it watches, but a lead that was not saved must be visible
    if (unsavedError && !this.continueOnFail()) {
      throw new Error(unsavedError);
    }

    return [results];
  }
}
