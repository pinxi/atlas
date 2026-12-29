# Dashboard prototype

T-101. Open `index.html` and choose a data scene. `?data=full` opens one directly. The first scene is a real snapshot. The others are synthetic. Nothing is saved.

| Pattern | Reference | Left behind |
|---|---|---|
| Work waiting on the user comes first | Asana's task list at the top of Home, GitHub's Needs attention view | Greetings, onboarding and setup cards |
| Counts by state before the list | Linear's groups with counts | Status shown by color alone |
| Percent, reset time and read time for each limit | Google Gemini's usage limits | The upgrade offer |
| One row per limit with a thin bar | Google AI Studio | A table for every model |
| Agent, status and time on one row | ClickUp's agent activity, n8n's executions | Retry and other controls |
| State what the numbers leave out | Higgsfield's notice about missing history | Totals without a note |

Links are in the [reference list](../../references/README.md). [Dashboard measures](../../DASHBOARD_MEASURES.md) define every number. `work` and `sessions` match `GET /api/work/summary`. The shapes for limits (T-103) and running agents (T-105) are proposals.
