FROM golang:1.26.2 AS build
WORKDIR /src
COPY go.* .
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -o /catalog ./explorer
FROM alpine:3.22.1
COPY --from=build /catalog /catalog
ENTRYPOINT ["/catalog"]
