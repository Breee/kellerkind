.PHONY: build test docker-build up https down logs setup-link

# Host ports: 80, 443 and 8080 are taken by Wedwise and are never touched.
APP_PORT ?= 8088
HTTPS_PORT ?= 8443
BASE_URL ?= http://localhost:$(APP_PORT)
TRUST_PROXY_HEADERS ?= false
BOOTSTRAP_ADMIN ?= admin
DEFAULT_LOCALE ?= de

HTTPS_HOST ?= kellerkind.local
LAN_IP ?= $(shell hostname -I | cut -d' ' -f1)
CERTS := local/certs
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

up: $(ENV_FILE)
	BASE_URL=$(BASE_URL) TRUST_PROXY_HEADERS=$(TRUST_PROXY_HEADERS) \
	DEFAULT_LOCALE=$(DEFAULT_LOCALE) BOOTSTRAP_ADMIN=$(BOOTSTRAP_ADMIN) \
	APP_PORT=$(APP_PORT) HTTPS_PORT=$(HTTPS_PORT) \
	docker compose up -d --build
	@for i in $$(seq 1 30); do curl -sf "http://localhost:$(APP_PORT)/api/health" >/dev/null 2>&1 && break; sleep 1; done
	@echo "Kellerkind: $(BASE_URL) — setup link: make setup-link"

https: $(CERTS)/server.crt
	$(MAKE) up BASE_URL=https://$(HTTPS_HOST):$(HTTPS_PORT) TRUST_PROXY_HEADERS=true
	BASE_URL=https://$(HTTPS_HOST):$(HTTPS_PORT) TRUST_PROXY_HEADERS=true \
	APP_PORT=$(APP_PORT) HTTPS_PORT=$(HTTPS_PORT) \
	docker compose --profile https up -d
	@if [ -f $(CERTS)/mdns.pid ]; then kill `cat $(CERTS)/mdns.pid` 2>/dev/null || true; fi
	@nohup avahi-publish -a -R $(HTTPS_HOST) $(LAN_IP) >/dev/null 2>&1 & echo $$! > $(CERTS)/mdns.pid
	@echo "Kellerkind: https://$(HTTPS_HOST):$(HTTPS_PORT) ($(LAN_IP)) — install $(CERTS)/ca.crt on each phone first"

down:
	@if [ -f $(CERTS)/mdns.pid ]; then kill `cat $(CERTS)/mdns.pid` 2>/dev/null || true; rm -f $(CERTS)/mdns.pid; fi
	docker compose --profile https down

logs:
	docker compose --profile https logs -f

# Prints the SPA setup URL; swap /setup/ for /api/setup/ to check the JSON API.
setup-link:
	@docker compose exec -T kellerkind /app/kellerkind user setup-link --username $(BOOTSTRAP_ADMIN) 2>/dev/null || \
		docker compose exec -T kellerkind /app/kellerkind user create --username $(BOOTSTRAP_ADMIN) --role admin --display-name $(BOOTSTRAP_ADMIN)
