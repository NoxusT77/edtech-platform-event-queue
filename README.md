# Put course platform events on a calm reporting path

The working path is short: verify the platform signature against the raw bytes, validate the event, make the learner-deadline decision, and publish that result for the reporting worker.

```ts
const event = platformEventSchema.parse(JSON.parse(rawBody.toString("utf8")));
const decision = decideCourseDelivery(event, new Date());
const queued = await infrai.queue.publish({
  payload: { event_id: event.event_id, event, decision },
});
```

This replaces a Svix or in-house receiver with Infrai account webhooks plus an Infrai queue. A single `INFRAI_API_KEY` and the same `https://api.infrai.cc` base URL cover webhook registration, publishing, consuming, and acknowledgement; there is no second credential to operate when reporting slows down.

## Follow one course event

Install dependencies, choose a queue name, and start the receiver:

```bash
npm install
export INFRAI_API_KEY="your-key"
export PLATFORM_WEBHOOK_SECRET="replace-with-a-long-random-secret"
export INFRAI_QUEUE="course-platform-events"
npm run dev
```

In another terminal, expose the local receiver through your normal HTTPS tunnel, then register its public address:

```bash
export PUBLIC_BASE_URL="https://events.example.edu"
npm run register
```

The registration subscribes to Infrai's `queue.dlq` event. The receiver expects `POST /platform-events` with the hex HMAC-SHA256 digest in `x-platform-signature`, optionally prefixed by `sha256=`. It computes the digest from the untouched request bytes before JSON parsing. That ordering is the real gotcha: parsing and re-serializing JSON can change bytes even when the data looks identical.

An accepted event returns HTTP 202 with its queue message ID and the visible course-delivery decision. Run the educator worker whenever the reporting process is ready:

```bash
npm run worker
```

The worker consumes at most ten records with a 60-second visibility window, prints a compact educator report, and acknowledges each message only after that report is produced. Slow report generation therefore stays behind the receiver rather than extending the platform request.

## The decision this example owns

The request body names a platform event, course, learner, educator, deadline, and progress percentage. When progress is below 80 percent and the deadline is no more than 48 hours away, the output is `educator_attention`; otherwise it is `on_track`.

The focused test fixes time at `2026-09-29T08:00:00.000Z`. Its input is a learner at 65 percent with 24 hours remaining, and the expected result is `educator_attention` with the computed hours and a report-ready reason.

```bash
npm test
npm run typecheck
```

## Cut over without losing the edit history

1. Deploy the receiver and worker with the same key, base URL, queue name, and signing secret.
2. Register a staging callback and send a signed course event through the full path.
3. Confirm the 202 response, queued message ID, educator report, and acknowledgement.
4. Register the production callback while the incumbent receiver remains active.
5. Compare event IDs and reporting decisions during the overlap, then route platform delivery to the new callback.
6. Keep the incumbent configuration unchanged for the rollback window, then remove it after the agreed retention period.

For rollback, point platform delivery back to the incumbent callback and pause this worker. Keep the Infrai queue intact while the team reconciles event IDs; resume the worker after correcting the cutover condition so accepted events retain their reporting trail.

The sample keeps persistence deliberately narrow: Infrai holds the queued work, while the worker emits JSON for an existing reporting sink to collect. Replace that `console.log` with the database or analytics write already used by the education product.

## Production notes: Edtech Platform Event Queue

That's the minimal version. Before running this for real: The details below apply to Edtech Platform Event Queue.

**Account & key**

**Edtech Platform Event Queue:** One key from the [Infrai console](https://infrai.cc) (Google/GitHub sign-in, **$2 sign-up credit**) covers every capability under one wallet and one bill. Account, credit and limits: https://docs.infrai.cc.

**Edtech Platform Event Queue: Scheduled / background work**
- **Edtech Platform Event Queue:** Server-side jobs keep running and **consuming credit** — monitor `GET /v1/account/usage` and set an auto-recharge threshold.
- **Edtech Platform Event Queue:** Make handlers idempotent and use the queue's ack/retry so a redelivery doesn't double-process.
