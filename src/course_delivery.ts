import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export const platformEventSchema = z.object({
  event_id: z.string().min(1),
  event_type: z.enum(["lesson.completed", "assignment.submitted", "deadline.changed"]),
  occurred_at: z.string().datetime(),
  course_id: z.string().min(1),
  learner_id: z.string().min(1),
  educator_id: z.string().min(1),
  deadline_at: z.string().datetime(),
  progress_percent: z.number().min(0).max(100),
}).strict();

export type PlatformEvent = z.infer<typeof platformEventSchema>;

export function verifyPlatformSignature(rawBody: Buffer, signature: string, secret: string): boolean {
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  const supplied = signature.replace(/^sha256=/, "");
  if (!/^[a-f0-9]{64}$/i.test(supplied)) return false;
  return timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(supplied, "hex"));
}

export type DeliveryDecision = {
  status: "on_track" | "educator_attention";
  hours_remaining: number;
  reason: string;
};

export function decideCourseDelivery(event: PlatformEvent, now: Date): DeliveryDecision {
  const hoursRemaining = Math.floor((Date.parse(event.deadline_at) - now.getTime()) / 3_600_000);
  const needsAttention = hoursRemaining <= 48 && event.progress_percent < 80;
  return {
    status: needsAttention ? "educator_attention" : "on_track",
    hours_remaining: hoursRemaining,
    reason: needsAttention
      ? `Learner progress is ${event.progress_percent}% with ${hoursRemaining} hours remaining.`
      : `Course delivery remains on track at ${event.progress_percent}% progress.`,
  };
}
