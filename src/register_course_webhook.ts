import { createInfraiClient } from "./infrai_client.ts";

const apiKey = process.env.INFRAI_API_KEY;
const secret = process.env.PLATFORM_WEBHOOK_SECRET;
const publicUrl = process.env.PUBLIC_BASE_URL;
const queueName = process.env.INFRAI_QUEUE ?? "course-platform-events";
if (!apiKey || !secret || !publicUrl) {
  throw new Error("INFRAI_API_KEY, PLATFORM_WEBHOOK_SECRET, and PUBLIC_BASE_URL are required");
}

const infrai = createInfraiClient(apiKey, queueName);
const webhook = await infrai.account.webhooks.register({
  url: `${publicUrl.replace(/\/$/, "")}/platform-events`,
  events: ["queue.dlq"],
  description: "Course delivery events for deadline reporting",
  secret,
});

console.log(JSON.stringify({ registered: true, webhook_id: webhook.id }));
