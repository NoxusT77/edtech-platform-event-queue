import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { ZodError } from "zod";
import { decideCourseDelivery, platformEventSchema, verifyPlatformSignature } from "./course_delivery.ts";
import { createInfraiClient, InfraiError } from "./infrai_client.ts";

const apiKey = process.env.INFRAI_API_KEY;
const webhookSecret = process.env.PLATFORM_WEBHOOK_SECRET;
const queueName = process.env.INFRAI_QUEUE ?? "course-platform-events";
if (!apiKey || !webhookSecret) throw new Error("INFRAI_API_KEY and PLATFORM_WEBHOOK_SECRET are required");

const infrai = createInfraiClient(apiKey, queueName);
const signingSecret = webhookSecret;

async function readBody(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks);
}

function json(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { "Content-Type": "application/json" });
  response.end(JSON.stringify(body));
}

async function receive(request: IncomingMessage, response: ServerResponse): Promise<void> {
  if (request.method !== "POST" || request.url !== "/platform-events") {
    json(response, 404, { error: "route_not_found" });
    return;
  }

  const rawBody = await readBody(request);
  const signature = request.headers["x-platform-signature"];
  if (typeof signature !== "string" || !verifyPlatformSignature(rawBody, signature, signingSecret)) {
    json(response, 401, { error: "invalid_signature" });
    return;
  }

  try {
    const event = platformEventSchema.parse(JSON.parse(rawBody.toString("utf8")));
    const decision = decideCourseDelivery(event, new Date());
    const queued = await infrai.queue.publish({
      payload: { event_id: event.event_id, event, decision },
    });
    json(response, 202, { accepted: true, message_id: queued.message_id, decision: decision.status });
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof ZodError) {
      json(response, 400, { error: "invalid_event_body" });
      return;
    }
    if (error instanceof InfraiError && error.status >= 400 && error.status < 500) {
      json(response, error.status, { error: error.code });
      return;
    }
    throw error;
  }
}

const port = Number(process.env.PORT ?? 3000);
createServer((request, response) => {
  receive(request, response).catch((error: unknown) => {
    console.error(error);
    json(response, 503, { error: "event_intake_unavailable" });
  });
}).listen(port, () => console.log(`Course event receiver listening on http://localhost:${port}`));
