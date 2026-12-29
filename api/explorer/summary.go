package main

import (
	"context"
	"errors"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/neo4j/neo4j-go-driver/v5/neo4j"
)

// The measures agreed in design/DASHBOARD_MEASURES.md. Nothing here is stored.
type workSummary struct {
	Now      time.Time        `json:"now"`
	Days     int              `json:"days"`
	Work     workMeasures     `json:"work"`
	Runs     runMeasures      `json:"runs"`
	Sessions *sessionMeasures `json:"sessions"`
	Limits   []clientLimits   `json:"limits"`
	// Why sessions and limits are null: "off" or "unavailable".
	SessionsGap string `json:"sessionsGap,omitempty"`
}

type workMeasures struct {
	ReadAt     time.Time           `json:"readAt"`
	Open       int                 `json:"open"`
	States     map[string]int      `json:"states"`
	Completed  int                 `json:"completed"`
	NeedsUser  []userRequest       `json:"needsUser"`
	Objectives []objectiveProgress `json:"objectives"`
}

type userRequest struct {
	ID       string    `json:"id"`
	Kind     string    `json:"kind"`
	Title    string    `json:"title"`
	Question string    `json:"question"`
	Holding  int       `json:"holding"`
	Since    time.Time `json:"since"`
}

type objectiveProgress struct {
	ID      string   `json:"id"`
	Title   string   `json:"title"`
	Status  string   `json:"status"`
	Done    int      `json:"done"`
	Total   int      `json:"total"`
	Blocked []string `json:"blocked"`
}

type usage struct {
	WithTokens   int     `json:"withTokens"`
	WithTime     int     `json:"withTime"`
	InputTokens  int64   `json:"inputTokens"`
	CachedTokens int64   `json:"cachedTokens"`
	OutputTokens int64   `json:"outputTokens"`
	Seconds      float64 `json:"seconds"`
}

type usageGroup struct {
	Name     string `json:"name"` // Empty when the session did not report it.
	Title    string `json:"title,omitempty"`
	Sessions int    `json:"sessions"`
	Shared   int    `json:"shared,omitempty"`
	usage
}

type sessionMeasures struct {
	ReadAt   time.Time `json:"readAt"`
	Recorded int       `json:"recorded"`
	usage
	Task   []usageGroup `json:"task"`
	Role   []usageGroup `json:"role"`
	Client []usageGroup `json:"client"`
}

// Agent runs as recorded. Only the page knows whether the chat helper that
// watches a run is connected, so it decides when Running is unknown.
type runMeasures struct {
	ReadAt  time.Time      `json:"readAt"`
	Running []runState     `json:"running"` // Newest first.
	Ended   map[string]int `json:"ended"`   // By status, for runs that ended in the period.
	Recent  []runState     `json:"recent"`  // The latest five of those.
}

type runState struct {
	ID          string     `json:"id"`
	Recorder    string     `json:"recorder"`
	Client      string     `json:"client"`
	Agent       string     `json:"agent"`
	ParentRunID string     `json:"parentRunId"`
	WorkedOn    []workedOn `json:"workedOn"`
	Status      string     `json:"status"`
	StartedAt   string     `json:"startedAt"`
	EndedAt     string     `json:"endedAt"`
}

// Account-wide limits. They include work outside Atlas and never join its usage.
type clientLimits struct {
	Client  string        `json:"client"`
	ReadAt  *time.Time    `json:"readAt"` // Null when never read.
	Stale   bool          `json:"stale"`
	Windows []limitWindow `json:"windows"`
}

type limitWindow struct {
	Name        string     `json:"name"`
	UsedPercent *float64   `json:"usedPercent"` // Null when unknown.
	ResetsAt    *time.Time `json:"resetsAt"`
}

type devLimit struct {
	client, name     string
	used             *float64
	resetsAt, readAt *time.Time
}

type devSession struct {
	client, role, startedAt string
	work                    []string
	usage
}

const needsUser = "needs:user"

func openItem(item workItem) bool { return item.Status != "Done" && item.Status != "Cancelled" }

