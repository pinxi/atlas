export ATLAS_DEV_HOME := env("ATLAS_DEV_HOME", home_directory() / ".atlas-dev")
dev_python := ATLAS_DEV_HOME / "venv/bin/python"

principles:
    @cat .ai/policies/ATLAS_PRODUCT_SCOPE.md

obs-sample:
    @ATLAS_OBSERVE=1 just dev refresh

obs-check *args:
    @python3 -B scripts/obs_check.py {{args}}

up:
    #!/bin/sh
    set -eu
    if [ -f "$HOME/.atlas-dev/k8s/desktop.enabled" ]; then
        exec scripts/atlas-desktop up
    fi
    docker compose up --build -d --wait --wait-timeout 120
    just check

down:
    #!/bin/sh
    set -eu
    if [ -f "$HOME/.atlas-dev/k8s/desktop.enabled" ]; then
        exec scripts/atlas-desktop down
    fi
    docker compose down

logs:
    #!/bin/sh
    set -eu
    if [ -f "$HOME/.atlas-dev/k8s/desktop.enabled" ]; then
        exec scripts/atlas-desktop logs
    fi
    docker compose logs -f

check:
    #!/bin/sh
    set -eu
    if [ -f "$HOME/.atlas-dev/k8s/desktop.enabled" ]; then
        exec scripts/atlas-desktop check
    fi
    docker compose exec -T web sh -ec 'wget -qO- http://127.0.0.1/api/health | grep -q "\"ready\":true"; wget -qO- http://127.0.0.1/api/explorer | grep -q "Commercial Banking"'

test:
    just test-agents
    docker compose run --rm -T tools go vet ./explorer
    docker compose run --rm -T browser sh -ec 'npm ci --no-audit && npx tsc'

# Check native registrations, including roles missing from one client.
agent-list:
    @python3 -B .ai/scripts/agents.py list

[positional-arguments]
agent-show role:
    @python3 -B .ai/scripts/agents.py show "$@"

# Scaffold a shared definition without registering it.
[positional-arguments]
agent-create role purpose='':
    @python3 -B .ai/scripts/agents.py create "$@"

# Replace the shared definition from a reviewed Markdown file.
[positional-arguments]
agent-update role file:
    @python3 -B .ai/scripts/agents.py update "$@"

[positional-arguments]
agent-register role client:
    @python3 -B .ai/scripts/agents.py register "$@"

[positional-arguments]
agent-unregister role client:
    @python3 -B .ai/scripts/agents.py unregister "$@"

[positional-arguments]
agent-skill action client name:
    @python3 -B .ai/scripts/agents.py skill "$@"

[positional-arguments]
agent-rename role new *args:
    @python3 -B .ai/scripts/agents.py rename "$@"

[positional-arguments]
agent-retire role *args:
    @python3 -B .ai/scripts/agents.py retire "$@"

[positional-arguments]
agent-delete role *args:
    @python3 -B .ai/scripts/agents.py delete "$@"

# Start the independent Grafana OSS services. The collector runs separately.
obs-up:
    docker compose -f dev/observability/compose.yaml up -d --wait --wait-timeout 120

obs-open:
    @open "http://127.0.0.1:${ATLAS_GRAFANA_PORT:-13000}"

# Keep all telemetry volumes.
obs-down:
    docker compose -f dev/observability/compose.yaml down

# Start the telemetry collector. Data stays in ~/.atlas-dev.
dev-up: (_dev-start "collector")

# Also start the optional development graph and refresh it. Its data stays in a Docker volume.
dev-graph-up: (_dev-start "collector graph")
    @just dev refresh

_dev-start services:
    @mkdir -p "$ATLAS_DEV_HOME/telemetry"
    @test -x "{{dev_python}}" || python3 -m venv "$ATLAS_DEV_HOME/venv"
    @"{{dev_python}}" -c 'import memgraph_toolbox' 2>/dev/null || "{{dev_python}}" -m pip install -q memgraph-toolbox==0.2.4
    @# Another port would replace a container that sessions are using.
    @for want in graph:7687:${ATLAS_DEV_BOLT:-17687} collector:4318:${ATLAS_DEV_OTLP:-4318}; do \
        now=$(docker compose -f dev/compose.yaml port "$(echo $want | cut -d: -f1)" "$(echo $want | cut -d: -f2)" 2>/dev/null || true); \
        case "$now" in ""|*:"${want##*:}") ;; *) echo "Already running on $now. Run just dev-down first to change ports." >&2; exit 1;; esac; done
    docker compose -f dev/compose.yaml up -d --wait {{services}}

