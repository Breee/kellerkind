.PHONY: build test docker-build up https down logs setup-link smoke docs docs-serve

# Host 8080 belongs to Wedwise. `make https` owns 80/443 and routes by host
# name; other local apps get a route file in local/traefik/ (see README).
APP_PORT ?= 8088
HTTP_PORT ?= 80
HTTPS_PORT ?= 443
BASE_URL ?= http://localhost:$(APP_PORT)
TRUST_PROXY_HEADERS ?= false
BOOTSTRAP_ADMIN ?= admin
DEFAULT_LOCALE ?= de

HTTPS_HOST ?= kellerkind.local
LAN_IP ?= $(shell hostname -I | cut -d' ' -f1)
HTTPS_URL := https://$(HTTPS_HOST)$(if $(filter 443,$(HTTPS_PORT)),,:$(HTTPS_PORT))
CERTS := local/certs
ROUTES := ../ai/docker/traefik/dynamic
ENV_FILE := local/.env

build:
	cd web && npm ci && npm run build
	go build -o bin/kellerkind ./cmd/kellerkind

test:
	go test ./...

docker-build:
	docker build -t kellerkind:local .

# Secrets are generated once and kept out of git.
$(ENV_FILE):
	@mkdir -p local
	@if [ ! -s $@ ]; then \
		printf 'SESSION_SECRET=%s\nDATA_KEY=%s\n' "$$(openssl rand -hex 24)" "$$(openssl rand -hex 32)" > $@; \
		chmod 600 $@; \
	fi

# Reuse an existing CA so phones keep trusting it across `make https` runs.
$(CERTS)/ca.crt:
	@mkdir -p $(CERTS)
	openssl req -x509 -newkey rsa:2048 -nodes -days 825 -subj "/CN=Kellerkind local CA" \
		-addext "basicConstraints=critical,CA:TRUE" -addext "keyUsage=critical,keyCertSign,cRLSign" \
		-keyout $(CERTS)/ca.key -out $(CERTS)/ca.crt
	chmod 644 $(CERTS)/ca.key

# -R (--no-reverse) is required: wedding.local already owns the reverse entry
# for LAN_IP, so a second reverse entry would conflict.
$(CERTS)/server.crt: $(CERTS)/ca.crt
	openssl req -newkey rsa:2048 -nodes -subj "/CN=$(HTTPS_HOST)" \
		-keyout $(CERTS)/server.key -out $(CERTS)/server.csr
	printf 'subjectAltName=DNS:$(HTTPS_HOST),DNS:localhost,IP:$(LAN_IP),IP:127.0.0.1\nextendedKeyUsage=serverAuth\n' > $(CERTS)/server.ext
	openssl x509 -req -days 397 -in $(CERTS)/server.csr -CA $(CERTS)/ca.crt -CAkey $(CERTS)/ca.key \
		-CAcreateserial -extfile $(CERTS)/server.ext -out $(CERTS)/server.crt
	chmod 644 $(CERTS)/server.key

COMPOSE_FILES ?=

up: $(ENV_FILE)
	BASE_URL=$(BASE_URL) TRUST_PROXY_HEADERS=$(TRUST_PROXY_HEADERS) \
	DEFAULT_LOCALE=$(DEFAULT_LOCALE) BOOTSTRAP_ADMIN=$(BOOTSTRAP_ADMIN) \
	APP_PORT=$(APP_PORT) HTTPS_PORT=$(HTTPS_PORT) \
	docker compose $(COMPOSE_FILES) up -d --build
	@for i in $$(seq 1 30); do curl -sf "http://localhost:$(APP_PORT)/api/health" >/dev/null 2>&1 && break; sleep 1; done
	@echo "Kellerkind: $(BASE_URL) — setup link: make setup-link"

https: $(CERTS)/server.crt
	@mkdir -p $(ROUTES)
	sed 's/kellerkind\.local/$(HTTPS_HOST)/' examples/local-https/traefik.yaml > $(ROUTES)/kellerkind.yaml
	$(MAKE) up BASE_URL=$(HTTPS_URL) TRUST_PROXY_HEADERS=true COMPOSE_FILES="-f docker-compose.yml -f docker-compose.https.yml"
	BASE_URL=$(HTTPS_URL) TRUST_PROXY_HEADERS=true \
	APP_PORT=$(APP_PORT) HTTP_PORT=$(HTTP_PORT) HTTPS_PORT=$(HTTPS_PORT) \
	docker compose -f docker-compose.yml -f docker-compose.https.yml up -d
	@if [ -f $(CERTS)/mdns.pid ]; then kill `cat $(CERTS)/mdns.pid` 2>/dev/null || true; fi
	@setsid nohup avahi-publish -a -R $(HTTPS_HOST) $(LAN_IP) >/dev/null 2>&1 & echo $$! > $(CERTS)/mdns.pid
	@echo "Kellerkind: $(HTTPS_URL) ($(LAN_IP)) — install $(CERTS)/ca.crt on each phone first"

down:
	@if [ -f $(CERTS)/mdns.pid ]; then kill `cat $(CERTS)/mdns.pid` 2>/dev/null || true; rm -f $(CERTS)/mdns.pid; fi
	docker compose --profile https down

logs:
	docker compose --profile https logs -f

# Prints the SPA setup URL; swap /setup/ for /api/setup/ to check the JSON API.
setup-link:
	@docker compose exec -T kellerkind /app/kellerkind user setup-link --username $(BOOTSTRAP_ADMIN) 2>/dev/null || \
		docker compose exec -T kellerkind /app/kellerkind user create --username $(BOOTSTRAP_ADMIN) --role admin --display-name $(BOOTSTRAP_ADMIN)

# Playwright smoke against the compose stack (KK-ARCH-09). Own project name,
# port and volume, so a running `make up` / `make https` is left alone.
SMOKE_PORT ?= 8089
SMOKE := BASE_URL=http://localhost:$(SMOKE_PORT) APP_PORT=$(SMOKE_PORT) BOOTSTRAP_ADMIN=smoke docker compose -p kellerkind-smoke
smoke: $(ENV_FILE)
	$(SMOKE) down -v
	$(SMOKE) up -d --build
	@for i in $$(seq 1 30); do curl -sf "http://localhost:$(SMOKE_PORT)/api/health" >/dev/null 2>&1 && break; sleep 1; done
	cd web && SMOKE_BASE_URL=http://localhost:$(SMOKE_PORT) \
		SMOKE_SETUP_URL="$$($(SMOKE) exec -T kellerkind /app/kellerkind user setup-link --username smoke | grep -o 'http[^ ]*/setup/[^ ]*')" \
		npx playwright test -c e2e/compose.config.ts; status=$$?; cd .. && $(SMOKE) down -v; exit $$status

docs:
	hugo --source docs --minify --panicOnWarning

docs-serve:
	hugo server --source docs --port 1399
