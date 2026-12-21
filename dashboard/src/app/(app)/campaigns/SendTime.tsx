"use client";

import { MINUTES_PER_EMAIL } from "@/lib/campaigns";
import { fmtDuration } from "@/components/derive";
import { inputClass } from "@/components/ui";

const T = {
  legend: "When",
  now: "Send now",
  at: "Send at a date and time",
  time: "Date and time (Istanbul)",
  pace: (n: number) =>
    n > 1 ? `One email every ${MINUTES_PER_EMAIL} minutes, so ${n} emails take about ${fmtDuration((n - 1) * MINUTES_PER_EMAIL * 60)}.` : `The email goes out within ${MINUTES_PER_EMAIL} minutes.`,
};

/** null = now; otherwise the datetime-local value ("" while nothing is picked). */
export type When = string | null;

/** "yyyy-MM-ddTHH:mm" -> "yyyy-MM-dd HH:mm"; the picker's value is read as Istanbul time wherever the browser is. */
export const sendOnValue = (w: When) => (w ? w.slice(0, 16).replace("T", " ") : "");

export function SendTime({ value, onChange, count }: { value: When; onChange: (w: When) => void; count: number }) {
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 text-xs font-medium">{T.legend}</legend>
      <label className="flex items-center gap-2 text-sm">
        <input type="radio" name="send-when" checked={value === null} onChange={() => onChange(null)} /> {T.now}
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="radio" name="send-when" checked={value !== null} onChange={() => onChange("")} /> {T.at}
      </label>
      {value !== null ? (
        <div className="max-w-xs pl-6">
          <label htmlFor="send-at" className="mb-1 block text-xs font-medium text-muted">{T.time}</label>
          <input id="send-at" type="datetime-local" className={inputClass} value={value} onChange={(e) => onChange(e.target.value)} />
        </div>
      ) : null}
      <p className="text-xs text-muted">{T.pace(count)}</p>
    </fieldset>
  );
}