# Stop both. The graph volume and telemetry files stay.
dev-down:
    docker compose -f dev/compose.yaml down

# refresh, sessions, recall TOPIC, work TASK or agent CLIENT TASK
[positional-arguments]
dev *args:
    @env -u GIT_CONFIG_COUNT "{{dev_python}}" -B scripts/dev_stack.py "$@"

# Trace a file to tasks, checks, lessons and sessions in the running graph.
[positional-arguments]
trace *args:
    @env -u GIT_CONFIG_COUNT "{{dev_python}}" -B scripts/dev_graph.py "$@"

# Inspect Tasks and local Git without starting or updating work.
[positional-arguments]
status *args:
    @python3 -B scripts/atlas_status.py "$@"

test-status:
    python3 -B -m unittest discover -s scripts -p 'test_atlas_status.py'

# Preview change-specific checks. Add --run to execute.
[positional-arguments]
verify *args:
    @python3 -B scripts/verify.py "$@"

# Prepare one synthetic role offline unless a live client is explicitly selected.
[positional-arguments]
agent-evaluate role *args:
    @python3 -B scripts/agent-evaluation/run.py "$@"

# Prepare the suite. Native operations remain separate.
[positional-arguments]
agents-evaluate *args:
    @python3 -B scripts/agent-evaluation/run.py all "$@"

# Preview repeat failures in reviewed runs. --record KEY links one to Tasks.
[positional-arguments]
agents-retrospective *args:
    @env -u GIT_CONFIG_COUNT "${ATLAS_PYTHON:-python3}" -B scripts/agent_retrospective.py "$@"

# Compare reviewed runs offline. Missing values stay unknown.
[positional-arguments]
agents-measure *args:
    @python3 -B scripts/agent_measures.py "$@"

[positional-arguments]
agent-check role='':
    @python3 -B .ai/scripts/agents.py check "$@"
    @just test-agents

agents-check:
    @just agent-check

test-agents:
    python3 -B -m unittest discover -s scripts -p 'test_verify.py'
    python3 -B -m unittest discover -s scripts -p 'test_disposable.py'
    python3 -B -m unittest discover -s scripts -p 'test_agent_lifecycle.py'
    python3 -B -m unittest discover -s scripts -p 'test_graph_clients.py'
    python3 -B -m unittest discover -s scripts -p 'test_graph_workflows.py'
    python3 -B -m unittest discover -s scripts -p 'test_atlas_agent.py'
    python3 -B -m unittest discover -s scripts -p 'test_agent_retrospective.py'
    python3 -B -m unittest discover -s scripts -p 'test_agent_measures.py'
    python3 -B -m unittest discover -s scripts -p 'test_check_improvement.py'
    python3 -B -m unittest discover -s scripts -p 'test_dev_stack.py'
    python3 -B scripts/agent-evaluation/test_run.py

# Start the local helper for the web chat. Set ATLAS_URL for another Atlas. Ctrl-C stops it.
[positional-arguments]
chat *args:
    @python3 -B scripts/atlas-chat --data synthetic "$@"

test-chat:
    python3 -B scripts/test_atlas_chat.py

e2e:
    just k8s test e2e

test-storage:
    just k8s test storage

benchmark-api:
    just k8s test benchmark

test-blueprints:
    just k8s test blueprints

walkthrough case:
    #!/bin/sh
    set -eu
    case {{quote(case)}} in
        banking|risk|okta)
            if [ -f "$HOME/.atlas-dev/k8s/desktop.enabled" ]; then
                ATLAS_DESKTOP=1 exec node web/walkthrough.cjs {{quote(case)}}
            fi
            docker compose run --rm -T --no-deps browser sh -ec 'npm ci --no-fund --no-audit && node walkthrough.cjs "$1"' sh {{quote(case)}} ;;
        orders) just k8s test orders ;;
        all) just walkthrough banking && just walkthrough orders && just walkthrough risk && just walkthrough okta ;;
        *) echo "Choose banking, orders, risk, okta or all" >&2; exit 2 ;;
    esac

# Use a task's linked worktree without changing the desktop selection.
[positional-arguments]
preview action *args:
    @python3 -B scripts/atlas-k8s preview "$@"

# Manage the local Atlas pilot.
[positional-arguments]
k8s +args:
    @python3 scripts/atlas-k8s "$@"

# Open Lab for Atlas Graph or Atlas Build Graph. Stop both Lab clients with just lab stop.
[positional-arguments]
lab target *args:
    @python3 -B scripts/graph_lab.py "$@"
