# Before: origin/main's CLI. The skill pins the version in every command.
Output build/init-save-dev/before.mp4
Set Shell bash
Set Width 1024
Set Height 768
Set FontSize 20
Set Theme "Dracula"
Set Padding 24
Set TypingSpeed 50ms

Hide
Type "export PS1='$ ' GIT_PAGER=cat" Enter
Type "bash .github/pr-media/init-save-dev/setup.sh" Enter
Type `alias leclap="node $PWD/../init-save-dev-base/packages/leclap-cli/dist/index.js"` Enter
Type "cd /tmp/lc-demo && clear" Enter
Show

Sleep 1s
Type "leclap init --evidence --yes" Enter
Wait+Screen@60s /ask your agent/
Sleep 4s
Hide
Type "clear" Enter
Show
Sleep 500ms
Type "grep -n npx .agents/skills/leclap-evidence/SKILL.md | head -7" Enter
Wait+Screen@30s /[0-9]+:.*npx/
Sleep 9s
