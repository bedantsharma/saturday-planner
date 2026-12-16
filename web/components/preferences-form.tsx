"use client";

import { useAui, useAuiState } from "@assistant-ui/react";
import { useState } from "react";

export const EXAMPLE = {
  city: "Gurugram",
  budget: "₹2000 for 2 people",
  available_time: "12 PM to 9 PM",
  mood: "relaxed, a bit adventurous",
  interests: ["good food", "art", "a walk outdoors"],
  constraints: ["vegetarian", "avoid crowded places"],
};

export function PreferencesForm() {
  const aui = useAui();
  const isRunning = useAuiState((s) => s.thread.isRunning);
  const [f, setF] = useState({
    city: "",
    budget: "",
    available_time: "",
    mood: "",
    interests: "",
    constraints: "",
  });

  const send = (payload: Record<string, unknown>) => {
    aui.thread().append(`Plan my Saturday:\n${JSON.stringify(payload, null, 2)}`);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const list = (s: string) =>
      s
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);
    const payload: Record<string, unknown> = {};
    if (f.city) payload.city = f.city;
    if (f.budget) payload.budget = f.budget;
    if (f.available_time) payload.available_time = f.available_time;
    if (f.mood) payload.mood = f.mood;
    if (f.interests) payload.interests = list(f.interests);
    if (f.constraints) payload.constraints = list(f.constraints);
    if (Object.keys(payload).length === 0) return;
    send(payload);
  };

  const field = (key: keyof typeof f, label: string, placeholder: string) => (
    <label className="block">
      <span className="text-xs font-medium text-[var(--muted)]">{label}</span>
      <input
        value={f[key]}
        onChange={(e) => setF({ ...f, [key]: e.target.value })}
        placeholder={placeholder}
        className="mt-1 w-full rounded-lg border border-[var(--line)] bg-white px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
      />
    </label>
  );

  return (
    <form onSubmit={submit} className="space-y-3 rounded-2xl border border-[var(--line)] bg-[var(--card)] p-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">Your Saturday</h2>
        <button
          type="button"
          disabled={isRunning}
          onClick={() => send(EXAMPLE)}
          className="text-xs font-medium text-[var(--accent)] hover:underline disabled:opacity-50"
        >
          Try the example
        </button>
      </div>
      {field("city", "City", "Gurugram")}
      {field("budget", "Budget", "₹2000 for 2")}
      {field("available_time", "Available time", "12 PM to 9 PM")}
      {field("mood", "Mood", "relaxed")}
      {field("interests", "Interests (comma separated)", "food, art, music")}
      {field("constraints", "Constraints (comma separated)", "vegetarian, no long drives")}
      <button
        type="submit"
        disabled={isRunning}
        className="w-full rounded-lg bg-[var(--ink)] py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
      >
        {isRunning ? "Planning..." : "Plan my Saturday"}
      </button>
      <p className="text-xs text-[var(--muted)]">Or just type in the chat, e.g. "something chill in Bengaluru under 1500".</p>
    </form>
  );
}
