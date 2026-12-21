# Before: the merge base. Plain init asks nothing and writes my-leclap-video.
Output build/init-guided/before.mp4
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
Type `alias leclap="node $PWD/../init-guided-base/packages/leclap-cli/dist/index.js"` Enter
Type "cd /tmp/lc-demo && clear" Enter
Show

Sleep 1s
Type "leclap init" Enter
Wait+Screen@120s /Next steps/
Sleep 19s