func summarizeWork(board workBoard, now time.Time, days int) workMeasures {
	out := workMeasures{ReadAt: now, States: map[string]int{}, NeedsUser: []userRequest{}, Objectives: []objectiveProgress{}}
	tasks, dependents := map[string]workItem{}, map[string][]string{}
	for _, task := range board.Tasks {
		tasks[task.ID] = task
		for _, id := range task.DependsOn {
			dependents[id] = append(dependents[id], task.ID)
		}
	}
	for _, task := range board.Tasks {
		if !openItem(task) {
			continue
		}
		out.Open++
		state := task.Status
		if state == "Backlog" || state == "Ready" {
			state = "Not started"
			if slices.ContainsFunc(task.DependsOn, func(id string) bool { return tasks[id].Status != "Done" }) {
				state = "Waiting"
			}
		}
		out.States[state]++
	}

	// Activity is newest first. Read it forward to see when each state began.
	since, previous, completed := map[string]time.Time{}, map[string]string{}, map[string]bool{}
	for _, event := range slices.Backward(board.Activity) {
		item := event.Item
		if !slices.Contains(item.Refs, needsUser) {
			delete(since, item.ID)
		} else if since[item.ID].IsZero() {
			since[item.ID] = event.At
		}
		if item.Status == "Done" && previous[item.ID] != "Done" && strings.HasPrefix(item.ID, "T-") &&
			event.At.After(now.AddDate(0, 0, -days)) {
			completed[item.ID] = true
		}
		previous[item.ID] = item.Status
	}
	out.Completed = len(completed)

	for _, item := range slices.Concat(board.Tasks, board.Objectives) {
		if !openItem(item) || !slices.Contains(item.Refs, needsUser) {
			continue
		}
		request := userRequest{ID: item.ID, Kind: "objective", Title: item.Title, Question: item.Blocker, Since: since[item.ID]}
		if strings.HasPrefix(item.ID, "T-") {
			request.Kind = "task"
		}
		if strings.TrimSpace(request.Question) == "" {
			request.Question = item.NextAction
		}
		seen, queue := map[string]bool{item.ID: true}, []string{item.ID}
		for len(queue) > 0 {
			for _, id := range dependents[queue[0]] {
				if !seen[id] && openItem(tasks[id]) {
					seen[id] = true
					queue = append(queue, id)
					request.Holding++
				}
			}
			queue = queue[1:]
		}
		out.NeedsUser = append(out.NeedsUser, request)
	}
	slices.SortStableFunc(out.NeedsUser, func(a, b userRequest) int {
		if a.Holding != b.Holding {
			return b.Holding - a.Holding
		}
		return a.Since.Compare(b.Since)
	})

	for _, objective := range board.Objectives {
		if !openItem(objective) {
			continue
		}
		progress := objectiveProgress{ID: objective.ID, Title: objective.Title, Status: objective.Status, Blocked: []string{}}
		for _, link := range objective.Links {
			switch tasks[link.TaskID].Status {
			case "Cancelled":
				continue
			case "Done":
				progress.Done++
			case "Blocked":
				progress.Blocked = append(progress.Blocked, link.TaskID)
			}
			progress.Total++
		}
		out.Objectives = append(out.Objectives, progress)
	}
	return out
}

func loadRuns(ctx context.Context, tx pgx.Tx, now time.Time, days int) (runMeasures, error) {
	out := runMeasures{ReadAt: now, Running: []runState{}, Ended: map[string]int{"Finished": 0, "Failed": 0, "Stopped": 0}, Recent: []runState{}}
	rows, err := tx.Query(ctx, `SELECT body FROM atlas_runs
		WHERE body->>'status' = 'Running' OR NULLIF(body->>'endedAt', '')::timestamptz > $1
		ORDER BY NULLIF(body->>'endedAt', '')::timestamptz DESC NULLS FIRST, length(id) DESC, id DESC`, now.AddDate(0, 0, -days))
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var run runState
		if err := rows.Scan(&run); err != nil {
			return out, err
		}
		if run.Status == "Running" {
			out.Running = append(out.Running, run)
			continue
		}
		out.Ended[run.Status]++
		if len(out.Recent) < 5 {
			out.Recent = append(out.Recent, run)
		}
	}
	return out, rows.Err()
}

