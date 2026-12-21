# Before: the merge base. From a subfolder, init --evidence writes into the subfolder.
Output build/init-evidence/before.mp4
Set Shell bash
Set Width 1024
Set Height 768
Set FontSize 20
Set Theme "Dracula"
Set Padding 24
Set TypingSpeed 60ms

Hide
Type "export PS1='$ '" Enter
Type "bash .github/pr-media/init-evidence-prompt/setup.sh" Enter
Type `alias leclap="node $PWD/../init-evidence-base/packages/leclap-cli/dist/index.js"` Enter
Type "cd /tmp/shop/web && clear" Enter
Show

Sleep 1s
Type "leclap init --evidence" Enter
Wait+Screen@20s /Next steps/
Sleep 6.4s
Type "tree -a -I .git /tmp/shop" Enter
Sleep 6s
