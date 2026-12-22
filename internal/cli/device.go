// Package cli holds the client side of device login and the MCP bridge (ADR 0027).
package cli

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"github.com/zalando/go-keyring"
)

const keyringService = "kellerkind"

// Store keeps one bearer token per server URL. The OS keyring is preferred;
// a 0600 file under the config directory is the fallback.
type Store struct {
	Dir string
}

// Site is the stored login for one server.
type Site struct {
	URL   string `json:"url"`
	Token string `json:"token,omitempty"`
}

// DefaultStore uses $XDG_CONFIG_HOME/kellerkind or ~/.config/kellerkind.
func DefaultStore() (Store, error) {
	dir, err := os.UserConfigDir()
	if err != nil {
		return Store{}, err
	}
	return Store{Dir: filepath.Join(dir, "kellerkind")}, nil
}

func (s Store) filePath() string { return filepath.Join(s.Dir, "credentials.json") }

// Save stores the token. It reports where the token went.
func (s Store) Save(site Site) (string, error) {
	if err := keyring.Set(keyringService, site.URL, site.Token); err == nil {
		return "the system keyring", nil
	}
	if err := os.MkdirAll(s.Dir, 0o700); err != nil {
		return "", err
	}
	data, err := json.Marshal(map[string]Site{site.URL: site})
	if err != nil {
		return "", err
	}
	if err := os.WriteFile(s.filePath(), data, 0o600); err != nil {
		return "", err
	}
	return s.filePath(), nil
}

// Load returns the stored token for url.
func (s Store) Load(url string) (string, error) {
	if token, err := keyring.Get(keyringService, url); err == nil && token != "" {
		return token, nil
	}
	data, err := os.ReadFile(s.filePath())
	if err != nil {
		return "", fmt.Errorf("not logged in to %s, run: kellerkind login %s", url, url)
	}
	var all map[string]Site
	if err := json.Unmarshal(data, &all); err != nil || all[url].Token == "" {
		return "", fmt.Errorf("not logged in to %s, run: kellerkind login %s", url, url)
	}
	return all[url].Token, nil
}

// Forget removes the token for url from both places.
func (s Store) Forget(url string) error {
	_ = keyring.Delete(keyringService, url)
	data, err := os.ReadFile(s.filePath())
	if err != nil {
		return nil
	}
	var all map[string]Site
	if err := json.Unmarshal(data, &all); err != nil {
		return err
	}
	delete(all, url)
	out, err := json.Marshal(all)
	if err != nil {
		return err
	}
	return os.WriteFile(s.filePath(), out, 0o600)
}

// Login runs the device-code flow against baseURL. It prints the code, opens
// the browser when possible, polls until the user approves, and saves the token.
func Login(ctx context.Context, baseURL string, name string, out io.Writer, store Store) error {
	baseURL = strings.TrimRight(baseURL, "/")
	if name == "" {
		name, _ = os.Hostname()
	}
	var begin struct {
		DeviceCode      string `json:"deviceCode"`
		UserCode        string `json:"userCode"`
		VerificationURL string `json:"verificationUrl"`
		Interval        int    `json:"interval"`
		ExpiresIn       int    `json:"expiresIn"`
	}
	if err := postJSON(ctx, baseURL+"/api/auth/device", map[string]string{"name": name}, &begin); err != nil {
		return err
	}
	fmt.Fprintf(out, "Open %s and enter the code %s to approve this login.\n", begin.VerificationURL, begin.UserCode)
	openBrowser(begin.VerificationURL)

	interval := time.Duration(max(begin.Interval, 1)) * time.Second
	deadline := time.Now().Add(time.Duration(begin.ExpiresIn) * time.Second)
	for time.Now().Before(deadline) {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(interval):
		}
		status, body, err := post(ctx, baseURL+"/api/auth/device/token", map[string]string{"deviceCode": begin.DeviceCode})
		if err != nil {
			return err
		}
		switch status {
		case http.StatusAccepted:
			continue
		case http.StatusOK:
			var granted struct {
				Token string `json:"token"`
			}
			if err := json.Unmarshal(body, &granted); err != nil || granted.Token == "" {
				return errors.New("server returned no token")
			}
			where, err := store.Save(Site{URL: baseURL, Token: granted.Token})
			if err != nil {
				return err
			}
			fmt.Fprintf(out, "Logged in to %s. Token stored in %s.\n", baseURL, where)
			return nil
		default:
			return errors.New("the login code expired or was already used, run login again")
		}
	}
	return errors.New("the login code expired, run login again")
}

// Logout revokes the token on the server and removes it locally.
func Logout(ctx context.Context, baseURL string, store Store) error {
	baseURL = strings.TrimRight(baseURL, "/")
	token, err := store.Load(baseURL)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodDelete, baseURL+"/api/auth/device/token", nil)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	if resp, err := http.DefaultClient.Do(req); err == nil {
		_ = resp.Body.Close()
	}
	return store.Forget(baseURL)
}

// Bridge is a stdio MCP server that forwards each line to POST /api/mcp.
// It lets an MCP client such as an editor or agent use the stored login.
func Bridge(ctx context.Context, baseURL string, store Store, in io.Reader, out io.Writer) error {
	baseURL = strings.TrimRight(baseURL, "/")
	token, err := store.Load(baseURL)
	if err != nil {
		return err
	}
	scanner := bufio.NewScanner(in)
	scanner.Buffer(make([]byte, 64*1024), 1<<20)
	for scanner.Scan() {
		line := bytes.TrimSpace(scanner.Bytes())
		if len(line) == 0 {
			continue
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, baseURL+"/api/mcp", bytes.NewReader(line))
		if err != nil {
			return err
		}
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("Content-Type", "application/json")
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			return err
		}
		body, _ := io.ReadAll(resp.Body)
		_ = resp.Body.Close()
		if resp.StatusCode == http.StatusAccepted {
			continue
		}
		if resp.StatusCode != http.StatusOK {
			return fmt.Errorf("mcp: server answered %d, run kellerkind login again if your login expired", resp.StatusCode)
		}
		if _, err := out.Write(append(bytes.TrimSpace(body), '\n')); err != nil {
			return err
		}
	}
	return scanner.Err()
}

func postJSON(ctx context.Context, endpoint string, in, out any) error {
	status, body, err := post(ctx, endpoint, in)
	if err != nil {
		return err
	}
	if status != http.StatusOK {
		return fmt.Errorf("server answered %d", status)
	}
	return json.Unmarshal(body, out)
}

func post(ctx context.Context, endpoint string, in any) (int, []byte, error) {
	raw, err := json.Marshal(in)
	if err != nil {
		return 0, nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(raw))
	if err != nil {
		return 0, nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return 0, nil, err
	}
	defer func() { _ = resp.Body.Close() }()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	return resp.StatusCode, body, err
}

func openBrowser(address string) {
	if u, err := url.Parse(address); err != nil || (u.Scheme != "http" && u.Scheme != "https") {
		return
	}
	command, args := "xdg-open", []string{address}
	switch runtime.GOOS {
	case "darwin":
		command = "open"
	case "windows":
		command, args = "rundll32", []string{"url.dll,FileProtocolHandler", address}
	}
	_ = exec.Command(command, args...).Start()
}

// writeCredentials replaces the file store contents. Used by tests and tooling.
func writeCredentials(s Store, data []byte) error {
	if err := os.MkdirAll(s.Dir, 0o700); err != nil {
		return err
	}
	return os.WriteFile(s.filePath(), data, 0o600)
}
