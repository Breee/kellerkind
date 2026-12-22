// Command kellerkind serves the household inventory and manages its accounts.
package main

import (
	"context"
	"database/sql"
	"errors"
	"flag"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/Breee/kellerkind/internal/auth"
	"github.com/Breee/kellerkind/internal/cli"
	"github.com/Breee/kellerkind/internal/configuration"
	"github.com/Breee/kellerkind/internal/database"
	"github.com/Breee/kellerkind/internal/server"
	"github.com/Breee/kellerkind/internal/users"
	"github.com/Breee/kellerkind/internal/version"
)

const usage = `kellerkind – offline-first household inventory

  kellerkind serve
  kellerkind healthcheck
  kellerkind user create --username NAME --role admin|member [--display-name NAME]
  kellerkind user setup-link --username NAME
  kellerkind backup
  kellerkind login URL [--name NAME]
  kellerkind logout URL
  kellerkind mcp URL
  kellerkind version

Configuration comes from SESSION_SECRET, DATA_KEY, BASE_URL, DATA_DIR, LISTEN,
DEFAULT_LOCALE, SESSION_MAX_AGE, SESSION_IDLE_TIMEOUT, REQUIRE_TWO_FACTOR and
TRUST_PROXY_HEADERS.
`

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, "kellerkind:", err)
		os.Exit(1)
	}
}

func run(args []string) error {
	if len(args) == 0 || args[0] == "help" || args[0] == "--help" {
		fmt.Print(usage)
		return nil
	}
	switch args[0] {
	case "serve":
		return serve()
	case "healthcheck":
		return healthcheck()
	case "user":
		return userCommand(args[1:])
	case "backup":
		return backup()
	case "login":
		return loginCommand(args[1:])
	case "logout":
		return logoutCommand(args[1:])
	case "mcp":
		return mcpCommand(args[1:])
	case "version":
		fmt.Println(version.Version)
		return nil
	default:
		return fmt.Errorf("unknown command %q, see kellerkind help", args[0])
	}
}

func openDatabase() (configuration.Config, *sql.DB, error) {
	cfg, err := configuration.Load()
	if err != nil {
		return configuration.Config{}, nil, err
	}
	db, err := database.Open(cfg.DatabasePath)
	if err != nil {
		return cfg, nil, err
	}
	if err := database.Migrate(context.Background(), db); err != nil {
		_ = db.Close()
		return cfg, nil, err
	}
	return cfg, db, nil
}

func serve() error {
	cfg, db, err := openDatabase()
	if err != nil {
		return err
	}
	defer func() { _ = db.Close() }()
	s, err := server.New(cfg, db)
	if err != nil {
		return err
	}
	slog.Info("kellerkind listening", "listen", cfg.ListenAddress, "base_url", cfg.BaseURL)
	return http.ListenAndServe(cfg.ListenAddress, s.Handler())
}

func healthcheck() error {
	addr := os.Getenv("LISTEN")
	if addr == "" {
		addr = ":8080"
	}
	if strings.HasPrefix(addr, ":") {
		addr = "localhost" + addr
	}
	client := &http.Client{Timeout: 5 * time.Second}
	resp, err := client.Get("http://" + addr + "/api/health") // #nosec G704 -- own listen address from the operator
	if err != nil {
		return fmt.Errorf("health check: %w", err)
	}
	defer func() { _ = resp.Body.Close() }()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 4096))
	if err != nil {
		return err
	}
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("health check: %s: %s", resp.Status, strings.TrimSpace(string(body)))
	}
	fmt.Println(strings.TrimSpace(string(body)))
	return nil
}

func userCommand(args []string) error {
	if len(args) == 0 {
		return errors.New("usage: kellerkind user create|setup-link --username NAME")
	}
	cfg, db, err := openDatabase()
	if err != nil {
		return err
	}
	defer func() { _ = db.Close() }()
	store := users.NewStore(db)
	switch args[0] {
	case "create":
		flags := flag.NewFlagSet("user create", flag.ContinueOnError)
		username := flags.String("username", "", "login name")
		role := flags.String("role", "", "admin or member")
		displayName := flags.String("display-name", "", "display name")
		if err := flags.Parse(args[1:]); err != nil {
			return err
		}
		if !auth.IsValidRole(*role) {
			return errors.New("--role must be admin or member")
		}
		user, err := store.Create(context.Background(), users.CreateParams{
			Username: *username, DisplayName: *displayName, Role: *role, Locale: cfg.DefaultLocale,
		})
		if err != nil {
			return err
		}
		token, err := store.CreateSetupToken(context.Background(), user.ID)
		if err != nil {
			return err
		}
		fmt.Println(cfg.BaseURL + "/setup/" + token)
		return nil
	case "setup-link":
		flags := flag.NewFlagSet("user setup-link", flag.ContinueOnError)
		username := flags.String("username", "", "login name")
		if err := flags.Parse(args[1:]); err != nil {
			return err
		}
		user, err := store.GetByUsername(context.Background(), *username)
		if err != nil {
			return err
		}
		token, err := store.CreateSetupToken(context.Background(), user.ID)
		if err != nil {
			return err
		}
		fmt.Println(cfg.BaseURL + "/setup/" + token)
		return nil
	default:
		return fmt.Errorf("unknown user command %q", args[0])
	}
}

func backup() error {
	cfg, db, err := openDatabase()
	if err != nil {
		return err
	}
	defer func() { _ = db.Close() }()
	destination := filepath.Join(cfg.DataDir, "backups", "kellerkind-"+time.Now().UTC().Format("20060102-150405")+".sqlite")
	if err := database.Backup(context.Background(), db, destination); err != nil {
		return err
	}
	fmt.Println(destination)
	fmt.Fprintln(os.Stderr, "Also copy "+cfg.PhotosDir+" — photos are stored outside SQLite.")
	return nil
}

func serverArg(args []string, command string) (string, []string, error) {
	if len(args) == 0 || strings.HasPrefix(args[0], "-") {
		return "", nil, fmt.Errorf("usage: kellerkind %s URL", command)
	}
	return strings.TrimRight(args[0], "/"), args[1:], nil
}

func loginCommand(args []string) error {
	server, rest, err := serverArg(args, "login")
	if err != nil {
		return err
	}
	flags := flag.NewFlagSet("login", flag.ContinueOnError)
	name := flags.String("name", "", "name shown on the approval page")
	if err := flags.Parse(rest); err != nil {
		return err
	}
	store, err := cli.DefaultStore()
	if err != nil {
		return err
	}
	return cli.Login(context.Background(), server, *name, os.Stdout, store)
}

func logoutCommand(args []string) error {
	server, _, err := serverArg(args, "logout")
	if err != nil {
		return err
	}
	store, err := cli.DefaultStore()
	if err != nil {
		return err
	}
	return cli.Logout(context.Background(), server, store)
}

func mcpCommand(args []string) error {
	server, _, err := serverArg(args, "mcp")
	if err != nil {
		return err
	}
	store, err := cli.DefaultStore()
	if err != nil {
		return err
	}
	return cli.Bridge(context.Background(), server, store, os.Stdin, os.Stdout)
}
