#!/bin/sh
# Cursor Agents Window mirror of .claude/hooks/block-paid.sh (Phase 6 of
# docs/plans/agent-friendly-repo-plan.md). Cursor's preToolUse output schema
# is {"permission":"allow"|"deny","user_message":...,"agent_message":...},
# not Claude Code's hookSpecificOutput form, and an empty response does not
# read as "allow" there — so translate: Claude deny JSON becomes a Cursor
# deny with the same reason; anything else becomes an explicit allow. The
# decision logic itself stays in the one shared script. Always exits 0.
input=$(cat)
output=$(printf '%s' "$input" | sh .claude/hooks/block-paid.sh)

printf '%s' "$output" | node -e '
let data = "";
process.stdin.on("data", (chunk) => { data += chunk; });
process.stdin.on("end", () => {
  let reason = "";
  try {
    const json = JSON.parse(data);
    if (json?.hookSpecificOutput?.permissionDecision === "deny") {
      reason = String(json.hookSpecificOutput.permissionDecisionReason ?? "Denied by the paid-command hook.");
    }
  } catch {
    reason = "";
  }
  if (reason) {
    process.stdout.write(JSON.stringify({ permission: "deny", user_message: reason, agent_message: reason }) + "\n");
  } else {
    process.stdout.write(JSON.stringify({ permission: "allow" }) + "\n");
  }
});
'
