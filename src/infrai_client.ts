type InfraiEnvelope<T> = {
  ok: boolean;
  data?: T;
  error?: { code?: string; message?: string; [key: string]: unknown };
  metadata?: unknown;
};

export class InfraiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details: unknown;

  constructor(
    code: string,
    status: number,
    details: unknown,
  ) {
    super(`Infrai request rejected: ${code}`);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

const sleep = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));

function retryDelay(response: Response, attempt: number): number {
  const header = response.headers.get("retry-after");
  if (header) {
    const seconds = Number(header);
    if (Number.isFinite(seconds)) return Math.max(0, seconds * 1_000);
    const date = Date.parse(header);
    if (Number.isFinite(date)) return Math.max(0, date - Date.now());
  }
  return 250 * 2 ** attempt;
}

export function createInfraiClient(apiKey: string, queue: string) {
  const baseUrl = "https://api.infrai.cc";

  async function request<T>(method: "POST", path: string, body: unknown): Promise<T> {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const response = await fetch(`${baseUrl}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });

      let envelope: InfraiEnvelope<T>;
      try {
        envelope = (await response.json()) as InfraiEnvelope<T>;
      } catch (cause) {
        throw new Error(`Infrai returned a non-JSON transport response (${response.status})`, { cause });
      }

      if (!envelope.ok) {
        if (response.status === 429 && attempt < 3) {
          await sleep(retryDelay(response, attempt));
          continue;
        }
        if (response.status >= 500) {
          throw new Error(`Infrai transport failure (${response.status})`);
        }
        throw new InfraiError(
          envelope.error?.code ?? "REQUEST_REJECTED",
          response.status,
          envelope.error,
        );
      }
      if (!response.ok) {
        throw new Error(`Infrai transport failure (${response.status})`);
      }
      return envelope.data as T;
    }
    throw new Error("Infrai retry budget exhausted");
  }

  return {
    account: {
      webhooks: {
        register: (body: {
          url: string;
          events: string[];
          description?: string;
          secret?: string;
          retry_policy?: unknown;
          headers?: Record<string, string>;
          idempotency_key?: string;
        }) => request<{ id: string }>("POST", "/v1/account/webhooks/register", body),
      },
    },
    queue: {
      publish: (body: {
        payload: unknown;
        queue?: string;
        delay_seconds?: number;
        priority?: number;
        message_group_id?: string;
        deduplication_id?: string;
        headers?: Record<string, string>;
        idempotency_key?: string;
      }) =>
        request<{ message_id: string }>("POST", "/v1/queue/publish", { queue, ...body }),
      consume: (body: { queue?: string; max_messages?: number; visibility_timeout?: number }) =>
        request<{ items: Array<{ message_id: string; payload: unknown }> }>(
          "POST",
          "/v1/queue/consume",
          { queue, ...body },
        ),
      ack: (body: { queue?: string; message_id: string; idempotency_key?: string }) =>
        request<Record<string, unknown>>("POST", "/v1/queue/ack", { queue, ...body }),
    },
  };
}
