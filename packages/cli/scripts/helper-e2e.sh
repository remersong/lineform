#!/bin/sh
# The helper as an AI tool uses it, from an empty folder, against a running API with dev sign-in. Makes a throwaway account.
# Usage: packages/cli/scripts/helper-e2e.sh [baseUrl]
set -e
base="${1:-http://localhost:8788}"
export LINEFORM_HOME="$(mktemp -d)" LINEFORM_NO_OPEN=1
dir="$(mktemp -d)"
export LINEFORM_APPS="$dir/Apps"
cd "$dir"
fail() { echo "FAIL: $1"; exit 1; }
curl -fsSL "$base/lineform.mjs" -o lineform.mjs
run() { echo "> $*"; node lineform.mjs "$@"; }
run new "Early" 2>&1 | grep -q "lineform.mjs login" || fail "new before login should say to sign in"
run login --email "helper-$$-$(date +%s)@example.com"
run new "Turns: ours" # from a temporary folder, so it goes where the person keeps apps
[ -f "$dir/Apps/Turns ours/lineform.json" ] || fail "the app's folder"
[ ! -e "$dir/src" ] || fail "nothing should be left in the temporary folder"
mv "$dir/Apps/Turns ours" "$dir/Moved" # the folder is theirs to move
node "$dir/Moved/lineform.mjs" check || fail "check by full path"
cd "$dir/Moved"
for f in AGENTS.md CLAUDE.md EXAMPLES.md lineform.json src/App.tsx .claude/launch.json .claude/settings.json .lineform/types/node_modules/@lineform/sdk/index.d.ts; do [ -f "$f" ] || fail "missing $f"; done
grep -q "lineform.mjs live" .claude/settings.json && fail "making an app live should always ask"
[ -e .lineform/project.json ] || fail "not linked"
run check
run look --type "x" > look.txt || { cat look.txt; fail "look"; }
[ -s .lineform/look.png ] || fail "no picture"
grep -q "Text on the screen" look.txt || fail "look should list the text"
if run look --tap "Nothing like this" > look.txt 2>&1; then fail "a tap on nothing should fail"; fi
grep -q "On the screen now:" look.txt || fail "look should say what can be tapped"
cp src/App.tsx /tmp/lineform-app.$$
echo 'import { request } from "undici"; console.log(request);' >> src/App.tsx
if run check > out.txt 2>&1; then fail "a bad import should fail"; fi
grep -q "Use fetch" out.txt || { cat out.txt; fail "the error should say the fix"; }
cat out.txt
cp /tmp/lineform-app.$$ src/App.tsx
echo "export const broken = () => notDefined(1);" >> src/App.tsx
if run check > out.txt 2>&1; then fail "a name that does not exist should fail"; fi
grep -q "notDefined" out.txt || { cat out.txt; fail "check should name it"; }
mv /tmp/lineform-app.$$ src/App.tsx
node lineform.mjs preview --port 4399 > preview.txt 2>&1 & preview=$!
trap 'kill $preview 2>/dev/null || true' EXIT
for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do grep -q "Preview:" preview.txt && break; sleep 0.5; done
cat preview.txt
curl -sf localhost:4399/ | grep -q "iframe" || fail "preview page"
curl -sf localhost:4399/app/index.html | grep -qi "<!doctype" || fail "preview app"
[ "$(curl -s -o /dev/null -w '%{http_code}' -H 'Host: evil.example' localhost:4399/)" = 403 ] || fail "preview should refuse other hosts"
[ "$(curl -s -o /dev/null -w '%{http_code}' -X POST localhost:4399/token)" = 403 ] || fail "token needs the page's header"
curl -sf -H 'X-Lineform: 1' -X POST localhost:4399/token | grep -q '"token"' || fail "preview token"
run save "First version"
run save "Same again" | grep -q "Nothing changed" || fail "an unchanged save"
run live
run versions
# Signing in from another computer: the first run gives a link and stops, the second finishes once the person allows it.
json() { node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(JSON.parse(s).$1))"; }
other="$(mktemp -d)"
LINEFORM_HOME="$other" node lineform.mjs login --link > link.txt
code="$(sed -n 's#.*/connect/\([A-Z0-9]*\)$#\1#p' link.txt)"
[ -n "$code" ] || { cat link.txt; fail "no sign-in link"; }
session="$(curl -sf -X POST "$base/v1/auth/dev-login" -H 'Content-Type: application/json' -d "{\"email\":\"link-$$-$(date +%s)@example.com\",\"surface\":\"web\"}" | json token)"
curl -sf -X POST "$base/v1/auth/link/$code/answer" -H "Authorization: Bearer $session" -H 'Content-Type: application/json' -d '{"allow":true}' > /dev/null || fail "allow"
LINEFORM_HOME="$other" node lineform.mjs login --link | grep -q "Signed in as link-" || fail "sign in by link"
LINEFORM_HOME="$other" node lineform.mjs apps | grep -q "No apps yet" || fail "signed in by link"
rm link.txt
cd "$LINEFORM_HOME" && mkdir -p elsewhere && cp "$dir/lineform.mjs" elsewhere/ && cd elsewhere
run apps
run open "Turns: ours" --in "$dir/Again"
cd "$dir/Again/Turns ours"
[ -f src/App.tsx ] && [ -f AGENTS.md ] || fail "open"
# A folder downloaded from /start: it builds as it is, and gets its app the first time it has to have one.
mkdir "$dir/my-app" && cd "$dir/my-app"
curl -sf "$base/v1/template" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const fs=require('fs'),p=require('path');for(const[f,t]of Object.entries(JSON.parse(s).files)){fs.mkdirSync(p.dirname(f),{recursive:true});fs.writeFileSync(f,t)}})" || fail "the template, signed out"
cp "$dir/lineform.mjs" .
LINEFORM_HOME="$other" run check || fail "check in a downloaded folder"
[ ! -e .lineform ] || fail "checking shouldn't make an app"
run apps | grep -q "My App" && fail "nothing should be made yet"
run save "From a folder" > out.txt || { cat out.txt; fail "save from a downloaded folder"; }
grep -q 'This folder is now the app "My App"' out.txt && grep -q "Saved version 1" out.txt || { cat out.txt; fail "it should say what it made"; }
[ -f .lineform/types/node_modules/@lineform/sdk/index.d.ts ] || fail "types for the editor"
run save "Again" | grep -q "Nothing changed" || fail "the folder should stay linked"
[ "$(run apps | grep -c "My App")" = 1 ] || fail "one app, not two"
echo PASS