func (u *usage) add(other usage) {
	u.WithTokens += other.WithTokens
	u.WithTime += other.WithTime
	u.InputTokens += other.InputTokens
	u.CachedTokens += other.CachedTokens
	u.OutputTokens += other.OutputTokens
	u.Seconds += other.Seconds
}

// A session on several tasks counts once in the totals and is marked shared
// under each task. Its usage is never split.
func summarizeSessions(rows []devSession, readAt, from time.Time, titles map[string]string) *sessionMeasures {
	out := &sessionMeasures{ReadAt: readAt}
	groups := [3]map[string]*usageGroup{{}, {}, {}}
	add := func(kind int, name string, shared bool, row devSession) {
		group := groups[kind][name]
		if group == nil {
			group = &usageGroup{Name: name}
			groups[kind][name] = group
		}
		group.Sessions++
		if shared {
			group.Shared++
		}
		group.add(row.usage)
	}
	for _, row := range rows {
		started, err := time.Parse(time.RFC3339, row.startedAt)
		if err != nil || started.Before(from) {
			continue
		}
		out.Recorded++
		out.add(row.usage)
		add(1, row.role, false, row)
		add(2, row.client, false, row)
		tasks := []string{}
		for _, pin := range row.work {
			if id, _, _ := strings.Cut(pin, "@"); !slices.Contains(tasks, id) {
				tasks = append(tasks, id)
			}
		}
		for _, id := range tasks {
			add(0, id, len(tasks) > 1, row)
		}
		if len(tasks) == 0 {
			add(0, "", false, row)
		}
	}
	for i, list := range []*[]usageGroup{&out.Task, &out.Role, &out.Client} {
		*list = []usageGroup{}
		for _, group := range groups[i] {
			if i == 0 {
				group.Title = titles[group.Name]
			}
			*list = append(*list, *group)
		}
		slices.SortFunc(*list, func(a, b usageGroup) int {
			if x, y := a.InputTokens+a.OutputTokens, b.InputTokens+b.OutputTokens; x != y {
				if x > y {
					return -1
				}
				return 1
			}
			return strings.Compare(a.Name, b.Name)
		})
	}
	return out
}

// A reading is stale after 30 minutes. Once its window resets, use is unknown.
func summarizeLimits(rows []devLimit, now time.Time) []clientLimits {
	out := []clientLimits{{Client: "claude", Windows: []limitWindow{}}, {Client: "codex", Windows: []limitWindow{}}}
	for _, row := range rows {
		i := slices.IndexFunc(out, func(c clientLimits) bool { return c.Client == row.client })
		if i < 0 || row.readAt == nil {
			continue
		}
		out[i].ReadAt, out[i].Stale = row.readAt, now.Sub(*row.readAt) > 30*time.Minute
		if row.resetsAt != nil && !row.resetsAt.After(now) {
			row.used = nil
		}
		out[i].Windows = append(out[i].Windows, limitWindow{row.name, row.used, row.resetsAt})
	}
	return out
}

func readLimits(ctx context.Context, driver neo4j.DriverWithContext) ([]devLimit, error) {
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	session := driver.NewSession(ctx, neo4j.SessionConfig{AccessMode: neo4j.AccessModeRead})
	defer session.Close(ctx)
	result, err := session.Run(ctx, `MATCH (l:Dev:Limit) RETURN l.client AS client, l.window AS name,
		toFloat(l.usedPercent) AS used, l.resetsAt AS resetsAt, l.readAt AS readAt ORDER BY client, l.order`, nil)
	if err != nil {
		return nil, err
	}
	records, err := result.Collect(ctx)
	if err != nil {
		return nil, err
	}
	rows := []devLimit{}
	for _, record := range records {
		values := record.AsMap()
		at := func(key string) *time.Time {
			text, _ := values[key].(string)
			if value, err := time.Parse(time.RFC3339, text); err == nil {
				return &value
			}
			return nil
		}
		row := devLimit{resetsAt: at("resetsAt"), readAt: at("readAt")}
		row.client, _ = values["client"].(string)
		row.name, _ = values["name"].(string)
		if used, ok := values["used"].(float64); ok {
			row.used = &used
		}
		rows = append(rows, row)
	}
	return rows, nil
}

