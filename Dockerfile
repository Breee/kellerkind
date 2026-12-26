# Build stages cross-compile on the build machine, so other architectures need
# no emulation. Base digests are pinned; golang matches go.mod (go 1.26.12).
FROM --platform=$BUILDPLATFORM node:22-alpine@sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400 AS frontend
WORKDIR /app/web
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
ARG VERSION=dev
RUN VITE_APP_VERSION="$VERSION" npm run build

FROM --platform=$BUILDPLATFORM golang:1.26-alpine@sha256:d8fb4fff81351d1107e8cf6e1e542e556dcb78bb55e70631c65813e4a4e685dd AS backend
WORKDIR /app
COPY go.mod go.sum ./
RUN go mod download
COPY . .
COPY --from=frontend /app/web/dist ./web/dist
ARG TARGETOS TARGETARCH
ARG VERSION=dev
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH \
    go build -ldflags="-s -w -X github.com/Breee/kellerkind/internal/version.Version=$VERSION" \
    -o kellerkind ./cmd/kellerkind && mkdir /empty

# Distroless static: no shell or package manager, just the binary, CA roots and
# time zone data. The app runs as uid 1000 and writes only to /data and /tmp.
FROM gcr.io/distroless/static-debian12@sha256:d75cdd72874d4790092fcb1b058493ecf6bb5bf2b2b897045b00ff01d91843f2
COPY --from=backend /app/kellerkind /app/kellerkind
COPY --from=backend --chown=1000:1000 /empty /data
WORKDIR /app
USER 1000:1000
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD ["/app/kellerkind", "healthcheck"]
ENTRYPOINT ["/app/kellerkind"]
CMD ["serve"]
