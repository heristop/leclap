# After: this branch. init asks what to create, the name, the MCP wiring, a creative direction, the package manager
# (npm picked here: the recording machine is offline, with npm's cache) and the install.
Output build/init-guided/after.mp4
Set Shell bash
Set Width 1024
Set Height 768
Set FontSize 20
Set Theme "Dracula"
Set Padding 24
Set TypingSpeed 60ms

Hide
Type "export PS1='$ '" Enter
Type "bash .github/pr-media/init-guided-prompt/setup.sh" Enter
Type "export npm_config_offline=true npm_config_audit=false npm_config_fund=false" Enter
Type `alias leclap="node $PWD/packages/leclap-cli/dist/index.js"` Enter
Type "cd /tmp/lc-demo && clear" Enter
Show

Sleep 1s
Type "leclap init" Enter
Wait+Screen@120s /What do you want to create/
Sleep 2s
Enter
Wait+Screen@90s /Project name/
Sleep 1s
Type "launch-film"
Sleep 1s
Enter
Wait+Screen@90s /Wire an agent/
Sleep 1.5s
Enter
Wait+Screen@90s /Creative direction/
Sleep 1s
Type "Quiet title card, slow fade"
Sleep 1s
Enter
Wait+Screen@90s /Which package manager/
Sleep 1.5s
Down
Sleep 1s
Enter
Wait+Screen@90s /Install dependencies now/
Sleep 1.5s
Enter
# The install takes as long as the machine takes: the spinner shows, then only the wait is left out.
Sleep 4s
Hide
Sleep 150s
Show
Sleep 7s
