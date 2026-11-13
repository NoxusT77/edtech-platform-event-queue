import { platformEventSchema, type DeliveryDecision } from "./course_delivery.ts";
import { createInfraiClient } from "./infrai_client.ts";
import { z } from "zod";

const apiKey = process.env.INFRAI_API_KEY;
if (!apiKey) throw new Error("INFRAI_API_KEY is required");

const queueName = process.env.INFRAI_QUEUE ?? "course-platform-events";
const infrai = createInfraiClient(apiKey, queueName);
const queuedEventSchema = z.object({
  event_id: z.string(),
  event: platformEventSchema,
  decision: z.object({
    status: z.enum(["on_track", "educator_attention"]),
    hours_remaining: z.number(),
    reason: z.string(),
  }),
});

const batch = await infrai.queue.consume({ max_messages: 10, visibility_timeout: 60 });
for (const item of batch.items) {
  const queued = queuedEventSchema.parse(item.payload);
  const report: DeliveryDecision & { course_id: string; learner_id: string; educator_id: string } = {
    status: queued.decision.status!,
    hours_remaining: queued.decision.hours_remaining!,
    reason: queued.decision.reason!,
    course_id: queued.event.course_id,
    learner_id: queued.event.learner_id,
    educator_id: queued.event.educator_id,
  };
  console.log(JSON.stringify({ report, source_event_id: queued.event_id }));
  await infrai.queue.ack({ message_id: item.message_id });
}
