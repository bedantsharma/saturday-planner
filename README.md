# Perfect Saturday Planner

An AI agent that plans a realistic, fun Saturday from your city, budget, available time, mood, interests and constraints. It searches the live web, reads the pages it likes, checks the budget and timings, and shows the plan as cards, with a reason for every stop and a backup plan.

- **Live app:** https://saturday-planner-lilac.vercel.app
- **Agent API:** https://saturday-planner-api.onrender.com (free plan, first request after idle takes ~30s to wake)

## How it works

```
Next.js (Vercel)                      Node agent server (Render)
assistant-ui chat + A2UI cards  ──►   Hono  /api/chat
  streaming trace of every step  ◄──  Pi agent SDK loop (Gemini on Vertex AI)
                                        ├─ parse_preferences   understand the request, ask if city/budget missing
                                        ├─ web_search          Tavily search (LRU cached), built-in fallback list
                                        ├─ fetch_page          read a whole page, served in windows (LRU cached)
                                        ├─ estimate_cost       add stop costs + cab hops, compare to budget
                                        ├─ validate_plan       times, gaps, opening, diet, crowds, budget, sources
                                        ├─ show_plan           turn the checked plan into A2UI cards
                                        └─ ask_user            1-2 clarifying questions with tap-to-answer chips
                                      Langfuse tracing (optional)
```

The agent is built with the Pi agent SDK (`@earendil-works/pi-agent-core`): our own system prompt, our own 7 tools and a `beforeToolCall` hook that enforces the workflow (preferences first, no `show_plan` before the plan passes validation, a cap on tool calls).

### Why the plan is realistic
- Every stop must cite a `source_url` the agent actually saw in this run, and the place's name must appear in that source. Invented places fail validation.
- `validate_plan` checks the time window, overlaps, 15-minute travel gaps between areas, Saturday opening, diet and crowd constraints, and that the total matches the stops and fits the budget. The agent fixes issues and re-validates (up to 3 rounds).
- Each stop has `why_it_fits` and a `tradeoff`; the plan lists overall trade-offs and a backup (e.g. for rain).

### Failure handling
- **Search down or empty:** falls back to a built-in list of real places for 5 cities (Gurugram, Delhi, Bengaluru, Mumbai, Hyderabad), clearly labelled as approximate in the plan.
- **Page can't be read:** tries an extract service, then tells the agent to skip it and use another result.
- **Missing city or budget:** the agent asks instead of guessing (chips to answer in one tap).
- **Model rate limited:** retries with backoff, then falls back from `MODEL_ID` to the next model in `MODEL_FALLBACKS` (Gemini 3.5 Flash by default) for the rest of the run.
- **Model error / quota:** a friendly error card with a Try again button; the stream always closes cleanly.
- **Plan breaks a rule:** blocked from showing until fixed.

### Cards, follow-ups and history
- Each stop is a card with a photo, shown in a row that scrolls sideways. Photos come only from the search results' image list or the page's own preview image; if none fits, the card gets a soft placeholder with the place's name.
- Follow-ups ("swap the bookshop for something quieter") start from the last plan: the plan, preferences and its sources travel with the conversation, so the agent keeps the stops you didn't ask to change and only searches for the new one.
- Past chats are saved in your browser (up to 20) and listed under the form to reopen. There is no sign-in; nothing is stored on the server.

### Trace
Every tool call streams to the UI as a step (running → done/failed, duration, expandable input and output). With Langfuse keys set, each turn is also traced as an agent observation with one generation per model call and one span per tool.

## Run locally

Needs Node 22.19+.

```bash
# 1. Agent server
cd server
cp .env.example .env        # add GOOGLE_API_KEY and TAVILY_API_KEY (Langfuse optional)
npm install
npm run dev                 # http://localhost:8787  (GET /health)

# 2. Frontend (new terminal)
cd web
cp .env.example .env.local  # NEXT_PUBLIC_API_URL=http://localhost:8787
npm install
npm run dev                 # http://localhost:3000
```

Without any keys the server still runs: search falls back to the built-in list and model errors show the error card.

### Tests (no API keys needed)
```bash
cd server
npx tsx test/e2e-faux.ts    # scripted model drives every tool, the hooks, validation and A2UI output
npx tsx test/ui-stream.ts   # the stream assembles into the AI SDK UI message the frontend renders
npm run typecheck
```

## Environment

| Where | Variable | Notes |
|---|---|---|
| server | `GOOGLE_API_KEY` | Vertex AI key (Gemini) |
| server | `MODEL_PROVIDER`, `MODEL_ID`, `THINKING_LEVEL` | default `google-vertex`, `gemini-4-hydrogen`, `low` |
| server | `TAVILY_API_KEY` | web search + page extract |
| server | `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, `LANGFUSE_BASE_URL` | optional tracing |
| server | `ALLOWED_ORIGINS` | optional CORS list; `*.vercel.app` always allowed |
| web | `NEXT_PUBLIC_API_URL` | URL of the agent server |

## Trade-offs I made
- **No database.** Search results and pages are cached in an in-memory LRU cache. It resets on restart, which is fine for a demo and keeps the stack simple.
- **Chat history in localStorage, no accounts.** Enough for a demo, and nobody's plans sit on a server.
- **Fixed card template instead of model-written UI.** The agent produces a validated JSON plan; the server turns it into A2UI. The model can't produce broken UI, and validation happens on data, not markup.
- **Free hosting.** Render's free plan sleeps, so the page pings `/health` on load and shows a "waking" badge.

## How AI tools were used
Built with Claude Code as a pair programmer: it read the assignment, drafted the build plan I reviewed, wrote most of the server and frontend code, and wrote the scripted tests. I made the architecture and product calls (Pi agent SDK, web search + page reading, A2UI cards, Vertex Gemini, Render + Vercel, LRU cache instead of a database) and reviewed the result.
