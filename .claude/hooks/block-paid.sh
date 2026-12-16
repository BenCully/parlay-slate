#!/bin/sh
# PreToolUse guard (Phase 6 of docs/plans/agent-friendly-repo-plan.md):
# deny paid entrypoints in agent Bash calls. The code gate in
# core/network.ts is the backstop; this hook stops the attempt earlier.
# Reads the tool JSON on stdin, prints a deny decision for blocked
# commands, and always exits 0 (Claude Code and Cursor hook contracts).
input=$(cat)
command=$(printf '%s' "$input" | sed -n 's/.*"command"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -1)

deny() {
  printf '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"%s"}}\n' "$1"
  exit 0
}

case "$command" in
  *"PARLAY_OFFLINE=0"*)
    deny "PARLAY_OFFLINE=0 would re-enable paid calls. Leave the offline gate on; use npm run demo or saved runs to look at the UI." ;;
esac

if printf '%s' "$command" | grep -Eq '(^|[;&|[:space:]])npm run slate([[:space:]]|$)'; then
  deny "npm run slate makes paid TypeSafe/Autojev/book calls. Use npm run check, npm run demo, or a saved run instead."
fi

if printf '%s' "$command" | grep -Eq '(^|[;&|[:space:]])npm run review([[:space:]]+--[[:space:]]+|[[:space:]]+)fetch([[:space:]]|$)'; then
  deny "npm run review -- fetch grades finished games from live ESPN reads; do not run it from an agent session without Ben approving it here."
fi

# npm start with slate args (a date, odds=, model=, or risk= after --) is a
# paid run. Bare launcher flags (--no-splash, --tui, --slate) are allowed.
if printf '%s' "$command" | grep -Eq 'npm start --'; then
  case "$command" in
    *"npm start -- --no-splash"*|*"npm start -- --tui"*|*"npm start -- --slate"*)
      case "$command" in
        *[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]*|*"odds="*|*"model="*|*"risk="*)
          deny "npm start with slate arguments makes paid calls. Use npm run demo or a saved run to look at the UI." ;;
      esac ;;
    *)
      deny "npm start with slate arguments makes paid calls. Use npm run demo or a saved run to look at the UI." ;;
  esac
fi

exit 0
