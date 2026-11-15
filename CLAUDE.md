@AGENTS.md

# Claude Code

AGENTS.md is the shared source of project instructions. Edit shared rules there rather than copying them here.

Load task-specific documents and skills on demand. Do not inject the full README, product pack or transcripts through SessionStart hooks. Use `/context` and `/memory` to inspect unexpected context loading; verify this import in the installed Claude version.

The project currently has no enabled Claude hooks or custom sub-agent definitions. Recommendations and activation criteria are in docs/engineering/agent-workflow.md. Do not assume `.agents/skills` is automatically discovered by Claude; read a relevant installed SKILL.md explicitly or configure discovery when requested.
