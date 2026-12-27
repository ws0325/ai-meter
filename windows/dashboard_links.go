package main

import (
	"net/url"
	"regexp"
)

var (
	resetPostURL    = regexp.MustCompile(`^https://x\.com/(thsottiaux|_mohansolo|ClaudeDevs|lydiahallie|AnthropicAI|claudeai|bcherny)/status/[1-9][0-9]{0,19}$`)
	resetSupportURL = regexp.MustCompile(`^https://support\.claude\.com/en/articles/[1-9][0-9]{0,19}$`)
)

func trustedDashboardLink(raw string) bool {
	target, err := url.Parse(raw)
	if err != nil || target.Scheme != "https" || target.User != nil {
		return false
	}
	switch target.Host {
	case "chatgpt.com", "claude.ai", "code.claude.com", "github.com", "cli.github.com", "developers.openai.com", "learn.microsoft.com":
		return true
	case "antigravity.google":
		return raw == "https://antigravity.google/docs/cli/commands/usage/"
	case "codex-reset.com", "clauderesets.com", "agyresets.com":
		return raw == "https://"+target.Host+"/"
	case "x.com":
		return resetPostURL.MatchString(raw)
	case "support.claude.com":
		return resetSupportURL.MatchString(raw)
	}
	return false
}
