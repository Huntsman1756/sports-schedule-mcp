import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { ScheduleChange, ScheduleState, SportEvent } from "./types.js";

const ObservationSchema = z.object({
  key: z.string(),
  observedAt: z.string(),
  date: z.string().nullable(),
  startTimeUtc: z.string().nullable(),
  scheduleStatus: z.enum([
    "confirmed",
    "provisional",
    "postponed",
    "cancelled",
    "finished",
    "live",
    "tbd",
  ]),
});
type Observation = z.infer<typeof ObservationSchema>;

/**
 * IDs belong to one provider, so different sources are never compared. Team names are
 * included because some provider IDs are positions that can be reused by another fixture.
 */
function fixtureKey(event: SportEvent): string {
  return JSON.stringify([event.id, event.homeTeam.name, event.awayTeam.name]);
}

function isNewState(
  previous: Observation | undefined,
  next: Observation,
): boolean {
  if (!previous) return true;
  // Another process may still be serving data fetched before the last known change.
  if (Date.parse(next.observedAt) < Date.parse(previous.observedAt)) return false;
  return (
    previous.date !== next.date ||
    previous.startTimeUtc !== next.startTimeUtc ||
    previous.scheduleStatus !== next.scheduleStatus
  );
}

function toState(observation: Observation): ScheduleState {
  const { date, startTimeUtc, scheduleStatus } = observation;
  return { date, startTimeUtc, scheduleStatus };
}

/**
 * Append-only JSON Lines log of schedule states. Appending lets several server
 * processes share one file without overwriting each other.
 */
export class ScheduleHistory {
  private readonly filePath: string;
  private readonly states = new Map<string, Observation[]>();
  private offset = 0;

  constructor(filePath: string) {
    this.filePath = path.resolve(filePath);
  }

  /** Stores schedules that differ from the last known state. */
  record(events: readonly SportEvent[]): void {
    this.readNewLines();
    const pending = new Map<string, Observation>();
    for (const event of events) {
      // Kicking off or finishing is not a schedule change.
      if (event.scheduleStatus === "live" || event.scheduleStatus === "finished") {
        continue;
      }
      const key = fixtureKey(event);
      const observation: Observation = {
        key,
        observedAt: event.source.fetchedAt,
        date: event.date,
        startTimeUtc: event.startTimeUtc,
        scheduleStatus: event.scheduleStatus,
      };
      if (isNewState(this.states.get(key)?.at(-1), observation)) {
        pending.set(key, observation);
      }
    }
    if (pending.size === 0) return;

    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.appendFileSync(
      this.filePath,
      [...pending.values()].map((entry) => `${JSON.stringify(entry)}\n`).join(""),
      { mode: 0o600 },
    );
    this.readNewLines();
  }

  /** Returns the changes detected for an event, oldest first. */
  changesFor(event: SportEvent): ScheduleChange[] {
    const states = this.states.get(fixtureKey(event)) ?? [];
    return states.slice(1).map((state, index) => ({
      detectedAt: state.observedAt,
      from: toState(states[index]),
      to: toState(state),
    }));
  }

  private readNewLines(): void {
    const size = fs.statSync(this.filePath, { throwIfNoEntry: false })?.size ?? 0;
    if (size < this.offset) {
      // The file was deleted or truncated.
      this.states.clear();
      this.offset = 0;
    }
    if (size === this.offset) return;

    const buffer = Buffer.alloc(size - this.offset);
    const file = fs.openSync(this.filePath, "r");
    let bytesRead: number;
    try {
      bytesRead = fs.readSync(file, buffer, 0, buffer.length, this.offset);
    } finally {
      fs.closeSync(file);
    }
    // Leave a line that another process is still writing for the next read.
    const end = buffer.subarray(0, bytesRead).lastIndexOf("\n") + 1;
    this.offset += end;

    for (const line of buffer.toString("utf8", 0, end).split("\n")) {
      const observation = parseObservation(line);
      if (!observation) continue;
      const states = this.states.get(observation.key) ?? [];
      if (isNewState(states.at(-1), observation)) {
        states.push(observation);
        this.states.set(observation.key, states);
      }
    }
  }
}

function parseObservation(line: string): Observation | null {
  if (!line.trim()) return null;
  try {
    return ObservationSchema.safeParse(JSON.parse(line)).data ?? null;
  } catch {
    return null;
  }
}