// One read of the projection that scripts/dev_stack.py maintains. A session
// that reported no request has unknown tokens. One known only from a task link
// or a graph query also has unknown time.
func readSessions(ctx context.Context, driver neo4j.DriverWithContext) ([]devSession, time.Time, error) {
	var readAt time.Time
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	session := driver.NewSession(ctx, neo4j.SessionConfig{AccessMode: neo4j.AccessModeRead})
	defer session.Close(ctx)
	result, err := session.Run(ctx, `MATCH (sync:Dev:Sync) OPTIONAL MATCH (s:Dev:Session)
		OPTIONAL MATCH (s)-[:WORKED_ON]->(v:Revision)
		RETURN sync.at AS at, s.name AS name, s.client AS client, s.role AS role, s.startedAt AS startedAt,
			s.seconds AS seconds, s.requests AS requests, s.inputTokens AS inputTokens,
			s.cachedTokens AS cachedTokens, s.outputTokens AS outputTokens, collect(v.name) AS work`, nil)
	if err != nil {
		return nil, readAt, err
	}
	records, err := result.Collect(ctx)
	if err != nil {
		return nil, readAt, err
	}
	if len(records) == 0 {
		return nil, readAt, errors.New("the development graph has not been refreshed")
	}
	rows := []devSession{}
	for _, record := range records {
		values := record.AsMap()
		text := func(key string) string { value, _ := values[key].(string); return value }
		count := func(key string) int64 { value, _ := values[key].(int64); return value }
		if readAt, err = time.Parse(time.RFC3339, text("at")); err != nil {
			return nil, readAt, err
		}
		if text("name") == "" {
			continue
		}
		row := devSession{client: text("client"), role: text("role"), startedAt: text("startedAt")}
		pins, _ := values["work"].([]any)
		for _, pin := range pins {
			if value, ok := pin.(string); ok {
				row.work = append(row.work, value)
			}
		}
		if requests, reported := values["requests"].(int64); reported {
			switch seconds := values["seconds"].(type) {
			case float64:
				row.WithTime, row.Seconds = 1, seconds
			case int64:
				row.WithTime, row.Seconds = 1, float64(seconds)
			}
			if requests > 0 {
				row.WithTokens = 1
				row.InputTokens, row.CachedTokens, row.OutputTokens = count("inputTokens"), count("cachedTokens"), count("outputTokens")
			}
		}
		rows = append(rows, row)
	}
	return rows, readAt, nil
}

func (api *atlasAPI) summaryAPI(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
	defer cancel()
	days := 7
	if value := r.URL.Query().Get("days"); value != "" {
		var err error
		if days, err = strconv.Atoi(value); err != nil || days < 1 || days > 90 {
			writeWork(ctx, w, nil, &workInputError{errors.New("days must be a whole number from 1 to 90")}, "")
			return
		}
	}
	board, err := api.store.workSnapshot(ctx, "")
	if err != nil {
		writeWork(ctx, w, nil, err, "Task workspace unavailable")
		return
	}
	now := time.Now().UTC()
	body := workSummary{Now: now, Days: days, Work: summarizeWork(board, now, days), SessionsGap: "off"}
	if err := api.store.runSnapshot(ctx, func(tx pgx.Tx) (err error) {
		body.Runs, err = loadRuns(ctx, tx, now, days)
		return err
	}); err != nil {
		writeWork(ctx, w, nil, err, "Agent runs unavailable")
		return
	}
	if api.development != nil {
		body.SessionsGap = ""
		var limits []devLimit
		rows, readAt, err := readSessions(ctx, api.development)
		if err == nil {
			limits, err = readLimits(ctx, api.development)
		}
		if err != nil {
			telemetryLogger(ctx).WarnContext(ctx, "Development graph unavailable")
			body.SessionsGap = "unavailable"
		} else {
			body.Limits = summarizeLimits(limits, now)
			titles := map[string]string{}
			for _, task := range board.Tasks {
				titles[task.ID] = task.Title
			}
			body.Sessions = summarizeSessions(rows, readAt, now.AddDate(0, 0, -days), titles)
		}
	}
	writeWork(ctx, w, body, nil, "")
}
