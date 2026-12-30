#!/bin/bash
# ifilm.sh <name> <steps> [args]: film the real iPhone app between the steps' "mark on" and "mark off"
S=${DEMO_WORK:?}; export U=${U:-EDFC79C7-3DB2-4B39-B2F8-1D64868BB1A4} O=${O:-$S/tour/ios}; n=$1; rm -f $O/on.mark $O/off.mark
xcrun simctl io $U recordVideo --codec=h264 --force $S/rec/$n.mov > $S/rec/$n.log 2>&1 & v=$!
for i in $(seq 100); do grep -q "Recording started" $S/rec/$n.log && break; sleep 0.1; done; xcrun simctl status_bar $U override --time 9:40; e=$(python3 -c 'import time;print(time.time())'); sleep 0.3; xcrun simctl status_bar $U override --time 9:41
$S/rec/ios.sh $2 "$3"
kill -INT $v; wait $v
python3 - "$n" "$e" <<'P'
import sys,subprocess,os
import os; S=os.environ['DEMO_WORK']; n,e=sys.argv[1],float(sys.argv[2]); f=f"{S}/rec/{n}.mov"
d=float(subprocess.check_output(["ffprobe","-v","error","-show_entries","format=duration","-of","csv=p=0",f])); on,off=[float(open(f"{os.environ['O']}/{m}.mark").read()) for m in("on","off")]
a=max(0,on-e); subprocess.run(["ffmpeg","-y","-loglevel","error","-i",f,"-vf",f"fps=60,tpad=stop_mode=clone:stop_duration=30,trim=start={a:.2f}:duration={off-on:.2f},setpts=PTS-STARTPTS,scale=720:-2:flags=lanczos","-c:v","libx264","-crf","25","-preset","slow","-pix_fmt","yuv420p","-movflags","+faststart","-an",f"{S}/film/{n}.mp4"],check=True)
print(n,f"{off-on:.1f}s of {d:.1f}s",os.path.getsize(f"{S}/film/{n}.mp4")//1024,"KB")
P
