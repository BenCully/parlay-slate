#!/bin/sh
# PreToolUse guard (Phase 6 of docs/plans/agent-friendly-repo-plan.md):
# deny paid entrypoints in agent Bash calls. The code gate in
# core/network.ts is the backstop; this hook stops the attempt earlier.
# Reads the tool JSON on stdin, prints a deny decision for blocked
# commands, and always exits 0 (Claude Code and Cursor hook contracts).
# The command is extracted with a real JSON parse (node), not sed, so
# quotes and separators later in the command cannot hide a paid call.
input=$(cat)
command=$(printf '%s' "$input" | node -e '
let data = "";
process.stdin.on("data", (chunk) => { data += chunk; });
process.stdin.on("end", () => {
  try {
    const json = JSON.parse(data);
    const cmd = json?.tool_input?.command ?? json?.toolInput?.command ?? "";
    process.stdout.write(String(cmd));
  } catch {
    process.stdout.write("");
  }
});
')

deny() {
  printf '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"%s"}}\n' "$1"
  exit 0
}

case "$command" in
  *"PARLAY_OFFLINE=0"*)
    deny "PARLAY_OFFLINE=0 would re-enable paid calls. Leave the offline gate on; use npm run demo or saved runs to look at the UI." ;;
esac

# With PARLAY_OFFLINE=1 the code gate blocks the paid calls itself, so the
# attempt is allowed through (it exits 1 with the offline message).
case "$command" in
  *"PARLAY_OFFLINE=1"*) offline=1 ;;
esac

if [ -z "$offline" ]; then
  # Every slate/start form is denied for agents: in a pipe, even a bare
  # `npm start` runs the current slate instead of the interactive launcher.
  if printf '%s' "$command" | grep -Eq '(npm|pnpm|yarn|bun)[[:space:]]+(run[[:space:]]+)?(slate|start)([^[:alnum:]_-]|$)'; then
    deny "That command makes paid TypeSafe/Autojev/book calls. Use npm run check, npm run demo, or a saved run instead."
  fi
  if printf '%s' "$command" | grep -Eq 'scripts/(parlays|start)\.ts' && printf '%s' "$command" | grep -Eq '(^|[[:space:]])(node|tsx|npx|bunx)([[:space:]]|$)'; then
    deny "Running the slate scripts directly makes paid calls. Use npm run check, npm run demo, or a saved run instead."
  fi
fi

# Review fetch grades finished games from live ESPN reads; PARLAY_OFFLINE_ESPN=1
# blocks those reads in code, so it is the allowed form.
case "$command" in
  *"PARLAY_OFFLINE_ESPN=1"*) espn_offline=1 ;;
esac
if [ -z "$espn_offline" ] && printf '%s' "$command" | grep -Eq '(npm|pnpm|yarn|bun)[[:space:]]+(run[[:space:]]+)?review([[:space:]]+--[[:space:]]+|[[:space:]]+)fetch([^[:alnum:]_-]|$)'; then
  deny "npm run review -- fetch grades finished games from live ESPN reads; do not run it from an agent session without Ben approving it here."
fi

exit 0
