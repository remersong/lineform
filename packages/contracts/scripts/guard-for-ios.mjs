// The iPhone app carries its own copy of the guard, so it's there offline and an app can't leave it out:
//   node packages/contracts/scripts/guard-for-ios.mjs   (a test in packages/contracts says when it's stale)
import { writeFileSync } from "node:fs";
import { GUARD } from "../src/guard.ts";
writeFileSync(new URL("../../../apps/ios/Sources/guard.js", import.meta.url), `// Generated from packages/contracts/src/guard.ts. Don't edit.\n${GUARD}\n`);
