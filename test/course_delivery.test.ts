import assert from "node:assert/strict";
import test from "node:test";
import { decideCourseDelivery, platformEventSchema } from "../src/course_delivery.ts";

test("flags a learner below 80 percent inside the 48-hour deadline window", () => {
  const event = platformEventSchema.parse({
    event_id: "evt-lesson-104",
    event_type: "lesson.completed",
    occurred_at: "2026-09-28T08:00:00.000Z",
    course_id: "editing-101",
    learner_id: "learner-42",
    educator_id: "educator-7",
    deadline_at: "2026-09-30T08:00:00.000Z",
    progress_percent: 65,
  });

  const decision = decideCourseDelivery(event, new Date("2026-09-29T08:00:00.000Z"));

  assert.deepEqual(decision, {
    status: "educator_attention",
    hours_remaining: 24,
    reason: "Learner progress is 65% with 24 hours remaining.",
  });
});
