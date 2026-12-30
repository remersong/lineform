#!/bin/bash
# ios.sh <steps file> [extra launch args joined by |]: run steps against the real app in the simulator
S=${DEMO_WORK:?}; U=${U:-EDFC79C7-3DB2-4B39-B2F8-1D64868BB1A4}; O=${O:-$S/tour/ios}; mkdir -p $O; x=$(ls $S/rec/taps/dd/Build/Products/*.xctestrun | head -1)
A="-LineformAPI|http://localhost:8798|-LineformDevEmail|${WHO:-mike}@example.com${2:+|$2}"
TEST_RUNNER_OUT=$O TEST_RUNNER_STEPS=$1 TEST_RUNNER_ARGS="$A" xcodebuild -derivedDataPath $O/dd test-without-building -xctestrun "$x" -destination "id=$U" > $O/run.log 2>&1; grep -h "STEP \|error:" $O/run.log | head; tail -1 $O/run.log
