# Source from a repository-root test recipe running under sh -eu.
disposable_stack() {
    run_id=$(python3 -c 'import uuid; print(uuid.uuid4().hex)')
    export COMPOSE_PROJECT_NAME="$1-$run_id" COMPOSE_FILE=compose.yaml PORT=0 OTEL_SDK_DISABLED=true
    readonly COMPOSE_PROJECT_NAME COMPOSE_FILE
    echo "Disposable project $COMPOSE_PROJECT_NAME"
    trap 'exit 129' HUP
    trap 'exit 130' INT
    trap 'exit 143' TERM
    trap 'cleanup_stack "$?"' EXIT
}

cleanup_stack() {
    trap '' HUP INT TERM
    docker compose --profile tools down --volumes --rmi local || {
        echo "Failed teardown of $COMPOSE_PROJECT_NAME" >&2
        exit 1
    }
    remaining=$(docker volume ls -q --filter "label=com.docker.compose.project=$COMPOSE_PROJECT_NAME")
    if [ -n "$remaining" ]; then
        echo "Volumes left for $COMPOSE_PROJECT_NAME: $remaining" >&2
        exit 1
    fi
    echo "Verified volume cleanup for $COMPOSE_PROJECT_NAME"
    exit "$1"
}
