V=$1
r(){ ffmpeg -hide_banner -nostats -ss $1 -t $2 -i $V -vn -af "$3,astats=metadata=0" -f null - 2>&1 | /usr/bin/grep -A12 Overall | /usr/bin/grep -E "RMS level|Peak level" | /usr/bin/awk '{printf "%s ", $NF}'; }
printf "%-10s | %-18s | %-8s | %-8s | %-8s\n" sec "RMS peak all" "low200" "high5k" "tail"
n=0; for name in plain room hall cathedral stadium vinyl bass-boost treble-boost; do s=$(echo "$n*2.4"|bc -l); echo "$name | $(r $s 2.4 anull) | $(r $s 2.4 lowpass=f=200) | $(r $s 2.4 highpass=f=5000) | $(r $(echo "$s+2.0"|bc -l) 0.4 anull)"; n=$((n+1)); done
