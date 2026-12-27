import type { ErrorEvent } from "@/lib/generated/survey";

/** A step the API (or a tape replay) finished with an `error` event. */
export class StepFailed extends Error {
  readonly stderr: string | null;
  constructor(data: ErrorEvent) {
    super(data.message);
    this.name = "StepFailed";
    this.stderr = data.stderr ?? null;
  }
}
