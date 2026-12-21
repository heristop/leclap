# After: the branch. init --evidence asks four questions and writes at the repository root.
Output build/init-evidence/after.mp4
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
Type `alias leclap="node $PWD/packages/leclap-cli/dist/index.js"` Enter
Type "cd /tmp/shop/web && clear" Enter
Show

Sleep 1s
Type "leclap init --evidence" Enter
Wait+Screen@20s /Which folder is the repository/
Sleep 2s
Enter
Wait+Screen@10s /Where do the agent skills go/
Sleep 1.5s
Down
Sleep 1s
Enter
Wait+Screen@10s /Add an example/
Sleep 1.5s
Enter
Wait+Screen@10s /Which style/
Sleep 1.5s
Down
Down
Sleep 1s
Enter
Wait+Screen@20s /Done|Wrote|wrote|written/
Sleep 1s
Type "tree -a -I .git /tmp/shop" Enter
Sleep 7s
