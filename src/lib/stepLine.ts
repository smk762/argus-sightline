import type { StepEvent } from "@/lib/generated/survey";
import { seconds } from "@/lib/format";

/** The console's line for a (sub-)step event. A failed step's reason follows in the stream's `error` event. */
export function stepLine({ step, state, seconds: took }: StepEvent): string {
  switch (state) {
    case "start":
      return `  ${step} …`;
    case "done":
      return `  ${step} done in ${seconds(took)}`;
    case "failed":
      return `  ✗ ${step} failed after ${seconds(took)}`;
  }
}
