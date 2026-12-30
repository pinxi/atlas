FROM golang:1.26.2 AS build
WORKDIR /src
COPY go.* .
RUN go mod download
COPY . .
ARG ATLAS_COMMIT=unknown
RUN CGO_ENABLED=0 go build -ldflags "-X main.buildCommit=$ATLAS_COMMIT" -o /catalog ./explorer
FROM build AS test-build
RUN CGO_ENABLED=0 go test -c -o /tests ./explorer
FROM alpine:3.22.1 AS runner
COPY --from=test-build /tests /tests
COPY explorer/atlas.json /atlas.json
FROM alpine:3.22.1
COPY --from=build /catalog /catalog
ENTRYPOINT ["/catalog"]
